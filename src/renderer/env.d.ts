import type { Api } from '../shared/types'
declare global {
  interface Window {
    winotypo: Api
    find(text: string): boolean
  }
}
