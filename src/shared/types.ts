import type { VrrTech } from './display'
import type { GraphicsChoice, GraphicsPreset, GraphicsTier, Reason } from './graphics'
import type { HorizonConfig, HorizonFit, HorizonLimit, HorizonStep, HorizonQuality } from './horizon'
import type { FluidityConfig, UpscaleStep } from './fluidity'
import type { HudConfig } from './hud'
import type { ShaderFit, ShaderLevel } from './shaders'
import type { Language } from './i18n'

export type SkinModel = 'classic' | 'slim'
export type SessionMode = 'solo' | 'host' | 'join'

export interface SessionConfig {
  mode: SessionMode
  /** Nome exibido para os outros devs na descoberta da LAN. */
  hostName: string
  /** Porta do servidor de sessão embutido (modo "host"). */
  hostPort: number
  /** Senha opcional exigida para registrar-se na sessão hospedada. */
  hostPassword: string
  /** host:porta do servidor de sessão remoto (modo "join"). */
  joinAddress: string
  joinPassword: string
}

export interface ModpackConfig {
  /** "dono/repositorio" no GitHub. */
  repo: string
  /** Branch ou tag. */
  ref: string
}

export interface AppConfig {
  /** Identificador estável desta instalação; reserva o nickname no servidor de sessão. */
  clientId: string
  nickname: string
  skinModel: SkinModel
  activeInstanceId: string | null
  /** true = RAM decidida por autoMemoryMb(); false = usa memoryMb. */
  memoryAuto: boolean
  memoryMb: number
  showBetas: boolean
  /** Major do Java instalado pelo botão "Instalar Java". */
  javaMajor: number
  modpack: ModpackConfig
  session: SessionConfig
  /** false = mostra as boas-vindas do preset (nick e senha) na próxima abertura. */
  onboarded: boolean
  /** Com preset: o botão Jogar já entra no servidor do grupo. */
  joinOnPlay: boolean
  /** Com o jogo aberto, o launcher sai da barra de tarefas e fica só na bandeja do Windows. */
  trayWhilePlaying: boolean
  /** Sem capa própria, usa a capa do Mirai (no jogo e na pré-visualização). */
  miraiCape: boolean
  /** Mostra no perfil do Discord o que o jogador está fazendo (Rich Presence). */
  discordPresence: boolean
  /** Volume dos sons da interface, de 0 (mudo) a 1. */
  uiVolume: number
  /** Gráficos do modpack: "auto" escolhe pela placa de vídeo, processador, RAM e monitor. */
  graphicsTier: GraphicsChoice
  /** Shader escolhido na página Shaders (id do client.shaders do pack). */
  shader: string
  /** Medidor de FPS na tela do jogo. */
  hud: HudConfig
  /** Upscaler e resposta rápida. */
  fluidity: FluidityConfig
  /** Página Horizontes: o mod que desenha o terreno distante. */
  horizon: HorizonConfig
  /** Medição do launcher para uma placa fora da tabela (só vale para a placa de mesmo nome). */
  gpuBenchmark?: { gpu: string; score: number; at: number } | null
  /** Avisos de G-Sync/FreeSync que o jogador já fechou (veja noticeId em display.ts). */
  displayNoticesSeen: string[]
  /** Idioma da interface (e das mensagens do launcher). Padrão: português. */
  language: Language
}

export type ConfigPatch = Partial<Omit<AppConfig, 'session' | 'modpack'>> & {
  session?: Partial<SessionConfig>
  modpack?: Partial<ModpackConfig>
}

export interface Instance {
  id: string
  name: string
  minecraft: string
  neoforge: string
  /** Id da versão instalada em minecraft/versions (ex.: "neoforge-21.1.80"). */
  versionId?: string
  /** Java manual para esta instância (sobrepõe os runtimes instalados). */
  javaPath?: string
  memoryMb?: number
  origin: 'manual' | 'modpack'
  createdAt: number
}

