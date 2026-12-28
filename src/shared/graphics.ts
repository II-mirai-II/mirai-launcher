/**
 * Gráficos automáticos do modpack: quanto o PC aguenta e qual preset (shader, perfil e opções de vídeo) usar.
 * Tudo aqui é puro (sem disco, sem Electron) para dar para testar; quem lê o hardware e grava os
 * arquivos é src/main/hardware.ts e src/main/graphics.ts. As notas de placa e processador ficam em
 * hardware-score.ts.
 */

import { cpuScore, gpuScore, scoreFromThreads, scoreFromVram } from './hardware-score'
import type { MessageKey, Params } from './i18n'

/** Níveis de gráficos, do mais bonito ao mais leve. Cada um é um preset do pack (client.presets). */
export type GraphicsPreset = 'ultra' | 'alto' | 'medio' | 'baixo' | 'muito-baixo' | 'minimo'
/** O que o jogador escolheu no launcher: "auto" segue a análise do PC. */
export type GraphicsChoice = 'auto' | GraphicsPreset
/** Faixas do launcher até a 2.3 (e do client.graphics dos packs antigos). */
export type GraphicsTier = 'forte' | 'medio' | 'fraco' | 'muito-fraco'

export const GRAPHICS_PRESETS: GraphicsPreset[] = ['ultra', 'alto', 'medio', 'baixo', 'muito-baixo', 'minimo']
export const GRAPHICS_TIERS: GraphicsTier[] = ['forte', 'medio', 'fraco', 'muito-fraco']
/** Nome de cada preset na tela (chave de tradução). */
export const PRESET_KEY = {
  ultra: 'preset.ultra',
  alto: 'preset.alto',
  medio: 'preset.medio',
  baixo: 'preset.baixo',
  'muito-baixo': 'preset.muitoBaixo',
  minimo: 'preset.minimo'
} as const satisfies Record<GraphicsPreset, MessageKey>

/** Faixa antiga -> preset equivalente (escolha salva no config e pack sem client.presets). */
export const LEGACY_TIER_PRESET: Record<GraphicsTier, GraphicsPreset> = { forte: 'alto', medio: 'medio', fraco: 'muito-baixo', 'muito-fraco': 'minimo' }
/** Preset -> faixa antiga que o pack sem client.presets usa no lugar. */
export const PRESET_LEGACY_TIER: Record<GraphicsPreset, GraphicsTier> = {
  ultra: 'forte',
  alto: 'forte',
  medio: 'medio',
  baixo: 'fraco',
  'muito-baixo': 'fraco',
  minimo: 'muito-fraco'
}

/** Frase traduzível: `preset`, quando presente, vira o nome traduzido do nível no parâmetro {preset}. */
export interface Reason {
  key: MessageKey
  params?: Params
  preset?: GraphicsPreset
}

export function reasonText(r: Reason, tr: (key: MessageKey, params?: Params) => string): string {
  return tr(r.key, r.preset ? { ...r.params, preset: tr(PRESET_KEY[r.preset]) } : r.params)
}

/** 0 = mínimo ... 5 = ultra. */
export const PRESET_RANK: Record<GraphicsPreset, number> = { minimo: 0, 'muito-baixo': 1, baixo: 2, medio: 3, alto: 4, ultra: 5 }
const byRank = (r: number): GraphicsPreset => GRAPHICS_PRESETS.find((p) => PRESET_RANK[p] === Math.max(0, Math.min(5, r))) ?? 'minimo'
export const minPreset = (a: GraphicsPreset, b: GraphicsPreset): GraphicsPreset => byRank(Math.min(PRESET_RANK[a], PRESET_RANK[b]))

export function isGraphicsPreset(v: unknown): v is GraphicsPreset {
  return GRAPHICS_PRESETS.includes(v as GraphicsPreset)
}

export function isGraphicsChoice(v: unknown): v is GraphicsChoice {
  return v === 'auto' || isGraphicsPreset(v)
}

/** Escolha salva por um launcher antigo ("forte", "fraco"...) -> escolha atual. Inválida -> auto. */
export function normalizeGraphicsChoice(v: unknown): GraphicsChoice {
  if (isGraphicsChoice(v)) return v
  if (GRAPHICS_TIERS.includes(v as GraphicsTier)) return LEGACY_TIER_PRESET[v as GraphicsTier]
  return 'auto'
}

// ---------------------------------------------------------------- hardware

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'other'

