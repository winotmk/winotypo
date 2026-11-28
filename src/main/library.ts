import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { collectTerms, metadata, patchMetadata, publishedLink } from '../shared/markdown'
import type { Article, ArticleSummary, Library } from '../shared/types'
import { atomicWrite, exists, hash, inside, json, markdownFiles, Store } from './storage'

export interface WorkspaceMeta {
  id: string
  repoPath: string | null
  filename: string
  createdAt: string
  updatedAt: string
  autoFilename?: boolean
  deleted?: boolean
  completedDeletion?: boolean
}
function localDatePrefix(date: Date) {
  return (
    String(date.getFullYear()).slice(-2) +
    String(date.getMonth() + 1).padStart(2, '0') +
    String(date.getDate()).padStart(2, '0')
  )
}
export class LibraryService {
  private index = new Map<string, { path: string; repoPath: string }>()
  private saves = new Map<string, Promise<unknown>>()
  constructor(readonly store: Store) {}
  folder(id: string) {
    if (!/^[\w-]+$/.test(id)) throw new Error('文章标识无效。')
    return inside(this.store.workspace, id)
  }
  async meta(id: string) {
    return json<WorkspaceMeta | null>(path.join(this.folder(id), 'meta.json'), null)
  }
  async reconcile() {
    for (const entry of await fs.readdir(this.store.workspace, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      const meta = await this.meta(entry.name)
      if (!meta?.repoPath || meta.deleted || meta.completedDeletion) continue
      const local = await fs.readFile(path.join(this.folder(meta.id), 'document.md'), 'utf8')
      const base = await fs.readFile(path.join(this.folder(meta.id), 'base.md'), 'utf8')
      const remoteFile = inside(this.store.repository, meta.repoPath)
      if (await exists(remoteFile)) {
        const remote = await fs.readFile(remoteFile, 'utf8')
        if (remote !== base && (local === base || local === remote)) {
          await atomicWrite(path.join(this.folder(meta.id), 'document.md'), remote)
          await atomicWrite(path.join(this.folder(meta.id), 'base.md'), remote)
        }
      } else if (local === base)
        await atomicWrite(
          path.join(this.folder(meta.id), 'meta.json'),
          JSON.stringify({ ...meta, completedDeletion: true }, null, 2),
        )
    }
  }
  async list(): Promise<Library> {
    const warnings: string[] = [],
      articles: ArticleSummary[] = []
    const overlays = new Map<string, WorkspaceMeta>()
    const drafts: WorkspaceMeta[] = []
    for (const entry of await fs.readdir(this.store.workspace, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      try {
        const meta = await this.meta(entry.name)
        if (!meta) continue
        if (meta.repoPath) overlays.set(meta.repoPath, meta)
        else drafts.push(meta)
      } catch {
        warnings.push('工作区 ' + entry.name + ' 无法读取，请检查本地数据。')
      }
    }
    const directory = inside(this.store.repository, this.store.settings.postsDirectory)
    const nextIndex = new Map<string, { path: string; repoPath: string }>()
    const indexedIds: string[] = []
    for (const relative of await markdownFiles(directory)) {
      const repoPath = (this.store.settings.postsDirectory + '/' + relative).replaceAll('\\', '/')
      const overlay = overlays.get(repoPath)
      if (overlay?.completedDeletion && !overlay.deleted) {
        overlays.delete(repoPath)
        continue
      }
      const id = overlay?.id ?? hash(repoPath).slice(0, 24)
      nextIndex.set(id, { path: inside(this.store.repository, repoPath), repoPath })
      indexedIds.push(id)
      overlays.delete(repoPath)
    }
    this.index = nextIndex
    for (const id of indexedIds) {
      try {
        articles.push(this.summary(await this.read(id)))
      } catch (error) {
        warnings.push(String(error))
      }
    }
    for (const meta of [...drafts, ...overlays.values()]) {
      if (meta.completedDeletion && !meta.deleted) continue
      try {
        articles.push(this.summary(await this.read(meta.id)))
      } catch (error) {
        warnings.push(String(error))
      }
    }
    const visible = articles.filter((article) => article.state !== 'deleted')
    return {
      articles,
      tags: collectTerms(visible, 'tags'),
      categories: collectTerms(visible, 'categories'),
      warnings,
    }
  }
  summary(article: Article): ArticleSummary {
    const { raw, baseRaw, revision, ...summary } = article
    return summary
  }
  async read(id: string): Promise<Article> {
    const meta = await this.meta(id),
      record = this.index.get(id)
    if (!meta && !record) throw new Error('文章不存在，请刷新文章列表。')
    const filename = meta?.filename ?? path.basename(record!.repoPath)
    const raw = await fs.readFile(meta ? path.join(this.folder(id), 'document.md') : record!.path, 'utf8')
    const baseRaw = meta ? await fs.readFile(path.join(this.folder(id), 'base.md'), 'utf8') : raw
    const stat = await fs.stat(meta ? path.join(this.folder(id), 'document.md') : record!.path)
    const info = metadata(raw, filename)
    return {
      id,
      raw,
      baseRaw,
      revision: hash(raw),
      title: info.title,
      date: info.date,
      tags: info.tags,
      categories: info.categories,
      pinned: info.pinned,
      weight: info.weight,
      sticky: info.sticky,
      publishedUrl:
        (meta?.repoPath ?? record?.repoPath)
          ? publishedLink(meta?.completedDeletion ? raw : baseRaw, meta?.repoPath ?? record!.repoPath)
          : null,
      error: info.error || undefined,
      filename,
      deletionCommitted: !!meta?.deleted && !!meta.completedDeletion,
      repoPath: meta?.repoPath ?? record?.repoPath ?? null,
      updatedAt: meta?.updatedAt ?? stat.mtime.toISOString(),
      state: meta?.deleted
        ? 'deleted'
        : !meta?.repoPath && !record
          ? 'draft'
          : raw === baseRaw && filename === path.basename(meta?.repoPath ?? record!.repoPath)
            ? 'synced'
            : 'modified',
    }
  }
  async ensureWorkspace(id: string) {
    const existing = await this.meta(id)
    if (existing) return existing
    const article = await this.read(id),
      now = new Date().toISOString()
    const meta: WorkspaceMeta = {
      id,
      repoPath: article.repoPath,
      filename: article.filename,
      createdAt: now,
      updatedAt: now,
    }
    await atomicWrite(path.join(this.folder(id), 'base.md'), article.raw)
    await atomicWrite(path.join(this.folder(id), 'document.md'), article.raw)
    await atomicWrite(path.join(this.folder(id), 'meta.json'), JSON.stringify(meta, null, 2))
    return meta
  }
  private serialize<T>(id: string, job: () => Promise<T>): Promise<T> {
    const previous = this.saves.get(id) ?? Promise.resolve()
    const operation = previous.catch(() => {}).then(job)
    this.saves.set(id, operation)
    return operation
  }
  async save(id: string, raw: string, revision: string): Promise<Article> {
    return this.serialize(id, () => this.saveContent(id, raw, revision))
  }
  private async saveContent(id: string, raw: string, revision: string): Promise<Article> {
    const article = await this.read(id)
    if (article.revision !== revision)
      throw new Error('文章已被其他操作修改。请重新打开后合并，当前输入仍保留在编辑器中。')
    if (raw === article.raw) return article
    const meta = await this.ensureWorkspace(id)
    await this.snapshot(article)
    await atomicWrite(path.join(this.folder(id), 'document.md'), raw)
    const title =
      metadata(raw, meta.filename)
        .title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
        .replace(/[. ]+$/, '')
        .slice(0, 100) || '无标题文章'
    const existingPrefix = meta.filename.match(/^(\d{6})([_-])/)
    const filename =
      meta.autoFilename && !meta.repoPath
        ? (existingPrefix?.[1] ?? localDatePrefix(new Date(meta.createdAt))) +
          (existingPrefix?.[2] ?? '_') +
          title +
          '.md'
        : meta.filename
    await atomicWrite(
      path.join(this.folder(id), 'meta.json'),
      JSON.stringify({ ...meta, filename, updatedAt: new Date().toISOString() }, null, 2),
    )
    return this.read(id)
  }
  private async snapshot(article: Article, force = false) {
    const history = path.join(this.store.root, 'history', article.id)
    await fs.mkdir(history, { recursive: true })
    const snapshots = (await fs.readdir(history)).sort()
    const last = snapshots.at(-1)
    if (force || !last || Date.now() - Number(last.split('-')[0]) > 30_000)
      await atomicWrite(
        path.join(history, Date.now() + '-' + article.revision.slice(0, 8) + '.md'),
        article.raw,
      )
    for (const old of snapshots.slice(0, -80)) await fs.rm(inside(history, old), { force: true })
  }
  async revert(id: string, revision: string, filename: string): Promise<Article> {
    return this.serialize(id, async () => {
      const article = await this.read(id)
      if (article.revision !== revision || article.filename !== filename)
        throw new Error('文章在确认期间已被修改。请重新检查后再回退，当前修改仍保留。')
      if (!article.repoPath || article.state !== 'modified')
        throw new Error('只有已同步到仓库且有本地修改的文章可以回退。')
      const repositoryFile = inside(this.store.repository, article.repoPath)
      if (!(await exists(repositoryFile)))
        throw new Error('本地仓库中已找不到原文件，无法回退。请先检查仓库状态；当前修改仍保留。')
      const repositoryRaw = await fs.readFile(repositoryFile, 'utf8')
      const meta = await this.ensureWorkspace(id)
      // Always retain the exact content being discarded, even just after an autosave.
      await this.snapshot(article, true)
      await atomicWrite(path.join(this.folder(id), 'base.md'), repositoryRaw)
      await atomicWrite(path.join(this.folder(id), 'document.md'), repositoryRaw)
      await atomicWrite(
        path.join(this.folder(id), 'meta.json'),
        JSON.stringify(
          {
            ...meta,
            filename: path.posix.basename(article.repoPath),
            autoFilename: false,
            deleted: false,
            completedDeletion: false,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      )
      return this.read(id)
    })
  }
  async rename(id: string, title: string, filename: string): Promise<Article> {
    return this.serialize(id, async () => {
      title = title.trim()
      filename = filename.trim()
      if (!title) throw new Error('文章标题不能为空。')
      if (
        !/\.md$/i.test(filename) ||
        filename.startsWith('.') ||
        /[<>:"/\\|?*\x00-\x1f]/.test(filename) ||
        filename.length > 180 ||
        /[. ]$/.test(filename) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(filename)
      )
        throw new Error('文件名需要以 .md 结尾，且不能包含路径或系统保留字符。')
      const article = await this.read(id)
      const targetPath = article.repoPath
        ? path.posix.join(path.posix.dirname(article.repoPath), filename)
        : null
      if (
        targetPath &&
        targetPath !== article.repoPath &&
        (await exists(inside(this.store.repository, targetPath)))
      )
        throw new Error('目标文件名已存在，请换一个名称。')
      const patch: Record<string, unknown> = { title }
      const value = metadata(article.raw).value
      if (article.repoPath && filename !== path.basename(article.repoPath) && !value.slug && !value.url)
        patch.slug = path.basename(article.repoPath).replace(/\.md$/i, '')
      await this.saveContent(id, patchMetadata(article.raw, patch), article.revision)
      const meta = await this.ensureWorkspace(id)
      await atomicWrite(
        path.join(this.folder(id), 'meta.json'),
        JSON.stringify(
          {
            ...meta,
            filename,
            autoFilename: false,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      )
      return this.read(id)
    })
  }
  async create(title = '无标题文章', raw?: string, filename?: string) {
    const id = randomUUID(),
      now = new Date(),
      date =
        now.getFullYear() +
        '-' +
        String(now.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(now.getDate()).padStart(2, '0')
    const safeTitle =
      title
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
        .replace(/[. ]+$/, '')
        .slice(0, 100) || '无标题文章'
    const name = filename ?? localDatePrefix(now) + '_' + safeTitle + '.md'
    const content =
      raw ??
      patchMetadata('\n', {
        title,
        date: date + ' ' + now.toTimeString().slice(0, 8),
        tags: [],
        categories: [],
      })
    const meta: WorkspaceMeta = {
      id,
      repoPath: null,
      filename: name,
      autoFilename: filename === undefined,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    }
    await atomicWrite(path.join(this.folder(id), 'base.md'), '')
    await atomicWrite(path.join(this.folder(id), 'document.md'), content)
    await atomicWrite(path.join(this.folder(id), 'meta.json'), JSON.stringify(meta, null, 2))
    return this.read(id)
  }
  async remove(id: string) {
    return this.serialize(id, async () => {
      const meta = await this.ensureWorkspace(id)
      await atomicWrite(
        path.join(this.folder(id), 'meta.json'),
        JSON.stringify({ ...meta, deleted: true }, null, 2),
      )
    })
  }
  async restore(id: string) {
    return this.serialize(id, async () => {
      const meta = await this.meta(id)
      if (!meta) throw new Error('没有可恢复的草稿。')
      if (meta.completedDeletion) {
        if (meta.repoPath && (await exists(inside(this.store.repository, meta.repoPath))))
          throw new Error('仓库缓存中仍有同名文件，请先刷新并检查后再恢复。')
        await atomicWrite(path.join(this.folder(id), 'base.md'), '')
        this.index.delete(id)
      }
      await atomicWrite(
        path.join(this.folder(id), 'meta.json'),
        JSON.stringify(
          {
            ...meta,
            repoPath: meta.completedDeletion ? null : meta.repoPath,
            deleted: false,
            completedDeletion: false,
          },
          null,
          2,
        ),
      )
      return this.read(id)
    })
  }
  async purge(id: string, revision: string, beforeRemove?: () => Promise<void>) {
    return this.serialize(id, async () => {
      const article = await this.read(id),
        meta = await this.meta(id)
      if (article.revision !== revision) throw new Error('文章在确认期间已修改，请重新检查后再彻底删除。')
      if (!meta?.deleted) throw new Error('请先将文章移入回收站。')
      if (meta.repoPath && !meta.completedDeletion)
        throw new Error('仓库文章需要先确认推送删除，之后才能清理本地副本。')
      if (meta.repoPath && (await exists(inside(this.store.repository, meta.repoPath))))
        throw new Error('仓库缓存中仍有同名文件，请先刷新仓库并检查，当前副本已保留。')
      const targets = [
        { root: this.store.workspace, target: this.folder(id) },
        {
          root: path.join(this.store.root, 'history'),
          target: inside(path.join(this.store.root, 'history'), id),
        },
      ]
      // Resolve every deletion target before removing anything; reject links outside portable data.
      for (const { root, target } of targets) {
        if (!(await exists(target))) continue
        if ((await fs.lstat(target)).isSymbolicLink())
          throw new Error('文章数据目录包含符号链接，已停止删除。')
        const actual = await fs.realpath(target),
          boundary = await fs.realpath(root)
        if (inside(boundary, path.relative(boundary, actual)) !== actual)
          throw new Error('文章数据路径无效。')
      }
      await beforeRemove?.()
      for (const { target } of targets.reverse()) await fs.rm(target, { recursive: true, force: true })
      this.index.delete(id)
    })
  }
  async pushed(
    id: string,
    raw: string,
    repoPath: string,
    deleted = false,
    snapshotRaw = raw,
    snapshotFilename?: string,
  ) {
    return this.serialize(id, async () => {
      const meta = await this.ensureWorkspace(id)
      const current = await this.read(id)
      await atomicWrite(path.join(this.folder(id), 'base.md'), raw)
      if (current.raw === snapshotRaw) await atomicWrite(path.join(this.folder(id), 'document.md'), raw)
      await atomicWrite(
        path.join(this.folder(id), 'meta.json'),
        JSON.stringify(
          {
            ...meta,
            repoPath,
            filename:
              snapshotFilename && meta.filename === snapshotFilename
                ? path.basename(repoPath)
                : meta.filename,
            deleted,
            completedDeletion: deleted,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      )
    })
  }
  async rebase(id: string, remote: string, raw: string) {
    return this.serialize(id, async () => {
      const meta = await this.ensureWorkspace(id)
      await atomicWrite(path.join(this.folder(id), 'base.md'), remote)
      await atomicWrite(path.join(this.folder(id), 'document.md'), raw)
      await atomicWrite(
        path.join(this.folder(id), 'meta.json'),
        JSON.stringify({ ...meta, updatedAt: new Date().toISOString() }, null, 2),
      )
      return this.read(id)
    })
  }
  async history(id: string) {
    this.folder(id)
    const directory = path.join(this.store.root, 'history', id)
    if (!(await exists(directory))) return []
    return (await fs.readdir(directory))
      .filter((name) => /^\d+-[\da-f]+\.md$/.test(name))
      .sort()
      .reverse()
      .map((name) => ({ name, date: new Date(Number(name.split('-')[0])).toISOString() }))
  }
  async restoreHistory(id: string, name: string) {
    if (!/^\d+-[\da-f]+\.md$/.test(name)) throw new Error('历史版本名称无效。')
    const article = await this.read(id)
    return this.save(
      id,
      await fs.readFile(inside(path.join(this.store.root, 'history', id), name), 'utf8'),
      article.revision,
    )
  }
}