export interface InstanceView extends Instance {
  installed: boolean
  dir: string
}

export interface JavaRuntimeInfo {
  major: number
  /** Caminho completo do java.exe. */
  path: string
  /** Texto da versão, ex.: "25.0.4". */
  version: string
}

// ---------- Modpack ----------

export interface PackFile {
  /** Caminho relativo à pasta da instância, com "/" como separador. */
  path: string
  sha1: string
  size: number
  /** URL alternativa (fora do repositório, ex.: asset de Release). */
  url?: string
  /** false = só baixa se o arquivo ainda não existir (não sobrescreve configs locais). */
  overwrite?: boolean
}

/** Shader de uma faixa de PC (esquema antigo, client.graphics: só para launchers até a 2.3). */
export interface PackGraphicsTier {
  /** Caminho no pack (shaderpacks/...zip). */
  shader: string
  /** Perfil do próprio shader (profile.<nome> no shaders.properties). */
  profile: string
  /** false = shader escolhido, mas desligado. */
  enabled?: boolean
  /** Distância de renderização na primeira instalação. */
  renderDistance?: number
}

/** Um nível de gráficos do pack (client.presets): shader, perfil e opções de vídeo. */
export interface PackPreset {
  /** Caminho no pack (shaderpacks/...zip). */
  shader: string
  /** Perfil do próprio shader (profile.<nome> no shaders.properties). */
  profile: string
  /** false = shader escolhido, mas desligado. */
  enabled?: boolean
  /** Opções do shader por cima do perfil. */
  shaderOptions?: Record<string, string>
  /** Linhas do options.txt (valor como fica no arquivo, ex.: renderClouds -> "\"fast\""). */
  options?: Record<string, string>
  /** config/sodium-options.json, por caminho ("quality.leaves_quality"). */
  sodium?: Record<string, string>
}

/** Um nível de um shader: perfil do próprio shader, opções por cima e o peso medido. */
export interface PackShaderLevel {
  /** profile.<nome> no shaders.properties. Sem perfil (o Bliss não tem): só as opções. */
  profile?: string
  shaderOptions?: Record<string, string>
  /** Tempo da placa por quadro em lugar pesado, numa GTX 1660 em 1080p. Ausente = não medido. */
  gpuMs?: number
}

/**
 * De onde vem o arquivo do shader:
 *  - pack: faz parte do modpack (todo jogador recebe);
 *  - download: o launcher baixa do endereço oficial do autor só para quem escolhe;
 *  - page: o autor só libera o download no site dele; o jogador baixa e o launcher reconhece o arquivo.
 */
export type PackShaderSource = { type: 'pack' } | { type: 'download'; url: string; sha1: string; size: number } | { type: 'page'; match: string }

/** Um shader da página Shaders (client.shaders). */
export interface PackShader {
  id: string
  name: string
  author: string
  /** Página oficial. */
  page: string
  /** Nome do arquivo em shaderpacks/ (null = o arquivo que o jogador baixou). */
  file: string | null
  source: PackShaderSource
  /** Descrição curta por idioma. */
  about?: Record<string, string>
  levels: Record<ShaderLevel, PackShaderLevel>
}

/** Chaves de um arquivo de configuração. O tipo importa: para o Distant Horizons, "0.4" entre aspas é outra coisa que 0.4. */
export type SettingMap = Record<string, string | number | boolean>
/** Medidas por distância em chunks (ms por quadro ou MB). Entre dois pontos vale a reta. */
export type MeasuredTable = Record<string, number>

/** Custo na placa de referência (GTX 1660 em 1080p), em ms por quadro num lugar pesado. */
export interface HorizonCost {
  /** Distância de renderização sem o horizonte: a diferença para 12 chunks, em que os shaders foram medidos. */
  renderDistance: MeasuredTable
  /**
   * O que o horizonte acrescenta ao jogo na mesma distância de renderização: qualidade -> distância de renderização ->
   * distância do horizonte -> ms. As duas distâncias se encostam: onde o jogo desenha mais, o horizonte desenha menos.
   */
  horizon: Record<HorizonQuality, Record<string, MeasuredTable>>
}