export interface GpuInfo {
  name: string
  vendor: GpuVendor
  /** Memória de vídeo dedicada em MB; null quando o sistema não informa. */
  vramMb: number | null
}

export interface DisplayInfo {
  /** Pixels físicos do monitor principal. */
  width: number
  height: number
  refreshHz: number
}

export interface HardwareInfo {
  gpus: GpuInfo[]
  ramMb: number
  /** Threads lógicas do processador. */
  threads: number
  cpu: string
  /** Monitor principal (null = não deu para ler). */
  display?: DisplayInfo | null
  /** Há bateria: é notebook. */
  battery?: boolean
  /** Medição do launcher para uma placa fora da tabela (só vale para a placa de mesmo nome). */
  benchmark?: { gpu: string; score: number } | null
}

export interface GpuVerdict {
  gpu: GpuInfo
  /** Nota na escala GTX 1060 = 100 (null = modelo fora da tabela). */
  score: number | null
  integrated: boolean
  laptop: boolean
  /** false = modelo que a tabela não conhece. */
  known: boolean
}

export interface HardwareVerdict {
  /** Preset do shader e da parte gráfica. */
  preset: GraphicsPreset
  /** Preset da distância de renderização e das entidades (o processador pode baixar). */
  detailPreset: GraphicsPreset
  /** O que o processador segura sozinho. */
  cpuPreset: GraphicsPreset
  /** Teto pela memória de vídeo e pela RAM (null = sem teto). */
  memoryCap: GraphicsPreset | null
  /** A placa usada na decisão (a melhor do PC). */
  gpu: GpuVerdict | null
  /** Há vídeo integrado e dedicado: o jogo precisa ser mandado para a dedicada. */
  hybrid: boolean
  laptop: boolean
  scores: {
    /** Nota da placa; null = sem placa reconhecida nem estimativa. */
    gpu: number | null
    /** Nota depois de descontar resolução, Hz e bateria: é ela que escolhe o preset. */
    budget: number
    cpu: number
    source: 'table' | 'benchmark' | 'vram' | 'none'
  }
  /** Quanto o monitor pesa (1080p = 1). */
  displayFactor: number
  /** Hz do monitor (60 quando não deu para ler). */
  hz: number
  /** Monitor de 120 Hz ou mais. */
  highRefresh: boolean
  /** A placa não está na tabela e o PC não é híbrido: vale medir no launcher. */
  needsBenchmark: boolean
  /** Frases curtas para mostrar ao jogador. */
  reasons: Reason[]
}

/** O que a conta de FPS precisa saber do PC. */
export type PcPower = Pick<HardwareVerdict, 'cpuPreset' | 'displayFactor' | 'highRefresh' | 'hz' | 'laptop' | 'scores'>

/**
 * Nível pela medição do modpack neste PC, antes dos tetos de memória e processador. `reaches` = ele entrega os quadros
 * do monitor; false = é só o mais perto que dá. null = sem medição: vale a tabela de notas.
 */
export type MeasuredLevel = (pc: PcPower) => { level: GraphicsPreset; reaches: boolean } | null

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

export function classifyGpu(gpu: GpuInfo): GpuVerdict {
  const s = gpuScore(gpu)
  return { gpu, score: s.score, integrated: s.integrated, laptop: s.laptop, known: s.score !== null }
}

/**
 * Nota (GTX 1060 = 100, já descontada a resolução) -> preset do shader. As faixas têm folga entre si:
 * ultra = RTX 4070 / RX 7800 XT para cima; alto = RTX 3060 / 4060 / RX 7600; médio = GTX 1660 / RTX 2060 /
 * RX 6600; baixo = GTX 1650 / 1060 / RX 580; muito baixo = GTX 1050 Ti / Radeon 780M; mínimo = vídeo integrado comum.
 */
export const BUDGET_STEPS: Array<[number, GraphicsPreset]> = [
  [320, 'ultra'],
  [175, 'alto'],
  [105, 'medio'],
  [70, 'baixo'],
  [45, 'muito-baixo']
]

export function presetForBudget(budget: number): GraphicsPreset {
  return BUDGET_STEPS.find(([min]) => budget >= min)?.[1] ?? 'minimo'
}

