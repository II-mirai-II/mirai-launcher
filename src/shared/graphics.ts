/**
 * Gráficos automáticos do modpack: em que faixa o PC está e qual shader/perfil cada faixa usa.
 * Tudo aqui é puro (sem disco, sem Electron) para dar para testar; quem lê o hardware e grava os
 * arquivos é src/main/hardware.ts e src/main/graphics.ts.
 */

import type { MessageKey, Params } from './i18n'

export type GraphicsTier = 'forte' | 'medio' | 'fraco' | 'muito-fraco'
/** O que o jogador escolheu no launcher: "auto" segue a detecção. */
export type GraphicsChoice = 'auto' | GraphicsTier

export const GRAPHICS_TIERS: GraphicsTier[] = ['forte', 'medio', 'fraco', 'muito-fraco']
/** Nome de cada faixa na tela (chave de tradução). */
export const TIER_KEY = {
  forte: 'tier.forte',
  medio: 'tier.medio',
  fraco: 'tier.fraco',
  'muito-fraco': 'tier.muitoFraco'
} as const satisfies Record<GraphicsTier, MessageKey>

/** Frase traduzível: `tier`, quando presente, vira o nome traduzido da faixa no parâmetro {tier}. */
export interface Reason {
  key: MessageKey
  params?: Params
  tier?: GraphicsTier
}

export function reasonText(r: Reason, tr: (key: MessageKey, params?: Params) => string): string {
  return tr(r.key, r.tier ? { ...r.params, tier: tr(TIER_KEY[r.tier]) } : r.params)
}
const RANK: Record<GraphicsTier, number> = { 'muito-fraco': 0, fraco: 1, medio: 2, forte: 3 }
const byRank = (r: number): GraphicsTier => GRAPHICS_TIERS.find((t) => RANK[t] === r) ?? 'muito-fraco'
const minTier = (a: GraphicsTier, b: GraphicsTier): GraphicsTier => byRank(Math.min(RANK[a], RANK[b]))

export function isGraphicsChoice(v: unknown): v is GraphicsChoice {
  return v === 'auto' || GRAPHICS_TIERS.includes(v as GraphicsTier)
}

// ---------------------------------------------------------------- hardware

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'other'

export interface GpuInfo {
  name: string
  vendor: GpuVendor
  /** Memória de vídeo dedicada em MB; null quando o sistema não informa. */
  vramMb: number | null
}

export interface HardwareInfo {
  gpus: GpuInfo[]
  ramMb: number
  /** Threads lógicas do processador. */
  threads: number
  cpu: string
}

export interface GpuVerdict {
  gpu: GpuInfo
  tier: GraphicsTier
  integrated: boolean
  /** false = modelo que a tabela não conhece (decidido pela VRAM). */
  known: boolean
}

export interface HardwareVerdict {
  tier: GraphicsTier
  /** A placa usada na decisão (a melhor do PC). */
  gpu: GpuVerdict | null
  /** Há vídeo integrado e dedicado: o jogo precisa ser mandado para a dedicada. */
  hybrid: boolean
  /** Frases curtas para mostrar ao jogador. */
  reasons: Reason[]
}

/** Adaptadores que não são placa de vídeo de verdade (área de trabalho remota, monitores virtuais, VMs). */
const VIRTUAL = /basic display|basic render|remote display|virtual|parsec|vmware|virtualbox|hyper-v|citrix|displaylink|spacedesk|jzfs|idd|meta |oculus|luminon|duet|splashtop|teamviewer|anydesk|rdp/i

export function isVirtualAdapter(name: string): boolean {
  return VIRTUAL.test(name)
}

export function vendorOf(name: string): GpuVendor {
  const n = name.toLowerCase()
  if (/nvidia|geforce|quadro|rtx|gtx|titan/.test(n)) return 'nvidia'
  if (/amd|radeon|ati /.test(n)) return 'amd'
  if (/intel/.test(n)) return 'intel'
  if (/apple/.test(n)) return 'apple'
  return 'other'
}

