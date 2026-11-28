import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  protocol,
  shell,
} from 'electron'
import { existsSync, promises as fs, mkdirSync } from 'node:fs'
import path from 'node:path'
import { Store, atomicWrite } from './storage'
import { LibraryService } from './library'
import { MediaService } from './media'
import { GitService } from './git'
import type { Api } from '../shared/types'
import { portableDataLocation } from './paths'
import { resolveUiTheme } from '../shared/themes'
import { installMacMenu } from './mac-menu'

protocol.registerSchemesAsPrivileged([
  { scheme: 'winotypo', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
const applicationRoot = app.getAppPath()
app.name = 'Winotypo'
if (app.isPackaged)
  process.env.LOCAL_GIT_DIRECTORY = path.join(
    process.resourcesPath,
    'app.asar.unpacked',
    'node_modules',
    'dugite',
    'git',
  )
const portableRoot = app.isPackaged
  ? (process.env.PORTABLE_EXECUTABLE_DIR ??
    (process.platform === 'darwin'
      ? path.resolve(path.dirname(process.execPath), '../../..')
      : path.dirname(process.execPath)))
  : applicationRoot
const systemData =
  app.isPackaged && process.platform === 'darwin' && !existsSync(path.join(portableRoot, 'data'))
    ? path.join(app.getPath('appData'), 'Winotypo', 'data')
    : undefined
const { dataDirectory, dataPath } = portableDataLocation(
  portableRoot,
  process.env.WINOTYPO_DATA_DIR || systemData,
)
for (const sub of ['runtime/electron', 'runtime/chromium', 'runtime/temp', 'runtime/crashes', 'logs'])
  mkdirSync(path.join(dataDirectory, sub), { recursive: true })
app.setPath('userData', path.join(dataDirectory, 'runtime/electron'))
app.setPath('sessionData', path.join(dataDirectory, 'runtime/chromium'))
app.setPath('temp', path.join(dataDirectory, 'runtime/temp'))
app.setPath('crashDumps', path.join(dataDirectory, 'runtime/crashes'))
app.setAppLogsPath(path.join(dataDirectory, 'logs'))
let window: BrowserWindow | null = null
let closeApproved = false
let pendingMenuCommand: string | undefined
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    window?.show()
    window?.focus()
  })
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      dialog.showErrorBox('Winotypo 无法启动', String(error))
      app.exit(1)
    })
}
const store = new Store(dataDirectory),
  library = new LibraryService(store),
  media = new MediaService(store, library)
