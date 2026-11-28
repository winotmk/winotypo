import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  Search,
  Plus,
  PanelLeft,
  PanelRight,
  Send,
  FileText,
  FilePenLine,
  FileClock,
  GitBranch,
  RefreshCw,
  Settings2,
  Check,
  LoaderCircle,
  X,
  ArrowDownWideNarrow,
  Heading1,
  Bold,
  Italic,
  Link,
  List,
  ListOrdered,
  Quote,
  Code2,
  Table2,
  Image,
  Undo2,
  Redo2,
  FolderOpen,
  Tag,
  MoreHorizontal,
  History,
  Trash2,
  AlertCircle,
  ExternalLink,
  Upload,
  Download,
  Sun,
  Moon,
  Pin,
  PinOff,
  Pencil,
  Copy,
  Strikethrough,
  Palette,
  CircleDot,
  CalendarDays,
  SlidersHorizontal,
  LibraryBig,
  ChevronDown,
  Folder,
  Underline,
  Highlighter,
  Eraser,
} from 'lucide-react'
import type {
  Article,
  ArticleSummary,
  Bootstrap,
  Library,
  PushPlan,
  PushConflict,
  Settings,
  Appearance,
} from '../shared/types'
import {
  UI_THEMES,
  MARKDOWN_STYLES,
  resolveUiTheme,
  markdownMode,
  type UiThemeId,
  type MarkdownStyle,
} from '../shared/themes'
import {
  collectTerms,
  metadata,
  patchMetadata,
  protectedSyntax,
  replaceBody,
  splitMarkdown,
  comparePinned,
  pinMetadata,
  publishedLink,
} from '../shared/markdown'
import { RichEditor, SourceEditor, type EditorHandle } from './EditorLoader'
import { ArticleCover, CoverImageField } from './ArticleCover'
import { PropertyField } from './PropertyField'
import { DocumentHistory } from '../shared/document-history'
import { displayUrl, groupArticles } from '../shared/library-view'
import { EDIT_ITEMS } from '../shared/edit-menu'
import { ContextMenu, Modal, PushReview, SettingsModal, TermCloud, TermEditor } from './components'
import icon from '../../assets/icon.png'

