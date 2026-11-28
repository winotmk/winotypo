import type { CustomTheme, MarkdownStyle, UiThemeId } from './themes'
export type ArticleState = 'draft' | 'modified' | 'synced' | 'deleted'
export interface ArticleSummary {
  id: string
  title: string
  date: string
  updatedAt: string
  tags: string[]
  categories: string[]
  state: ArticleState
  repoPath: string | null
  filename: string
  pinned: boolean
  weight: number
  sticky: number
  publishedUrl: string | null
  error?: string
  deletionCommitted?: boolean
}
export interface Article extends ArticleSummary {
  raw: string
  baseRaw: string
  revision: string
}
export interface Term {
  name: string
  count: number
}
export interface Library {
  articles: ArticleSummary[]
  tags: Term[]
  categories: Term[]
  warnings: string[]
}
export interface Settings {
  repository: string
  branch: string
  postsDirectory: string
  authorName: string
  authorEmail: string
  theme: 'dark' | 'light' | 'system'
  uiTheme: UiThemeId
  customThemes: CustomTheme[]
  markdownStyle: MarkdownStyle
  leftVisible: boolean
  rightVisible: boolean
  leftWidth: number
  rightWidth: number
  groupByCategory: boolean
  collapsedCategories: string[]
  fontSize: number
  leftFontSize: number
  rightFontSize: number
  contentWidth: number
  accent: string
  customCss: string
  sort: 'date' | 'updated' | 'title' | 'manual'
  manualOrder: string[]
  oss: {
    region: string
    bucket: string
    domain: string
    prefix: string
    accessKeyId: string
    accessKeySecret: string
  }
}
export interface Bootstrap {
  settings: Settings
  library: Library
  dataDirectory: string
  dataPath: string
  publicKey: string
  repositoryReady: boolean
  platform: string
  initialCommand?: string
}
export type Appearance = Pick<
  Settings,
  | 'uiTheme'
  | 'customThemes'
  | 'markdownStyle'
  | 'fontSize'
  | 'leftFontSize'
  | 'rightFontSize'
  | 'contentWidth'
  | 'customCss'
>
export interface PushFile {
  id: string
  title: string
  path: string
  kind: 'add' | 'modify' | 'delete' | 'rename'
  previousPath?: string
  filename?: string
  before: string
  after: string
}
export interface PushConflict {
  id: string
  title: string
  base: string
  local: string
  remote: string
  remoteRevision: string
}
export interface PushPlan {
  token: string
  files: PushFile[]
  images: { name: string; bytes: number }[]
  commitMessage: string
  repository: string
  branch: string
  conflicts: PushConflict[]
}
export interface PushResult {
  commit: string
  url: string
  message: string
  warning?: string
}
export interface Progress {
  phase: string
  message: string
}
export interface Api {
  readClipboard(): Promise<{ text: string; html: string }>
  writeClipboard(value: { text: string; html?: string }): Promise<void>
  bootstrap(): Promise<Bootstrap>
  library(): Promise<Library>
  readArticle(id: string): Promise<Article>
  saveArticle(id: string, raw: string, revision: string): Promise<Article>
  createArticle(title?: string): Promise<Article>
  removeArticle(id: string): Promise<void>
  renameArticle(id: string, title: string, filename: string): Promise<Article>
  openArticleDirectory(id: string): Promise<void>
  copyPublishedLink(id: string): Promise<string>
  restoreArticle(id: string): Promise<Article>
  revertArticle(id: string, revision: string, filename: string): Promise<Article>
  purgeArticle(id: string, revision: string): Promise<void>
  importArticles(): Promise<number>
  exportArticle(id: string): Promise<void>
  saveSettings(settings: Settings): Promise<Settings>
  syncRepository(): Promise<Library>
  generateKey(): Promise<string>
  testConnection(): Promise<string>
  importImage(id: string, name: string, bytes: Uint8Array): Promise<string>
  imageSource(id: string, url: string): Promise<string>
  preparePush(ids: string[]): Promise<PushPlan>
  confirmPush(token: string): Promise<PushResult>
  resolveConflict(id: string, remoteRevision: string, raw: string): Promise<Article>
  history(id: string): Promise<{ name: string; date: string }[]>
  restoreHistory(id: string, name: string): Promise<Article>
  openExternal(url: string): Promise<void>
  openDataDirectory(): Promise<void>
  closeWindow(quit?: boolean): Promise<void>
  setWindowColors(background: string, foreground: string): Promise<void>
  onProgress(callback: (progress: Progress) => void): () => void
  onCommand(callback: (command: string) => void): () => void
}