function nvidiaTier(n: string): GraphicsTier | null {
  let m: RegExpMatchArray | null
  if (/\btitan\b/.test(n)) return 'forte'
  if ((m = n.match(/quadro\s+rtx\s*(\d{4})/))) return Number(m[1]) >= 4000 ? 'forte' : 'medio'
  if ((m = n.match(/\brtx\s*a(\d{3,4})/))) return Number(m[1]) >= 4000 ? 'forte' : 'medio'
  if ((m = n.match(/\brtx\s*(\d{4})/))) {
    // RTX 2060 / 3060 / 4060 para cima: forte. 2050 e 3050 são fracas para a geração: médio.
    const num = Number(m[1])
    const gen = Math.floor(num / 100)
    const model = num % 100
    if (model >= 60) return 'forte'
    if (model === 50) return gen >= 40 ? 'forte' : 'medio'
    return 'medio'
  }
  if ((m = n.match(/\bgtx\s*(\d{3,4})/))) {
    const num = Number(m[1])
    if (num >= 1600) return num >= 1650 ? 'medio' : 'fraco' // 1650, 1660 (Super/Ti) | 1630
    if (num >= 1000) {
      const model = num % 100
      return model >= 70 ? 'forte' : model === 60 ? 'medio' : 'fraco' // 1070/1080 | 1060 | 1050 (Ti)
    }
    const series = Math.floor(num / 100)
    const model = num % 100
    if (series === 9) return model >= 70 ? 'medio' : 'fraco' // 970/980 | 950/960
    if (series === 7) return model >= 50 ? 'fraco' : 'muito-fraco' // 750 Ti..780 | 7xx menores
    return 'muito-fraco'
  }
  if ((m = n.match(/\bmx\s*(\d{3})/))) return Number(m[1]) >= 150 ? 'fraco' : 'muito-fraco'
  if ((m = n.match(/\bgt\s*(\d{3,4})/))) return Number(m[1]) === 1030 ? 'fraco' : 'muito-fraco'
  if ((m = n.match(/\bt(\d{3,4})\b/))) {
    const num = Number(m[1])
    return num >= 1000 ? 'medio' : num >= 600 ? 'fraco' : 'muito-fraco' // T1000/T1200 | T600 | T400
  }
  return null
}

function amdTier(n: string): { tier: GraphicsTier; integrated: boolean } | null {
  let m: RegExpMatchArray | null
  const dedicated = (tier: GraphicsTier) => ({ tier, integrated: false })
  const integrated = (tier: GraphicsTier) => ({ tier, integrated: true })
  if (/radeon\s*vii/.test(n)) return dedicated('forte')
  if (/\brx\s*vega\s*(56|64)\b/.test(n)) return dedicated('medio')
  if ((m = n.match(/\brx\s*(\d)(\d)(\d{2})/))) {
    const gen = Number(m[1])
    const model = Number(m[2])
    if (gen === 9) return dedicated('forte') // RX 9060 / 9070
    if (gen >= 6) return dedicated(model >= 6 ? 'forte' : model >= 4 ? 'medio' : 'fraco') // 6600/7600+ | 6400/6500/7500 | 6300
    if (gen === 5) return dedicated(model >= 6 ? 'forte' : model === 5 ? 'medio' : 'fraco') // 5600/5700 | 5500 | 5300
  }
  if ((m = n.match(/\brx\s*(\d{3})\b/))) {
    const num = Number(m[1])
    return dedicated(num >= 570 || (num >= 470 && num < 500) ? 'medio' : 'fraco') // 470/480/570/580/590 | 460/550/560
  }
  if (/\br9\b/.test(n)) return dedicated('fraco')
  if (/\b(r7|r5)\b|\bhd\s*\d{4}/.test(n)) return dedicated('muito-fraco')
  // Vídeo integrado dos Ryzen
  if ((m = n.match(/\b(\d{3})m\b/))) return integrated(Number(m[1]) >= 660 ? 'fraco' : 'muito-fraco') // 680M/760M/780M/890M | 610M
  if ((m = n.match(/vega\s*(\d+)/))) return integrated(Number(m[1]) >= 6 ? 'fraco' : 'muito-fraco')
  if (/radeon.*graphics|radeon\(tm\)\s*graphics/.test(n)) return integrated('fraco')
  return null
}