/**
 * O mod da página Horizontes (client.horizon). O servidor já o tem; o jogador só baixa se ligar. Tudo o que muda com a
 * versão do mod (chaves, valores, custos) vem do pack: atualizar o mod não pede launcher novo.
 */
export interface PackHorizon {
  name: string
  version: string
  author: string
  page: string
  /** Nome do jar em mods/. */
  file: string
  url: string
  sha1: string
  size: number
  /** Até onde o servidor já tem o terreno pronto, em km a partir do centro do mapa. */
  mapKm: number
  /** Memória do PC abaixo da qual o launcher não sugere. */
  minRamMb: number
  config: {
    /** Caminho na pasta do jogo. */
    file: string
    /** Versão do formato (_version): arquivo de outra versão é refeito. */
    version: number
    /** Chaves que o launcher preenche. */
    keys: { distance: string; overdraw: string; threads: string }
    always: SettingMap
    qualities: Record<HorizonQuality, SettingMap>
  }
  /** Onde o horizonte começa, em fração da distância de renderização: por shader, "nenhum" (sem shader) e "outro". */
  overdraw: Record<string, string>
  /**
   * Neblina de cada shader para a distância do horizonte (id do shader -> opções dele). A de fábrica é feita para os
   * chunks do jogo e esconderia o terreno distante. Só vale com o horizonte ligado.
   */
  fog: Record<string, Record<string, string>>
  /** Pares, do mais bonito ao mais leve; o último é o mínimo que vale a pena. A distância de renderização é um teto. */
  steps: HorizonStep[]
  cost: {
    /** Sem shader, a 12 chunks. */
    plainMs: number
    plain: HorizonCost
    shader: HorizonCost
    /** Quanto o horizonte pesa em cada shader (Complementary = 1). */
    factor: Record<string, number>
    /** O que o horizonte acrescenta ao processador de referência, por quadro. */
    cpuMs: Record<HorizonQuality, MeasuredTable>
    /** Memória de vídeo que a placa precisa ter. */
    vramMb: Record<HorizonQuality, MeasuredTable>
  }
}

/** Mapa de teclas do pack (client.keybinds): o launcher aplica preservando o que o jogador mudou. */
export interface PackKeybinds {
  /** Sobe a cada mudança do mapa. */
  revision: number
  /** Ação (sem o "key_" do options.txt) -> tecla ("key.keyboard.b", "key.keyboard.b:SHIFT", "key.keyboard.unknown"). */
  keys: Record<string, string>
  /** Teclas que o pack aplicava antes deste mapa existir: a referência para saber o que o jogador mudou. */
  baseline?: Record<string, string>
  /** Prefixos de ações que só valem com uma tela aberta (não colidem com as do mundo). */
  guiOnly?: string[]
  /** Prefixos de ações que só valem dentro de um veículo. */
  vehicleOnly?: string[]
  /** Prefixos de ações que dividem a tecla com outras de propósito (não contam como conflito). */
  shared?: string[]
}

/** Padrões do lado do jogador: texture packs ligados, gráficos por nível e teclas. */
/** Medidas do upscaler do mod do grupo (fluidez.json do pack), na placa de referência. */
export interface PackFluidity {
  /** Tamanhos menores que a tela, do maior ao menor. */
  steps: UpscaleStep[]
  /** Tempo da ampliação por quadro, em 1080p. */
  passMs: number
  /** Parte do tempo da placa que depende dos pixels: por shader, "nenhum" (sem shader) e "outro". */
  pixels: Record<string, number>
}

