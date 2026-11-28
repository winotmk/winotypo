import { exec, resolveGitDir } from 'dugite'
import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { utils } from 'ssh2'
import { metadata, rewriteImages } from '../shared/markdown'
import type { Progress, PushConflict, PushFile, PushPlan, PushResult } from '../shared/types'
import { atomicWrite, exists, hash, inside, Store } from './storage'
import type { LibraryService } from './library'
import type { LocalImage, MediaService } from './media'

interface Snapshot {
  public: PushPlan
  head: string
  images: LocalImage[]
  created: number
  status: 'prepared' | 'running' | 'failed' | 'done'
  configuration: string
}
export function pushCommitMessage(files: PushFile[]): string {
  const actions = { add: '新增', modify: '更新', rename: '重命名', delete: '删除' }
  const singleLine = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f\s]+/g, ' ').trim()
  const descriptions = files.map((file) => actions[file.kind] + '《' + singleLine(file.title) + '》')
  const description = descriptions.join('；') || '待解决文章冲突'
  const prefix = '[D] winotypo推送：'
  if (description.length <= 160) return prefix + description
  const counts = (Object.keys(actions) as PushFile['kind'][])
    .map((kind) => ({ action: actions[kind], count: files.filter((file) => file.kind === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ action, count }) => action + ' ' + count + ' 篇')
    .join('、')
  return (
    prefix +
    counts +
    '\n\n' +
    descriptions.map((text, i) => text + '：' + singleLine(files[i].path)).join('\n')
  )
}
export class GitService {
  private queue: Promise<unknown> = Promise.resolve()
  private plans = new Map<string, Snapshot>()
  constructor(
    readonly store: Store,
    readonly library: LibraryService,
    readonly media: MediaService,
    readonly progress: (progress: Progress) => void = () => {},
    readonly remoteOverride?: string,
  ) {}
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const operation = this.queue.catch(() => {}).then(job)
    this.queue = operation
    return operation
  }
  private get key() {
    return path.join(this.store.root, 'credentials', 'id_ed25519')
  }
  private async ssh() {
    const embedded = path.join(
      resolveGitDir(),
      'usr',
      'bin',
      process.platform === 'win32' ? 'ssh.exe' : 'ssh',
    )
    return (await exists(embedded)) ? embedded : process.platform === 'darwin' ? '/usr/bin/ssh' : 'ssh'
  }
  private async environment() {
    const quote = (value: string) => '"' + value.replaceAll('\\', '/').replaceAll('"', '\\"') + '"'
    return {
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: path.join(this.store.root, 'config', 'gitconfig'),
      GIT_SSH_COMMAND:
        quote(await this.ssh()) +
        ' -i ' +
        quote(this.key) +
        ' -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=' +
        quote(path.join(this.store.root, 'credentials', 'known_hosts')),
      GIT_SSH_VARIANT: 'ssh',
      TMPDIR: path.join(this.store.root, 'runtime'),
      TEMP: path.join(this.store.root, 'runtime'),
    }
  }
  async run(args: string[], cwd = this.store.repository, allowFailure = false) {
    const result = await exec(
      [
        '-c',
        'core.quotepath=false',
        '-c',
        'credential.helper=',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.hooksPath=' + path.join(this.store.root, 'runtime', 'empty-hooks'),
        ...args,
      ],
      cwd,
      { env: await this.environment(), signal: AbortSignal.timeout(120_000) },
    )
    if (result.exitCode !== 0 && !allowFailure)
      throw new Error(
        (result.stderr || result.stdout || 'Git 操作失败。')
          .trim()
          .replace(/https:\/\/[^/@]+@/g, 'https://***@'),
      )
    return result
  }
  async ready() {
    return exists(path.join(this.store.repository, '.git'))
  }
  private readUrl() {
    return this.remoteOverride ?? 'https://github.com/' + this.store.settings.repository + '.git'
  }
  private pushUrl() {
    return this.remoteOverride ?? 'git@github.com:' + this.store.settings.repository + '.git'
  }
  private async refresh() {
    const { branch } = this.store.settings
    if (!(await this.ready())) {
      this.progress({ phase: 'sync', message: '正在拉取文章仓库…' })
      const url = (await exists(this.key)) && !this.remoteOverride ? this.pushUrl() : this.readUrl()
      await this.run(
        ['clone', '--branch', branch, '--single-branch', url, this.store.repository],
        this.store.root,
      )
    } else {
      this.progress({ phase: 'sync', message: '正在获取远端文章…' })
      await this.run(['fetch', 'origin', '+refs/heads/' + branch + ':refs/remotes/origin/' + branch])
      const status = await this.run(['status', '--porcelain'])
      if (status.stdout.trim())
        throw new Error('仓库缓存存在外部修改，已停止更新。请先备份并处理 data/repository 中的改动。')
      const current = (await this.run(['branch', '--show-current'])).stdout.trim()
      if (current !== branch) {
        const present = await this.run(
          ['show-ref', '--verify', 'refs/heads/' + branch],
          this.store.repository,
          true,
        )
        await this.run(
          present.exitCode === 0
            ? ['checkout', branch]
            : ['checkout', '-b', branch, '--track', 'origin/' + branch],
        )
      }
      await this.run(['merge', '--ff-only', 'origin/' + branch])
    }
    await this.library.reconcile()
    await this.library.list()
  }
  async sync() {
    return this.exclusive(async () => {
      await this.refresh()
      return this.library.list()
    })
  }
  async publicKey() {
    try {
      return await fs.readFile(this.key + '.pub', 'utf8')
    } catch {
      return ''
    }
  }
  async generateKey() {
    if (await exists(this.key)) {
      const publicKey = await this.publicKey()
      if (!publicKey) throw new Error('私钥已存在但公钥文件缺失，请检查 credentials 目录。')
      return publicKey
    }
    const key = utils.generateKeyPairSync('ed25519', { comment: 'Winotypo portable key' })
    await atomicWrite(this.key, key.private)
    await atomicWrite(this.key + '.pub', key.public)
    return key.public
  }
  async testConnection() {
    if (!(await exists(this.key))) throw new Error('请先生成专用 SSH key，并将公钥添加到 GitHub。')
    const args = [
      '-i',
      this.key,
      '-o',
      'IdentitiesOnly=yes',
      '-o',
      'IdentityAgent=none',
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'UserKnownHostsFile=' + path.join(this.store.root, 'credentials', 'known_hosts'),
      '-T',
      'git@github.com',
    ]
    return new Promise<string>((resolve, reject) => {
      // The executable is resolved from the bundled Git distribution.
      this.ssh()
        .then((binary) => {
          const process = spawn(binary, args, { windowsHide: true, timeout: 25_000 })
          let output = ''
          process.stdout.on('data', (chunk) => (output += String(chunk)))
          process.stderr.on('data', (chunk) => (output += String(chunk)))
          process.on('error', reject)
          process.on('close', () =>
            /successfully authenticated/i.test(output)
              ? resolve('SSH 认证成功。')
              : reject(new Error(output.trim() || 'SSH 连接未成功。')),
          )
        })
        .catch(reject)
    })
  }
  private configHash() {
    const s = this.store.settings
    return hash(
      JSON.stringify([s.repository, s.branch, s.postsDirectory, s.authorName, s.authorEmail, s.oss]),
    )
  }
  async prepare(ids: string[]): Promise<PushPlan> {
    return this.exclusive(async () => {
      if (!ids.length) throw new Error('请先选择要推送的文章。')
      await this.refresh()
      const head = (await this.run(['rev-parse', 'origin/' + this.store.settings.branch])).stdout.trim()
      const files: PushFile[] = [],
        conflicts: PushConflict[] = [],
        images: LocalImage[] = []
      const paths = new Set<string>()
      for (const id of new Set(ids)) {
        const article = await this.library.read(id)
        if (article.error) throw new Error(article.title + ' 的 YAML 头部有错误，请先修复。')
        if (article.state === 'synced') continue
        if (article.state === 'deleted' && (!article.repoPath || article.deletionCommitted)) continue
        let filePath = article.repoPath
          ? article.state === 'deleted'
            ? article.repoPath
            : path.posix.join(path.posix.dirname(article.repoPath), article.filename)
          : this.store.settings.postsDirectory + '/' + article.filename
        if (!article.repoPath) {
          let suffix = 1
          while ((await exists(inside(this.store.repository, filePath))) || paths.has(filePath))
            filePath =
              this.store.settings.postsDirectory +
              '/' +
              article.filename.replace(/\.md$/i, '') +
              '-' +
              suffix++ +
              '.md'
        }
        inside(this.store.repository, filePath)
        if (paths.has(filePath)) throw new Error('本次选择中有重复的目标文件名：' + filePath)
        const renaming = !!article.repoPath && filePath !== article.repoPath
        if (renaming && (await exists(inside(this.store.repository, filePath))))
          throw new Error('远端已存在重命名的目标文件：' + filePath)
        paths.add(filePath)
        const remote = await this.run(
          ['show', head + ':' + (article.repoPath ?? filePath)],
          this.store.repository,
          true,
        )
        const before = remote.exitCode === 0 ? remote.stdout : ''
        if (article.repoPath && before !== article.baseRaw && before !== article.raw) {
          conflicts.push({
            id,
            title: article.title,
            base: article.baseRaw,
            local: article.raw,
            remote: before,
            remoteRevision: hash(before),
          })
          continue
        }
        if (article.raw === before && article.state !== 'deleted' && !renaming) continue
        files.push({
          id,
          title: article.title,
          path: filePath,
          kind: article.state === 'deleted' ? 'delete' : renaming ? 'rename' : before ? 'modify' : 'add',
          previousPath: renaming ? article.repoPath! : undefined,
          filename: article.filename,
          before,
          after: article.state === 'deleted' ? '' : article.raw,
        })
        if (article.state !== 'deleted') images.push(...(await this.media.localImages(id, article.raw)))
      }
      if (!files.length && !conflicts.length) throw new Error('没有需要推送的修改。')
      const token = randomUUID(),
        commitMessage = pushCommitMessage(files)
      const publicPlan: PushPlan = {
        token,
        files,
        images: [
          ...new Map(images.map((image) => [image.sha, { name: image.name, bytes: image.bytes }])).values(),
        ],
        commitMessage,
        repository: this.store.settings.repository,
        branch: this.store.settings.branch,
        conflicts,
      }
      const snapshot: Snapshot = {
        public: publicPlan,
        head,
        images,
        created: Date.now(),
        status: 'prepared',
        configuration: this.configHash(),
      }
      if (!conflicts.length) {
        this.plans.set(token, snapshot)
        await atomicWrite(
          path.join(this.store.root, 'publish', token, 'plan.json'),
          JSON.stringify(snapshot, null, 2),
        )
      }
      return publicPlan
    })
  }
  async resolveConflict(id: string, revision: string, raw: string) {
    return this.exclusive(async () => {
      const article = await this.library.read(id)
      if (!article.repoPath) throw new Error('草稿无需解决远端冲突。')
      const result = await this.run(
        ['show', 'origin/' + this.store.settings.branch + ':' + article.repoPath],
        this.store.repository,
        true,
      )
      const remote = result.exitCode === 0 ? result.stdout : ''
      if (hash(remote) !== revision) throw new Error('远端版本已变化，请重新检查。')
      return this.library.rebase(id, remote, raw)
    })
  }
  async purgeArticle(id: string, revision: string) {
    return this.exclusive(async () => {
      await this.library.purge(id, revision, async () => {
        for (const [token, snapshot] of this.plans)
          if (snapshot.public.files.some((file) => file.id === id)) this.plans.delete(token)
        const directory = path.join(this.store.root, 'publish')
        for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
          if (!entry.isDirectory() || entry.isSymbolicLink()) continue
          const file = inside(directory, entry.name + '/plan.json')
          if (!(await exists(file))) continue
          const snapshot = JSON.parse(await fs.readFile(file, 'utf8')) as Snapshot
          if (!snapshot.public.files.some((article) => article.id === id)) continue
          snapshot.public.files = snapshot.public.files.filter((article) => article.id !== id)
          snapshot.public.conflicts = snapshot.public.conflicts.filter((article) => article.id !== id)
          snapshot.images = snapshot.images.filter((image) => image.articleId !== id)
          snapshot.status = 'failed'
          await atomicWrite(file, JSON.stringify(snapshot, null, 2))
        }
      })
    })
  }
  async confirm(token: string): Promise<PushResult> {
    return this.exclusive(async () => {
      const snapshot = this.plans.get(token)
      if (!snapshot || snapshot.status !== 'prepared' || Date.now() - snapshot.created > 15 * 60_000)
        throw new Error('推送确认已过期，请重新检查修改。')
      if (snapshot.configuration !== this.configHash()) throw new Error('设置已变化，请重新检查推送清单。')
      const { authorName, authorEmail, branch } = this.store.settings
      if (!authorName.trim() || !authorEmail.trim()) throw new Error('请在设置中填写 Git 提交用户名和邮箱。')
      if (!this.remoteOverride && !(await exists(this.key)))
        throw new Error('请先在设置中生成并配置 GitHub 专用 SSH key。')
      await this.run(['fetch', 'origin', branch])
      if ((await this.run(['rev-parse', 'origin/' + branch])).stdout.trim() !== snapshot.head)
        throw new Error('远端已有新提交，请重新检查修改后确认。')
      snapshot.status = 'running'
      const journal = path.join(this.store.root, 'publish', token, 'status.json')
      const tree = path.join(this.store.root, 'publish', token, 'tree')
      let commit = '',
        pushed = false
      try {
        const mappings = new Map<string, Record<string, string>>()
        for (let i = 0; i < snapshot.images.length; i++) {
          const image = snapshot.images[i]
          this.progress({
            phase: 'upload',
            message: '正在上传图片 ' + (i + 1) + ' / ' + snapshot.images.length,
          })
          const mapping = mappings.get(image.articleId) ?? {}
          mapping[image.url] = await this.media.upload(image)
          mappings.set(image.articleId, mapping)
        }
        this.progress({ phase: 'commit', message: '正在创建本次确认的提交…' })
        await this.run(['worktree', 'add', '--detach', tree, snapshot.head])
        for (const file of snapshot.public.files) {
          const target = inside(tree, file.path)
          if (file.previousPath) await fs.rm(inside(tree, file.previousPath))
          if (file.kind === 'delete') await fs.rm(target)
          else await atomicWrite(target, rewriteImages(file.after, mappings.get(file.id) ?? {}))
        }
        await this.run(
          [
            'add',
            '--',
            ...snapshot.public.files.flatMap((file) =>
              file.previousPath ? [file.previousPath, file.path] : [file.path],
            ),
          ],
          tree,
        )
        await this.run(
          [
            '-c',
            'user.name=' + authorName,
            '-c',
            'user.email=' + authorEmail,
            'commit',
            '-m',
            snapshot.public.commitMessage,
          ],
          tree,
        )
        commit = (await this.run(['rev-parse', 'HEAD'], tree)).stdout.trim()
        await atomicWrite(journal, JSON.stringify({ phase: 'pushing', commit, at: new Date().toISOString() }))
        this.progress({ phase: 'push', message: '正在推送到 Blog-Posts…' })
        const push = await this.run(['push', this.pushUrl(), 'HEAD:refs/heads/' + branch], tree, true)
        if (push.exitCode !== 0) {
          const remote = await this.run(['ls-remote', this.pushUrl(), 'refs/heads/' + branch], tree, true)
          if (!remote.stdout.startsWith(commit + '\t'))
            throw new Error(
              '推送未确认成功。' + push.stderr + '\n本地草稿和提交记录已保留，请重新检查后再推送。',
            )
        }
        pushed = true
        await atomicWrite(journal, JSON.stringify({ phase: 'pushed', commit, at: new Date().toISOString() }))
        for (const file of snapshot.public.files)
          await this.library.pushed(
            file.id,
            rewriteImages(file.after, mappings.get(file.id) ?? {}),
            file.path,
            file.kind === 'delete',
            file.after,
            file.filename,
          )
        snapshot.status = 'done'
        await this.run(['fetch', 'origin', branch])
        await this.run(['merge', '--ff-only', 'origin/' + branch])
        return {
          commit,
          url: this.remoteOverride
            ? ''
            : 'https://github.com/' + this.store.settings.repository + '/commit/' + commit,
          message: '已推送到 Blog-Posts',
        }
      } catch (error) {
        snapshot.status = pushed ? 'done' : 'failed'
        await atomicWrite(
          journal,
          JSON.stringify({
            phase: pushed ? 'pushed-local-refresh-pending' : 'failed',
            commit,
            message: String(error),
            at: new Date().toISOString(),
          }),
        )
        if (pushed)
          return {
            commit,
            url: this.remoteOverride
              ? ''
              : 'https://github.com/' + this.store.settings.repository + '/commit/' + commit,
            message: '已推送到 Blog-Posts',
            warning: '远端已接收提交，本地状态刷新尚未完成。请刷新文章仓库。',
          }
        throw error
      } finally {
        if (await exists(tree)) await this.run(['worktree', 'remove', tree], this.store.repository, true)
      }
    })
  }
}