const git = new GitService(store, library, media, (progress) =>
  window?.webContents.send('winotypo:progress', progress),
)
function command(name: string) {
  window?.webContents.send('winotypo:command', name)
}
function macCommand(name: string) {
  if (window) command(name)
  else if (['new', 'import', 'settings'].includes(name)) {
    pendingMenuCommand = name
    createWindow()
  }
}
function createWindow() {
  closeApproved = false
  const palette = resolveUiTheme(
    store.settings.uiTheme,
    nativeTheme.shouldUseDarkColors,
    store.settings.customThemes,
  )
  window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 850,
    minHeight: 600,
    title: 'Winotypo',
    autoHideMenuBar: process.platform !== 'darwin',
    show: process.env.WINOTYPO_HEADLESS !== '1',
    backgroundColor: palette.colors.paper,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 14, y: 12 } }
      : {
          titleBarOverlay: {
            color: palette.colors.chrome.slice(0, 7),
            symbolColor: palette.colors.text.slice(0, 7),
            height: 40,
          },
        }),
    icon: nativeImage.createFromPath(path.join(applicationRoot, 'assets', 'icon.png')),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: process.env.WINOTYPO_HEADLESS !== '1',
    },
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.platform !== 'darwin') {
    window.setMenu(null)
    window.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return
      const key = input.key.toLowerCase()
      const actions: Record<string, string> = {
        n: 'new',
        s: 'save',
        ',': 'settings',
        b: input.shift ? 'right' : 'left',
        f: input.shift ? 'search' : 'find',
        ...(!input.shift ? { h: 'replace' } : {}),
        '/': 'source',
        w: 'save-close',
      }
      if (actions[key]) {
        event.preventDefault()
        command(actions[key])
      } else if (['+', '=', '-', '0'].includes(key)) {
        event.preventDefault()
        const current = window!.webContents.getZoomLevel()
        window!.webContents.setZoomLevel(
          key === '0' ? 0 : Math.max(-3, Math.min(4, current + (key === '-' ? -0.5 : 0.5))),
        )
      } else if (!app.isPackaged && key === 'i' && input.shift) {
        event.preventDefault()
        window?.webContents.toggleDevTools()
      }
    })
  }
  window.webContents.on('will-navigate', (event, url) => {
    const current = window?.webContents.getURL()
    if (url !== current) event.preventDefault()
  })
  window.on('close', (event) => {
    if (!closeApproved && !window?.webContents.isCrashed()) {
      event.preventDefault()
      command('save-close')
    }
  })
  window.on('closed', () => {
    window = null
  })
  if (process.env.VITE_DEV_SERVER_URL) void window.loadURL(process.env.VITE_DEV_SERVER_URL)
  else void window.loadFile(path.join(__dirname, '../renderer/index.html'))
}
async function start() {
  await store.init()
  protocol.handle('winotypo', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname !== 'asset') return new Response('Not found', { status: 404 })
      const file = media.resolveAsset(url.pathname.slice(1))
      const content = await fs.readFile(file)
      const type: Record<string, string> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml',
        '.avif': 'image/avif',
        '.bmp': 'image/bmp',
      }
      return new Response(content, {
        headers: {
          'content-type': type[path.extname(file)] ?? 'application/octet-stream',
          'cache-control': 'private, max-age=31536000',
        },
      })
    } catch {
      return new Response('Image unavailable', { status: 404 })
    }
  })
  const handlers: Partial<Record<keyof Api, (...args: any[]) => unknown>> = {
    readClipboard: async () => {
      const items = await clipboard.read()
      const item = items.find((item) => item.types.includes('text/html'))
      return {
        text: await clipboard.readText(),
        html: item ? await (await item.getType('text/html')).text() : '',
      }
    },
    writeClipboard: async (value: { text: string; html?: string }) => {
      if (typeof value?.text !== 'string' || (value.html !== undefined && typeof value.html !== 'string'))
        throw new Error('剪贴板内容无效。')
      await clipboard.write([
        new ClipboardItem({ 'text/plain': value.text, ...(value.html ? { 'text/html': value.html } : {}) }),
      ])
    },
    bootstrap: async () => {
      const result = {
        settings: store.settings,
        library: await library.list(),
        dataDirectory,
        dataPath,
        publicKey: await git.publicKey(),
        repositoryReady: await git.ready(),
        platform: process.platform,
        initialCommand: pendingMenuCommand,
      }
      pendingMenuCommand = undefined
      return result
    },
    library: () => library.list(),
    readArticle: (id: string) => library.read(id),
    saveArticle: (id: string, raw: string, revision: string) => library.save(id, raw, revision),
    createArticle: (title?: string) => library.create(title),
    removeArticle: (id: string) => library.remove(id),
    renameArticle: (id: string, title: string, filename: string) => library.rename(id, title, filename),
    openArticleDirectory: async (id: string) => {
      await library.ensureWorkspace(id)
      shell.showItemInFolder(path.join(library.folder(id), 'document.md'))
    },
    copyPublishedLink: async (id: string) => {
      const article = await library.read(id)
      if (!article.publishedUrl) throw new Error('这篇文章尚未推送，没有已发布链接。')
      await clipboard.writeText(article.publishedUrl)
      return article.publishedUrl
    },
    restoreArticle: (id: string) => library.restore(id),
    purgeArticle: (id: string, revision: string) => git.purgeArticle(id, revision),
    revertArticle: (id: string, revision: string, filename: string) => library.revert(id, revision, filename),
    saveSettings: (settings) => store.save(settings),
    setWindowColors: async (background, foreground) => {
      if (
        !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(background) ||
        !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(foreground)
      )
        throw new Error('窗口颜色无效。')
      if (process.platform !== 'darwin')
        window?.setTitleBarOverlay({ color: background, symbolColor: foreground, height: 40 })
    },
    syncRepository: () => git.sync(),
    generateKey: () => git.generateKey(),
    testConnection: () => git.testConnection(),
    importImage: (id: string, name: string, bytes: Uint8Array) => media.import(id, name, bytes),
    imageSource: (id: string, url: string) => media.source(id, url),
    preparePush: (ids: string[]) => git.prepare(ids),
    confirmPush: (token: string) => git.confirm(token),
    resolveConflict: (id: string, revision: string, raw: string) => git.resolveConflict(id, revision, raw),
    history: (id: string) => library.history(id),
    restoreHistory: (id: string, name: string) => library.restoreHistory(id, name),
    importArticles: async () => {
      const selected = await dialog.showOpenDialog(window!, {
        title: '导入 Markdown',
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        properties: ['openFile', 'multiSelections'],
      })
      if (selected.canceled) return 0
      for (const file of selected.filePaths)
        await library.create(path.basename(file, '.md'), await fs.readFile(file, 'utf8'), path.basename(file))
      return selected.filePaths.length
    },
    exportArticle: async (id: string) => {
      const article = await library.read(id),
        selected = await dialog.showSaveDialog(window!, {
          title: '导出 Markdown',
          defaultPath: article.filename,
          filters: [{ name: 'Markdown', extensions: ['md'] }],
        })
      if (selected.canceled || !selected.filePath) return
      await atomicWrite(selected.filePath, article.raw)
      for (const image of await media.localImages(id, article.raw))
        await atomicWrite(
          path.join(path.dirname(selected.filePath), 'assets', image.name),
          await fs.readFile(image.file),
        )
    },
    openExternal: async (url: string) => {
      if (!/^https?:\/\//.test(url)) throw new Error('链接格式不支持。')
      await shell.openExternal(url)
    },
    openDataDirectory: async () => {
      await shell.openPath(dataDirectory)
    },
    closeWindow: async (quit?: boolean) => {
      closeApproved = true
      if (quit) app.quit()
      else window?.close()
    },
  }
  for (const [name, handler] of Object.entries(handlers))
    ipcMain.handle('winotypo:' + name, (event, ...args) => {
      if (event.sender.id !== window?.webContents.id) throw new Error('操作来源无效。')
      return handler(...args)
    })
  if (process.platform === 'darwin') installMacMenu(macCommand, () => void shell.openPath(dataDirectory))
  else Menu.setApplicationMenu(null)
  createWindow()
  app.on('activate', () => {
    if (!window) createWindow()
    else if (!window.isVisible()) window.show()
  })
}
app.on('before-quit', (event) => {
  if (process.platform !== 'darwin' || !window || closeApproved || window.webContents.isCrashed()) return
  event.preventDefault()
  command('save-quit')
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
