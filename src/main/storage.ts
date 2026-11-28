import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { Settings } from '../shared/types'
import { normalizeAppearance } from '../shared/themes'

export const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
export async function exists(file: string) {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}
export async function atomicWrite(file: string, value: string | Uint8Array) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const temp = file + '.' + randomUUID() + '.tmp'
  await fs.writeFile(temp, value, { mode: 0o600 })
  try {
    await fs.rename(temp, file)
  } catch (error) {
    await fs.rm(temp, { force: true })
    throw error
  }
}
export function inside(root: string, relative: string) {
  const target = path.resolve(root, relative)
  const rest = path.relative(path.resolve(root), target)
  if (!rest || rest.startsWith('..' + path.sep) || rest === '..' || path.isAbsolute(rest))
    throw new Error('无效的文件路径。')
  return target
}
export async function json<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw new Error('本地配置损坏，请检查 ' + path.basename(file))
  }
}
export async function markdownFiles(root: string): Promise<string[]> {
  if (!(await exists(root))) return []
  const result: string[] = []
  for (const item of await fs.readdir(root, { withFileTypes: true })) {
    if (item.isSymbolicLink() || item.name.startsWith('.')) continue
    if (item.isDirectory())
      result.push(...(await markdownFiles(path.join(root, item.name))).map((file) => item.name + '/' + file))
    else if (item.isFile() && /\.md$/i.test(item.name)) result.push(item.name)
  }
  return result
}
export const defaults: Settings = {
  repository: 'winotmk/Blog-Posts',
  branch: 'main',
  postsDirectory: 'posts',
  authorName: 'winotmk',
  authorEmail: '',
  theme: 'dark',
  uiTheme: 'github-dark',
  customThemes: [],
  markdownStyle: 'github',
  leftVisible: true,
  rightVisible: true,
  leftWidth: 238,
  rightWidth: 260,
  groupByCategory: false,
  collapsedCategories: [],
  fontSize: 16,
  leftFontSize: 14,
  rightFontSize: 14,
  contentWidth: 800,
  accent: '#c39b57',
  customCss: '',
  sort: 'date',
  manualOrder: [],
  oss: {
    region: 'oss-cn-shanghai',
    bucket: '',
    domain: '',
    prefix: 'winotypo',
    accessKeyId: '',
    accessKeySecret: '',
  },
}
export class Store {
  settings: Settings = structuredClone(defaults)
  constructor(readonly root: string) {}
  get repository() {
    return path.join(this.root, 'repository')
  }
  get workspace() {
    return path.join(this.root, 'workspace')
  }
  async init() {
    for (const name of [
      'config',
      'credentials',
      'workspace',
      'cache',
      'history',
      'publish',
      'runtime',
      'logs',
    ])
      await fs.mkdir(path.join(this.root, name), { recursive: true })
    const publicSettings = await json<Partial<Settings>>(path.join(this.root, 'config', 'settings.json'), {})
    const credentials = await json<{ accessKeyId: string; accessKeySecret: string }>(
      path.join(this.root, 'credentials', 'oss.json'),
      { accessKeyId: '', accessKeySecret: '' },
    )
    this.settings = {
      ...structuredClone(defaults),
      ...publicSettings,
      ...normalizeAppearance(publicSettings),
      oss: { ...defaults.oss, ...publicSettings.oss, ...credentials },
    }
  }
  async save(settings: Settings) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(settings.repository)) throw new Error('仓库格式应为 owner/repository。')
    if (
      !settings.branch ||
      settings.branch.startsWith('-') ||
      /[\s~^:?*[\\]/.test(settings.branch) ||
      settings.branch.includes('..')
    )
      throw new Error('分支名称无效。')
    inside(this.repository, settings.postsDirectory)
    if (
      this.settings.repository !== settings.repository &&
      (await exists(path.join(this.repository, '.git')))
    )
      throw new Error('当前数据目录已有文章仓库。切换仓库请使用新的便携数据目录。')
    const { accessKeyId, accessKeySecret, ...oss } = settings.oss
    const next = {
      ...settings,
      ...normalizeAppearance(settings),
      fontSize: Math.min(24, Math.max(12, settings.fontSize)),
      leftFontSize: Math.min(22, Math.max(11, Number(settings.leftFontSize) || 14)),
      rightFontSize: Math.min(22, Math.max(11, Number(settings.rightFontSize) || 14)),
      contentWidth: Math.min(1200, Math.max(500, settings.contentWidth)),
      groupByCategory: !!settings.groupByCategory,
      collapsedCategories: Array.isArray(settings.collapsedCategories)
        ? settings.collapsedCategories.filter((key): key is string => typeof key === 'string')
        : [],
    }
    await atomicWrite(
      path.join(this.root, 'config', 'settings.json'),
      JSON.stringify({ ...next, oss }, null, 2),
    )
    await atomicWrite(
      path.join(this.root, 'credentials', 'oss.json'),
      JSON.stringify({ accessKeyId, accessKeySecret }, null, 2),
    )
    this.settings = next
    return this.settings
  }
}