/** Processador (i5-8400 = 100) -> o preset de distância e entidades que ele segura. */
export function presetForCpu(score: number, threads: number): GraphicsPreset {
  let p: GraphicsPreset = score >= 115 && threads >= 8 ? 'ultra' : score >= 90 ? 'alto' : score >= 75 ? 'medio' : score >= 60 ? 'baixo' : score >= 45 ? 'muito-baixo' : 'minimo'
  if (threads <= 2) p = 'minimo'
  else if (threads <= 4) p = minPreset(p, 'baixo')
  return p
}

/** Placa dedicada com pouca memória não segura o perfil: o shader com sombras e o pack de texturas ocupam VRAM. */
function vramCap(vramMb: number | null, integrated: boolean): GraphicsPreset | null {
  if (integrated || vramMb === null || vramMb <= 0) return null
  const gib = vramMb / 1024
  return gib < 1.8 ? 'muito-baixo' : gib < 3.5 ? 'baixo' : gib < 5.5 ? 'medio' : gib < 7.5 ? 'alto' : null
}

/** Teto pela RAM total. Com vídeo integrado, a RAM também é a memória de vídeo. */
function ramCap(ramMb: number, integrated: boolean): GraphicsPreset | null {
  const gib = ramMb / 1024
  if (gib < 5) return 'minimo'
  if (gib < 7) return 'muito-baixo'
  if (gib < 11) return integrated ? 'muito-baixo' : 'medio'
  return null
}

const FULL_HD = 1920 * 1080
/** Monitor rápido. O Windows chama de 119 Hz os 119,88 de muitos monitores de 120. */
const HIGH_REFRESH_HZ = 119
export const isHighRefresh = (d: DisplayInfo): boolean => d.refreshHz >= HIGH_REFRESH_HZ
/** Valor do Minecraft para "sem limite de FPS" (o máximo do controle). */
export const FPS_UNLIMITED = 260
/**
 * Folga no nível para monitor rápido. Medido numa GTX 1660 (nota 112) em 1080p, em floresta densa: o tempo da placa
 * nos quadros pesados (p95) foi 4,0 ms no POTATO, 4,8 no VERYLOW, 6,8 no LOW, 10,0 no MEDIUM e 10,6 no HIGH.
 * Para 140 FPS cabem 7,1 ms: ela segura o LOW (médio) por pouco, e não o MEDIUM (alto).
 */
const HIGH_REFRESH_FACTOR = 0.95
const gb = (mb: number): string => `${Math.round(mb / 1024)} GB`
const round = (n: number): number => Math.round(n)

/** Quanto o shader custa a mais no monitor (1080p = 1). O custo cresce um pouco menos que os pixels. */
export function displayFactor(display: DisplayInfo | null | undefined): number {
  if (!display || display.width <= 0 || display.height <= 0) return 1
  const ratio = Math.min(4.5, Math.max(0.6, (display.width * display.height) / FULL_HD))
  return ratio ** 0.75
}