const stateName = { draft: '本地草稿', modified: '有修改', synced: '已同步', deleted: '待删除' }
const emptyLibrary: Library = { articles: [], tags: [], categories: [], warnings: [] }
export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null),
    [settings, setSettings] = useState<Settings | null>(null),
    [library, setLibrary] = useState<Library>(emptyLibrary)
  const [article, setArticle] = useState<Article | null>(null),
    [raw, setRaw] = useState(''),
    [mode, setMode] = useState<'visual' | 'source'>('visual'),
    [generation, setGeneration] = useState(0)
  const [tabs, setTabs] = useState<ArticleSummary[]>([]),
    [filter, setFilter] = useState('all'),
    [searchOpen, setSearchOpen] = useState(false),
    [query, setQuery] = useState(''),
    [findOpen, setFindOpen] = useState(false),
    [find, setFind] = useState('')
  const [replaceOpen, setReplaceOpen] = useState(false),
    [replaceText, setReplaceText] = useState(''),
    [findStatus, setFindStatus] = useState(''),
    [bodyContext, setBodyContext] = useState<{ x: number; y: number } | null>(null)
  const [busy, setBusy] = useState(''),
    [saveState, setSaveState] = useState('已保存到本地'),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [settingsOpen, setSettingsOpen] = useState(false),
    [menu, setMenu] = useState<string | null>(null)
  const [navigating, setNavigating] = useState(false)
  const [appearancePreview, setAppearancePreview] = useState<Appearance | null>(null)
  const [settingsTab, setSettingsTab] = useState('repository')
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  const [context, setContext] = useState<{ item: ArticleSummary; x: number; y: number } | null>(null)
  const [renameTarget, setRenameTarget] = useState<ArticleSummary | null>(null)
  const [renameTitle, setRenameTitle] = useState(''),
    [renameFilename, setRenameFilename] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ArticleSummary | null>(null)
  const [revertTarget, setRevertTarget] = useState<Article | null>(null)
  const [reverting, setReverting] = useState(false)
  const [purgeTarget, setPurgeTarget] = useState<Article | null>(null)
  const [purging, setPurging] = useState(false)
  const documentHistory = useRef(new DocumentHistory())
  const navigationTicket = useRef(0)
  const [selection, setSelection] = useState<Set<string>>(new Set()),
    [pushSelect, setPushSelect] = useState(false),
    [plan, setPlan] = useState<PushPlan | null>(null),
    [conflict, setConflict] = useState<PushConflict | null>(null),
    [merged, setMerged] = useState('')
  const [pushResult, setPushResult] = useState<{ commit: string; url: string } | null>(null),
    [deleteOpen, setDeleteOpen] = useState(false),
    [history, setHistory] = useState<{ name: string; date: string }[] | null>(null)
  const articleRef = useRef<Article | null>(null),
    rawRef = useRef(''),
    persistedRef = useRef(''),
    revisionRef = useRef(''),
    savingRef = useRef<Promise<void> | null>(null),
    settingsRef = useRef<Settings | null>(null),
    configurationRef = useRef<Promise<unknown>>(Promise.resolve())
  const editor = useRef<EditorHandle>(null),
    searchInput = useRef<HTMLInputElement>(null),
    imageInput = useRef<HTMLInputElement>(null),
    commands = useRef<(name: string) => void>(() => {}),
    scrollRef = useRef<HTMLDivElement>(null)
  const report = useCallback((value: unknown) => {
    setError(
      String(value instanceof Error ? value.message : value).replace(
        /^Error invoking remote method '[^']+': Error: /,
        '',
      ),
    )
    setBusy('')
  }, [])
  const info = useMemo(() => metadata(raw, article?.filename), [raw, article?.filename]),
    body = useMemo(() => splitMarkdown(raw).body, [raw])
  const source = mode === 'source' || !!info.error
  const appearance = appearancePreview ?? settings
  const selectedTheme = useMemo(
    () => resolveUiTheme(appearance?.uiTheme ?? 'github-dark', systemDark, appearance?.customThemes),
    [appearance?.uiTheme, appearance?.customThemes, systemDark],
  )
  const dark = selectedTheme.dark
  const documentMode = markdownMode(appearance?.markdownStyle ?? 'github', dark)
  const currentState = article
    ? article.state === 'deleted'
      ? 'deleted'
      : !article.repoPath
        ? 'draft'
        : raw === article.baseRaw && article.filename === article.repoPath.split('/').at(-1)
          ? 'synced'
          : 'modified'
    : 'draft'
  const articleUrl = article ? (article.publishedUrl ?? publishedLink(raw, article.filename)) : ''
  const visibleArticles = library.articles.filter((a) => a.state !== 'deleted')
  const pushableArticles = library.articles.filter(
    (a) => a.state !== 'synced' && !(a.state === 'deleted' && (!a.repoPath || a.deletionCommitted)),
  )
  const pool = useMemo(
    () => ({
      tags: collectTerms(
        library.articles.filter((a) => a.state !== 'deleted'),
        'tags',
      ),
      categories: collectTerms(
        library.articles.filter((a) => a.state !== 'deleted'),
        'categories',
      ),
    }),
    [library.articles],
  )
  const list = useMemo(() => {
    const text = query.toLocaleLowerCase()
    let result = library.articles.filter(
      (a) =>
        (filter === 'deleted' ? a.state === 'deleted' : a.state !== 'deleted') &&
        (filter === 'all' || filter === 'deleted' || a.state === filter) &&
        (!text ||
          [a.title, a.filename, ...a.tags, ...a.categories].some((v) =>
            v.toLocaleLowerCase().includes(text),
          )),
    )
    const sort = settings?.sort
    result.sort(
      (a, b) =>
        comparePinned(a, b) ||
        (sort === 'title'
          ? a.title.localeCompare(b.title, 'zh-CN')
          : sort === 'manual'
            ? (settings!.manualOrder.indexOf(a.id) < 0 ? 99999 : settings!.manualOrder.indexOf(a.id)) -
              (settings!.manualOrder.indexOf(b.id) < 0 ? 99999 : settings!.manualOrder.indexOf(b.id))
            : sort === 'updated'
              ? b.updatedAt.localeCompare(a.updatedAt)
              : b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt)),
    )
    return result
  }, [library.articles, filter, query, settings?.sort, settings?.manualOrder])
  const categoryGroups = useMemo(() => groupArticles(list), [list])
  const headings = useMemo(() => {
    let fence = false
    return body.split(/\r?\n/).flatMap((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fence = !fence
        return []
      }
      const m = !fence ? /^(#{1,6})\s+(.+)$/.exec(line) : null
      return m ? [{ depth: m[1].length, text: m[2].replace(/[*_`]/g, '') }] : []
    })
  }, [body])

  const flush = useCallback(async () => {
    editor.current?.flush()
    if (savingRef.current) return savingRef.current
    const job = (async () => {
      while (articleRef.current && rawRef.current !== persistedRef.current) {
        const current = articleRef.current,
          content = rawRef.current
        setSaveState('正在保存…')
        const saved = await window.winotypo.saveArticle(current.id, content, revisionRef.current)
        if (articleRef.current?.id !== current.id) return
        revisionRef.current = saved.revision
        persistedRef.current = content
        articleRef.current = { ...saved, raw: rawRef.current }
        setArticle((prev) => (prev?.id === saved.id ? { ...saved, raw: rawRef.current } : prev))
      }
      setSaveState('已保存到本地')
    })()
    savingRef.current = job
    try {
      await job
    } catch (err) {
      setSaveState('保存失败')
      report(err)
      throw err
    } finally {
      savingRef.current = null
    }
  }, [report])
  const load = useCallback((next: Article) => {
    documentHistory.current.open(next.id, next.raw)
    articleRef.current = next
    rawRef.current = next.raw
    persistedRef.current = next.raw
    revisionRef.current = next.revision
    setArticle(next)
    setRaw(next.raw)
    setSaveState('已保存到本地')
    setGeneration((value) => value + 1)
    setTabs((prev) =>
      prev.some((tab) => tab.id === next.id)
        ? prev.map((tab) => (tab.id === next.id ? next : tab))
        : [...prev, next],
    )
    scrollRef.current?.scrollTo(0, 0)
  }, [])
  async function activate(id: string) {
    const ticket = ++navigationTicket.current
    setNavigating(true)
    try {
      await flush()
      const next = await window.winotypo.readArticle(id)
      if (ticket === navigationTicket.current) load(next)
    } catch (err) {
      report(err)
    } finally {
      if (ticket === navigationTicket.current) setNavigating(false)
    }
  }
  function updateRaw(value: string, origin = 'metadata', record = true) {
    const current = articleRef.current
    if (!current) return
    if (record) documentHistory.current.record(current.id, rawRef.current, value, origin)
    rawRef.current = value
    setRaw(value)
    setSaveState('尚未保存')
    const meta = metadata(value, current.filename),
      state =
        current.state === 'deleted'
          ? 'deleted'
          : !current.repoPath
            ? 'draft'
            : value === current.baseRaw &&
                (!current.repoPath || current.filename === current.repoPath.split('/').at(-1))
              ? 'synced'
              : 'modified'
    const summary: ArticleSummary = {
      ...current,
      title: meta.title,
      tags: meta.tags,
      categories: meta.categories,
      pinned: meta.pinned,
      weight: meta.weight,
      sticky: meta.sticky,
      date: meta.date,
      state,
      error: meta.error || undefined,
      updatedAt: new Date().toISOString(),
    }
    setLibrary((prev) => ({
      ...prev,
      articles: prev.articles.map((a) => (a.id === current.id ? summary : a)),
    }))
    setTabs((prev) => prev.map((tab) => (tab.id === current.id ? summary : tab)))
  }
  function changeMode(next: 'visual' | 'source') {
    editor.current?.flush()
    if (articleRef.current) documentHistory.current.boundary(articleRef.current.id)
    setMode(next)
  }
  function travelHistory(forward: boolean, respectFocusedInput = true) {
    const focused = document.activeElement
    if (
      respectFocusedInput &&
      (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement)
    ) {
      document.execCommand(forward ? 'redo' : 'undo')
      return
    }
    editor.current?.flush()
    const current = articleRef.current
    if (!current) return
    const next = forward
      ? documentHistory.current.redo(current.id, rawRef.current)
      : documentHistory.current.undo(current.id, rawRef.current)
    if (next === null) return
    updateRaw(next, 'history', false)
    // A synchronous flush + undo can end at the previous React value in one batch.
    // Synchronize the editor even when that unchanged prop would skip its effect.
    editor.current?.replace(source ? next : splitMarkdown(next).body)
    requestAnimationFrame(() => editor.current?.focus())
  }
  function patch(value: Record<string, unknown>) {
    try {
      editor.current?.flush()
      updateRaw(patchMetadata(rawRef.current, value))
    } catch (err) {
      report(err)
    }
  }
  async function refreshLibrary() {
    const next = await window.winotypo.library()
    setLibrary(next)
    return next
  }
  async function articleAction(item: ArticleSummary, action: string) {
    setContext(null)
    try {
      await flush()
      const target = await window.winotypo.readArticle(item.id)
      if (action === 'rename') {
        setRenameTitle(target.title)
        setRenameFilename(target.filename)
        setRenameTarget(target)
      } else if (action === 'delete') {
        setDeleteTarget(target)
        setDeleteOpen(true)
      } else if (action === 'revert') {
        if (target.repoPath && target.state === 'modified') setRevertTarget(target)
      } else if (action === 'purge') {
        if (target.state === 'deleted') setPurgeTarget(target)
      } else if (action === 'push-delete') {
        setSelection(new Set([target.id]))
        setPushSelect(true)
      } else if (action === 'pin') {
        const saved = await window.winotypo.saveArticle(
          target.id,
          pinMetadata(target.raw, !target.pinned),
          target.revision,
        )
        if (articleRef.current?.id === target.id) load(saved)
        setTabs((previous) => previous.map((tab) => (tab.id === saved.id ? saved : tab)))
        await refreshLibrary()
      } else if (action === 'directory') await window.winotypo.openArticleDirectory(target.id)
      else if (action === 'copy') {
        await window.winotypo.copyPublishedLink(target.id)
        setNotice('已复制已发布链接')
      } else if (action === 'open' && target.publishedUrl)
        await window.winotypo.openExternal(target.publishedUrl)
      else if (action === 'export') await window.winotypo.exportArticle(target.id)
      else if (action === 'restore') {
        const saved = await window.winotypo.restoreArticle(target.id)
        if (articleRef.current?.id === target.id) load(saved)
        await refreshLibrary()
      }
    } catch (err) {
      report(err)
    }
  }
  async function renameArticle() {
    if (!renameTarget) return
    try {
      await flush()
      const saved = await window.winotypo.renameArticle(renameTarget.id, renameTitle, renameFilename)
      if (articleRef.current?.id === saved.id) load(saved)
      setTabs((previous) => previous.map((tab) => (tab.id === saved.id ? saved : tab)))
      await refreshLibrary()
      setRenameTarget(null)
    } catch (err) {
      report(err)
    }
  }
  async function revertArticle() {
    if (!revertTarget || reverting) return
    setReverting(true)
    try {
      await flush()
      const saved = await window.winotypo.revertArticle(
        revertTarget.id,
        revertTarget.revision,
        revertTarget.filename,
      )
      documentHistory.current.reset(saved.id, saved.raw)
      if (articleRef.current?.id === saved.id) load(saved)
      setTabs((previous) => previous.map((tab) => (tab.id === saved.id ? saved : tab)))
      setSelection((previous) => {
        const next = new Set(previous)
        next.delete(saved.id)
        return next
      })
      await refreshLibrary()
      setRevertTarget(null)
      setNotice('已回退到仓库版本。回退前的正文已保存在“文章 → 本地历史”。')
    } catch (err) {
      report(err)
    } finally {
      setReverting(false)
    }
  }
  async function purgeArticle() {
    if (!purgeTarget || purging) return
    setPurging(true)
    try {
      await flush()
      await window.winotypo.purgeArticle(purgeTarget.id, purgeTarget.revision)
      documentHistory.current.forget(purgeTarget.id)
      const remaining = tabs.filter((tab) => tab.id !== purgeTarget.id)
      setTabs(remaining)
      setSelection((previous) => new Set([...previous].filter((id) => id !== purgeTarget.id)))
      if (articleRef.current?.id === purgeTarget.id) {
        if (remaining.length) load(await window.winotypo.readArticle(remaining.at(-1)!.id))
        else {
          articleRef.current = null
          rawRef.current = persistedRef.current = ''
          setArticle(null)
          setRaw('')
        }
      }
      await refreshLibrary()
      setPurgeTarget(null)
      setNotice('已清理这篇文章的本地副本、图片与本地历史。')
    } catch (err) {
      report(err)
    } finally {
      setPurging(false)
    }
  }
  function insertExtra(kind: string) {
    setMenu(null)
    if (!articleRef.current) return
    if (kind === 'excerpt') {
      editor.current?.insert('\n<!--more-->\n')
      return
    }
    const note = 'note-' + crypto.randomUUID().slice(0, 6)
    const snippet =
      kind === 'footnote'
        ? `正文引用[^${note}]。\n\n[^${note}]: 脚注内容\n`
        : kind === 'definition'
          ? '术语\n: 术语的解释\n'
          : '<details>\n<summary>点击展开</summary>\n\n折叠内容\n\n</details>\n'
    editor.current?.insert('\n\n' + snippet)
  }
  async function newArticle() {
    const ticket = ++navigationTicket.current
    setNavigating(true)
    try {
      await flush()
      const created = await window.winotypo.createArticle()
      await refreshLibrary()
      if (ticket === navigationTicket.current) {
        load(created)
        setFilter('all')
        setQuery('')
      }
    } catch (err) {
      report(err)
    } finally {
      if (ticket === navigationTicket.current) setNavigating(false)
    }
  }
  function updateSettings(patch: Partial<Settings>) {
    if (!settingsRef.current) return
    const next = { ...settingsRef.current, ...patch }
    settingsRef.current = next
    setSettings(next)
    configurationRef.current = configurationRef.current
      .catch(() => {})
      .then(() => window.winotypo.saveSettings(next))
      .catch(report)
  }
  async function saveSettings(value: Settings) {
    await configurationRef.current
    const saved = await window.winotypo.saveSettings(value)
    settingsRef.current = saved
    setSettings(saved)
  }
  async function sync() {
    setMenu(null)
    setBusy('正在拉取文章…')
    try {
      await flush()
      const result = await window.winotypo.syncRepository()
      setLibrary(result)
      setBoot((prev) => (prev ? { ...prev, repositoryReady: true } : prev))
      if (articleRef.current) load(await window.winotypo.readArticle(articleRef.current.id))
      else if (result.articles[0]) load(await window.winotypo.readArticle(result.articles[0].id))
      setNotice(`已读取 ${result.articles.filter((a) => a.state !== 'deleted').length} 篇文章`)
    } catch (err) {
      report(err)
    } finally {
      setBusy('')
    }
  }
  async function openPush() {
    await flush()
    const ids =
      articleRef.current && pushableArticles.some((a) => a.id === articleRef.current!.id)
        ? [articleRef.current.id]
        : pushableArticles.map((a) => a.id)
    setSelection(new Set(ids))
    setPushSelect(true)
  }
  async function prepare() {
    setBusy('正在检查远端与本地修改…')
    try {
      await flush()
      const result = await window.winotypo.preparePush([...selection])
      setPushSelect(false)
      if (result.conflicts.length) {
        setConflict(result.conflicts[0])
        setMerged(result.conflicts[0].local)
      } else setPlan(result)
    } catch (err) {
      report(err)
    } finally {
      setBusy('')
    }
  }
  async function confirmPush() {
    if (!plan) return
    setBusy('正在推送…')
    try {
      const result = await window.winotypo.confirmPush(plan.token)
      setPlan(null)
      setPushResult(result)
      if (result.warning) setNotice(result.warning)
      const refreshed = await refreshLibrary()
      const present = new Set(refreshed.articles.map((a) => a.id))
      setTabs((previous) => previous.filter((tab) => present.has(tab.id)))
      if (articleRef.current && present.has(articleRef.current.id))
        load(await window.winotypo.readArticle(articleRef.current.id))
      else {
        articleRef.current = null
        rawRef.current = persistedRef.current = ''
        setArticle(null)
        setRaw('')
      }
    } catch (err) {
      report(err)
      setPlan(null)
    } finally {
      setBusy('')
    }
  }
  async function resolve() {
    if (!conflict) return
    try {
      await window.winotypo.resolveConflict(conflict.id, conflict.remoteRevision, merged)
      if (articleRef.current?.id === conflict.id) load(await window.winotypo.readArticle(conflict.id))
      setConflict(null)
      await refreshLibrary()
      setPushSelect(true)
    } catch (err) {
      report(err)
    }
  }
  async function importFiles() {
    try {
      await flush()
      const count = await window.winotypo.importArticles()
      if (count) {
        const result = await refreshLibrary()
        setNotice(`已导入 ${count} 篇文章`)
        const newest = result.articles.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
        if (newest) load(await window.winotypo.readArticle(newest.id))
      }
    } catch (err) {
      report(err)
    }
  }
  async function addImage(file: File) {
    if (!articleRef.current) return
    try {
      const url = await window.winotypo.importImage(
        articleRef.current.id,
        file.name,
        new Uint8Array(await file.arrayBuffer()),
      )
      editor.current?.insert(`\n![${file.name.replace(/[\[\]]/g, '')}](${url})\n`)
    } catch (err) {
      report(err)
    }
  }
  async function deleteArticle() {
    const target = deleteTarget ?? articleRef.current
    if (!target) return
    try {
      await flush()
      await window.winotypo.removeArticle(target.id)
      if (articleRef.current?.id === target.id) load(await window.winotypo.readArticle(target.id))
      await refreshLibrary()
      setDeleteOpen(false)
      setDeleteTarget(null)
      setFilter('deleted')
    } catch (err) {
      report(err)
    }
  }
  async function showHistory() {
    if (!articleRef.current) return
    try {
      await flush()
      setHistory(await window.winotypo.history(articleRef.current.id))
    } catch (err) {
      report(err)
    }
  }
  async function closeTab(id: string) {
    await flush()
    const next = tabs.filter((tab) => tab.id !== id)
    setTabs(next)
    if (articleRef.current?.id === id) {
      if (next.length) load(await window.winotypo.readArticle(next.at(-1)!.id))
      else {
        articleRef.current = null
        rawRef.current = ''
        persistedRef.current = ''
        setArticle(null)
        setRaw('')
      }
    }
  }
  function sidebarSearch() {
    if (!settingsRef.current?.leftVisible) updateSettings({ leftVisible: true })
    setSearchOpen(true)
    setTimeout(() => searchInput.current?.focus(), 0)
  }
  function resizePanel(side: 'left' | 'right', event: React.PointerEvent) {
    const start = event.clientX,
      initial = side === 'left' ? settings!.leftWidth : settings!.rightWidth
    let width = initial
    const move = (e: PointerEvent) => {
      width = Math.max(
        side === 'left' ? 180 : 220,
        Math.min(420, initial + (side === 'left' ? 1 : -1) * (e.clientX - start)),
      )
      setSettings((prev) => (prev ? { ...prev, [side + 'Width']: width } : prev))
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      updateSettings({ [side + 'Width']: width })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }
  useEffect(() => {
    window.winotypo
      .bootstrap()
      .then((result) => {
        setBoot(result)
        settingsRef.current = result.settings
        setSettings(result.settings)
        setLibrary(result.library)
        const first = result.library.articles
          .filter((a) => a.state !== 'deleted')
          .sort(
            (a, b) =>
              comparePinned(a, b) || b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt),
          )[0]
        const ticket = navigationTicket.current
        if (first)
          void window.winotypo
            .readArticle(first.id)
            .then((next) => {
              if (ticket === navigationTicket.current) load(next)
            })
            .catch(report)
      })
      .catch(report)
  }, [load, report])
  useEffect(() => {
    if (!article || raw === persistedRef.current) return
    const timer = setTimeout(() => {
      void flush().catch(() => {})
    }, 650)
    return () => clearTimeout(timer)
  }, [raw, article?.id, flush])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const changed = () => setSystemDark(media.matches)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.uiTheme = selectedTheme.id
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    for (const [key, value] of Object.entries(selectedTheme.colors))
      document.documentElement.style.setProperty('--' + key, value)
    void window.winotypo
      .setWindowColors(selectedTheme.colors.chrome.slice(0, 7), selectedTheme.colors.text.slice(0, 7))
      .catch(report)
  }, [selectedTheme, dark, report])
  commands.current = (name) => {
    setMenu(null)
    if (name === 'new') void newArticle()
    else if (name === 'save')
      void flush()
        .then(() => setNotice('已保存到本地'))
        .catch(() => {})
    else if (name === 'save-close' || name === 'save-quit')
      void flush()
        .then(() => configurationRef.current)
        .then(() => window.winotypo.closeWindow(name === 'save-quit'))
        .catch(report)
    else if (name === 'left') updateSettings({ leftVisible: !settingsRef.current?.leftVisible })
    else if (name === 'right') updateSettings({ rightVisible: !settingsRef.current?.rightVisible })
    else if (name === 'source') changeMode(source ? 'visual' : 'source')
    else if (name === 'undo') travelHistory(false)
    else if (name === 'redo') travelHistory(true)
    else if (name === 'search') sidebarSearch()
    else if (name === 'find' || name === 'replace') {
      setFindOpen(true)
      setReplaceOpen(name === 'replace')
      setFindStatus('')
    } else if (name === 'find-next' || name === 'find-previous') {
      if (!find) setFindOpen(true)
      else {
        const result = editor.current?.search(find, name === 'find-previous')
        setFindStatus(result?.count ? `${result.index} / ${result.count}` : '未找到')
      }
    } else if (EDIT_ITEMS.some((item) => item[1] === name)) {
      editor.current?.command(name)
    } else if (name === 'sync') void sync()
    else if (name === 'settings') setSettingsOpen(true)
    else if (name === 'push') void openPush().catch(report)
    else if (name === 'import') void importFiles()
    else if (name === 'export' && articleRef.current)
      void flush()
        .then(() => window.winotypo.exportArticle(articleRef.current!.id))
        .catch(report)
    else if (name === 'history') void showHistory()
    else if (name === 'revert' && articleRef.current) void articleAction(articleRef.current, 'revert')
    else if (name === 'delete') {
      setDeleteTarget(articleRef.current)
      setDeleteOpen(true)
    }
  }
  useEffect(() => {
    if (boot?.initialCommand) commands.current(boot.initialCommand)
  }, [boot?.initialCommand])
  useEffect(() => {
    const progress = window.winotypo.onProgress((value) => setBusy(value.message))
    const command = window.winotypo.onCommand((name) => commands.current(name))
    return () => {
      progress()
      command()
    }
  }, [])
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        !event.isComposing &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y') &&
        target?.closest('.rich-editor,.source-editor,.mode-switch') &&
        !target.closest('input,textarea,select')
      ) {
        event.preventDefault()
        event.stopPropagation()
        commands.current(event.shiftKey || event.key.toLowerCase() === 'y' ? 'redo' : 'undo')
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault()
        commands.current('save')
      }
      if (event.key === 'F3') {
        event.preventDefault()
        commands.current(event.shiftKey ? 'find-previous' : 'find-next')
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'v' &&
        target?.closest('.rich-editor,.source-editor') &&
        !target.closest('input,textarea,select')
      ) {
        event.preventDefault()
        commands.current('paste-plain')
      }
      if (event.key === 'Escape') {
        setMenu(null)
        setFindOpen(false)
      }
    }
    const inputHistory = (event: InputEvent) => {
      const target = event.target as HTMLElement | null
      if (
        ['historyUndo', 'historyRedo'].includes(event.inputType) &&
        target?.closest('.rich-editor,.source-editor') &&
        !target.closest('input,textarea,select')
      ) {
        event.preventDefault()
        event.stopPropagation()
        commands.current(event.inputType === 'historyRedo' ? 'redo' : 'undo')
      }
    }
    window.addEventListener('keydown', handler, true)
    window.addEventListener('beforeinput', inputHistory, true)
    return () => {
      window.removeEventListener('keydown', handler, true)
      window.removeEventListener('beforeinput', inputHistory, true)
    }
  }, [])

  if (!boot || !settings)
    return (
      <div className="boot-screen">
        <img src={icon} alt="Winotypo" />
        <h1>Winotypo</h1>
        {error ? (
          <>
            <p className="error-text">{error}</p>
            <button className="secondary" onClick={() => location.reload()}>
              重新加载
            </button>
          </>
        ) : (
          <LoaderCircle className="spin" />
        )}
      </div>
    )
  const style = {
    '--editor-font': (appearance?.fontSize ?? settings.fontSize) + 'px',
    '--left-font': (appearance?.leftFontSize ?? settings.leftFontSize) + 'px',
    '--right-font': (appearance?.rightFontSize ?? settings.rightFontSize) + 'px',
    '--content-width': (appearance?.contentWidth ?? settings.contentWidth) + 'px',
  } as CSSProperties
  const toolButtons = [
    ['heading', '标题', Heading1],
    ['bold', '粗体', Bold],
    ['italic', '斜体', Italic],
    ['underline', '下划线', Underline],
    ['highlight', '高亮', Highlighter],
    ['color', '文字与背景颜色', Palette],
    ['clear', '清除样式', Eraser],
    ['strike', '删除线', Strikethrough],
    ['link', '链接', Link],
    ['list', '无序列表', List],
    ['ordered', '有序列表', ListOrdered],
    ['quote', '引用', Quote],
    ['codeblock', '代码块', Code2],
    ['table', '表格', Table2],
  ] as const
  const renderArticleRow = (item: ArticleSummary) => (
    <div
      className={'article-row ' + (article?.id === item.id ? 'active' : '')}
      key={item.id}
      onContextMenu={(e) => {
        e.preventDefault()
        setContext({ item, x: e.clientX, y: e.clientY })
      }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault()
          const rect = e.currentTarget.getBoundingClientRect()
          setContext({ item, x: rect.left + 25, y: rect.top + 20 })
        }
      }}
      draggable={settings.sort === 'manual'}
      onDragStart={(e) => e.dataTransfer.setData('application/winotypo-article', item.id)}
      onDragOver={(e) => {
        if (settings.sort === 'manual') e.preventDefault()
      }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData('application/winotypo-article')
        if (!id || id === item.id) return
        e.preventDefault()
        const order = list.map((a) => a.id).filter((value) => value !== id)
        order.splice(order.indexOf(item.id), 0, id)
        updateSettings({ manualOrder: order })
      }}
    >
      <button className="article-select" onClick={() => void activate(item.id)}>
        {item.pinned ? (
          <Pin className="pin-icon" />
        ) : item.state === 'draft' ? (
          <FilePenLine />
        ) : item.state === 'modified' ? (
          <FileClock />
        ) : (
          <FileText />
        )}
        <span>
          <span className="article-title" title={item.title}>
            {item.title}
          </span>
          <span className="article-subtitle">
            {item.date ? item.date.slice(0, 10) : '未设置日期'} ·{' '}
            {item.pinned && <span className="pin-text">置顶 · </span>}
            <em className={item.state}>
              {item.deletionCommitted
                ? '已从仓库删除'
                : item.state === 'deleted' && !item.repoPath
                  ? '本地回收站'
                  : stateName[item.state]}
            </em>
          </span>
        </span>
      </button>
    </div>
  )
  return (
    <div
      className="app"
      style={style}
      data-platform={boot.platform}
      data-document-colors={selectedTheme.documentColors ? 'ui' : 'style'}
    >
      <style>{appearance?.customCss ?? settings.customCss}</style>
      <header className="app-header">
        <div className="app-brand">
          <img src={icon} alt="Winotypo 像素暹罗猫" />
          <span>Winotypo</span>
        </div>
        {boot.platform !== 'darwin' && (
          <nav className="menubar" aria-label="应用菜单">
            {['文件', '编辑', '查找', '视图', '文章', '帮助'].map((label) => (
              <div className="menu-anchor" key={label}>
                <button
                  className={menu === label ? 'active' : ''}
                  onClick={() => setMenu(menu === label ? null : label)}
                >
                  {label}
                </button>
                {menu === label && (
                  <div className="dropdown">
                    {(label === '文件'
                      ? [
                          ['新建文章', 'new'],
                          ['导入 Markdown…', 'import'],
                          ['导出 Markdown…', 'export'],
                          ['保存', 'save'],
                          ['推送…', 'push'],
                          ['设置…', 'settings'],
                        ]
                      : label === '视图'
                        ? [
                            ['切换左侧栏', 'left'],
                            ['切换右侧栏', 'right'],
                            ['切换 Markdown', 'source'],
                          ]
                        : label === '文章'
                          ? [
                              ['刷新文章仓库', 'sync'],
                              ['本地历史', 'history'],
                              ['回退到仓库版本…', 'revert'],
                              ['删除当前文章…', 'delete'],
                            ]
                          : label === '查找'
                            ? [
                                ['搜索文章', 'search'],
                                ['查找正文', 'find'],
                              ]
                            : label === '编辑'
                              ? EDIT_ITEMS
                              : [
                                  ['打开数据目录', 'data'],
                                  ['设置', 'settings'],
                                ]
                    ).map(([label, id, shortcut]) => (
                      <button
                        key={id}
                        aria-label={label}
                        className={
                          menu === '编辑' && ['cut', 'copy-plain', 'select-all', 'find'].includes(id)
                            ? 'menu-section-start'
                            : ''
                        }
                        disabled={id === 'revert' && (!article?.repoPath || currentState !== 'modified')}
                        onClick={() => {
                          setMenu(null)
                          if (id === 'undo' || id === 'redo') travelHistory(id === 'redo', false)
                          else if (id === 'data') void window.winotypo.openDataDirectory()
                          else commands.current(id)
                        }}
                      >
                        <span>{label}</span>
                        {shortcut && <kbd>{shortcut}</kbd>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </nav>
        )}
        <span className="account">{settings.repository}</span>
        <div className="menu-anchor appearance-anchor">
          <button
            className="icon-button"
            aria-label="切换外观"
            title="切换外观"
            onClick={() => setMenu(menu === '外观快捷切换' ? null : '外观快捷切换')}
          >
            <Palette size={16} />
          </button>
          {menu === '外观快捷切换' && (
            <div className="dropdown appearance-dropdown">
              <label>
                UI 配色
                <select
                  aria-label="快速切换 UI 配色"
                  value={settings.uiTheme}
                  onChange={(e) => updateSettings({ uiTheme: e.target.value as UiThemeId })}
                >
                  {UI_THEMES.map((theme) => (
                    <option value={theme.id} key={theme.id}>
                      {theme.name}
                    </option>
                  ))}
                  {settings.customThemes.map((theme) => (
                    <option value={theme.id} key={theme.id}>
                      {theme.name} · 自定义
                    </option>
                  ))}
                  <option value="system">跟随系统 · GitHub 明暗</option>
                </select>
              </label>
              <label>
                Markdown 样式
                <select
                  aria-label="快速切换 Markdown 样式"
                  value={settings.markdownStyle}
                  onChange={(e) => updateSettings({ markdownStyle: e.target.value as MarkdownStyle })}
                >
                  {MARKDOWN_STYLES.map((theme) => (
                    <option value={theme.id} key={theme.id}>
                      {theme.name}
                      {theme.id === 'modest' ? ' · 浅色纸张' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                onClick={() => {
                  setMenu(null)
                  setSettingsTab('appearance')
                  setSettingsOpen(true)
                }}
              >
                更多外观设置…
              </button>
            </div>
          )}
        </div>
      </header>
      <div
        className="workspace"
        style={{
          gridTemplateColumns: `${settings.leftVisible ? settings.leftWidth : 0}px ${settings.leftVisible ? 4 : 0}px minmax(0,1fr) ${settings.rightVisible ? 4 : 0}px ${settings.rightVisible ? settings.rightWidth : 0}px`,
        }}
      >
        <aside className="library" hidden={!settings.leftVisible} aria-label="文章列表">
          <div className="library-heading">
            <h2>我的文章</h2>
            <button
              className="category-toggle"
              role="switch"
              aria-label="按分类显示"
              aria-checked={settings.groupByCategory}
              title={settings.groupByCategory ? '切换为平铺文章列表' : '按分类显示文章'}
              onClick={() => updateSettings({ groupByCategory: !settings.groupByCategory })}
            >
              <span />
            </button>
            <button
              className="icon-button"
              aria-label="搜索文章"
              title="搜索文章"
              onClick={() => {
                setSearchOpen(!searchOpen)
                if (!searchOpen) setTimeout(() => searchInput.current?.focus(), 0)
                else setQuery('')
              }}
            >
              <Search />
            </button>
            <button
              className="icon-button"
              aria-label="新建文章"
              title="新建文章"
              onClick={() => void newArticle()}
            >
              <Plus />
            </button>
          </div>
          {searchOpen && (
            <div className="search-field">
              <Search size={14} />
              <input
                ref={searchInput}
                aria-label="搜索文章内容与标签"
                placeholder="搜索文章、标签…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button className="icon-button" aria-label="清除搜索" onClick={() => setQuery('')}>
                  <X size={12} />
                </button>
              )}
            </div>
          )}
          <div className="library-filters">
            {[
              ['all', '全部'],
              ['draft', '草稿'],
              ['modified', '有修改'],
              ['deleted', '回收站'],
            ].map(([id, label]) => (
              <button className={filter === id ? 'active' : ''} key={id} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
          <label className="sort-control">
            <ArrowDownWideNarrow size={13} />
            <select
              aria-label="文章排序"
              value={settings.sort}
              onChange={(e) => updateSettings({ sort: e.target.value as Settings['sort'] })}
            >
              <option value="date">按文章日期排序</option>
              <option value="updated">按修改时间排序</option>
              <option value="title">按标题排序</option>
              <option value="manual">自定义拖拽排序</option>
            </select>
          </label>
          <div className="article-list">
            {settings.groupByCategory
              ? categoryGroups.map((group) => (
                  <details
                    className="article-category"
                    key={group.key}
                    open={!!query || !settings.collapsedCategories.includes(group.key)}
                    onToggle={(event) => {
                      if (query) return
                      const keys = settingsRef.current?.collapsedCategories ?? []
                      const collapsed = !event.currentTarget.open
                      if (keys.includes(group.key) === collapsed) return
                      updateSettings({
                        collapsedCategories: collapsed
                          ? [...keys, group.key]
                          : keys.filter((key) => key !== group.key),
                      })
                    }}
                  >
                    <summary>
                      <ChevronDown size={13} />
                      <Folder size={14} />
                      <span title={group.name}>{group.name}</span>
                      <small>{group.articles.length}</small>
                    </summary>
                    <div className="category-articles">{group.articles.map(renderArticleRow)}</div>
                  </details>
                ))
              : list.map(renderArticleRow)}
            {!list.length && (
              <p className="empty-list">
                {query ? '没有匹配的文章' : filter === 'deleted' ? '回收站为空' : '还没有文章'}
              </p>
            )}
          </div>
          <footer className="library-footer">
            <GitBranch size={15} />
            <span>Blog-Posts</span>
            <span>{settings.branch}</span>
            <button
              className="icon-button"
              title="拉取远端文章，不会推送"
              aria-label="刷新文章仓库"
              disabled={!!busy}
              onClick={() => void sync()}
            >
              <RefreshCw className={busy ? 'spin' : ''} size={14} />
            </button>
          </footer>
        </aside>
        <div
          className="panel-resizer"
          hidden={!settings.leftVisible}
          onPointerDown={(e) => resizePanel('left', e)}
          role="separator"
          aria-label="调整文章栏宽度"
        />
        <main
          className="editor-column"
          inert={navigating}
          onContextMenu={(event) => {
            if (
              !(event.target as HTMLElement).closest(
                '.rich-editor .ProseMirror,.source-editor .cm-content',
              ) ||
              (event.target as HTMLElement).closest('input,textarea')
            )
              return
            event.preventDefault()
            editor.current?.contextAt(event.clientX, event.clientY)
            setBodyContext({ x: event.clientX, y: event.clientY })
          }}
        >
          <header className="document-bar">
            <button
              className={'icon-button ' + (settings.leftVisible ? 'is-on' : '')}
              aria-label={settings.leftVisible ? '隐藏左侧栏' : '显示左侧栏'}
              title="切换左侧栏"
              onClick={() => updateSettings({ leftVisible: !settings.leftVisible })}
            >
              <PanelLeft />
            </button>
            <div className="document-tabs">
              {tabs.map((tab) => (
                <div className={'document-tab ' + (article?.id === tab.id ? 'active' : '')} key={tab.id}>
                  <button onClick={() => void activate(tab.id)}>
                    <FileText size={13} />
                    <span>{tab.title}.md</span>
                    {tab.state !== 'synced' && !tab.deletionCommitted && <i />}
                  </button>
                  <button
                    className="tab-close"
                    aria-label={'关闭 ' + tab.title}
                    onClick={() => void closeTab(tab.id).catch(report)}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
            <div className="document-actions">
              <button
                className={'icon-button ' + (settings.rightVisible ? 'is-on' : '')}
                aria-label={settings.rightVisible ? '隐藏右侧栏' : '显示右侧栏'}
                title="切换右侧栏"
                onClick={() => updateSettings({ rightVisible: !settings.rightVisible })}
              >
                <PanelRight />
              </button>
              <button
                className="primary push-button"
                onClick={() => void openPush().catch(report)}
                disabled={!!busy || !pushableArticles.length}
              >
                <Send size={14} />
                推送…
              </button>
            </div>
          </header>
          <div className="formatbar">
            <div className="format-tools">
              {toolButtons.map(([id, label, Icon]) => (
                <button
                  key={id}
                  className="icon-button"
                  aria-label={label}
                  title={label}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => editor.current?.command(id)}
                  disabled={source || !article}
                >
                  <Icon size={15} />
                </button>
              ))}
              <button
                className="icon-button"
                aria-label="插入图片"
                title="插入图片"
                disabled={!article}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => imageInput.current?.click()}
              >
                <Image size={15} />
              </button>
              <input
                hidden
                type="file"
                accept="image/*"
                ref={imageInput}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void addImage(file)
                  e.target.value = ''
                }}
              />
              <div className="menu-anchor">
                <button
                  className="icon-button"
                  aria-label="更多插入"
                  title="更多插入"
                  disabled={!article}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setMenu(menu === '插入' ? null : '插入')}
                >
                  <MoreHorizontal size={16} />
                </button>
                {menu === '插入' && (
                  <div className="dropdown insert-menu">
                    <button onMouseDown={(e) => e.preventDefault()} onClick={() => insertExtra('excerpt')}>
                      摘要分隔线 <small>Hexo / Hugo</small>
                    </button>
                    <button onClick={() => insertExtra('footnote')}>脚注</button>
                    <button onClick={() => insertExtra('definition')}>定义列表</button>
                    {!source && (
                      <button
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setMenu(null)
                          editor.current?.command('html-block')
                        }}
                      >
                        插入 HTML 块
                      </button>
                    )}
                    <button onClick={() => insertExtra('details')}>
                      折叠内容 <small>HTML</small>
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="mode-switch">
              <button
                className={!source ? 'active' : ''}
                onClick={() => {
                  if (info.error) setNotice('请先在源码中修复 YAML 头部格式，再使用可视化编辑。')
                  else changeMode('visual')
                }}
              >
                可视化
              </button>
              <button className={source ? 'active' : ''} onClick={() => changeMode('source')}>
                MD
              </button>
            </div>
          </div>
          {findOpen && (
            <div className="find-panel">
              <div className="find-bar">
                <Search size={14} />
                <input
                  autoFocus
                  placeholder="查找正文…"
                  aria-label="查找正文"
                  value={find}
                  onChange={(e) => {
                    setFind(e.target.value)
                    setFindStatus('')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commands.current(e.shiftKey ? 'find-previous' : 'find-next')
                    }
                  }}
                />
                <button
                  className="secondary"
                  disabled={!find}
                  onClick={() => commands.current('find-previous')}
                >
                  上一个
                </button>
                <button className="secondary" disabled={!find} onClick={() => commands.current('find-next')}>
                  下一个
                </button>
                <button
                  className={'secondary ' + (replaceOpen ? 'active' : '')}
                  onClick={() => setReplaceOpen(!replaceOpen)}
                >
                  替换
                </button>
                <span className="find-status" role="status">
                  {findStatus}
                </span>
                <button className="icon-button" aria-label="关闭查找" onClick={() => setFindOpen(false)}>
                  <X />
                </button>
              </div>
              {replaceOpen && (
                <div className="find-bar replace-bar">
                  <input
                    aria-label="替换为"
                    placeholder="替换为…"
                    value={replaceText}
                    onChange={(e) => setReplaceText(e.target.value)}
                  />
                  <button
                    className="secondary"
                    disabled={!find}
                    onClick={() => {
                      const result = editor.current?.search(find, false, replaceText)
                      setFindStatus(result?.count ? `${result.index} / ${result.count}` : '未找到')
                    }}
                  >
                    替换当前
                  </button>
                  <button
                    className="secondary"
                    disabled={!find}
                    onClick={() => {
                      const result = editor.current?.search(find, false, replaceText, true)
                      setFindStatus(`已替换 ${result?.count ?? 0} 处`)
                    }}
                  >
                    全部替换
                  </button>
                </div>
              )}
            </div>
          )}
          <div
            className="editor-scroll markdown-scope"
            data-markdown-style={appearance?.markdownStyle ?? 'github'}
            data-markdown-mode={documentMode}
            data-editor-mode={article && !source ? 'visual' : 'source'}
            ref={scrollRef}
            onClick={() => {
              if (menu) setMenu(null)
            }}
          >
            {article ? (
              <>
                {info.image && <ArticleCover id={article.id} image={info.image} title={info.title} />}
                {article.state === 'deleted' && (
                  <div className="inline-banner">
                    {article.deletionCommitted
                      ? '已从仓库删除。本地副本仍可恢复为草稿或彻底删除。'
                      : article.repoPath
                        ? '已移入回收站，确认推送删除后才会从仓库移除。'
                        : '本地草稿已移入回收站，可恢复或彻底删除。'}
                    <button
                      className="text-button"
                      onClick={() =>
                        void window.winotypo
                          .restoreArticle(article.id)
                          .then(async (value) => {
                            load(value)
                            await refreshLibrary()
                            setFilter('all')
                          })
                          .catch(report)
                      }
                    >
                      恢复文章
                    </button>
                    <button
                      className="text-button"
                      onClick={() =>
                        void articleAction(
                          article,
                          !article.repoPath || article.deletionCommitted ? 'purge' : 'push-delete',
                        )
                      }
                    >
                      {!article.repoPath || article.deletionCommitted ? '彻底删除…' : '推送删除…'}
                    </button>
                  </div>
                )}
                {info.error && (
                  <div className="inline-banner">
                    <Code2 size={14} />
                    YAML 头部有错误，请在源码中修复。
                  </div>
                )}
                {!source && (
                  <div className="article-heading">
                    <div className="article-kicker">
                      <FilePenLine size={13} />
                      {article.deletionCommitted ? '已从仓库删除' : stateName[currentState]}
                    </div>
                    <input
                      className="article-heading-input"
                      aria-label="文章标题"
                      value={info.title}
                      onChange={(e) => patch({ title: e.target.value })}
                    />
                    <div className="byline">
                      <span>{info.date ? info.date.slice(0, 10) : '未设置日期'}</span>
                      <span>·</span>
                      <span>{settings.authorName}</span>
                      {info.categories.map((category) => (
                        <span className="byline-category" key={category}>
                          # {category}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {source ? (
                  <SourceEditor
                    key={article.id + ':source:' + generation}
                    ref={editor}
                    id={article.id}
                    value={raw}
                    onChange={(value) => updateRaw(value, 'source')}
                    onError={report}
                    dark={!!dark}
                  />
                ) : (
                  <RichEditor
                    key={article.id + ':' + generation}
                    ref={editor}
                    id={article.id}
                    value={body}
                    onChange={(value) => updateRaw(replaceBody(rawRef.current, value), 'visual')}
                    onError={report}
                    dark={!!dark}
                  />
                )}
              </>
            ) : (
              <div className="welcome">
                <img src={icon} alt="杯中的暹罗猫" />
                <h1>下一篇，从这里开始。</h1>
                <p>用熟悉的 Markdown，写自己的博客。</p>
                <div className="button-row">
                  <button className="primary" disabled={!!busy} onClick={() => void sync()}>
                    <Download size={15} />
                    拉取 Blog-Posts
                  </button>
                  <button className="secondary" onClick={() => void newArticle()}>
                    <Plus size={15} />
                    新建本地草稿
                  </button>
                </div>
                <button className="text-button" onClick={() => setSettingsOpen(true)}>
                  <Settings2 size={14} />
                  配置 GitHub 与图床
                </button>
              </div>
            )}
          </div>
        </main>
        <div
          className="panel-resizer"
          hidden={!settings.rightVisible}
          onPointerDown={(e) => resizePanel('right', e)}
          role="separator"
          aria-label="调整属性栏宽度"
        />
        <aside className="properties" hidden={!settings.rightVisible} aria-label="文章属性">
          <header>
            <h2>
              <SlidersHorizontal size={15} />
              文章属性
            </h2>
            <button
              className="icon-button"
              title="隐藏右侧栏"
              aria-label="隐藏属性栏"
              onClick={() => updateSettings({ rightVisible: false })}
            >
              <PanelRight size={14} />
            </button>
          </header>
          <div className="property-scroll">
            {article ? (
              <>
                <section className="property-group" aria-label="基本信息">
                  <PropertyField label="状态" icon={<CircleDot size={14} />}>
                    <span className={'property-state ' + currentState}>
                      <i />
                      {article.deletionCommitted ? '已从仓库删除' : stateName[currentState]}
                    </span>
                  </PropertyField>
                  <PropertyField label="文章日期" icon={<CalendarDays size={14} />} htmlFor="article-date">
                    <input
                      id="article-date"
                      className="quiet-input"
                      aria-label="文章日期"
                      title={info.date}
                      value={info.date}
                      disabled={!!info.error}
                      onChange={(e) => patch({ date: e.target.value })}
                      placeholder="YYYY-MM-DD HH:mm:ss"
                    />
                  </PropertyField>
                  <PropertyField label="列表排序" icon={<Pin size={14} />}>
                    <label className="pin-control">
                      <input
                        type="checkbox"
                        aria-label="置顶文章"
                        checked={info.pinned}
                        disabled={!!info.error}
                        onChange={(e) => {
                          editor.current?.flush()
                          updateRaw(pinMetadata(rawRef.current, e.target.checked))
                        }}
                      />
                      置顶文章
                    </label>
                  </PropertyField>
                  <PropertyField label="文章路径" icon={<FileText size={14} />}>
                    <span className="article-path">
                      {article.repoPath && article.filename !== article.repoPath.split('/').at(-1)
                        ? article.repoPath +
                          ' → ' +
                          article.repoPath.split('/').slice(0, -1).concat(article.filename).join('/')
                        : (article.repoPath ?? article.filename)}
                    </span>
                  </PropertyField>
                  <PropertyField
                    className="published-link"
                    label={
                      article.deletionCommitted
                        ? '原发布链接'
                        : article.publishedUrl
                          ? '已发布链接'
                          : '预计发布链接'
                    }
                    icon={<Link size={14} />}
                  >
                    <div className="published-address">
                      <a
                        href={articleUrl}
                        title={articleUrl}
                        onClick={(e) => {
                          e.preventDefault()
                          void window.winotypo.openExternal(articleUrl).catch(report)
                        }}
                      >
                        {displayUrl(articleUrl)
                          .replace('https://', '')
                          .split('/')
                          .map((segment, index) => (
                            <span key={index}>
                              {index > 0 && (
                                <>
                                  <wbr />/
                                </>
                              )}
                              {segment}
                            </span>
                          ))}
                      </a>
                      {article.publishedUrl && (
                        <button
                          className="icon-button"
                          aria-label="复制链接"
                          title="复制已发布链接"
                          onClick={() => void articleAction(article, 'copy')}
                        >
                          <Copy size={13} />
                        </button>
                      )}
                    </div>
                    {!article.publishedUrl && (
                      <span className="muted small">推送前此地址可能尚不可访问。</span>
                    )}
                  </PropertyField>
                </section>
                <section className="property-group" aria-label="文章封面">
                  <CoverImageField
                    key={article.id + '-cover'}
                    id={article.id}
                    value={info.image}
                    disabled={!!info.error || article.state === 'deleted'}
                    onChange={(value) => {
                      if (articleRef.current?.id === article.id) patch({ image: value || undefined })
                    }}
                    onError={report}
                  />
                </section>
                <section className="property-group" aria-label="当前文章分类与标签">
                  <TermEditor
                    key={article.id + '-categories'}
                    label="分类"
                    selected={info.categories}
                    pool={pool.categories}
                    disabled={!!info.error}
                    onChange={(values) => patch({ categories: values })}
                  />
                  <TermEditor
                    key={article.id}
                    label="标签"
                    selected={info.tags}
                    pool={pool.tags}
                    disabled={!!info.error}
                    onChange={(values) => patch({ tags: values })}
                  />
                </section>
                <section className="outline">
                  <h3>
                    <List size={14} />
                    文章大纲
                  </h3>
                  {headings.length ? (
                    headings.map((heading, index) => (
                      <button
                        key={index}
                        style={{ paddingLeft: 28 + Math.max(0, heading.depth - 2) * 9 }}
                        onClick={() => {
                          const node = scrollRef.current?.querySelectorAll(
                            '.ProseMirror h1,.ProseMirror h2,.ProseMirror h3,.ProseMirror h4,.ProseMirror h5,.ProseMirror h6',
                          )[index]
                          node?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                        }}
                      >
                        {heading.text}
                      </button>
                    ))
                  ) : (
                    <span className="muted small outline-empty">正文中的标题会显示在这里</span>
                  )}
                </section>
                <details className="term-library">
                  <summary>
                    <LibraryBig size={14} />
                    <span>分类与标签库</span>
                    <ChevronDown size={14} className="disclosure-icon" />
                  </summary>
                  <TermCloud
                    label="分类库"
                    kind="categories"
                    terms={pool.categories}
                    selected={info.categories}
                    onToggle={(name) =>
                      patch({
                        categories: info.categories.includes(name)
                          ? info.categories.filter((v) => v !== name)
                          : [...info.categories, name],
                      })
                    }
                  />
                  <TermCloud
                    label="标签库"
                    kind="tags"
                    terms={pool.tags}
                    selected={info.tags}
                    onToggle={(name) =>
                      patch({
                        tags: info.tags.includes(name)
                          ? info.tags.filter((v) => v !== name)
                          : [...info.tags, name],
                      })
                    }
                  />
                </details>
              </>
            ) : (
              <p className="muted small">打开一篇文章，编辑属性和标签。</p>
            )}
            <div className="library-count">
              {visibleArticles.length} 篇文章 · {pool.tags.length} 个标签 · {pool.categories.length} 个分类
            </div>
          </div>
        </aside>
      </div>
      <footer className="statusbar">
        <span className={saveState === '保存失败' ? 'error-text' : ''}>
          {saveState === '正在保存…' ? <LoaderCircle className="spin" size={12} /> : <Check size={12} />}{' '}
          {saveState}
        </span>
        {busy && (
          <span className="task-status">
            <LoaderCircle className="spin" size={12} />
            {busy}
          </span>
        )}
        <span className="status-spacer" />
        <span>{Array.from(body.replace(/\s/g, '')).length} 字</span>
        <span>Markdown</span>
        <span>UTF-8</span>
        <button className="icon-button" aria-label="设置" onClick={() => setSettingsOpen(true)}>
          <Settings2 size={12} />
        </button>
      </footer>
      {(error || notice) && (
        <div className={'toast ' + (error ? 'error' : '')} role={error ? 'alert' : 'status'}>
          {error ? <AlertCircle size={16} /> : <Check size={16} />}
          <span>{error || notice}</span>
          <button
            aria-label="关闭提示"
            onClick={() => {
              setError('')
              setNotice('')
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          publicKey={boot.publicKey}
          dataDirectory={boot.dataDirectory}
          dataPath={boot.dataPath}
          initialTab={settingsTab}
          systemDark={systemDark}
          onPreview={setAppearancePreview}
          onPublicKey={(publicKey) => setBoot({ ...boot, publicKey })}
          onSave={saveSettings}
          onClose={() => setSettingsOpen(false)}
          onError={report}
        />
      )}
      {pushSelect && (
        <Modal title="选择本次推送的文章" busy={!!busy} onClose={() => setPushSelect(false)}>
          <p className="muted">仅推送勾选的修改，其余内容继续保留在本地。</p>
          <div className="push-selection">
            {library.articles
              .filter(
                (a) =>
                  a.state !== 'synced' && !(a.state === 'deleted' && (!a.repoPath || a.deletionCommitted)),
              )
              .map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={selection.has(item.id)}
                    onChange={(e) =>
                      setSelection((prev) => {
                        const next = new Set(prev)
                        e.target.checked ? next.add(item.id) : next.delete(item.id)
                        return next
                      })
                    }
                  />
                  <span>
                    {item.title}
                    <small>{stateName[item.state]}</small>
                  </span>
                </label>
              ))}
          </div>
          <footer className="modal-footer">
            <button className="secondary" disabled={!!busy} onClick={() => setPushSelect(false)}>
              取消
            </button>
            <button className="primary" disabled={!!busy || !selection.size} onClick={() => void prepare()}>
              {busy ? <LoaderCircle className="spin" size={14} /> : null}检查修改
            </button>
          </footer>
        </Modal>
      )}
      {plan && (
        <PushReview
          plan={plan}
          busy={!!busy}
          onClose={() => setPlan(null)}
          onConfirm={() => void confirmPush()}
        />
      )}
      {conflict && (
        <Modal title={'处理冲突：' + conflict.title} wide onClose={() => setConflict(null)}>
          <p className="muted">远端文章在本地修改后发生了变化。选择内容或手动合并，再重新检查推送。</p>
          <div className="conflict-buttons">
            <button className="secondary" onClick={() => setMerged(conflict.local)}>
              采用本地
            </button>
            <button className="secondary" onClick={() => setMerged(conflict.remote)}>
              采用远端
            </button>
          </div>
          <div className="conflict-grid">
            <section>
              <h3>远端内容</h3>
              <pre>{conflict.remote || '（远端已删除）'}</pre>
            </section>
            <section>
              <h3>合并结果</h3>
              <textarea
                aria-label="合并后的 Markdown"
                value={merged}
                onChange={(e) => setMerged(e.target.value)}
              />
            </section>
          </div>
          <footer className="modal-footer">
            <button className="secondary" onClick={() => setConflict(null)}>
              返回编辑
            </button>
            <button className="primary" onClick={() => void resolve()}>
              保存合并结果
            </button>
          </footer>
        </Modal>
      )}
      {pushResult && (
        <Modal title="已推送到 Blog-Posts" onClose={() => setPushResult(null)}>
          <div className="push-success">
            <Check />
            <p>本次确认的修改已提交到文章仓库。</p>
            <code>{pushResult.commit.slice(0, 12)}</code>
            {pushResult.url && (
              <button
                className="text-button"
                onClick={() => void window.winotypo.openExternal(pushResult.url)}
              >
                <ExternalLink size={13} />
                查看提交
              </button>
            )}
          </div>
          <footer className="modal-footer">
            <button className="primary" onClick={() => setPushResult(null)}>
              继续写作
            </button>
          </footer>
        </Modal>
      )}
      {bodyContext && (
        <ContextMenu
          label="正文编辑"
          point={bodyContext}
          onClose={() => setBodyContext(null)}
          items={[
            ...[
              ['在前面插入段落', 'paragraph-before', ''],
              ['在后面插入段落', 'paragraph-after', ''],
              ...EDIT_ITEMS.filter((item) =>
                [
                  'undo',
                  'redo',
                  'cut',
                  'copy',
                  'paste',
                  'copy-plain',
                  'copy-html',
                  'paste-plain',
                  'select-all',
                  'duplicate-block',
                  'delete-block',
                ].includes(item[1]),
              ),
            ].map(([label, id, shortcut]) => ({
              label,
              shortcut,
              separator: ['undo', 'cut', 'copy-plain', 'select-all'].includes(id),
              action: () => {
                setBodyContext(null)
                if (id === 'undo' || id === 'redo') travelHistory(id === 'redo', false)
                else commands.current(id)
              },
            })),
          ]}
        />
      )}
      {context && (
        <ContextMenu
          point={context}
          onClose={() => setContext(null)}
          items={[
            {
              label: '重命名…',
              icon: <Pencil size={14} />,
              action: () => void articleAction(context.item, 'rename'),
              disabled: context.item.state === 'deleted',
            },
            {
              label: context.item.pinned ? '取消置顶' : '置顶文章',
              icon: context.item.pinned ? <PinOff size={14} /> : <Pin size={14} />,
              action: () => void articleAction(context.item, 'pin'),
              disabled: context.item.state === 'deleted',
            },
            {
              label: '回退到仓库版本…',
              icon: <Undo2 size={14} />,
              action: () => void articleAction(context.item, 'revert'),
              disabled: !context.item.repoPath || context.item.state !== 'modified',
            },
            {
              label: '打开源文件目录',
              icon: <FolderOpen size={14} />,
              action: () => void articleAction(context.item, 'directory'),
            },
            {
              label: '复制已发布链接',
              icon: <Copy size={14} />,
              action: () => void articleAction(context.item, 'copy'),
              disabled: !context.item.publishedUrl,
            },
            {
              label: '打开已发布文章',
              icon: <ExternalLink size={14} />,
              action: () => void articleAction(context.item, 'open'),
              disabled: !context.item.publishedUrl,
            },
            {
              label: '导出 Markdown…',
              icon: <Download size={14} />,
              action: () => void articleAction(context.item, 'export'),
            },
            {
              label: context.item.state === 'deleted' ? '恢复文章' : '移入回收站…',
              icon: <Trash2 size={14} />,
              action: () =>
                void articleAction(context.item, context.item.state === 'deleted' ? 'restore' : 'delete'),
              danger: context.item.state !== 'deleted',
            },
            ...(context.item.state === 'deleted'
              ? [
                  {
                    label:
                      !context.item.repoPath || context.item.deletionCommitted ? '彻底删除…' : '推送删除…',
                    icon: <Trash2 size={14} />,
                    action: () =>
                      void articleAction(
                        context.item,
                        !context.item.repoPath || context.item.deletionCommitted ? 'purge' : 'push-delete',
                      ),
                    danger: true,
                  },
                ]
              : []),
          ]}
        />
      )}
      {renameTarget && (
        <Modal title="重命名文章" onClose={() => setRenameTarget(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void renameArticle()
            }}
          >
            <div className="rename-fields">
              <label>
                文章标题
                <input
                  autoFocus
                  aria-label="新文章标题"
                  value={renameTitle}
                  onChange={(e) => setRenameTitle(e.target.value)}
                  required
                />
              </label>
              <label>
                Markdown 文件名
                <input
                  aria-label="Markdown 文件名"
                  value={renameFilename}
                  onChange={(e) => setRenameFilename(e.target.value)}
                  required
                />
              </label>
            </div>
            <p className="muted small">
              文件重命名在下次确认推送时生效。已有文章没有自定义地址时，会保留原访问地址。
            </p>
            <footer className="modal-footer">
              <button type="button" className="secondary" onClick={() => setRenameTarget(null)}>
                取消
              </button>
              <button className="primary" type="submit">
                保存名称
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {revertTarget && (
        <Modal title="回退到仓库版本？" busy={reverting} onClose={() => setRevertTarget(null)}>
          <p>{revertTarget.title}</p>
          <p className="muted">
            恢复到上次拉取的仓库版本，撤回这篇文章的正文、属性和文件名修改。回退前的正文会保存在本地历史，图片文件也会保留。
          </p>
          {revertTarget.filename !== revertTarget.repoPath?.split('/').at(-1) && (
            <p className="small">
              文件名：{revertTarget.filename} → {revertTarget.repoPath?.split('/').at(-1)}
            </p>
          )}
          <p className="muted small">此操作只修改本地工作区，不会推送到 GitHub。</p>
          <footer className="modal-footer">
            <button className="secondary" disabled={reverting} onClick={() => setRevertTarget(null)}>
              取消
            </button>
            <button className="danger" disabled={reverting} onClick={() => void revertArticle()}>
              {reverting ? '正在回退…' : '确认回退'}
            </button>
          </footer>
        </Modal>
      )}
      {purgeTarget && (
        <Modal title="彻底删除本地副本？" busy={purging} onClose={() => setPurgeTarget(null)}>
          <p>{purgeTarget.title}</p>
          <p className="muted">将删除这篇文章的本地工作副本、待上传图片和本地历史，之后无法从回收站恢复。</p>
          <p className="muted small">Git 提交历史和图床上已上传的图片会保留。</p>
          <footer className="modal-footer">
            <button className="secondary" disabled={purging} onClick={() => setPurgeTarget(null)}>
              取消
            </button>
            <button className="danger" disabled={purging} onClick={() => void purgeArticle()}>
              {purging ? '正在删除…' : '彻底删除'}
            </button>
          </footer>
        </Modal>
      )}
      {deleteOpen && (deleteTarget ?? article) && (
        <Modal title="删除这篇文章？" onClose={() => setDeleteOpen(false)}>
          <p>{deleteTarget?.title ?? info.title}</p>
          <p className="muted">文章会保留在本地回收站。已有仓库文件只在你之后确认推送删除时才会移除。</p>
          <footer className="modal-footer">
            <button className="secondary" onClick={() => setDeleteOpen(false)}>
              取消
            </button>
            <button className="danger" onClick={() => void deleteArticle()}>
              移入回收站
            </button>
          </footer>
        </Modal>
      )}
      {history && (
        <Modal title="本地历史" onClose={() => setHistory(null)}>
          <p className="muted">恢复只修改本地工作区，不会推送。</p>
          <div className="history-list">
            {history.map((item) => (
              <button
                className="secondary"
                key={item.name}
                onClick={() =>
                  void window.winotypo
                    .restoreHistory(article!.id, item.name)
                    .then(async (value) => {
                      load(value)
                      await refreshLibrary()
                      setHistory(null)
                    })
                    .catch(report)
                }
              >
                <History size={14} />
                {new Date(item.date).toLocaleString()}
              </button>
            ))}
            {!history.length && <p>这篇文章还没有历史快照。</p>}
          </div>
        </Modal>
      )}
    </div>
  )
}