export interface PackClientDefaults {
  /** Caminhos (resourcepacks/...zip) ligados por padrão, na ordem (o último fica por cima). */
  resourcePacks: string[]
  graphics?: Record<GraphicsTier, PackGraphicsTier>
  presets?: Record<GraphicsPreset, PackPreset>
  /** Shaders que o jogador pode escolher no launcher. O primeiro é o recomendado (o mesmo dos presets). */
  shaders?: PackShader[]
  /** O mod de horizonte que o jogador pode ligar no launcher. */
  horizon?: PackHorizon
  /** O upscaler e a resposta rápida do mod do grupo (src/shared/fluidity.ts). */
  fluidity?: PackFluidity
  /** Valores de vídeo que o pack usava antes dos presets ("options:renderDistance" -> "12"): referência da 1ª vez. */
  videoBaseline?: Record<string, string>
  keybinds?: PackKeybinds
}

export interface PackManifest {
  formatVersion: 1
  name: string
  version: string
  minecraft: string
  neoforge: string
  files: PackFile[]
  client?: PackClientDefaults
}

/** Registro do que o launcher instalou na última sincronização. */
export interface PackState {
  repo: string
  ref: string
  name: string
  version: string
  manifestSha1: string
  /** path -> sha1 dos arquivos instalados pelo launcher. */
  files: Record<string, string>
  syncedAt: number
  /** CLIENT_FORMAT do launcher que leu o bloco "client". */
  clientFormat?: number
  /** Padrões do jogador do manifesto sincronizado (aplicados ao abrir o jogo). */
  client?: PackClientDefaults
}

export interface PackCheckResult {
  remote: { name: string; version: string; minecraft: string; neoforge: string; fileCount: number }
  installedVersion: string | null
  updateAvailable: boolean
  instanceId: string | null
}

export interface PackSyncResult {
  instanceId: string
  downloaded: number
  removed: number
  kept: number
  version: string
}

// ---------- Sessão (skins multiplayer) ----------

export interface DiscoveredHost {
  id: string
  name: string
  hostNick: string
  address: string
  port: number
  passwordRequired: boolean
  lastSeen: number
}

export interface SessionStatus {
  mode: SessionMode
  running: boolean
  /** URL do servidor de sessão em uso por este launcher (embutido ou remoto). */
  apiRoot: string | null
  /** IPs desta máquina que os outros jogadores podem usar (modo host). */
  lanAddresses: string[]
  port: number
}

export interface SessionTestResult {
  ok: boolean
  serverName?: string
  passwordRequired?: boolean
  error?: string
}

/**
 * O jogador está liberado no servidor (whitelist)? `unknown`: a sessão não sabe (solo, LAN, servidor antigo ou sem
 * resposta), e o jogo abre como sempre.
 */
export interface ServerAccess {
  status: 'allowed' | 'waiting' | 'unknown'
  /** O mesmo nick já está liberado com outras maiúsculas. Para o jogo, são dois personagens. */
  allowedAs?: string
}

// ---------- Tarefas, jogo e servidor dedicado ----------

export type TaskKind = 'java' | 'version' | 'modpack' | 'launch' | 'dedicated' | 'shader' | 'horizon'

export interface ProgressEvent {
  kind: TaskKind
  stage: string
  current: number
  total: number
  message: string
  /** true no evento final, com sucesso ou erro. */
  done?: boolean
  error?: string
}

export interface GameState {
  running: boolean
  /** O processo existe, mas a janela do jogo ainda não apareceu (só sem a janela de carregamento do NeoForge). */
  opening?: boolean
  instanceId: string | null
  pid: number | null
}

export interface GameLogLine {
  stream: 'stdout' | 'stderr' | 'launcher'
  line: string
}

export interface SkinInfo {
  /** PNG como data URL, ou null se nenhuma skin foi definida. */
  dataUrl: string | null
  /** Modelo deduzido da própria skin (só em skins; null se não deu para deduzir). */
  detectedModel?: SkinModel | null
  /** Só em capas: arquivo escolhido pelo jogador ou a capa padrão do Mirai. */
  source?: 'custom' | 'mirai' | null
}

