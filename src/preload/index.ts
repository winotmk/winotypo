import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/types'

const invoke =
  (method: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke('winotypo:' + method, ...args)
const methods = [
  'readClipboard',
  'writeClipboard',
  'bootstrap',
  'library',
  'readArticle',
  'saveArticle',
  'createArticle',
  'removeArticle',
  'renameArticle',
  'openArticleDirectory',
  'copyPublishedLink',
  'restoreArticle',
  'purgeArticle',
  'revertArticle',
  'importArticles',
  'exportArticle',
  'saveSettings',
  'syncRepository',
  'generateKey',
  'testConnection',
  'importImage',
  'imageSource',
  'preparePush',
  'confirmPush',
  'resolveConflict',
  'history',
  'restoreHistory',
  'openExternal',
  'openDataDirectory',
  'closeWindow',
  'setWindowColors',
] as const
const api = Object.fromEntries(methods.map((method) => [method, invoke(method)])) as unknown as Api
api.onProgress = (callback) => {
  const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
  ipcRenderer.on('winotypo:progress', listener)
  return () => ipcRenderer.removeListener('winotypo:progress', listener)
}
api.onCommand = (callback) => {
  const listener = (_event: unknown, value: string) => callback(value)
  ipcRenderer.on('winotypo:command', listener)
  return () => ipcRenderer.removeListener('winotypo:command', listener)
}
contextBridge.exposeInMainWorld('winotypo', api)
