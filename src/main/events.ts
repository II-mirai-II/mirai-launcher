import { BrowserWindow } from 'electron'
import type { EventChannel, IpcEventMap } from '@shared/ipc'
import type { ProgressEvent, TaskKind } from '@shared/types'
import { t } from './i18n'

type Tap = (channel: EventChannel, payload: unknown) => void
const taps: Tap[] = []

/** Observa todos os eventos emitidos (usado em testes/scripts sem janela). */
export function tapEvents(fn: Tap): void {
  taps.push(fn)
}

export function emit<K extends EventChannel>(channel: K, payload: IpcEventMap[K]): void {
  for (const tap of taps) tap(channel, payload)
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

export type ProgressFn = (stage: string, message: string, current?: number, total?: number) => void

/** Cria um emissor de progresso para um tipo de tarefa. */
export function progressFor(kind: TaskKind): ProgressFn {
  return (stage, message, current = 0, total = 0) => {
    emit('task:progress', { kind, stage, message, current, total })
  }
}

export function finishTask(kind: TaskKind, error?: unknown): void {
  const event: ProgressEvent = {
    kind,
    stage: error ? 'error' : 'done',
    message: error ? errorMessage(error) : t('task.done'),
    current: 1,
    total: 1,
    done: true,
    error: error ? errorMessage(error) : undefined
  }
  emit('task:progress', event)
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

let running = 0

/** Quantas tarefas longas (instalação, modpack, Java...) estão rodando agora. */
export function activeTasks(): number {
  return running
}

/** Executa uma tarefa longa emitindo o evento final (sucesso ou erro) e propagando o resultado. */
export async function runTask<T>(kind: TaskKind, work: (progress: ProgressFn) => Promise<T>): Promise<T> {
  running++
  try {
    const result = await work(progressFor(kind))
    finishTask(kind)
    return result
  } catch (err) {
    finishTask(kind, err)
    throw err
  } finally {
    running--
  }
}