function intelTier(n: string): { tier: GraphicsTier; integrated: boolean } {
  const m = n.match(/\barc\b.*\b([ab])(\d{3})/)
  if (m) {
    // Arc dedicada: o OpenGL dela rende bem menos que o DirectX, por isso o teto é médio.
    const num = Number(m[2])
    return { tier: num >= 500 ? 'medio' : 'fraco', integrated: false }
  }
  if (/\barc\b/.test(n)) return { tier: 'fraco', integrated: true } // Arc integrada (Core Ultra)
  if (/iris.*xe|\bxe graphics/.test(n)) return { tier: 'fraco', integrated: true }
  return { tier: 'muito-fraco', integrated: true } // UHD, HD, Iris Plus
}

export function classifyGpu(gpu: GpuInfo): GpuVerdict {
  const n = gpu.name.toLowerCase()
  let tier: GraphicsTier | null = null
  let integrated = false
  if (gpu.vendor === 'nvidia') tier = nvidiaTier(n)
  else if (gpu.vendor === 'amd') {
    const r = amdTier(n)
    if (r) ({ tier, integrated } = r)
  } else if (gpu.vendor === 'intel') ({ tier, integrated } = intelTier(n))
  else if (gpu.vendor === 'apple') {
    tier = /\bm\d/.test(n) ? 'fraco' : 'muito-fraco'
    integrated = true
  }
  const known = tier !== null
  if (!tier) {
    // Modelo desconhecido: só a VRAM. Sem ela, o meio-termo seguro (shader leve).
    const v = gpu.vramMb
    tier = v === null ? 'fraco' : v >= 6000 ? 'medio' : v >= 3000 ? 'fraco' : 'muito-fraco'
  }
  // Placa dedicada com pouca memória não segura o perfil da tabela.
  if (!integrated && gpu.vramMb !== null && gpu.vramMb > 0) {
    if (gpu.vramMb < 1800) tier = minTier(tier, 'fraco')
    else if (gpu.vramMb < 5500) tier = minTier(tier, 'medio') // forte pede 6 GB
  }
  return { gpu, tier, integrated, known }
}

const gb = (mb: number): string => `${Math.round(mb / 1024)} GB`

export function classifyHardware(hw: HardwareInfo): HardwareVerdict {
  const verdicts = hw.gpus.filter((g) => !isVirtualAdapter(g.name)).map(classifyGpu)
  const best = verdicts.reduce<GpuVerdict | null>((a, b) => (!a || RANK[b.tier] > RANK[a.tier] || (RANK[b.tier] === RANK[a.tier] && a.integrated && !b.integrated) ? b : a), null)
  const hybrid = verdicts.some((v) => v.integrated) && verdicts.some((v) => !v.integrated)
  const reasons: Reason[] = []

  if (!best) {
    reasons.push({ key: 'hw.noGpu' })
    return { tier: minTier('fraco', ramCap(hw.ramMb, false) ?? 'forte'), gpu: null, hybrid: false, reasons }
  }

  let tier = best.tier
  const gpuParams = { name: best.gpu.name, vram: best.gpu.vramMb ? gb(best.gpu.vramMb) : '' }
  reasons.push({ key: best.integrated ? 'hw.gpuIntegrated' : best.gpu.vramMb ? 'hw.gpuDedicatedVram' : 'hw.gpuDedicated', params: gpuParams })

  const cap = ramCap(hw.ramMb, best.integrated)
  if (cap && RANK[cap] < RANK[tier]) {
    tier = cap
    reasons.push({ key: best.integrated ? 'hw.ramSharedCap' : 'hw.ramCap', params: { ram: gb(hw.ramMb) }, tier: cap })
  }
  const cpuCap: GraphicsTier | null = hw.threads <= 2 ? 'muito-fraco' : hw.threads <= 4 ? 'medio' : null
  if (cpuCap && RANK[cpuCap] < RANK[tier]) {
    tier = cpuCap
    reasons.push({ key: 'hw.cpuCap', params: { threads: hw.threads }, tier: cpuCap })
  }
  if (!best.known) reasons.push({ key: 'hw.unknownModel' })
  return { tier, gpu: best, hybrid, reasons }
}

