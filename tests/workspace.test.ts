import { afterEach, describe, it, expect, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Store, atomicWrite } from '../src/main/storage'
import { LibraryService } from '../src/main/library'
import { patchMetadata } from '../src/shared/markdown'
import { GitService } from '../src/main/git'
import { MediaService } from '../src/main/media'
const roots: string[] = []
async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'winotypo-test-'))
  roots.push(root)
  const store = new Store(root)
  await store.init()
  await atomicWrite(
    path.join(root, 'repository', 'posts', 'existing.md'),
    '---\ntitle: Existing\ntags: [A, B]\n---\nOriginal',
  )
  const library = new LibraryService(store)
  await library.list()
  return { root, store, library }
}
afterEach(async () => {
  vi.useRealTimers()
  for (const root of roots.splice(0)) {
    if (!path.resolve(root).startsWith(path.join(os.tmpdir(), 'winotypo-test-')))
      throw new Error('Unsafe test cleanup')
    await fs.rm(root, { recursive: true, force: true })
  }
})
describe('portable workspace and taxonomy', () => {
  it('permanently removes only trashed local drafts and protects active, stale or pending remote deletions', async () => {
    const { root, library, store } = await setup()
    const draft = await library.create('Discard')
    const media = new MediaService(store, library)
    await media.import(draft.id, 'local.png', new Uint8Array([1, 2, 3]))
    const edited = await library.save(draft.id, draft.raw + 'Latest', draft.revision)
    await expect(library.purge(draft.id, edited.revision)).rejects.toThrow('回收站')
    await library.remove(draft.id)
    await expect(library.purge(draft.id, draft.revision)).rejects.toThrow('确认期间')
    await library.purge(draft.id, edited.revision)
    await expect(fs.access(library.folder(draft.id))).rejects.toThrow()
    await expect(fs.access(path.join(root, 'history', draft.id))).rejects.toThrow()
    const existing = await library.read((await library.list()).articles[0].id)
    await library.remove(existing.id)
    await expect(library.purge(existing.id, existing.revision)).rejects.toThrow('先确认推送')
    expect(await fs.readFile(path.join(root, 'repository/posts/existing.md'), 'utf8')).toBe(existing.raw)
  })
  it('names new articles using local YYMMDD_title and retains the creation date after edits', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 20, 0, 15))
    const { library } = await setup()
    const draft = await library.create('新文章')
    expect(draft.filename).toBe('261020_新文章.md')
    vi.setSystemTime(new Date(2026, 9, 21, 8))
    const edited = await library.save(
      draft.id,
      patchMetadata(draft.raw, { title: '新的标题', date: '2026-11-01' }),
      draft.revision,
    )
    expect(edited.filename).toBe('261020_新的标题.md')
    const renamed = await library.rename(draft.id, '自定标题', 'custom.md')
    expect(
      (await library.save(draft.id, patchMetadata(renamed.raw, { title: '再改标题' }), renamed.revision))
        .filename,
    ).toBe('custom.md')
  })
  it('retains the existing separator in older automatically named drafts', async () => {
    const { library } = await setup()
    const draft = await library.create('旧草稿')
    const meta = await library.meta(draft.id)
    await atomicWrite(
      path.join(library.folder(draft.id), 'meta.json'),
      JSON.stringify({ ...meta, filename: '251012-旧草稿.md' }),
    )
    expect((await library.save(draft.id, draft.raw + '\nUpdated', draft.revision)).filename).toBe(
      '251012-旧草稿.md',
    )
  })
  it('retains deletion when autosave and a context-menu delete overlap', async () => {
    const { library } = await setup()
    const draft = await library.create('Overlap')
    await Promise.all([
      library.save(draft.id, draft.raw + 'Latest body', draft.revision),
      library.remove(draft.id),
    ])
    const trashed = await library.read(draft.id)
    expect(trashed.state).toBe('deleted')
    expect(trashed.raw).toContain('Latest body')
    expect((await library.restore(draft.id)).raw).toContain('Latest body')
  })
  it('reopens settings, drafts, images and the same SSH key after the entire data folder is copied', async () => {
    const { root, store, library } = await setup()
    await store.save({ ...store.settings, sort: 'title', leftVisible: false })
    const draft = await library.create('Portable draft')
    const media = new MediaService(store, library)
    const image = await media.import(draft.id, 'sample.png', new Uint8Array([1, 2, 3]))
    const key = await new GitService(store, library, media).generateKey()
    const relocatedRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'winotypo-test-relocated-'))
    roots.push(relocatedRoot)
    await fs.cp(root, relocatedRoot, { recursive: true })
    const moved = new Store(relocatedRoot)
    await moved.init()
    const movedLibrary = new LibraryService(moved)
    await movedLibrary.list()
    const movedMedia = new MediaService(moved, movedLibrary)
    expect(moved.settings.sort).toBe('title')
    expect(moved.settings.leftVisible).toBe(false)
    expect((await movedLibrary.read(draft.id)).title).toBe('Portable draft')
    expect(await movedMedia.source(draft.id, image)).toBe(await media.source(draft.id, image))
    expect(await new GitService(moved, movedLibrary, movedMedia).generateKey()).toBe(key)
  })
  it('renames titles and filenames locally without modifying the cache or losing the public URL', async () => {
    const { root, library } = await setup()
    const article = (await library.list()).articles[0]
    const renamed = await library.rename(article.id, 'New title', 'new-name.md')
    expect(renamed.filename).toBe('new-name.md')
    expect(renamed.state).toBe('modified')
    expect(renamed.publishedUrl).toBe('https://md.winotmk.com/posts/existing/')
    expect(renamed.raw).toContain('slug: existing')
    expect((await library.list()).articles).toHaveLength(1)
    expect(await fs.readFile(path.join(root, 'repository/posts/existing.md'), 'utf8')).toContain(
      'title: Existing',
    )
    await expect(library.rename(article.id, 'unsafe', '../escape.md')).rejects.toThrow('文件名')
    await expect(library.rename(article.id, 'unsafe', 'CON.md')).rejects.toThrow('文件名')
    const draft = await library.create('Draft')
    expect(draft.publishedUrl).toBeNull()
  })
  it('merges draft and repository tags without double counting the edited original', async () => {
    const { root, library } = await setup(),
      initial = await library.list(),
      id = initial.articles[0].id
    const article = await library.read(id)
    await library.save(id, patchMetadata(article.raw, { tags: ['B', 'C'] }), article.revision)
    await library.create('Draft', patchMetadata('Draft body', { title: 'Draft', tags: ['C', 'D'] }))
    const result = await library.list()
    expect(result.articles).toHaveLength(2)
    expect(result.tags).toContainEqual({ name: 'C', count: 2 })
    expect(result.tags.some((tag) => tag.name === 'A')).toBe(false)
    expect(await fs.readFile(path.join(root, 'repository', 'posts', 'existing.md'), 'utf8')).toContain(
      '[A, B]',
    )
    const reloaded = new Store(root)
    await reloaded.init()
    const reopened = new LibraryService(reloaded)
    expect((await reopened.list()).tags).toEqual(result.tags)
  })
  it('detects stale saves and protects image assets during deletion and restoration', async () => {
    const { library } = await setup(),
      article = await library.create('Draft')
    await library.save(article.id, article.raw + 'new', article.revision)
    await expect(library.save(article.id, article.raw + 'stale', article.revision)).rejects.toThrow(
      '其他操作',
    )
    await library.remove(article.id)
    expect((await library.read(article.id)).state).toBe('deleted')
    expect((await library.restore(article.id)).raw).toContain('new')
  })
  it('refreshes clean workspaces with remote changes while preserving local edits', async () => {
    const { root, library } = await setup(),
      id = (await library.list()).articles[0].id
    await library.ensureWorkspace(id)
    const remote = '---\ntitle: Remote\ntags: [Remote]\n---\nChanged'
    await atomicWrite(path.join(root, 'repository', 'posts', 'existing.md'), remote)
    await library.reconcile()
    expect((await library.read(id)).raw).toBe(remote)
    const article = await library.read(id)
    await library.save(id, article.raw + ' local edit', article.revision)
    await atomicWrite(path.join(root, 'repository', 'posts', 'existing.md'), remote + ' remote edit')
    await library.reconcile()
    expect((await library.read(id)).raw).toContain('local edit')
  })
  it('reverts content, metadata and filename to the cached repository and preserves a fresh history snapshot and images', async () => {
    const { root, store, library } = await setup()
    const initial = await library.read((await library.list()).articles[0].id)
    const media = new MediaService(store, library)
    const image = await media.import(initial.id, 'local.png', new Uint8Array([1, 2, 3]))
    const renamed = await library.rename(initial.id, 'Changed title', 'renamed.md')
    const edited = await library.save(
      initial.id,
      patchMetadata(renamed.raw, {
        image,
        tags: ['Changed'],
        top: true,
        weight: 1,
      }) + '\nLatest unsynced body',
      renamed.revision,
    )
    const remote = patchMetadata(initial.raw, { title: 'Latest cached version', tags: ['Remote'] })
    await atomicWrite(path.join(root, 'repository/posts/existing.md'), remote)
    const restored = await library.revert(initial.id, edited.revision, edited.filename)
    expect(restored).toMatchObject({
      raw: remote,
      baseRaw: remote,
      filename: 'existing.md',
      state: 'synced',
      title: 'Latest cached version',
      tags: ['Remote'],
      pinned: false,
    })
    expect(await fs.readFile(path.join(root, 'repository/posts/existing.md'), 'utf8')).toBe(remote)
    expect((await library.list()).tags).toEqual([{ name: 'Remote', count: 1 }])
    const history = await library.history(initial.id)
    const discarded = await Promise.all(
      history.map((item) => fs.readFile(path.join(root, 'history', initial.id, item.name), 'utf8')),
    )
    expect(discarded).toContain(edited.raw)
    const snapshot = history[discarded.indexOf(edited.raw)]
    const recovered = await library.restoreHistory(initial.id, snapshot.name)
    expect(recovered.raw).toBe(edited.raw)
    expect(recovered.state).toBe('modified')
    expect((await media.localImages(initial.id, recovered.raw))[0].name).toBeTruthy()
  })
  it('rejects stale discard confirmations, including filename-only changes, and protects drafts or missing repository originals', async () => {
    const { root, library } = await setup()
    const initial = await library.read((await library.list()).articles[0].id)
    const edited = await library.save(initial.id, initial.raw + '\nFirst edit', initial.revision)
    const [save, revert] = await Promise.allSettled([
      library.save(initial.id, edited.raw + '\nNewer edit', edited.revision),
      library.revert(initial.id, edited.revision, edited.filename),
    ])
    expect(save.status).toBe('fulfilled')
    expect(revert.status).toBe('rejected')
    const renamed = await library.rename(initial.id, 'Changed', 'renamed.md')
    const renamedAgain = await library.rename(initial.id, 'Changed', 'another.md')
    expect(renamedAgain.revision).toBe(renamed.revision)
    await expect(library.revert(initial.id, renamed.revision, renamed.filename)).rejects.toThrow('确认期间')
    const draft = await library.create('Draft')
    await expect(library.revert(draft.id, draft.revision, draft.filename)).rejects.toThrow('只有')
    await fs.unlink(path.join(root, 'repository/posts/existing.md'))
    await expect(library.revert(initial.id, renamedAgain.revision, renamedAgain.filename)).rejects.toThrow(
      '找不到原文件',
    )
    expect((await library.read(initial.id)).raw).toContain('Newer edit')
  })
})
