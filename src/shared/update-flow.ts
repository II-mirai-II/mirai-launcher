/**
 * Regras do fluxo de atualização do próprio launcher, sem Electron (testadas em tests/update-flow.test.ts).
 *
 * O launcher roda o instalador da versão nova ele mesmo (ver src/main/updater.ts) e, antes de fechar, grava um
 * marcador (update-pending.json). Na abertura seguinte o marcador diz o que aconteceu: a versão nova entrou, o
 * instalador ainda está trabalhando (a pessoa abriu o atalho no meio) ou a instalação não foi até o fim.
 */

/** GUID que o electron-builder deriva do appId (UUID v5): nome da chave Software\{GUID} no registro. */
export const APP_GUID = 'c2f996c7-d8bb-5e80-beeb-da4982ac150f'

/** Página das notas de cada versão ("O que mudou"). */
export const RELEASES_URL = 'https://github.com/II-mirai-II/mirai-launcher/releases'

/** Instalação para todos os usuários (pede permissão ao Windows) ou só para quem instalou. */
export type InstallMode = 'machine' | 'user'

export interface PendingUpdate {
  from: string
  to: string
  /** Quando o instalador foi chamado (ms). */
  at: number
  mode: InstallMode
  /** Quantas vezes esta versão `to` já foi tentada. */
  attempts: number
  /** Nome do .exe do instalador, para saber se ele ainda está rodando. */
  installer: string
  /** O instalador nem começou: o Windows negou a permissão (UAC) ou o .exe não abriu. */
  stopped?: 'declined' | 'error'
}

/** Por quanto tempo, depois de chamar o instalador, uma abertura na versão antiga ainda pode ser "instalando". */
export const INSTALL_GRACE_MS = 10 * 60 * 1000
/** A partir de tantas tentativas sem sucesso para a mesma versão, a abertura para de instalar sozinha. */
export const MAX_AUTO_ATTEMPTS = 2

export type PendingOutcome =
  | { kind: 'none' }
  /** Abriu já na versão nova (ou numa mais nova ainda). */
  | { kind: 'applied'; from: string; to: string }
  /** Versão antiga, instalador chamado há pouco: pode estar instalando agora (confirmar pelo processo). */
  | { kind: 'installing'; to: string; installer: string }
  /** Versão antiga e o instalador não terminou (ou nem começou). */
  | { kind: 'failed'; to: string; attempts: number; declined: boolean }

/** Compara versões x.y.z numericamente (sufixos como -beta são ignorados). */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string): number[] => v.split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pa = parts(a)
  const pb = parts(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/** Lê o marcador gravado em disco; qualquer coisa fora do formato vira null (marcador ignorado). */
export function parsePending(raw: unknown): PendingUpdate | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.from !== 'string' || typeof r.to !== 'string' || typeof r.at !== 'number' || typeof r.attempts !== 'number') return null
  if (r.mode !== 'machine' && r.mode !== 'user') return null
  return {
    from: r.from,
    to: r.to,
    at: r.at,
    mode: r.mode,
    attempts: Math.max(1, Math.floor(r.attempts)),
    installer: typeof r.installer === 'string' ? r.installer : '',
    stopped: r.stopped === 'declined' || r.stopped === 'error' ? r.stopped : undefined
  }
}

export function evaluatePending(pending: PendingUpdate | null, current: string, now: number): PendingOutcome {
  if (!pending) return { kind: 'none' }
  if (compareVersions(current, pending.to) >= 0) return { kind: 'applied', from: pending.from, to: current }
  const age = now - pending.at
  if (!pending.stopped && age >= 0 && age < INSTALL_GRACE_MS) return { kind: 'installing', to: pending.to, installer: pending.installer }
  return { kind: 'failed', to: pending.to, attempts: pending.attempts, declined: pending.stopped === 'declined' }
}

/** Marcador da próxima tentativa: conta as tentativas seguidas para a mesma versão. */
export function nextPending(prev: PendingUpdate | null, from: string, to: string, mode: InstallMode, installer: string, now: number): PendingUpdate {
  const attempts = prev && prev.to === to && compareVersions(from, to) < 0 ? prev.attempts + 1 : 1
  return { from, to, at: now, mode, attempts, installer }
}

/** A abertura pode instalar `to` sozinha? Não depois de MAX_AUTO_ATTEMPTS tentativas sem sucesso (só pelo botão). */
export function mayAutoInstall(prev: PendingUpdate | null, to: string): boolean {
  return !prev || prev.to !== to || prev.attempts < MAX_AUTO_ATTEMPTS
}

const normalizeDir = (p: string): string => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/**
 * Modo da instalação atual, como o próprio instalador decide: pela InstallLocation gravada em HKLM (todos) ou
 * HKCU (só eu). A pasta do .exe desempata quando existem as duas. Sem registro (cópia solta), vale a permissão de
 * escrita na pasta. Escrever na pasta não basta sozinho: uma instalação "para todos" fora de Arquivos de Programas
 * (ex.: D:\Mirai Launcher) costuma aceitar escrita de qualquer usuário e mesmo assim precisa de administrador.
 */
export function detectInstallMode(exeDir: string, machineLocation: string | null, userLocation: string | null, writable: boolean): InstallMode {
  const dir = normalizeDir(exeDir)
  if (machineLocation && normalizeDir(machineLocation) === dir) return 'machine'
  if (userLocation && normalizeDir(userLocation) === dir) return 'user'
  if (machineLocation && !userLocation) return 'machine'
  if (userLocation && !machineLocation) return 'user'
  return writable ? 'user' : 'machine'
}

/**
 * Argumentos do instalador NSIS numa atualização visível (sem /S): --updated pula as páginas de escolha e mantém
 * os dados; /allusers ou /currentuser pula a página "para quem instalar"; --mirai-log é o log do instalador
 * (build/installer.nsh). Quem reabre o launcher no fim é a página final do instalador (customFinishPage).
 */
export function installerArgs(mode: InstallMode, logFile: string | null): string[] {
  const args = ['--updated', '--force-run', mode === 'machine' ? '/allusers' : '/currentuser']
  if (logFile) args.push(`--mirai-log=${logFile}`)
  return args
}

/** Código de saída do elevate.exe: 0 = o Windows deu a permissão e o instalador começou. */
export function elevateAccepted(code: number | null): boolean {
  return code === 0
}

/** Endereço das notas de uma versão. */
export function releaseNotesUrl(version: string): string {
  return `${RELEASES_URL}/tag/v${version}`
}