/** Teto pela RAM total. Com vídeo integrado, a RAM também é a memória de vídeo. */
function ramCap(ramMb: number, integrated: boolean): GraphicsTier | null {
  const gib = ramMb / 1024
  if (gib < 5) return 'muito-fraco'
  if (gib < 7) return 'fraco'
  if (gib < 11) return integrated ? 'muito-fraco' : 'medio'
  return null
}

// ---------------------------------------------------------------- arquivos .properties (Iris)

/**
 * Lê um .properties do Java (o formato do iris.properties e dos .txt de opções de shader).
 * Aceita "chave=valor", "chave:valor", comentários com # ou ! e linhas continuadas com \.
 */
export function parseProperties(text: string): Map<string, string> {
  const out = new Map<string, string>()
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/^\s+/, '')
    if (!line || line.startsWith('#') || line.startsWith('!')) continue
    while (/(^|[^\\])(\\\\)*\\$/.test(line) && i + 1 < lines.length) line = line.slice(0, -1) + lines[++i].replace(/^\s+/, '')
    const m = line.match(/^((?:\\.|[^=:\s\\])*)\s*[=:\s]\s*(.*)$/) ?? [line, line, '']
    out.set(unescapeProp(m[1]), unescapeProp(m[2]))
  }
  return out
}

function unescapeProp(s: string): string {
  return s.replace(/\\u([0-9a-fA-F]{4})|\\(.)/g, (_, hex: string | undefined, ch: string | undefined) => {
    if (hex) return String.fromCharCode(parseInt(hex, 16))
    return ch === 't' ? '\t' : ch === 'n' ? '\n' : ch === 'r' ? '\r' : ch === 'f' ? '\f' : (ch ?? '')
  })
}

/** O Java lê .properties em ISO-8859-1: fora do ASCII vai como \uXXXX. */
function escapeProp(s: string, key: boolean): string {
  let out = ''
  for (const [i, ch] of [...s].entries()) {
    const code = ch.codePointAt(0)!
    if (ch === '\\') out += '\\\\'
    else if (ch === '\n') out += '\\n'
    else if (ch === '\r') out += '\\r'
    else if (ch === '\t') out += '\\t'
    else if ((key || i === 0) && (ch === ' ' || ch === '=' || ch === ':' || ch === '#' || ch === '!')) out += `\\${ch}`
    else if (code < 0x20 || code > 0x7e) {
      const units = code > 0xffff ? String.fromCodePoint(code) : ch
      for (let j = 0; j < units.length; j++) out += `\\u${units.charCodeAt(j).toString(16).padStart(4, '0')}`
    } else out += ch
  }
  return out
}

/** Troca (ou acrescenta) chaves num .properties, mantendo o resto do arquivo como está. */
export function setProperties(text: string, values: Record<string, string>): string {
  const pending = new Map(Object.entries(values))
  const lines = text ? text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []
  const out = lines.map((line) => {
    const trimmed = line.replace(/^\s+/, '')
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) return line
    const key = [...parseProperties(trimmed).keys()][0]
    if (key === undefined || !pending.has(key)) return line
    const v = pending.get(key)!
    pending.delete(key)
    return `${escapeProp(key, true)}=${escapeProp(v, false)}`
  })
  for (const [k, v] of pending) out.push(`${escapeProp(k, true)}=${escapeProp(v, false)}`)
  return `${out.join('\n')}\n`
}

