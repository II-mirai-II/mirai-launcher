import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { dataRoot } from './paths'

/**
 * Log das atualizações (launcher e modpack) em %APPDATA%/MiraiLauncher/updater.log. Cada abertura começa um log
 * novo e guarda o da abertura anterior em updater.old.log: assim a abertura que instalou uma versão (e fechou)
 * continua lá depois que a versão nova abre.
 */

const MAX_BYTES = 512 * 1024
let file: string | null = null
let started = false

export function updateLogFile(): string {
  return join(dataRoot(), 'updater.log')
}

function open(): void {
  if (started) return
  started = true
  try {
    mkdirSync(dataRoot(), { recursive: true })
    const current = updateLogFile()
    if (existsSync(current)) renameSync(current, join(dataRoot(), 'updater.old.log'))
    file = current
  } catch {
    file = null
  }
}

function format(arg: unknown): string {
  if (arg instanceof Error) return arg.message
  if (typeof arg === 'string') return arg
  try {
    return JSON.stringify(arg)
  } catch {
    return String(arg)
  }
}

export function ulog(level: 'info' | 'warn' | 'error', ...args: unknown[]): void {
  open()
  const line = `[${new Date().toISOString()}] ${level} ${args.map(format).join(' ')}\n`
  if (file) {
    try {
      if (!existsSync(file) || statSync(file).size < MAX_BYTES) appendFileSync(file, line)
    } catch {
      // o log é só ajuda para diagnóstico
    }
  }
  if (!app.isPackaged) process.stdout.write(`[updater] ${line}`)
}
