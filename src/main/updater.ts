import { app } from 'electron'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import electronUpdater from 'electron-updater'
import type { UpdateState } from '@shared/types'
import { activeTasks, emit, errorMessage } from './events'
import { isGameRunning } from './launch'
import { dataRoot } from './paths'
import { t } from './i18n'

/**
 * Atualização automática do próprio launcher (electron-updater + Releases do GitHub, ver electron-builder.yml).
 *
 * Ao abrir: confere se há versão nova antes de liberar a tela. Havendo, baixa (diferencial, pelo .blockmap),
 * instala em silêncio e reabre o launcher já atualizado. Depois disso confere de novo a cada 4 h; uma versão
 * achada com o launcher em uso não interrompe nada: fica pronta e entra ao fechar (ou no botão "Reiniciar").
 *
 * MIRAI_UPDATE_URL=<url> troca a origem por uma pasta HTTP qualquer com latest.yml (só para testes).
 * MIRAI_UPDATE_DRY=1 faz tudo (checa, baixa, confere o sha512) menos instalar: para testar sem mexer na instalação.
 */
const { autoUpdater } = electronUpdater

/** Quanto a tela de abertura espera a resposta do GitHub antes de seguir sem atualizar. */
const STARTUP_CHECK_TIMEOUT_MS = 10_000
const RECHECK_MS = 4 * 60 * 60 * 1000
const DRY_RUN = process.env['MIRAI_UPDATE_DRY'] === '1'

let state: UpdateState = { phase: 'idle', current: app.getVersion() }
let startupCheck: Promise<void> | null = null
/** true enquanto a checagem é a da abertura: só ela instala sozinha. */
let atStartup = true
let logFile: string | null = null

function log(level: string, ...args: unknown[]): void {
  const line = `[${new Date().toISOString()}] ${level} ${args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`
  if (logFile) {
    try {
      appendFileSync(logFile, line)
    } catch {
      // log é só ajuda para diagnóstico
    }
  }
  if (!app.isPackaged) process.stdout.write(`[updater] ${line}`)
}

function setState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  emit('update:state', state)
}

export function updateState(): UpdateState {
  return state
}

function installNow(): void {
  setState({ phase: 'installing' })
  log('info', `instalando ${state.version} e reabrindo${DRY_RUN ? ' (MIRAI_UPDATE_DRY: não instala)' : ''}`)
  if (DRY_RUN) return
  // Pequena pausa para a tela mostrar "Reabrindo..." antes de a janela sumir.
  setTimeout(() => autoUpdater.quitAndInstall(true, true), 1200)
}

/** Pode instalar agora sem atrapalhar ninguém? (jogo fechado e nenhuma instalação em andamento) */
function canInstallNow(): boolean {
  return !isGameRunning() && activeTasks() === 0
}

export function startUpdater(): void {
  const testUrl = process.env['MIRAI_UPDATE_URL']
  if (!app.isPackaged && !testUrl) {
    setState({ phase: 'disabled' })
    startupCheck = Promise.resolve()
    return
  }

  try {
    mkdirSync(dataRoot(), { recursive: true })
    logFile = join(dataRoot(), 'updater.log')
    writeFileSync(logFile, '')
  } catch {
    logFile = null
  }

  autoUpdater.logger = { info: (...a: unknown[]) => log('info', ...a), warn: (...a: unknown[]) => log('warn', ...a), error: (...a: unknown[]) => log('error', ...a), debug: () => {} }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = !DRY_RUN
  autoUpdater.allowDowngrade = false
  autoUpdater.allowPrerelease = false
  autoUpdater.disableWebInstaller = true
  if (testUrl) {
    autoUpdater.forceDevUpdateConfig = !app.isPackaged
    autoUpdater.setFeedURL({ provider: 'generic', url: testUrl })
  }

  autoUpdater.on('checking-for-update', () => setState({ phase: 'checking', error: undefined }))
  autoUpdater.on('update-not-available', () => setState({ phase: 'none' }))
  autoUpdater.on('update-available', (info) => setState({ phase: 'downloading', version: info.version, percent: 0, transferred: 0, total: 0 }))
  autoUpdater.on('download-progress', (p) => setState({ phase: 'downloading', percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond }))
  autoUpdater.on('update-downloaded', (info) => {
    setState({ version: info.version, percent: 100 })
    if (atStartup && canInstallNow()) installNow()
    else setState({ phase: 'ready' })
  })
  autoUpdater.on('error', (err) => {
    log('error', err)
    // Sem internet, GitHub fora ou release incompleto: o launcher segue normal na versão atual.
    setState({ phase: 'error', error: errorMessage(err) })
  })

  startupCheck = new Promise<void>((resolve) => {
    const done = (): void => resolve()
    // Resposta lenta: a tela é liberada e o que vier depois não interrompe mais ninguém (entra ao fechar).
    const timer = setTimeout(() => {
      atStartup = false
      done()
    }, STARTUP_CHECK_TIMEOUT_MS)
    autoUpdater
      .checkForUpdates()
      .catch((err) => setState({ phase: 'error', error: errorMessage(err) }))
      .finally(() => {
        clearTimeout(timer)
        done()
      })
  })

  setInterval(() => {
    if (state.phase === 'downloading' || state.phase === 'ready' || state.phase === 'installing') return
    atStartup = false
    void autoUpdater.checkForUpdates().catch((err) => log('warn', err))
  }, RECHECK_MS)
}

/**
 * Para a tela de abertura: espera a checagem (no máximo STARTUP_CHECK_TIMEOUT_MS). Se ela achou versão nova,
 * o estado já está em "downloading" e a tela de atualização assume.
 */
export async function waitStartupCheck(): Promise<UpdateState> {
  await startupCheck
  return state
}

/** Botão "Reiniciar e atualizar" (versão baixada com o launcher em uso). */
export function installDownloaded(): void {
  if (state.phase !== 'ready') return
  if (isGameRunning()) throw new Error(t('err.closeGameUpdate'))
  installNow()
}

/** "Continuar sem atualizar" na tela de abertura: a versão baixada entra quando o launcher fechar. */
export function skipStartupInstall(): void {
  atStartup = false
}