export function writeProperties(values: Record<string, string>, comment?: string): string {
  return setProperties(comment ? `# ${comment}` : '', values)
}

// ---------------------------------------------------------------- perfis de shader

/**
 * Valores de um perfil definido no shaders.properties do shader ("profile.LOW = OPCAO=valor !OUTRA ...").
 * O resultado é o que o Iris guarda no <shader>.zip.txt: "OPCAO=valor", "OUTRA=false", "TERCEIRA=true".
 * Perfis podem incluir outros ("profile.MEDIUM = profile.LOW SOMBRA=2"). null = perfil não existe.
 */
export function shaderProfileOptions(propertiesText: string, profile: string): Record<string, string> | null {
  const props = parseProperties(propertiesText)
  const expand = (name: string, seen: Set<string>): Record<string, string> | null => {
    const raw = props.get(`profile.${name}`)
    if (raw === undefined || seen.has(name)) return raw === undefined ? null : {}
    seen.add(name)
    const out: Record<string, string> = {}
    for (const token of raw.split(/\s+/).filter(Boolean)) {
      if (token.startsWith('profile.')) Object.assign(out, expand(token.slice(8), seen) ?? {})
      else if (/^!?program\./.test(token)) continue // liga/desliga programas: o Iris aplica isso pelo perfil, não pelo .txt
      else if (token.startsWith('!')) out[token.slice(1)] = 'false'
      else {
        const m = token.match(/^([^=:]+)[=:](.*)$/)
        if (m) out[m[1]] = m[2]
        else out[token] = 'true'
      }
    }
    return out
  }
  return expand(profile, new Set())
}

// ---------------------------------------------------------------- decisão

export interface TierPolicy {
  /** Nome do arquivo do shader dentro de shaderpacks/. */
  shader: string
  profile: string
  /** false = deixa o shader escolhido, mas desligado (o jogador liga no jogo se quiser). */
  enabled: boolean
  renderDistance?: number
}

/** O que o launcher gravou da última vez (instância/.mirai-graphics.json). */
export interface GraphicsRecord {
  choice: GraphicsChoice
  tier: GraphicsTier
  shaderPack: string
  enabled: boolean
  profile: string
  /** Opções gravadas no <shader>.txt. */
  options: Record<string, string>
  policyKey: string
  /** O jogador mexeu nos shaders dentro do jogo: o launcher não sobrescreve mais (só se ele pedir). */
  customized: boolean
  /** Botão "Restaurar recomendado": aplica de novo na próxima abertura, mesmo com ajustes do jogador. */
  force?: boolean
  renderDistanceDone?: boolean
  appliedAt: number
}

export interface IrisState {
  shaderPack: string
  enabled: boolean
}

export const policyKey = (p: TierPolicy): string => `${p.shader}|${p.profile}|${p.enabled}`

/** Nome do arquivo sem extensão e sem versão: "ComplementaryReimagined_r5.10.1.zip" -> "complementaryreimagined". */
export function packBaseName(file: string): string {
  // Tira todo trecho que começa com número (com "v" ou "r" na frente), onde quer que esteja:
  // "Cataclysm Reimagined v1.3.5 for NeoForge", "LowOnFire v26.2§8", "waystones_update_7".
  return file
    .replace(/\.zip$/i, '')
    .replace(/(?<![a-z])[vr]?\d[\w.+§-]*/gi, '')
    .replace(/[^a-z]/gi, '')
    .toLowerCase()
}

/**
 * O jogador mudou algo depois da última aplicação? O Iris regrava o .txt a cada carregamento só com o
 * que difere do padrão do shader, então opção gravada que sumiu não conta; opção nova ou valor
 * diferente conta, e o .txt vazio (botão "Redefinir" do Iris) também.
 */