export function classifyHardware(hw: HardwareInfo, measured?: MeasuredLevel): HardwareVerdict {
  const verdicts = hw.gpus.filter((g) => !isVirtualAdapter(g.name)).map(classifyGpu)
  const effective = (v: GpuVerdict): number => v.score ?? scoreFromVram(v.gpu.vramMb) ?? 0
  const best = verdicts.reduce<GpuVerdict | null>(
    (a, b) => (!a || effective(b) > effective(a) || (effective(b) === effective(a) && a.integrated && !b.integrated) ? b : a),
    null
  )
  const hybrid = verdicts.some((v) => v.integrated) && verdicts.some((v) => !v.integrated)
  const reasons: Reason[] = []

  // ---- placa de vídeo
  let gpuNote: number | null = null
  let source: HardwareVerdict['scores']['source'] = 'none'
  let needsBenchmark = false
  if (!best) {
    reasons.push({ key: 'hw.noGpu' })
  } else {
    const params = { name: best.gpu.name, vram: best.gpu.vramMb ? gb(best.gpu.vramMb) : '' }
    reasons.push({ key: best.integrated ? 'hw.gpuIntegrated' : best.gpu.vramMb ? 'hw.gpuDedicatedVram' : 'hw.gpuDedicated', params })
    if (best.score !== null) {
      gpuNote = best.score
      source = 'table'
    } else if (hw.benchmark && hw.benchmark.gpu === best.gpu.name) {
      gpuNote = hw.benchmark.score
      source = 'benchmark'
      reasons.push({ key: 'hw.benchmarked', params: { score: round(gpuNote) } })
    } else {
      gpuNote = scoreFromVram(best.gpu.vramMb)
      source = gpuNote === null ? 'none' : 'vram'
      needsBenchmark = !hybrid
      reasons.push({ key: gpuNote === null ? 'hw.unknownNoVram' : 'hw.unknownModel' })
    }
  }
  // Sem nota nenhuma: o meio-termo seguro (shader no mínimo da escala, ligado).
  let budget = gpuNote ?? 60
  if (gpuNote !== null && source !== 'benchmark') reasons.push({ key: 'hw.gpuScore', params: { score: round(gpuNote) } })

  // ---- monitor
  const factor = displayFactor(hw.display)
  if (hw.display && Math.abs(factor - 1) > 0.05) {
    budget /= factor
    reasons.push({ key: factor > 1 ? 'hw.displayHeavy' : 'hw.displayLight', params: { res: `${hw.display.width}×${hw.display.height}` } })
  }
  const highRefresh = Boolean(hw.display && isHighRefresh(hw.display))
  if (highRefresh) budget *= HIGH_REFRESH_FACTOR
  const hz = hw.display?.refreshHz || 60
  const laptop = Boolean(hw.battery) || Boolean(best?.laptop)
  if (hw.battery) {
    // Notebook esquenta e baixa o clock em sessões longas; na bateria cai mais ainda.
    budget *= 0.9
    reasons.push({ key: 'hw.battery' })
  }

  const cpu = cpuScore(hw.cpu).score ?? scoreFromThreads(hw.threads)
  const cpuPreset = presetForCpu(cpu, hw.threads)
  const power: PcPower = { cpuPreset, displayFactor: factor, highRefresh, hz, laptop, scores: { gpu: gpuNote, budget: round(budget), cpu: round(cpu), source } }

  // ---- o nível: pelos quadros medidos no modpack ou, em pack sem medição, pela nota
  const byFrames = gpuNote === null ? null : (measured?.(power) ?? null)
  let preset = byFrames?.level ?? presetForBudget(budget)
  if (byFrames) reasons.push({ key: byFrames.reaches ? 'hw.goal' : 'hw.goalClose', params: { hz: round(hz) } })
  else if (highRefresh) reasons.push({ key: 'hw.highRefresh', params: { hz: round(hz) } })

  // ---- tetos: VRAM e RAM
  const vcap = best ? vramCap(best.gpu.vramMb, best.integrated) : null
  if (vcap && PRESET_RANK[vcap] < PRESET_RANK[preset]) {
    preset = vcap
    reasons.push({ key: 'hw.vramCap', params: { vram: gb(best!.gpu.vramMb!) }, preset: vcap })
  }
  const rcap = ramCap(hw.ramMb, best?.integrated ?? false)
  if (rcap && PRESET_RANK[rcap] < PRESET_RANK[preset]) {
    preset = rcap
    reasons.push({ key: best?.integrated ? 'hw.ramSharedCap' : 'hw.ramCap', params: { ram: gb(hw.ramMb) }, preset: rcap })
  }

  // ---- processador: limita distância e entidades; o shader (que desenha o terreno de novo para as sombras)
  // fica no máximo um degrau acima do que o processador segura.
  const shaderCap = byRank(PRESET_RANK[cpuPreset] + 1)
  if (PRESET_RANK[shaderCap] < PRESET_RANK[preset]) {
    preset = shaderCap
    reasons.push({ key: 'hw.cpuShaderCap', params: { threads: hw.threads }, preset: shaderCap })
  }
  const detailPreset = minPreset(preset, cpuPreset)
  if (detailPreset !== preset) reasons.push({ key: 'hw.cpuDetailCap', params: { threads: hw.threads }, preset: detailPreset })

  return {
    ...power,
    preset,
    detailPreset,
    memoryCap: vcap && rcap ? minPreset(vcap, rcap) : (vcap ?? rcap),
    gpu: best,
    hybrid,
    needsBenchmark,
    reasons
  }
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

/** O que um preset aplica, já com o nome do arquivo do shader (o launcher monta a partir do manifesto). */
export interface PresetPolicy {
  /** Nome do arquivo do shader dentro de shaderpacks/. */
  shader: string
  /** Vazio = o shader não tem perfis: valem só as shaderOptions. */
  profile: string
  /** false = deixa o shader escolhido, mas desligado (o jogador liga no jogo se quiser). */
  enabled: boolean
  /** Opções do shader por cima do perfil. */
  shaderOptions: Record<string, string>
  /** Linhas do options.txt (valor como fica no arquivo). */
  options: Record<string, string>
  /** Opções do config/sodium-options.json, por caminho ("quality.leaves_quality"). */
  sodium: Record<string, string>
}

/** O que o launcher gravou da última vez (instância/.mirai-graphics.json). */
export interface GraphicsRecord {
  choice: GraphicsChoice
  /** Preset aplicado (ou, num registro de launcher antigo, a faixa: forte/medio/fraco/muito-fraco). */
  tier: GraphicsPreset | GraphicsTier
  /** Shader escolhido no launcher (id do catálogo). Ausente = o recomendado, o único até a 2.5.6. */
  shaderId?: string
  shaderPack: string
  /** O que o preset pediu (ligado ou não); se o iris.properties diferir, foi o jogador. */
  enabled: boolean
  profile: string
  /** Opções do shader que o preset pediu (perfil + opções extras), sem as do jogador. */
  options: Record<string, string>
  /** O mesmo para os outros shaders já usados (id -> opções): na volta a um deles, os ajustes do jogador continuam. */
  others?: Record<string, Record<string, string>>
  policyKey: string
  /** O jogador mexeu nos shaders dentro do jogo (só para mostrar na tela). */
  customized: boolean
  /** Botão "Restaurar recomendado": aplica de novo na próxima abertura, mesmo com ajustes do jogador. */
  force?: boolean
  /** O jogador voltou ao shader do launcher na página Shaders: troca na próxima abertura, sem mexer no vídeo. */
  reshade?: boolean
  /** Distância de renderização escolhida na página Horizontes: vale uma vez, por cima da que ele tinha no jogo. */
  redistance?: boolean
  /** A distância que o jogador tinha posto no jogo antes do horizonte: volta quando ele desligar. */
  ownDistance?: string
  renderDistanceDone?: boolean
  appliedAt: number
  /** Opções de vídeo que o preset pediu na última aplicação ("options:renderDistance", "sodium:quality.leaves_quality"). */
  video?: Record<string, string>
  /** Preset e versão das opções de vídeo aplicadas. */
  videoKey?: string
}

export interface IrisState {
  shaderPack: string
  enabled: boolean
}

export const policyKey = (p: PresetPolicy): string => `${p.shader}|${p.profile}|${p.enabled}|${JSON.stringify(sortObject(p.shaderOptions))}`
export const videoKey = (preset: GraphicsPreset, detail: GraphicsPreset, p: PresetPolicy, values: Record<string, string>): string =>
  `${preset}/${detail}|${JSON.stringify(sortObject(values))}|${p.shader}`

function sortObject(o: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
}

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
 * Opções do shader que o jogador mudou depois da última aplicação. O Iris regrava o .txt a cada carregamento
 * só com o que difere do padrão do shader: opção gravada que sumiu não conta; opção nova ou valor diferente conta.
 */
export function playerShaderOptions(applied: Record<string, string>, txt: Record<string, string> | null): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(txt ?? {})) if (applied[k] !== v) out[k] = v
  return out
}

