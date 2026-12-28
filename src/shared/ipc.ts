import type { CrashDelivery, CrashInfo, CrashPackage } from './crash'
import type { DisplayCheck } from './display'
import type { HorizonConfig } from './horizon'
import type { MinecraftNeoForgeGroup } from './neoforge'
import type {
  AppConfig,
  AppInfo,
  ConfigPatch,
  DedicatedRequest,
  DedicatedResult,
  DiscoveredHost,
  GameLogLine,
  GameState,
  GraphicsStatus,
  HorizonStatus,
  ShaderImport,
  Instance,
  InstanceView,
  JavaRuntimeInfo,
  PackCheckResult,
  PackManifest,
  PackSyncResult,
  ProgressEvent,
  ServerAccess,
  SessionStatus,
  SessionTestResult,
  SkinInfo,
  DefaultSkins,
  GalleryPage,
  GalleryQuery,
  HistoryItem,
  TextureKind,
  TexturePreview,
  UpdateState
} from './types'

/** Chamadas renderer -> main (ipcRenderer.invoke). */
export interface IpcInvokeMap {
  'app:info': { req: void; res: AppInfo }
  'app:open': { req: { target: 'data' | 'instance' | 'logs' | 'skins'; instanceId?: string }; res: void }
  'app:openExternal': { req: string; res: void }

  /** Espera a checagem de atualização da abertura (no máximo ~20 s a partir da chamada) e devolve o estado. */
  'update:startup': { req: void; res: UpdateState }
  /** "Atualizar agora" / "Tentar de novo": instala a versão já baixada (fecha e reabre o launcher). */
  'update:install': { req: void; res: void }
  /** "Continuar sem esperar" / "Agora não": a versão nova fica para o botão ou a próxima abertura. */
  'update:skip': { req: void; res: void }

  'config:get': { req: void; res: AppConfig }
  'config:set': { req: ConfigPatch; res: AppConfig }

  'java:list': { req: void; res: JavaRuntimeInfo[] }
  'java:install': { req: { major: number }; res: JavaRuntimeInfo }

  'versions:list': {
    req: { includeBeta: boolean; refresh?: boolean }
    res: { groups: MinecraftNeoForgeGroup[]; fromCache: boolean }
  }

  'instances:list': { req: void; res: InstanceView[] }
  'instances:create': { req: { name: string; minecraft: string; neoforge: string }; res: Instance }
  'instances:delete': { req: { id: string }; res: void }
  'instances:install': { req: { id: string }; res: Instance }

  'skin:get': { req: void; res: SkinInfo }
  'skin:import': { req: void; res: SkinInfo | null }
  'skin:clear': { req: void; res: void }
  'skin:default': { req: void; res: DefaultSkins }

  'cape:get': { req: void; res: SkinInfo }
  'cape:import': { req: void; res: SkinInfo | null }
  'cape:clear': { req: void; res: void }

  /** Galeria do SkinMC (lista ou busca por título). */
  'gallery:list': { req: GalleryQuery; res: GalleryPage }
  /** Baixa a skin/capa da galeria e devolve a prévia (ainda não aplicada). */
  'texture:fetch': { req: { kind: TextureKind; id: string; title?: string }; res: TexturePreview }
  /** PNG arrastado para a tela (base64). */
  'texture:fromBytes': { req: { kind: TextureKind; base64: string; name?: string }; res: TexturePreview }
  /** Seletor de arquivo do sistema. null = cancelado. */
  'texture:fromFile': { req: { kind: TextureKind }; res: TexturePreview | null }
  /** Aplica a prévia: grava como skin/capa atual e guarda no histórico. */
  'texture:apply': { req: { token: string }; res: SkinInfo }
  'texture:discard': { req: { token: string }; res: void }
  'history:list': { req: { kind: TextureKind }; res: HistoryItem[] }
  'history:preview': { req: { kind: TextureKind; id: string }; res: TexturePreview }
  'history:delete': { req: { kind: TextureKind; id: string }; res: HistoryItem[] }

  'modpack:check': { req: void; res: PackCheckResult }
  'modpack:sync': { req: void; res: PackSyncResult }
  'modpack:token': { req: { token?: string }; res: { hasToken: boolean } }
  'modpack:readLocal': { req: { dir: string }; res: PackManifest | null }
  'modpack:generate': { req: GenerateManifestRequest; res: { path: string; fileCount: number; warnings: string[] } }

  'session:status': { req: void; res: SessionStatus }
  'session:apply': { req: void; res: SessionStatus }
  'session:test': { req: { address: string }; res: SessionTestResult }
  /** Aplica a sessão e registra o jogador agora: confere senha e nick antes de abrir o jogo. */
  'session:verify': { req: void; res: void }
  'session:discover': { req: { enabled: boolean }; res: void }