export function userChangedShaders(record: GraphicsRecord, iris: IrisState, txt: Record<string, string> | null): boolean {
  if (iris.shaderPack !== record.shaderPack || iris.enabled !== record.enabled) return true
  if (!txt) return Object.keys(record.options).length > 0
  const keys = Object.keys(txt)
  if (keys.length === 0 && Object.keys(record.options).length > 0) return true
  return keys.some((k) => record.options[k] !== txt[k])
}

export type ShaderPlan =
  | { action: 'apply'; reason: Reason }
  | { action: 'keep'; reason: Reason; customized: boolean }
  | { action: 'migrate'; from: string; to: string }

export interface ShaderPlanInput {
  choice: GraphicsChoice
  tier: GraphicsTier
  policy: TierPolicy
  record: GraphicsRecord | null
  /** null = não há iris.properties. */
  iris: IrisState | null
  /** Opções atuais do .txt do shader da última aplicação (null = arquivo não existe). */
  txt: Record<string, string> | null
  /** Arquivos presentes em shaderpacks/. */
  available: string[]
}

export function planShaders(input: ShaderPlanInput): ShaderPlan {
  const { choice, tier, policy, record, iris, txt, available } = input
  // O shader escolhido sumiu porque o pack atualizou a versão: segue para a versão nova do mesmo shader.
  const migration = (): ShaderPlan | null => {
    if (!iris?.shaderPack || available.includes(iris.shaderPack)) return null
    const base = packBaseName(iris.shaderPack)
    const to = available.find((f) => packBaseName(f) === base)
    return to ? { action: 'migrate', from: iris.shaderPack, to } : null
  }

  if (!record) {
    if (!iris) return { action: 'apply', reason: { key: 'shaderWhy.first' } }
    if (choice === 'auto' && iris.shaderPack !== '') {
      return migration() ?? { action: 'keep', reason: { key: 'shaderWhy.playerHad' }, customized: true }
    }
    return { action: 'apply', reason: { key: 'shaderWhy.first' } }
  }
  if (record.force) return { action: 'apply', reason: { key: 'shaderWhy.restore' } }
  if (record.choice !== choice) return { action: 'apply', reason: { key: 'shaderWhy.choiceChanged' } }
  if (!iris) return { action: 'apply', reason: { key: 'shaderWhy.irisMissing' } }

  const customized = record.customized || userChangedShaders(record, iris, txt)
  if (customized) return migration() ?? { action: 'keep', reason: { key: 'shaderWhy.customized' }, customized: true }
  if (record.tier !== tier) return { action: 'apply', reason: { key: 'shaderWhy.tierChanged', tier } }
  if (record.policyKey !== policyKey(policy)) return { action: 'apply', reason: { key: 'shaderWhy.packChanged' } }
  return { action: 'keep', reason: { key: 'shaderWhy.applied' }, customized: false }
}

// ---------------------------------------------------------------- options.txt do Minecraft

export function readOption(text: string, key: string): string | null {
  for (const line of text.split(/\r?\n/)) if (line.startsWith(`${key}:`)) return line.slice(key.length + 1)
  return null
}

export function setOption(text: string, key: string, value: string): string {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').filter((l, i, a) => l !== '' || i < a.length - 1)
  const i = lines.findIndex((l) => l.startsWith(`${key}:`))
  if (i >= 0) lines[i] = `${key}:${value}`
  else lines.push(`${key}:${value}`)
  return `${lines.join('\n')}\n`
}

