import type { MiraiApi } from '../shared/ipc'

declare global {
  interface Window {
    mirai: MiraiApi
  }
}

export {}