/**
 * O shader do registro foi aplicado pelo launcher? Launchers até a 2.5.0 também gravavam ali o shader do jogador
 * (com a chave vazia ou a de outro shader) e, na abertura seguinte, o trocavam pelo do pack.
 */
export const appliedByLauncher = (record: GraphicsRecord): boolean => record.shaderPack !== '' && record.policyKey.startsWith(`${record.shaderPack}|`)

/** O jogador mudou algo nos shaders depois da última aplicação? */
export function userChangedShaders(record: GraphicsRecord, iris: IrisState, txt: Record<string, string> | null): boolean {
  if (iris.shaderPack !== record.shaderPack || iris.enabled !== record.enabled) return true
  return Object.keys(playerShaderOptions(record.options, txt)).length > 0
}

export type ShaderPlan =
  | {
      action: 'apply'
      reason: Reason
      /** Opções do jogador que continuam por cima do preset. */
      keep: Record<string, string>
      /** O jogador ligou ou desligou os shaders: fica como ele deixou (null = segue o preset). */
      keepEnabled: boolean | null
    }
  | {
      action: 'keep'
      reason: Reason
      customized: boolean
    }
  | { action: 'migrate'; from: string; to: string }

export interface ShaderPlanInput {
  choice: GraphicsChoice
  preset: GraphicsPreset
  policy: PresetPolicy
  record: GraphicsRecord | null
  /** null = não há iris.properties. */
  iris: IrisState | null
  /** Opções atuais do .txt do shader da última aplicação (null = arquivo não existe). */
  txt: Record<string, string> | null
  /** Shaders presentes em shaderpacks/ (zips e pastas, como o Iris lista). */
  available: string[]
  /** O jogador escolheu outro shader na página Shaders do launcher desde a última aplicação. */
  shaderChanged?: boolean
  /** Voltando a um shader já usado: os ajustes que o jogador fez nele. */
  returning?: Record<string, string>
}

