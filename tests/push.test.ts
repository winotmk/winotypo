import { afterEach, describe, it, expect } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { exec } from 'dugite'
import { Store, atomicWrite, hash } from '../src/main/storage'
import { LibraryService } from '../src/main/library'
import { MediaService } from '../src/main/media'
import { GitService, pushCommitMessage } from '../src/main/git'
import type { PushFile } from '../src/shared/types'
import { metadata, patchMetadata } from '../src/shared/markdown'
const roots: string[] = []
async function git(args: string[], cwd: string) {
  const result = await exec(
    [
      '-c',
      'user.name=Winotypo test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    cwd,
  )
  if (result.exitCode) throw new Error(result.stderr)
  return result.stdout.trim()
}
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'winotypo-test-'))
  roots.push(root)
  const seed = path.join(root, 'seed'),
    remote = path.join(root, 'remote.git')
  await fs.mkdir(seed)
  await git(['init', '--bare', remote], root)
  await git(['init', '-b', 'main'], seed)
  await atomicWrite(
    path.join(seed, 'posts', 'one.md'),
    '---\ntitle: First\ntags: [Existing]\n---\nOriginal\n',
  )
  await git(['add', '.'], seed)
  await git(['commit', '-m', 'initial'], seed)
  await git(['remote', 'add', 'origin', remote], seed)
  await git(['push', 'origin', 'main'], seed)
  const store = new Store(path.join(root, 'portable'))
  await store.init()
  await store.save({
    ...store.settings,
    repository: 'fixture/posts',
    authorName: 'Winotypo test',
    authorEmail: 'test@example.invalid',
  })
  const library = new LibraryService(store),
    media = new MediaService(store, library),
    service = new GitService(store, library, media, () => {}, remote)
  const list = await service.sync()
  return { root, seed, remote, store, library, media, service, id: list.articles[0].id }
}
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!path.resolve(root).startsWith(path.join(os.tmpdir(), 'winotypo-test-')))
      throw new Error('Unsafe test cleanup')
    await fs.rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
  }
})
describe('explicit push transaction (local test remotes only)', () => {
  it('previews and pushes a file rename only after confirmation while retaining the public slug', async () => {
    const { service, library, remote, id } = await fixture()
    await library.rename(id, 'Renamed', 'renamed.md')
    const plan = await service.prepare([id])
    expect(plan.files[0]).toMatchObject({
      kind: 'rename',
      previousPath: 'posts/one.md',
      path: 'posts/renamed.md',
    })
    expect(plan.commitMessage).toBe('[D] winotypo推送：重命名《Renamed》')
    expect(await git(['show', 'main:posts/one.md'], remote)).toContain('title: First')
    await service.confirm(plan.token)
    expect(await git(['log', '-1', '--format=%B', 'main'], remote)).toBe(plan.commitMessage)
    expect(await git(['show', 'main:posts/renamed.md'], remote)).toContain('slug: one')
    await expect(git(['show', 'main:posts/one.md'], remote)).rejects.toThrow()
    const current = await library.read(id)
    expect(current.state).toBe('synced')
    expect(current.publishedUrl).toBe('https://md.winotmk.com/posts/one/')
  })
  it('deletes the original remote filename when a pending rename is sent to trash', async () => {
    const { service, library, remote, id } = await fixture()
    await library.rename(id, 'Renamed', 'renamed.md')
    await library.remove(id)
    const plan = await service.prepare([id])
    expect(plan.files[0]).toMatchObject({ kind: 'delete', path: 'posts/one.md' })
    expect(plan.commitMessage).toBe('[D] winotypo推送：删除《Renamed》')
    await service.confirm(plan.token)
    expect(await git(['ls-tree', '--name-only', '-r', 'main'], remote)).toBe('')
  })
  it('preparing has no remote writes and confirming pushes only the frozen selection', async () => {
    const f = await fixture(),
      article = await f.library.read(f.id),
      initial = await git(['rev-parse', 'main'], f.remote)
    const changed = await f.library.save(f.id, article.raw + 'Confirmed edit\n', article.revision)
    const unselected = await f.library.create('Unselected draft')
    const plan = await f.service.prepare([f.id])
    expect(await git(['rev-parse', 'main'], f.remote)).toBe(initial)
    await f.library.save(f.id, changed.raw + 'Later local edit\n', changed.revision)
    const result = await f.service.confirm(plan.token)
    const remote = await git(['show', 'main:posts/one.md'], f.remote)
    expect(remote).toContain('Confirmed edit')
    expect(remote).not.toContain('Later local edit')
    expect(plan.commitMessage).toBe('[D] winotypo推送：更新《First》')
    expect(await git(['log', '-1', '--format=%B', 'main'], f.remote)).toBe(plan.commitMessage)
    expect((await f.library.read(f.id)).state).toBe('modified')
    expect((await f.library.read(unselected.id)).repoPath).toBeNull()
    expect(result.commit).toBe(await git(['rev-parse', 'main'], f.remote))
    await expect(f.service.confirm(plan.token)).rejects.toThrow('过期')
  })
  it('keeps remotely deleted articles in trash, restores them as drafts and purges only after confirmed deletion', async () => {
    const f = await fixture()
    const original = await f.library.read(f.id)
    await f.library.remove(f.id)
    await expect(f.service.purgeArticle(f.id, original.revision)).rejects.toThrow('先确认推送')
    const plan = await f.service.prepare([f.id])
    await f.service.confirm(plan.token)
    const trashed = (await f.library.list()).articles.find((article) => article.id === f.id)!
    expect(trashed).toMatchObject({ state: 'deleted', deletionCommitted: true })
    await expect(f.service.prepare([f.id])).rejects.toThrow('没有需要推送')
    const restored = await f.library.restore(f.id)
    expect(restored).toMatchObject({ state: 'draft', repoPath: null, raw: original.raw })
    await f.library.remove(f.id)
    await f.service.purgeArticle(f.id, restored.revision)
    expect((await f.library.list()).articles).toHaveLength(0)
    expect(await git(['log', '--format=%s', 'main'], f.remote)).toContain('initial')
  })
  it('invalidates prepared pushes and removes a purged draft from stored push snapshots', async () => {
    const f = await fixture()
    const draft = await f.library.create('Secret draft', 'Never push this deleted text')
    const plan = await f.service.prepare([draft.id])
    const head = await git(['rev-parse', 'main'], f.remote)
    await f.library.remove(draft.id)
    await f.service.purgeArticle(draft.id, draft.revision)
    await expect(f.service.confirm(plan.token)).rejects.toThrow('过期')
    expect(
      await fs.readFile(path.join(f.store.root, 'publish', plan.token, 'plan.json'), 'utf8'),
    ).not.toContain('Never push this deleted text')
    expect(await git(['rev-parse', 'main'], f.remote)).toBe(head)
  })
  it('stops on remote conflicts without changing either side', async () => {
    const f = await fixture(),
      article = await f.library.read(f.id)
    await f.library.save(f.id, article.raw + 'Local\n', article.revision)
    await atomicWrite(path.join(f.seed, 'posts', 'one.md'), article.raw + 'Remote\n')
    await git(['add', '.'], f.seed)
    await git(['commit', '-m', 'remote change'], f.seed)
    await git(['push', 'origin', 'main'], f.seed)
    const head = await git(['rev-parse', 'main'], f.remote),
      plan = await f.service.prepare([f.id])
    expect(plan.conflicts).toHaveLength(1)
    expect(plan.conflicts[0].local).toContain('Local')
    expect(plan.conflicts[0].remote).toContain('Remote')
    expect(await git(['rev-parse', 'main'], f.remote)).toBe(head)
    await expect(f.service.confirm(plan.token)).rejects.toThrow('过期')
  })
  it('describes mixed additions and updates in the exact commit message shown for confirmation', async () => {
    const f = await fixture()
    const article = await f.library.read(f.id)
    await f.library.save(f.id, article.raw + '\nUpdate', article.revision)
    const created = await f.library.create('New post')
    const plan = await f.service.prepare([f.id, created.id])
    expect(plan.commitMessage).toBe('[D] winotypo推送：更新《First》；新增《New post》')
    await f.service.confirm(plan.token)
    expect(await git(['log', '-1', '--format=%B', 'main'], f.remote)).toBe(plan.commitMessage)
  })
  it('keeps long batch subjects readable and includes every title and path in the commit body', () => {
    const files = Array.from(
      { length: 12 },
      (_, i) =>
        ({
          id: String(i),
          title: 'Article ' + i + '\nWith a long title',
          path: 'posts/' + i + '.md',
          kind: 'add',
          before: '',
          after: 'body',
          filename: i + '.md',
        }) satisfies PushFile,
    )
    const message = pushCommitMessage(files)
    expect(message.split('\n')[0]).toBe('[D] winotypo推送：新增 12 篇')
    expect(message).toContain('新增《Article 0 With a long title》：posts/0.md')
    expect(message).toContain('新增《Article 11 With a long title》：posts/11.md')
  })
  it('does not push when an image upload fails', async () => {
    const f = await fixture(),
      article = await f.library.read(f.id),
      url = await f.media.import(f.id, 'new.png', new Uint8Array([1, 2, 3]))
    await f.library.save(f.id, article.raw + `\n![new](${url})\n`, article.revision)
    const plan = await f.service.prepare([f.id]),
      head = await git(['rev-parse', 'main'], f.remote)
    f.media.upload = async () => {
      throw new Error('upload deliberately failed')
    }
    await expect(f.service.confirm(plan.token)).rejects.toThrow('upload deliberately failed')
    expect(await git(['rev-parse', 'main'], f.remote)).toBe(head)
    expect((await f.library.read(f.id)).raw).toContain(url)
  })
  it('replaces uploaded image URLs, updates the workspace, and leaves a clean baseline', async () => {
    const f = await fixture(),
      article = await f.library.read(f.id),
      url = await f.media.import(f.id, 'new.png', new Uint8Array([1, 2, 3]))
    await f.library.save(f.id, article.raw + `\n![new](${url})\n`, article.revision)
    f.media.upload = async () => 'https://images.example.invalid/uploaded.png'
    const plan = await f.service.prepare([f.id])
    await f.service.confirm(plan.token)
    expect((await f.library.read(f.id)).raw).toContain('https://images.example.invalid/uploaded.png')
    expect((await f.library.read(f.id)).state).toBe('synced')
  })
  it('includes a local cover image once and rewrites the frontmatter after the confirmed push', async () => {
    const f = await fixture(),
      article = await f.library.read(f.id)
    const url = await f.media.import(f.id, 'cover.png', new Uint8Array([1, 2, 3]))
    await f.library.save(f.id, patchMetadata(article.raw, { image: url }), article.revision)
    const plan = await f.service.prepare([f.id])
    expect(plan.images).toHaveLength(1)
    f.media.upload = async () => 'https://images.example.invalid/cover.png'
    await f.service.confirm(plan.token)
    const saved = await f.library.read(f.id)
    expect(metadata(saved.raw).image).toBe('https://images.example.invalid/cover.png')
    expect(saved.state).toBe('synced')
    expect(await git(['show', 'main:posts/one.md'], f.remote)).toContain(
      'image: https://images.example.invalid/cover.png',
    )
  })
  it('creates a reusable portable SSH key without replacing an existing key', async () => {
    const f = await fixture(),
      first = await f.service.generateKey(),
      privateBefore = hash(await fs.readFile(path.join(f.store.root, 'credentials', 'id_ed25519')))
    expect(first).toContain('ssh-ed25519')
    expect(await f.service.generateKey()).toBe(first)
    expect(hash(await fs.readFile(path.join(f.store.root, 'credentials', 'id_ed25519')))).toBe(privateBefore)
  })
})