  /** null = o jogo abriu. Com checkAccess, devolve a liberação que falta na whitelist e não abre. */
  'game:launch': { req: { instanceId: string; joinServer?: string; checkAccess?: boolean }; res: ServerAccess | null }
  /** Pergunta de novo se o jogador já foi liberado no servidor. */
  'game:access': { req: void; res: ServerAccess }
  /** Pisca o launcher na barra de tarefas, se ele não estiver em foco. */
  'app:attention': { req: void; res: void }
  'game:stop': { req: void; res: void }
  'game:state': { req: void; res: GameState }

  /** Junta os arquivos do último erro do jogo e diz o que vai anexado. */
  'crash:prepare': { req: void; res: CrashPackage }
  /** Manda o relato, com o que o jogador escreveu. */
  'crash:send': { req: { message: string }; res: CrashDelivery }
  /** Mostra o .zip do relato na pasta dele. */
  'crash:files': { req: void; res: void }
  /** Abre no Discord a conta de quem recebe os relatos. */
  'crash:chat': { req: void; res: void }

  /** Análise do PC, nível recomendado e o que foi aplicado no pack ativo. */
  'graphics:status': { req: void; res: GraphicsStatus }
  /** Aplica o preset recomendado de novo na próxima abertura, mesmo com ajustes feitos no jogo. */
  'graphics:restore': { req: void; res: GraphicsStatus }
  /** Escolhe o shader do modpack: baixa o arquivo, se faltar, e aplica na próxima abertura do jogo. */
  'shaders:select': { req: { id: string }; res: GraphicsStatus }
  /**
   * Shader que o autor só distribui no site dele: procura o arquivo na pasta Downloads (ou abre o seletor, com `pick`).
   * null = não achou, ou o jogador cancelou.
   */
  'shaders:import': { req: { id: string; from: ShaderImport }; res: GraphicsStatus | null }
  /** Guarda a medição de uma placa fora da tabela (nota na escala GTX 1060 = 100). */
  'graphics:benchmark': { req: { gpu: string; score: number }; res: GraphicsStatus }

  /** Sugestão de horizonte para este PC, o que está ligado e o FPS de cada opção. */
  'horizon:status': { req: void; res: HorizonStatus }
  /** Liga, desliga ou muda o horizonte. Ligar baixa o mod; o resto vale na próxima abertura do jogo. */
  'horizon:set': { req: Partial<HorizonConfig>; res: HorizonStatus }
  /** Apaga o terreno distante salvo neste computador. */
  'horizon:clear-map': { req: void; res: HorizonStatus }

  /** Lê o monitor (Hz, G-Sync/FreeSync), ajusta o jogo na hora e devolve o aviso que o menu deve mostrar. */
  'display:check': { req: void; res: DisplayCheck }
  /** O jogador fechou o aviso no X. */
  'display:dismiss': { req: { id: string }; res: void }

  'dedicated:create': { req: DedicatedRequest; res: DedicatedResult }
  'dialog:pickDir': { req: { title?: string }; res: string | null }
}

export interface GenerateManifestRequest {
  /** Raiz do repositório do modpack (onde ficam mods/, config/ e o mirai-pack.json). */
  dir: string
  name: string
  version: string
  minecraft: string
  neoforge: string
  /** Pastas incluídas no manifesto. Vazio = ["mods", "config"]. */
  folders: string[]
  /** Arquivos soltos da raiz da instância (ex.: "options.txt"). */
  files?: string[]
}

/** Eventos main -> renderer (webContents.send). */
export interface IpcEventMap {
  'task:progress': ProgressEvent
  'game:log': GameLogLine
  'game:state': GameState
  /** O jogo fechou por causa de um erro. */
  'game:crash': CrashInfo
  'session:peers': DiscoveredHost[]
  'update:state': UpdateState
}

export type InvokeChannel = keyof IpcInvokeMap
export type EventChannel = keyof IpcEventMap

export type InvokeReq<K extends InvokeChannel> = IpcInvokeMap[K]['req']
export type InvokeRes<K extends InvokeChannel> = IpcInvokeMap[K]['res']

/** Envelope devolvido pelo main para não perder a mensagem de erro original no IPC. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

export interface MiraiApi {
  invoke<K extends InvokeChannel>(
    channel: K,
    ...args: InvokeReq<K> extends void ? [] : [InvokeReq<K>]
  ): Promise<InvokeRes<K>>
  on<K extends EventChannel>(channel: K, listener: (payload: IpcEventMap[K]) => void): () => void
}