/**
 * Decide o que fazer com o shader. O preset novo vale quando o nível ou o pack mudam, mas cada opção que o
 * jogador mudou no jogo continua como ele deixou. Escolher outro nível no launcher aplica o preset inteiro.
 *
 * Um shader que o jogador escolheu no jogo nunca é trocado, ligado nem desligado pelo launcher: outro nível só muda as
 * opções de vídeo. Para voltar ao do launcher, escolher um shader na página Shaders ou "Restaurar recomendado".
 */
export function planShaders(input: ShaderPlanInput): ShaderPlan {
  const { choice, preset, policy, record, iris, txt, available, shaderChanged = false, returning = {} } = input
  const full = (key: MessageKey, extra?: Partial<Reason>, keep: Record<string, string> = {}): ShaderPlan => ({ action: 'apply', reason: { key, ...extra }, keep, keepEnabled: null })
  const current = iris?.shaderPack ?? ''
  const gone = current !== '' && !available.includes(current)
  /** Shader do jogador: nem o que o launcher aplicou, nem o do preset. */
  const ours = record !== null && appliedByLauncher(record) && current === record.shaderPack
  const isPolicy = packBaseName(current) === packBaseName(policy.shader)
  const choiceChanged = record !== null && record.choice !== choice
  // O shader escolhido sumiu porque o pack atualizou a versão: segue para a versão nova do mesmo shader.
  const migration = (): ShaderPlan | null => {
    if (!gone) return null
    const base = packBaseName(current)
    const to = base ? available.find((f) => packBaseName(f) === base) : undefined
    return to ? { action: 'migrate', from: current, to } : null
  }

  if (shaderChanged) return full('shaderWhy.shaderChosen', undefined, record?.force || choiceChanged ? {} : returning)
  if (!record) {
    if (!iris || current === '') return full('shaderWhy.first')
    // Shader que o pack tirou (o MakeUp, por exemplo) e sem versão nova: aplica o do preset.
    if (gone) return migration() ?? full('shaderWhy.shaderGone')
    if (isPolicy && choice !== 'auto') return full('shaderWhy.first')
    return { action: 'keep', reason: { key: 'shaderWhy.playerHad' }, customized: true }
  }
  if (record.force) return full('shaderWhy.restore')
  if (current !== '' && !ours && !isPolicy) {
    // O jogador escolheu outro shader no jogo: é dele (e segue a versão nova, se o arquivo foi atualizado).
    if (gone) return migration() ?? full('shaderWhy.shaderGone')
    return { action: 'keep', reason: { key: 'shaderWhy.customized' }, customized: true }
  }
  if (choiceChanged) return full('shaderWhy.choiceChanged')
  if (!iris) return full('shaderWhy.irisMissing')
  if (!appliedByLauncher(record)) {
    // Registro sem aplicação do launcher: nenhum shader escolhido recebe o preset; o do pack, com os ajustes do jogador,
    // inclusive ligado ou desligado.
    if (current === '') return full('shaderWhy.first')
    return { action: 'apply', reason: { key: 'shaderWhy.packChanged' }, keep: { ...txt }, keepEnabled: iris.enabled !== policy.enabled ? iris.enabled : null }
  }
  // Shader do launcher que saiu do pack sem versão nova (o MakeUp, por exemplo): aplica o preset inteiro.
  if (gone && packBaseName(record.shaderPack) !== packBaseName(policy.shader)) return full('shaderWhy.shaderGone')
  // Sem shader nenhum, ou outra versão do shader do pack: foi o jogador.
  if (!ours) return migration() ?? { action: 'keep', reason: { key: 'shaderWhy.customized' }, customized: true }

  const keep = playerShaderOptions(record.options, txt)
  const keepEnabled = iris.enabled !== record.enabled ? iris.enabled : null
  const customized = Object.keys(keep).length > 0 || keepEnabled !== null
  // O pack trocou a versão do shader do launcher: o preset vai para a versão nova com os ajustes do jogador.
  if (gone) return { action: 'apply', reason: { key: 'shaderWhy.packChanged' }, keep, keepEnabled }
  if (record.tier !== preset) return { action: 'apply', reason: { key: 'shaderWhy.tierChanged', preset }, keep, keepEnabled }
  if (record.policyKey !== policyKey(policy)) return { action: 'apply', reason: { key: 'shaderWhy.packChanged' }, keep, keepEnabled }
  return { action: 'keep', reason: { key: customized ? 'shaderWhy.customized' : 'shaderWhy.applied' }, customized }
}