/** Skins padrão do jogo (Steve e Alex) como data URL, ou null se não deu para obtê-las. */
export interface DefaultSkins {
  classic: string | null
  slim: string | null
}

export interface DedicatedRequest {
  dir: string
  minecraft: string
  neoforge: string
  /** Endereço público do servidor de sessão (host ou IP) que os jogadores vão usar. */
  sessionHost: string
  sessionPort: number
}

export interface DedicatedResult {
  dir: string
  startCommand: string
  sessionCommand: string
}

/** Skin ou capa: as duas passam pelos mesmos caminhos (galeria, prévia, histórico). */
export type TextureKind = 'skin' | 'cape'

/** Página da galeria do SkinMC: sempre uma busca, digitada pelo jogador ou de um tema pronto (@shared/gallery). */
export interface GalleryQuery {
  kind: TextureKind
  search: string
  /** A busca veio de um tema, que sempre tem resultado: lista vazia quer dizer que o site mudou. */
  theme?: boolean
  page?: number
}

export interface GalleryItem {
  id: string
  title: string
  /** Miniatura (imagem renderizada pelo SkinMC). */
  thumb: string
  /** Página do item no SkinMC (crédito ao autor). */
  page: string
}

export interface GalleryPage {
  items: GalleryItem[]
  hasMore: boolean
}

/** Textura baixada ou lida, ainda não aplicada: o jogador vê no boneco e decide (Usar / Descartar). */
export interface TexturePreview {
  token: string
  kind: TextureKind
  dataUrl: string
  /** Só em skins. */
  detectedModel?: SkinModel | null
  title?: string
  page?: string
}

/** Skin ou capa usada antes, para voltar com um clique. */
export interface HistoryItem {
  /** sha1 do PNG. */
  id: string
  kind: TextureKind
  dataUrl: string
  title?: string
  page?: string
  addedAt: number
}

/** Atualização automática do launcher (src/main/updater.ts). */
export interface UpdateState {
  /**
   * disabled: rodando sem empacotar (desenvolvimento); checking/none/error: checagem; downloading: baixando a
   * versão nova; ready: baixada, esperando "Atualizar agora" (ou a próxima abertura); installing: chamando o
   * instalador, que fecha e reabre o launcher.
   */
  phase: 'idle' | 'disabled' | 'checking' | 'none' | 'downloading' | 'ready' | 'installing' | 'error'
  current: string
  version?: string
  percent?: number
  transferred?: number
  total?: number
  bytesPerSecond?: number
  error?: string
  /** Instalação para todos os usuários: o Windows pede permissão (UAC) para instalar. */
  perMachine?: boolean
  /** Em "installing": esperando a resposta do Windows (UAC). */
  elevating?: boolean
  /** A última tentativa de instalar não foi: o Windows negou a permissão, ou a versão nova não entrou. */
  installIssue?: 'declined' | 'failed'
  /** A abertura não instala mais sozinha (tentativas demais sem sucesso): só pelo botão. */
  manualOnly?: boolean
  /** Esta abertura é a primeira depois de uma atualização: versão anterior → atual. */
  applied?: { from: string; to: string }
}

export interface AppInfo {
  version: string
  dataDir: string
  platform: string
  defaultJavaMajor: number
  /** RAM total desta máquina. */
  totalMemoryMb: number
  /** RAM que o modo automático dá ao jogo nesta máquina. */
  autoMemoryMb: number
  /** O máximo que o ajuste à mão oferece nesta máquina. */
  maxMemoryMb: number
}

