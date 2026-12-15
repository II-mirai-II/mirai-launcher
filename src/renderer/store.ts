import { create } from 'zustand'
import type {
  AppConfig,
  AppInfo,
  ConfigPatch,
  DiscoveredHost,
  GameLogLine,
  GameState,
  InstanceView,
  JavaRuntimeInfo,
  PackCheckResult,
  PackSyncResult,
  ProgressEvent,
  SessionStatus,
  TaskKind,
  UpdateState
} from '@shared/types'
import { tNow } from './i18n'
import { sfx } from './sound'

export type Page = 'home' | 'play' | 'versions' | 'modpack' | 'customize' | 'session' | 'settings' | 'credits'

export interface Toast {
  id: number
  kind: 'ok' | 'error' | 'info'
  message: string
}

const MAX_LOG_LINES = 2000

interface State {
  ready: boolean
  page: Page
  appInfo: AppInfo | null
  config: AppConfig | null
  instances: InstanceView[]
  java: JavaRuntimeInfo[]
  /** A lista de Java chega depois da tela liberada; antes disso, "nenhum Java" ainda não quer dizer nada. */
  javaReady: boolean
  game: GameState
  logs: GameLogLine[]
  tasks: Partial<Record<TaskKind, ProgressEvent>>
  peers: DiscoveredHost[]
  session: SessionStatus | null
  packCheck: PackCheckResult | null
  toasts: Toast[]
  /** Atualização do próprio launcher. */
  update: UpdateState | null
  /** A versão nova foi achada na abertura: a tela de atualização bloqueia até instalar. */
  updateBlocking: boolean
  /** O jogador escolheu seguir sem esperar a atualização da abertura. */
  updateSkipped: boolean
  skipUpdate: () => void

  setPage: (page: Page) => void
  init: () => Promise<void>
  notify: (kind: Toast['kind'], message: string) => void
  dismissToast: (id: number) => void
  clearLogs: () => void
  refreshConfig: () => Promise<void>
  refreshInstances: () => Promise<void>
  refreshJava: () => Promise<void>
  refreshSession: () => Promise<void>
  checkPackSilently: () => Promise<void>
  /** Instala/atualiza o modpack configurado e recarrega instâncias, config e verificação. */
  installPack: () => Promise<PackSyncResult | undefined>
  saveConfig: (patch: ConfigPatch) => Promise<boolean>
}

let toastId = 0
let initialized = false

export const useStore = create<State>((set, get) => ({
  ready: false,
  page: 'home',
  appInfo: null,
  config: null,
  instances: [],
  java: [],
  javaReady: false,
  game: { running: false, instanceId: null, pid: null },
  logs: [],
  tasks: {},
  peers: [],
  session: null,
  packCheck: null,
  toasts: [],
  update: null,
  updateBlocking: false,
  updateSkipped: false,

  skipUpdate: () => {
    set({ updateSkipped: true })
    void window.mirai.invoke('update:skip').catch(() => undefined)
  },

  setPage: (page) => set({ page }),

  notify: (kind, message) => {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts, { id, kind, message }] }))
    if (kind === 'ok') sfx.success()
    else if (kind === 'error') sfx.error()
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4000)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clearLogs: () => set({ logs: [] }),

  refreshConfig: async () => set({ config: await window.mirai.invoke('config:get') }),
  refreshInstances: async () => set({ instances: await window.mirai.invoke('instances:list') }),
  refreshJava: async () => set({ java: await window.mirai.invoke('java:list'), javaReady: true }),
  refreshSession: async () => set({ session: await window.mirai.invoke('session:status') }),

  checkPackSilently: async () => {
    const repo = get().config?.modpack.repo
    if (!repo) {
      set({ packCheck: null })
      return
    }
    try {
      set({ packCheck: await window.mirai.invoke('modpack:check') })
    } catch {
      set({ packCheck: null }) // offline ou repositório inacessível: não incomoda o usuário
    }
  },

  installPack: async () => {
    const res = await attempt(() => window.mirai.invoke('modpack:sync'))
    if (res) {
      const parts = [tNow('pack.downloaded', { count: res.downloaded }), res.removed > 0 ? tNow('pack.removed', { count: res.removed }) : null].filter(Boolean)
      get().notify('ok', tNow('pack.ready', { version: res.version, parts: parts.join(', ') }))
    }
    await Promise.all([get().refreshInstances(), get().refreshConfig()])
    await get().checkPackSilently()
    return res
  },

  saveConfig: async (patch) => {
    try {
      set({ config: await window.mirai.invoke('config:set', patch) })
      return true
    } catch (err) {
      get().notify('error', err instanceof Error ? err.message : String(err))
      return false
    }
  },

  init: async () => {
    if (initialized) return
    initialized = true

    window.mirai.on('task:progress', (event) => {
      set((s) => ({ tasks: { ...s.tasks, [event.kind]: event } }))
      if (event.done) {
        void get().refreshInstances()
        void get().refreshJava()
        setTimeout(() => {
          set((s) => {
            const current = s.tasks[event.kind]
            if (!current?.done) return s
            const { [event.kind]: _removed, ...rest } = s.tasks
            return { tasks: rest }
          })
        }, 4000)
      }
    })
    window.mirai.on('game:log', (line) =>
      set((s) => ({ logs: s.logs.length >= MAX_LOG_LINES ? [...s.logs.slice(-MAX_LOG_LINES + 200), line] : [...s.logs, line] }))
    )
    window.mirai.on('game:state', (game) => set({ game }))
    window.mirai.on('session:peers', (peers) => set({ peers }))
    window.mirai.on('update:state', (update) => set({ update }))

    // A tela é liberada com o mínimo (config e instâncias). Ficam para depois, em segundo plano: a lista de Java
    // (roda "java -version" em cada runtime) e a checagem de atualização do launcher (ida ao GitHub). Antes as duas
    // seguravam a abertura: 0,4 a 2 s de roda girando, até 10 s com internet ruim.
    try {
      const [appInfo, config, instances, game] = await Promise.all([
        window.mirai.invoke('app:info'),
        window.mirai.invoke('config:get'),
        window.mirai.invoke('instances:list'),
        window.mirai.invoke('game:state')
      ])
      set({ appInfo, config, instances, game, ready: true })
    } catch (err) {
      get().notify('error', tNow('app.startFailed', { error: err instanceof Error ? err.message : String(err) }))
      return
    }
    void get().refreshJava()
    void get().checkPackSilently()

    // Launcher novo achado na abertura: a tela de atualização assume. Se o jogador já começou algo nesse meio
    // tempo (jogo aberto, download), nada é interrompido: a versão nova fica para quando o launcher fechar.
    try {
      const update = await window.mirai.invoke('update:startup')
      const found = update.phase === 'downloading' || update.phase === 'installing'
      const s = get()
      const busy = s.game.running || Object.values(s.tasks).some((t) => t && !t.done)
      if (found && busy) await window.mirai.invoke('update:skip')
      set({ update, updateBlocking: found && !busy })
    } catch {
      // sem atualizador (desenvolvimento) ou falha: segue normal
    }
  }
}))

/** Executa uma ação do main mostrando erros como toast. Devolve undefined em caso de falha. */
export async function attempt<T>(fn: () => Promise<T>, successMessage?: string): Promise<T | undefined> {
  try {
    const result = await fn()
    if (successMessage) useStore.getState().notify('ok', successMessage)
    return result
  } catch (err) {
    useStore.getState().notify('error', err instanceof Error ? err.message : String(err))
    return undefined
  }
}