// ---------------------------------------------------------------- opções de vídeo (options.txt e Sodium)

/** Opções que dependem do processador: vêm do preset de detalhe (o CPU pode baixar). */
export const CPU_OPTIONS = new Set(['options:renderDistance', 'options:simulationDistance', 'options:entityDistanceScaling', 'options:particles'])

/** Junta options e sodium de um preset numa lista só ("options:renderDistance" -> "12"). */
export function presetVideo(p: PresetPolicy): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(p.options)) out[`options:${k}`] = v
  for (const [k, v] of Object.entries(p.sodium)) out[`sodium:${k}`] = v
  return out
}

/** Opções de vídeo de destino: gráficos do preset; distância, entidades e partículas do preset de detalhe. */
export function targetVideo(main: PresetPolicy, detail: PresetPolicy): Record<string, string> {
  const out = presetVideo(main)
  const fromDetail = presetVideo(detail)
  for (const k of CPU_OPTIONS) {
    if (k in fromDetail) out[k] = fromDetail[k]
  }
  return out
}

export interface VideoPlan {
  /** O que gravar. */
  set: Record<string, string>
  /** Opções que o jogador mudou e continuam dele. */
  kept: string[]
}

/**
 * Opções de vídeo: aplica o destino sem desfazer o que o jogador mudou. "Mudou" = o valor atual difere do que
 * o launcher gravou da última vez (ou, na primeira vez, do padrão do pack em `baseline`). Opção sem valor atual
 * (arquivo ainda não criado pelo jogo) recebe o destino. `force` (outro nível escolhido no launcher, Restaurar)
 * aplica tudo.
 */
export function planVideo(
  current: Record<string, string | null>,
  target: Record<string, string>,
  applied: Record<string, string> | null,
  baseline: Record<string, string>,
  force: boolean
): VideoPlan {
  const set: Record<string, string> = {}
  const kept: string[] = []
  for (const [k, v] of Object.entries(target)) {
    const cur = current[k] ?? null
    const ref = applied?.[k] ?? baseline[k]
    const playerChanged = cur !== null && ref !== undefined && !sameValue(cur, ref)
    if (!force && playerChanged) {
      if (!sameValue(cur!, v)) kept.push(k)
      continue
    }
    if (cur === null || !sameValue(cur, v)) set[k] = v
  }
  return { set, kept }
}

/** "1.0" e "1", "\"true\"" e "true" são o mesmo valor. */
export function sameValue(a: string, b: string): boolean {
  const norm = (s: string): string => {
    const t = s.trim().replace(/^"(.*)"$/, '$1').toLowerCase()
    const n = Number(t)
    return t !== '' && Number.isFinite(n) ? String(n) : t
  }
  return norm(a) === norm(b)
}

/** Lê um valor por caminho num JSON ("quality.leaves_quality"). */
export function readJsonPath(data: unknown, path: string): string | null {
  let cur: unknown = data
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || !(part in (cur as Record<string, unknown>))) return null
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur === null || typeof cur === 'object' ? null : String(cur)
}

/** Grava um valor por caminho num JSON, convertendo para o tipo que já estava lá (número, booleano). */
export function writeJsonPath(data: Record<string, unknown>, path: string, value: string): void {
  const parts = path.split('.')
  let cur: Record<string, unknown> = data
  for (const part of parts.slice(0, -1)) {
    if (cur[part] === null || typeof cur[part] !== 'object') cur[part] = {}
    cur = cur[part] as Record<string, unknown>
  }
  const last = parts[parts.length - 1]
  const old = cur[last]
  cur[last] = typeof old === 'number' ? Number(value) : typeof old === 'boolean' ? value === 'true' : value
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
