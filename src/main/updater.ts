import { app } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import electronUpdater from 'electron-updater'
import type { UpdateState } from '@shared/types'
import {
  APP_GUID,
  compareVersions,
  detectInstallMode,
  elevateAccepted,
  evaluatePending,
  installerArgs,
  mayAutoInstall,
  nextPending,
  parsePending,
  type InstallMode,
  type PendingUpdate
} from '@shared/update-flow'
import { activeTasks, emit, errorMessage } from './events'
import { isGameRunning } from './launch'
import { dataRoot } from './paths'
import { ulog } from './update-log'
import { t } from './i18n'

/**
 * Atualização automática do próprio launcher (electron-updater + Releases do GitHub, ver electron-builder.yml).
 *
 * Checa e baixa com o electron-updater (diferencial pelo .blockmap, confere sha512 e assinatura), mas quem roda o
 * instalador é este arquivo, sempre de forma visível:
 *  - grava update-pending.json (de/para, modo, tentativas) e mostra na tela que vai instalar;
 *  - instalação "para todos": pede a permissão do Windows (elevate.exe) COM O LAUNCHER AINDA ABERTO. Negou: o
 *    launcher continua aberto e explica. Deu: o launcher fecha;
 *  - o instalador mostra só a barra de progresso e, no fim, abre o launcher já atualizado (build/installer.nsh);
 *  - a próxima abertura lê o marcador: deu certo (aviso "atualizado"), ainda instalando (abriram o atalho no meio)
 *    ou não terminou (avisa; depois de 2 tentativas a abertura para de insistir sozinha).
 *
 * Ao abrir: espera a checagem (até 20 s a partir da tela de abertura). Versão nova: baixa e instala ali mesmo.
 * Versão achada depois (checagem lenta, a cada 4 h, ao voltar para a janela): barra no menu com o download e
 * "Atualizar agora"; senão entra na próxima abertura. Fechar o launcher nunca instala nada escondido.
 *
 * MIRAI_UPDATE_URL=<url>: origem de teste (pasta HTTP com latest.yml). MIRAI_UPDATE_DRY=1: faz tudo menos
 * instalar. MIRAI_UPDATE_RECHECK_MS=<ms>: intervalo da checagem periódica (testes).
 */
const { autoUpdater } = electronUpdater

/** Quanto a tela de abertura espera a checagem, contado de quando ela pergunta. */
const STARTUP_WAIT_MS = 20_000
const RECHECK_MS = Number(process.env['MIRAI_UPDATE_RECHECK_MS']) || 4 * 60 * 60 * 1000
/** Depois de uma falha (sem internet, GitHub fora), tenta de novo em 15 min. */
const RETRY_AFTER_ERROR_MS = Math.min(15 * 60 * 1000, RECHECK_MS)
/** Ao voltar para a janela, confere de novo se a última checagem tem mais que isso. */
const STALE_ON_FOCUS_MS = Math.min(2 * 60 * 60 * 1000, RECHECK_MS)
/** Tempo para a tela mostrar o aviso antes de chamar o instalador. */
const NOTICE_MS = 1500
const DRY_RUN = process.env['MIRAI_UPDATE_DRY'] === '1'

const current = app.getVersion()
let state: UpdateState = { phase: 'idle', current }
let enabled = false
let startupCheck: Promise<void> | null = null
/** true enquanto vale a checagem da abertura: só ela instala sozinha. */
let atStartup = true
let checking = false
let lastCheckAt = 0
let checkStartedAt = 0
let downloadStartedAt = 0
let retryTimer: NodeJS.Timeout | null = null
let installing = false
/** Instalador baixado pelo electron-updater (pasta pending do cache). */
let downloadedFile: string | null = null
/** Marcador da última tentativa de instalar (update-pending.json). */
let pending: PendingUpdate | null = null

function setState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  emit('update:state', state)
}

export function updateState(): UpdateState {
  return state
}

const updaterOn = (): boolean => app.isPackaged || Boolean(process.env['MIRAI_UPDATE_URL'])
const pendingPath = (): string => join(dataRoot(), 'update-pending.json')
const installLogPath = (): string => join(dataRoot(), 'update-install.log')
const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function readPending(): PendingUpdate | null {
  try {
    return parsePending(JSON.parse(readFileSync(pendingPath(), 'utf8')))
  } catch {
    return null
  }
}