function readList(text: string, key: string): string[] | null {
  const raw = readOption(text, key)
  if (raw === null) return null
  try {
    const v: unknown = JSON.parse(raw)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export interface ResourcePackResult {
  text: string
  offered: string[]
  added: string[]
  renamed: Array<[string, string]>
}

/** pack_format dos texture packs em cada versão do Minecraft que o launcher instala. */
const RESOURCE_PACK_FORMAT: Record<string, number> = { '1.21': 34, '1.21.1': 34 }

export function resourcePackFormat(minecraft: string): number | null {
  return RESOURCE_PACK_FORMAT[minecraft] ?? null
}

/**
 * O pack.mcmeta declara a versão para a qual o pack foi feito (pack_format, ou a faixa supported_formats
 * como número, [min, max] ou {min_inclusive, max_inclusive}). Mesma regra do jogo. Ilegível = compatível
 * (o próprio jogo recusa o pack, e não há o que ajustar).
 */
export function isPackCompatible(mcmeta: string, format: number): boolean {
  try {
    const pack = (JSON.parse(mcmeta.replace(/^\uFEFF/, '')) as { pack?: Record<string, unknown> }).pack ?? {}
    const sf = pack.supported_formats
    let range: [number, number] | null = null
    if (typeof sf === 'number') range = [sf, sf]
    else if (Array.isArray(sf) && sf.length === 2) range = [Number(sf[0]), Number(sf[1])]
    else if (sf && typeof sf === 'object') {
      const o = sf as { min_inclusive?: unknown; max_inclusive?: unknown }
      range = [Number(o.min_inclusive), Number(o.max_inclusive)]
    } else if (typeof pack.pack_format === 'number') range = [pack.pack_format, pack.pack_format]
    if (!range || range.some((n) => !Number.isFinite(n))) return true
    return format >= range[0] && format <= range[1]
  } catch {
    return true
  }
}

/**
 * Liga os texture packs padrão do modpack no options.txt, uma vez cada. O que o jogador já desligou
 * não volta; o que trocou de versão (nome do arquivo) troca no lugar. `baseList` é a lista inicial
 * quando o jogo ainda não gravou nenhuma.
 * Só os packs feitos para outra versão (`incompatible`) entram em incompatibleResourcePacks: sem isso o
 * jogo os descarta. Um pack compatível nessa lista é retirado dela pelo jogo e fica desligado naquela
 * abertura (o jogo tira da lista mas não liga), por isso ele não pode ir para lá.
 */
export function applyResourcePacks(
  text: string,
  packs: string[],
  offered: string[],
  baseList: string[],
  incompatible: ReadonlySet<string> = new Set()
): ResourcePackResult {
  const current = readList(text, 'resourcePacks')
  const list = current ?? [...baseList]
  const accepted = readList(text, 'incompatibleResourcePacks') ?? []
  const offeredSet = new Set(offered)
  const added: string[] = []
  const renamed: Array<[string, string]> = []
  for (const file of packs) {
    const id = `file/${file}`
    const base = packBaseName(file)
    if (list.includes(id)) {
      offeredSet.add(base)
      continue
    }
    const old = list.findIndex((x) => x.startsWith('file/') && packBaseName(x.slice(5)) === base)
    if (old >= 0) {
      renamed.push([list[old], id])
      list[old] = id
    } else if (!offeredSet.has(base)) {
      list.push(id)
      added.push(id)
    } else continue
    offeredSet.add(base)
  }
  // Os do pack: só os de outra versão ficam marcados (o nome antigo de um renomeado sai também).
  const before = JSON.stringify(accepted)
  const ours = new Set(packs.map((f) => `file/${f}`))
  const stale = new Set(renamed.map(([from]) => from))
  const nextAccepted = accepted.filter((id) => !stale.has(id) && !(ours.has(id) && !incompatible.has(id.slice(5))))
  for (const file of packs) {
    const id = `file/${file}`
    if (incompatible.has(file) && list.includes(id) && !nextAccepted.includes(id)) nextAccepted.push(id)
  }
  const acceptedChanged = JSON.stringify(nextAccepted) !== before
  let out = text
  if (added.length || renamed.length) out = setOption(out, 'resourcePacks', JSON.stringify(list))
  if (acceptedChanged) out = setOption(out, 'incompatibleResourcePacks', JSON.stringify(nextAccepted))
  return { text: out, offered: [...offeredSet], added, renamed }
}
