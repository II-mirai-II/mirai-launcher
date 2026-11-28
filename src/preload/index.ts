import { contextBridge, ipcRenderer } from 'electron'
import type { EventChannel, InvokeChannel, IpcResult, MiraiApi } from '../shared/ipc'

const api: MiraiApi = {
  async invoke(channel: InvokeChannel, ...args: unknown[]) {
    const result = (await ipcRenderer.invoke(channel, args[0])) as IpcResult<never>
    if (!result.ok) throw new Error(result.error)
    return result.data
  },
  on(channel: EventChannel, listener: (payload: unknown) => void) {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: unknown): void => listener(payload)
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  }
} as MiraiApi

contextBridge.exposeInMainWorld('mirai', api)