function savePending(next: PendingUpdate | null): void {
  pending = next
  try {
    if (next) writeFileSync(pendingPath(), JSON.stringify(next, null, 2))
    else rmSync(pendingPath(), { force: true })
  } catch (err) {
    ulog('warn', 'não deu para gravar o marcador da atualização:', err)
  }
}

// ---------- Ainda instalando? (abriram o atalho no meio da instalação) ----------

function processRunning(image: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${image}`, '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 5000 }, (err, stdout) =>
      resolve(!err && stdout.toLowerCase().includes(`"${image.toLowerCase()}"`))
    )
  })
}

/**
 * Chamado antes de abrir a janela. Se o instalador da versão nova ainda está rodando, esta é uma abertura no meio
 * da instalação (alguém clicou no atalho): fecha na hora, sem janela nem aviso. A janela de progresso do
 * instalador já está na tela, e ele reabre o launcher no fim. Ficar aberto aqui seria pior: com o .exe antigo em
 * uso, o desinstalador da versão antiga não consegue trocar a pasta e a atualização falha.
 * Devolve true quando o launcher deve fechar.
 */
export async function finishingUpdate(): Promise<boolean> {
  if (!updaterOn()) return false
  const outcome = evaluatePending(readPending(), current, Date.now())
  if (outcome.kind !== 'installing' || !outcome.installer || !(await processRunning(outcome.installer))) return false
  ulog('info', `abriram o launcher ${current} com o instalador de ${outcome.to} rodando: fechando (o instalador reabre)`)
  return true
}

// ---------- Modo da instalação ----------

function regInstallLocation(hive: 'HKLM' | 'HKCU'): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('reg', ['query', `${hive}\\Software\\${APP_GUID}`, '/v', 'InstallLocation', '/reg:64'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null)
      const m = /InstallLocation\s+REG_\w+\s+(.+)/.exec(stdout)
      resolve(m ? m[1].trim() : null)
    })
  })
}

function canWrite(dir: string): boolean {
  const probe = join(dir, `.mirai-write-test-${process.pid}`)
  try {
    writeFileSync(probe, '')
    unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

async function detectMode(): Promise<InstallMode> {
  const exeDir = dirname(process.execPath)
  const [machine, user] = await Promise.all([regInstallLocation('HKLM'), regInstallLocation('HKCU')])
  const mode = detectInstallMode(exeDir, machine, user, canWrite(exeDir))
  ulog('info', `modo da instalação: ${mode} (pasta ${exeDir}; HKLM ${machine ?? '-'}; HKCU ${user ?? '-'})`)
  return mode
}

// ---------- Chamar o instalador ----------

/** Pede a permissão do Windows e inicia o instalador como administrador. Devolve o código de saída do elevate.exe. */
function runElevated(file: string, args: string[]): Promise<number | null> {
  const elevate = join(process.resourcesPath, 'elevate.exe')
  return new Promise((resolve, reject) => {
    if (!existsSync(elevate)) return reject(new Error(`elevate.exe não encontrado em ${elevate}`))
    const child = spawn(elevate, [file, ...args], { windowsHide: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('exit', (code) => resolve(code))
  })
}

/**
 * Pede a permissão e confirma que o instalador começou: só vale como "permissão dada" com o elevate.exe saindo com
 * 0 E o processo do instalador rodando (o código de saída do elevate.exe numa recusa não é documentado).
 */
async function elevateAndStart(file: string, args: string[]): Promise<boolean> {
  const code = await runElevated(file, args)
  const started = elevateAccepted(code) && (await processRunning(basename(file)))
  ulog('info', `permissão do Windows: elevate.exe saiu com ${code}${started ? ', instalador rodando' : ', instalador não começou'}`)
  return started
}

function spawnDetached(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/** Pode instalar agora sem atrapalhar ninguém? (jogo fechado e nenhuma instalação em andamento) */
function canInstallNow(): boolean {
  return !isGameRunning() && activeTasks() === 0
}

async function installNow(reason: string): Promise<void> {
  if (installing) return
  const file = downloadedFile
  const version = state.version
  if (!file || !version || !existsSync(file)) {
    ulog('error', `instalador da versão ${version ?? '?'} não encontrado (${file ?? 'sem arquivo'})`)
    setState({ phase: 'error', error: t('err.updateMissing') })
    return
  }
  installing = true
  try {
    const mode = await detectMode()
    const marker = nextPending(pending, current, version, mode, basename(file), Date.now())
    setState({ phase: 'installing', perMachine: mode === 'machine', elevating: false, installIssue: undefined })
    ulog('info', `instalando ${version} (${reason}), tentativa ${marker.attempts}: ${file}`)
    if (DRY_RUN) {
      ulog('info', 'MIRAI_UPDATE_DRY: não instala')
      await delay(3000)
      setState({ phase: 'ready' })
      return
    }
    savePending(marker)
    await delay(NOTICE_MS)
    const args = installerArgs(mode, installLogPath())
    if (mode === 'machine') {
      setState({ elevating: true })
      if (!(await elevateAndStart(file, args))) {
        savePending({ ...marker, stopped: 'declined' })
        setState({ phase: 'ready', elevating: false, installIssue: 'declined', manualOnly: !mayAutoInstall(pending, version) })
        return
      }
    } else {
      try {
        await spawnDetached(file, args)
      } catch (err) {
        // Pasta que exige administrador apesar do registro dizer "só eu": tenta com a permissão do Windows.
        const code = (err as NodeJS.ErrnoException).code
        if (code !== 'EACCES' && code !== 'UNKNOWN') throw err
        ulog('warn', `o instalador pediu administrador (${code}): pedindo a permissão do Windows`)
        setState({ perMachine: true, elevating: true })
        if (!(await elevateAndStart(file, args))) {
          savePending({ ...marker, stopped: 'declined' })
          setState({ phase: 'ready', elevating: false, installIssue: 'declined', manualOnly: !mayAutoInstall(pending, version) })
          return
        }
      }
    }
    ulog('info', `instalador de ${version} rodando (${args.join(' ')}): fechando o launcher, o instalador o reabre`)
    setImmediate(() => app.quit())
  } catch (err) {
    ulog('error', 'não deu para chamar o instalador:', err)
    if (pending) savePending({ ...pending, stopped: 'error' })
    setState({ phase: 'ready', elevating: false, installIssue: 'failed', manualOnly: pending ? !mayAutoInstall(pending, version) : false })
  } finally {
    installing = false
  }
}

// ---------- Checagem ----------

function scheduleRetry(): void {
  if (retryTimer) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    void runCheck('nova tentativa depois de erro')
  }, RETRY_AFTER_ERROR_MS)
}

async function runCheck(reason: string): Promise<void> {
  if (checking || installing || state.phase === 'downloading' || state.phase === 'ready' || state.phase === 'installing') return
  checking = true
  checkStartedAt = Date.now()
  ulog('info', `procurando versão nova (${reason})`)
  try {
    const result = await autoUpdater.checkForUpdates()
    const ms = Date.now() - checkStartedAt
    if (result) ulog('info', `checagem respondeu em ${ms} ms: última ${result.updateInfo.version}${result.isUpdateAvailable ? ' (nova)' : ''}`)
    else ulog('warn', `checagem sem resposta do atualizador (${ms} ms)`)
  } catch (err) {
    ulog('warn', `checagem falhou em ${Date.now() - checkStartedAt} ms: ${errorMessage(err).split('\n')[0]}`)
    setState({ phase: 'error', error: errorMessage(err) })
    scheduleRetry()
  } finally {
    checking = false
    lastCheckAt = Date.now()
  }
}

/** A janela voltou ao foco (ou saiu da bandeja): confere de novo se a última checagem é antiga. */
export function recheckIfStale(): void {
  if (enabled && Date.now() - lastCheckAt > STALE_ON_FOCUS_MS) void runCheck('janela em foco')
}

export function startUpdater(): void {
  if (!updaterOn()) {
    setState({ phase: 'disabled' })
    startupCheck = Promise.resolve()
    return
  }
  enabled = true
  ulog('info', `launcher ${current} aberto (${process.execPath})`)

  pending = readPending()
  const outcome = evaluatePending(pending, current, Date.now())
  if (outcome.kind === 'applied') {
    ulog('info', `atualização concluída: ${outcome.from} → ${outcome.to}`)
    setState({ applied: { from: outcome.from, to: outcome.to } })
    savePending(null)
  } else if (outcome.kind !== 'none' && pending) {
    // 'installing' aqui quer dizer que o instalador já não está rodando (finishingUpdate) e a versão não mudou.
    const declined = outcome.kind === 'failed' && outcome.declined
    ulog('warn', `a atualização para ${pending.to} não entrou (tentativa ${pending.attempts}${declined ? ', Windows negou a permissão' : ''})`)
    setState({ installIssue: declined ? 'declined' : 'failed', manualOnly: !mayAutoInstall(pending, pending.to) })
  }

  autoUpdater.logger = {
    info: (...a: unknown[]) => ulog('info', ...a),
    warn: (...a: unknown[]) => ulog('warn', ...a),
    error: (...a: unknown[]) => ulog('error', ...a),
    debug: () => {}
  }
  autoUpdater.autoDownload = true
  // Fechar o launcher não instala nada: a versão baixada entra pelo botão ou na próxima abertura, visível.
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowDowngrade = false
  autoUpdater.allowPrerelease = false
  autoUpdater.disableWebInstaller = true
  const testUrl = process.env['MIRAI_UPDATE_URL']
  if (testUrl) {
    autoUpdater.forceDevUpdateConfig = !app.isPackaged
    autoUpdater.setFeedURL({ provider: 'generic', url: testUrl })
  }

  autoUpdater.on('checking-for-update', () => setState({ phase: 'checking', error: undefined }))
  autoUpdater.on('update-not-available', () => {
    setState({ phase: 'none' })
    if (pending && compareVersions(current, pending.to) < 0) {
      // A versão que não entrou saiu do ar (release removido): esquece a tentativa.
      savePending(null)
      setState({ installIssue: undefined, manualOnly: undefined })
    }
  })
  autoUpdater.on('update-available', (info) => {
    downloadStartedAt = Date.now()
    setState({ phase: 'downloading', version: info.version, percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 })
  })
  autoUpdater.on('download-progress', (p) =>
    setState({ phase: 'downloading', percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond })
  )
  autoUpdater.on('update-downloaded', (info) => {
    downloadedFile = info.downloadedFile
    const manualOnly = !mayAutoInstall(pending, info.version)
    ulog('info', `versão ${info.version} pronta em ${Date.now() - downloadStartedAt} ms: ${info.downloadedFile}`)
    setState({ version: info.version, percent: 100, manualOnly })
    if (atStartup && !manualOnly && canInstallNow()) void installNow('abertura')
    else {
      if (atStartup) ulog('info', manualOnly ? 'tentativas demais: fica para o botão' : 'jogo aberto ou tarefa em andamento: fica para o botão')
      setState({ phase: 'ready' })
    }
  })
  autoUpdater.on('error', (err) => {
    // O próprio electron-updater já registrou o erro completo no log (autoUpdater.logger).
    if (state.phase === 'installing') return
    // Sem internet, GitHub fora ou release incompleto: o launcher segue normal na versão atual.
    setState({ phase: 'error', error: errorMessage(err) })
    scheduleRetry()
  })

  startupCheck = runCheck('abertura')
  setInterval(() => void runCheck('periódica'), RECHECK_MS)
}

/**
 * Para a tela de abertura: espera a checagem por até STARTUP_WAIT_MS a partir desta chamada. Achou versão nova: o
 * estado já está em "downloading" e a tela de atualização assume. Passou do prazo: a tela é liberada e o que vier
 * depois aparece na barra do menu (não instala sozinho).
 */
export async function waitStartupCheck(): Promise<UpdateState> {
  if (startupCheck) {
    let timer: NodeJS.Timeout | undefined
    const timedOut = await Promise.race([
      startupCheck.then(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), STARTUP_WAIT_MS)
      })
    ])
    clearTimeout(timer)
    if (timedOut) {
      atStartup = false
      ulog('warn', `checagem da abertura passou de ${STARTUP_WAIT_MS / 1000} s: o menu abre e uma versão nova vai para a barra`)
    }
  }
  return state
}

/** "Atualizar agora" / "Tentar de novo" (versão já baixada). */
export function installDownloaded(): void {
  if (state.phase !== 'ready') return
  if (isGameRunning()) throw new Error(t('err.closeGameUpdate'))
  if (activeTasks() > 0) throw new Error(t('err.busyUpdate'))
  void installNow('botão')
}

/** "Continuar sem esperar" / "Agora não": nada mais instala sozinho nesta abertura. */
export function skipStartupInstall(): void {
  if (atStartup) ulog('info', 'abertura seguiu sem esperar a atualização')
  atStartup = false
}