/** Situação dos gráficos para a tela de configurações. */
export interface GraphicsStatus {
  hardware: {
    gpus: string[]
    ramMb: number
    threads: number
    cpu: string
    display: { width: number; height: number; refreshHz: number } | null
    /** G-Sync/FreeSync; null = não se aplica ou não deu para saber. */
    vrr: { on: boolean; tech: VrrTech } | null
    laptop: boolean
  } | null
  detected: {
    preset: GraphicsPreset
    detailPreset: GraphicsPreset
    reasons: Reason[]
    hybrid: boolean
    scores: { gpu: number | null; budget: number; cpu: number; source: 'table' | 'benchmark' | 'vram' | 'none' }
    /** Placa fora da tabela, PC não híbrido: a tela oferece medir. */
    needsBenchmark: boolean
    /** Nome da placa usada na decisão. */
    gpu: string | null
  } | null
  choice: GraphicsChoice
  /** O pack ativo traz gráficos automáticos. */
  packHasGraphics: boolean
  /** O que cada nível usa no pack ativo. */
  presets: Partial<Record<GraphicsPreset, { shader: string; profile: string; enabled: boolean; renderDistance: string | null }>>
  /** Shaders do pack, com a recomendação de cada um para este PC. Pack antigo: vazio. */
  shaders: ShaderInfo[]
  /** Shader escolhido no launcher. */
  shader: string
  /** Upscaler e resposta rápida, com o FPS de cada tamanho no nível e no shader em uso. null = o pack não traz. */
  fluidity: { config: FluidityConfig; scale: number; suggested: number; options: Array<{ scale: number; level: GraphicsPreset; fps: number | null }> } | null
  /** Última aplicação na instância do pack. */
  applied: {
    preset: string
    shader: string
    /** Id no catálogo do shader em uso no jogo (null = outro shader, que o jogador pôs). */
    shaderId: string | null
    profile: string
    enabled: boolean
    customized: boolean
    pendingRestore: boolean
    /** O shader escolhido no launcher entra na próxima abertura do jogo. */
    pendingShader: boolean
    at: number
  } | null
}

/** Um shader na página Shaders. */
/** Shader que só sai no site do autor: pela página dele, pela pasta Downloads ou por um arquivo escolhido. */
export type ShaderImport = 'page' | 'downloads' | 'file'

export interface ShaderInfo {
  id: string
  name: string
  author: string
  page: string
  about: Record<string, string>
  source: PackShaderSource['type']
  /** Tamanho do download em bytes (0 = já vem com o modpack). */
  size: number
  /** O arquivo já está na pasta do jogo. */
  installed: boolean
  fit: ShaderFit
}

/** Uma opção da página Horizontes, com o FPS esperado se o resto ficar como está. */
export interface HorizonOption<T> {
  value: T
  fps: number | null
  limits: HorizonLimit[]
}

/** Situação da página Horizontes. */
export interface HorizonStatus {
  /** null = o pack ativo não traz o horizonte. */
  mod: { name: string; version: string; author: string; page: string; size: number; mapKm: number } | null
  config: HorizonConfig
  /** A sugestão para este PC. */
  best: HorizonFit | null
  /** O que vale com a configuração atual: a sugestão ou os números do jogador. */
  now: HorizonFit | null
  /** Em lugar pesado: hoje, sem o horizonte; com a sugestão; e com a configuração atual. */
  fps: { off: number | null; best: number | null; now: number | null }
  /** Sem o horizonte: nível de gráficos, distância de renderização e tamanho da imagem (upscaler). */
  off: { level: GraphicsPreset; renderDistance: number; scale: number }
  /** Shader em uso (null = nenhum). */
  shader: string | null
  /** A neblina do shader em uso recua com o horizonte ligado. */
  fog: boolean
  options: { distance: HorizonOption<number>[]; renderDistance: HorizonOption<number>[]; quality: HorizonOption<HorizonQuality>[] }
  /** Distância de renderização mudada pelo jogador dentro do jogo (null = a do launcher). */
  inGame: number | null
  /** O mod já está na pasta do jogo. */
  installed: boolean
  /** Terreno salvo neste computador, em bytes. */
  mapBytes: number
}

export const DEFAULT_SESSION_PORT = 25585
export const DISCOVERY_PORT = 25586
