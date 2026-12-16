/**
 * Pontuação aproximada de placas de vídeo e processadores para escolher os gráficos do modpack.
 *
 * GPU: escala relativa em 1080p, GTX 1060 6 GB = 100 (desempenho de rasterização desktop, já com o
 * desconto do OpenGL de cada fabricante). Os números vêm das tabelas públicas de desempenho relativo e
 * só precisam acertar a ordem de grandeza: as faixas dos presets têm folga entre si.
 * CPU: escala relativa de núcleo único, i5-8400 = 100. Decide distância de renderização e entidades.
 * Tudo aqui é puro (sem disco, sem Electron) para dar para testar.
 */

import type { GpuInfo } from './graphics'

export interface GpuScore {
  /** null = modelo fora da tabela. */
  score: number | null
  integrated: boolean
  /** Versão de notebook da placa (nome com Laptop, Max-Q, Mobile ou sufixo M). */
  laptop: boolean
}

type Table = Record<string, number>

// ---------------------------------------------------------------- NVIDIA

const RTX: Table = {
  '2050': 85,
  '2060': 150, '2060 super': 175, '2070': 185, '2070 super': 210, '2080': 230, '2080 super': 240, '2080 ti': 285,
  '3050': 130, '3050 ti': 125, '3060': 180, '3060 ti': 230, '3070': 265, '3070 ti': 280, '3080': 340, '3080 ti': 380, '3090': 390, '3090 ti': 420,
  '4050': 170, '4060': 205, '4060 ti': 250, '4070': 320, '4070 super': 370, '4070 ti': 390, '4070 ti super': 420, '4080': 480, '4080 super': 490, '4090': 620,
  '5050': 200, '5060': 260, '5060 ti': 300, '5070': 390, '5070 ti': 480, '5080': 540, '5090': 800
}

const GTX: Table = {
  '750': 25, '750 ti': 30, '760': 40, '770': 50, '780': 60, '780 ti': 70,
  '950': 42, '960': 50, '965m': 40, '970': 75, '980': 90, '980 ti': 115,
  '1050': 42, '1050 ti': 52, '1060': 100, '1070': 130, '1070 ti': 145, '1080': 160, '1080 ti': 210,
  '1630': 40, '1650': 70, '1650 ti': 75, '1650 super': 95, '1660': 112, '1660 super': 125, '1660 ti': 128
}

const MX: Table = { '110': 14, '130': 15, '150': 25, '230': 22, '250': 27, '330': 27, '350': 30, '450': 45, '550': 48, '570': 60 }
const GT: Table = { '710': 8, '720': 9, '730': 10, '740': 12, '1010': 12, '1030': 22 }
const QUADRO_P: Table = { '400': 15, '600': 22, '620': 25, '1000': 40, '2000': 70, '2200': 85, '4000': 120, '5000': 150 }
const NV_T: Table = { '400': 30, '500': 35, '550': 50, '600': 45, '1000': 65, '1200': 70 }
const RTX_A: Table = { '500': 60, '1000': 95, '2000': 150, '3000': 190, '4000': 230, '4500': 260, '5000': 300, '5500': 330, '6000': 380 }
const RTX_ADA: Table = { '2000': 190, '3500': 260, '4000': 300, '4500': 360, '5000': 450, '6000': 560 }
const QUADRO_RTX: Table = { '3000': 170, '4000': 190, '5000': 230, '6000': 280, '8000': 290 }

/** Notebook rende menos que a placa de mesmo nome: quanto maior a placa, maior o corte (limite de energia). */
function nvidiaLaptopFactor(model: number): number {
  const tier = model % 100
  return tier >= 90 ? 0.65 : tier >= 80 ? 0.7 : tier >= 70 ? 0.75 : 0.82
}

function nvidiaScore(n: string, laptop: boolean): number | null {
  let m: RegExpMatchArray | null
  const variant = (s: string | undefined): string => (s ? ` ${s.trim().replace(/\s+/g, ' ')}` : '')
  if ((m = n.match(/\btitan\s*(rtx|v|xp|x|z|black)?/))) return { rtx: 290, v: 290, xp: 220, x: 160, z: 70, black: 70 }[m[1] ?? 'x'] ?? 160
  if ((m = n.match(/quadro\s+rtx\s*(\d{4})/))) return QUADRO_RTX[m[1]] ?? 190
  if ((m = n.match(/\brtx\s*(\d{4})\s*ada/))) return RTX_ADA[m[1]] ?? 300
  if ((m = n.match(/\brtx\s*a(\d{3,4})\b/))) return RTX_A[m[1]] ?? 150
  if ((m = n.match(/quadro\s+p(\d{3,4})/))) return QUADRO_P[m[1]] ?? 40
  if ((m = n.match(/\brtx\s*(\d{4})(\s*ti)?(\s*super)?/))) {
    const base = RTX[`${m[1]}${variant(m[2])}${variant(m[3])}`] ?? RTX[`${m[1]}${variant(m[2])}`] ?? RTX[m[1]]
    if (base === undefined) return null
    return Math.round(base * (laptop ? nvidiaLaptopFactor(Number(m[1])) : 1))
  }
  if ((m = n.match(/\bgtx\s*(\d{3,4})(m)?(\s*ti)?(\s*super)?/))) {
    const key = `${m[1]}${m[2] ?? ''}${variant(m[3])}${variant(m[4])}`
    const base = GTX[key] ?? GTX[`${m[1]}${variant(m[3])}${variant(m[4])}`] ?? GTX[`${m[1]}${variant(m[3])}`] ?? GTX[m[1]]
    if (base === undefined) return null
    // 1060 3 GB tem menos núcleos que a de 6 GB.
    const adjusted = m[1] === '1060' && /\b3\s*gb\b/.test(n) ? 92 : base
    return Math.round(adjusted * (laptop || m[2] ? 0.85 : 1))
  }
  if ((m = n.match(/\bmx\s*(\d{3})/))) return MX[m[1]] ?? 25
  if ((m = n.match(/\bgt\s*(\d{3,4})/))) return GT[m[1]] ?? 8
  if ((m = n.match(/\bt(\d{3,4})\b/))) return NV_T[m[1]] ?? 40
  if (/quadro\s+k\d/.test(n)) return 20
  return null
}

// ---------------------------------------------------------------- AMD

const RX4: Table = {
  '5300': 75, '5500': 85, '5500 xt': 95, '5600': 130, '5600 xt': 140, '5700': 160, '5700 xt': 175,
  '6300': 45, '6400': 70, '6500': 85, '6500 xt': 95, '6600': 160, '6600 xt': 180, '6650 xt': 190, '6700': 215, '6700 xt': 230, '6750 gre': 225, '6750 xt': 240,
  '6800': 290, '6800 xt': 340, '6900 xt': 370, '6950 xt': 390,
  '7600': 200, '7600 xt': 210, '7650 gre': 215, '7700': 260, '7700 xt': 290, '7800 xt': 340, '7900 gre': 370, '7900 xt': 450, '7900 xtx': 520,
  '9060': 250, '9060 xt': 290, '9070': 440, '9070 gre': 400, '9070 xt': 480
}
const RX3: Table = { '460': 45, '470': 85, '480': 95, '540': 25, '550': 30, '560': 48, '570': 90, '580': 100, '590': 108, '640': 28 }
/** Vídeo integrado dos Ryzen pelo nome comercial (Radeon 780M, 8060S...). */
const RADEON_IGPU: Table = {
  '610m': 12, '660m': 32, '680m': 48, '740m': 28, '760m': 45, '780m': 55, '820m': 30, '840m': 35, '860m': 45, '880m': 55, '890m': 65,
  '8040s': 100, '8050s': 130, '8060s': 160
}

function amdScore(n: string): { score: number; integrated: boolean; laptop: boolean } | null {
  let m: RegExpMatchArray | null
  if (/radeon\s*vii/.test(n)) return { score: Math.round(190 * 0.8), integrated: false, laptop: false }
  if ((m = n.match(/\brx\s*vega\s*(56|64)\b/))) return { score: Math.round((m[1] === '64' ? 145 : 130) * 0.8), integrated: false, laptop: false }
  if ((m = n.match(/\brx\s*(\d{4})\s*(xtx|xt|gre)?\s*(m|s)?\b/))) {
    const base = RX4[m[2] ? `${m[1]} ${m[2]}` : m[1]] ?? RX4[m[1]]
    if (base === undefined) return null
    const laptop = Boolean(m[3])
    // RDNA no OpenGL: drivers recentes chegam perto da NVIDIA, mas ainda ficam um pouco atrás no Minecraft.
    return { score: Math.round(base * 0.9 * (laptop ? 0.8 : 1)), integrated: false, laptop }
  }
  if ((m = n.match(/\brx\s*(\d{3})x?\b/))) {
    const base = RX3[m[1]]
    if (base === undefined) return null
    // GCN (Polaris): o OpenGL rende bem menos que o DirectX.
    return { score: Math.round(base * 0.8), integrated: false, laptop: false }
  }
  if ((m = n.match(/\br9\s*(fury|nano|\d{3})/))) {
    const r9: Table = { fury: 110, nano: 105, '280': 55, '285': 55, '290': 75, '380': 55, '390': 80, '270': 40 }
    return { score: Math.round((r9[m[1]] ?? 50) * 0.8), integrated: false, laptop: false }
  }
  if (/\b(r7|r5)\b/.test(n)) return { score: 20, integrated: false, laptop: false }
  if (/\bhd\s*\d{4}/.test(n)) return { score: 15, integrated: false, laptop: false }
  // Vídeo integrado
  if ((m = n.match(/\b(\d{3,4}[ms])\b/))) {
    const s = RADEON_IGPU[m[1]]
    if (s !== undefined) return { score: Math.round(s * 0.9), integrated: true, laptop: false }
  }
  if ((m = n.match(/vega\s*(\d+)/))) {
    const cu = Number(m[1])
    return { score: Math.round(Math.min(30, 4 + cu * 2.4) * 0.8), integrated: true, laptop: false }
  }
  if (/radeon.*graphics|radeon\(tm\)\s*graphics/.test(n)) return { score: 15, integrated: true, laptop: false }
  return null
}

// ---------------------------------------------------------------- Intel

const ARC: Table = {
  a310: 40, a380: 55, a580: 120, a750: 140, a770: 155, b570: 170, b580: 190,
  a350m: 40, a370m: 50, a530m: 75, a550m: 80, a570m: 95, a730m: 115, a770m: 140
}
/** O OpenGL do Arc rende bem menos que o DirectX dele. */
const ARC_GL = 0.75

function intelScore(n: string): { score: number; integrated: boolean; laptop: boolean } {
  let m: RegExpMatchArray | null
  if ((m = n.match(/\barc\b.*\b([ab]\d{3}m?)\b/))) {
    const s = ARC[m[1]]
    if (s !== undefined) return { score: Math.round(s * ARC_GL), integrated: false, laptop: m[1].endsWith('m') }
  }
  if ((m = n.match(/\barc\b.*\b(1[34]0[vt])\b/))) return { score: Math.round((m[1].startsWith('140') ? 65 : 55) * ARC_GL), integrated: true, laptop: false }
  if (/\barc\b/.test(n)) return { score: Math.round(45 * ARC_GL), integrated: true, laptop: false } // Core Ultra (Meteor Lake)
  if (/iris.*xe|\bxe graphics/.test(n)) return { score: 26, integrated: true, laptop: false }
  if (/iris.*(plus|pro)|iris\(r\)\s*graphics/.test(n)) return { score: 15, integrated: true, laptop: false }
  if (/uhd.*\b7\d{2}\b/.test(n)) return { score: 13, integrated: true, laptop: false }
  if (/uhd.*\b6\d{2}\b/.test(n)) return { score: 9, integrated: true, laptop: false }
  if (/uhd/.test(n)) return { score: 12, integrated: true, laptop: false }
  if (/hd graphics\s*[56]\d{2}\b/.test(n)) return { score: 8, integrated: true, laptop: false }
  return { score: 5, integrated: true, laptop: false } // HD 4xxx e mais antigas
}

// ---------------------------------------------------------------- Apple

function appleScore(n: string): number | null {
  const m = n.match(/\bm(\d)\b\s*(pro|max|ultra)?/)
  if (!m) return null
  const gen = Number(m[1])
  const base = 40 + (Math.min(gen, 5) - 1) * 10 // M1 40, M2 50, M3 60, M4 70
  const mult = { pro: 2, max: 3.5, ultra: 6 }[m[2] ?? ''] ?? 1
  // O macOS só tem OpenGL 4.1, traduzido para Metal: rende menos.
  return Math.round(base * mult * 0.7)
}

// ---------------------------------------------------------------- GPU

export function isLaptopGpuName(name: string): boolean {
  return /laptop|mobile|max-?\s?q|\bnotebook\b/i.test(name)
}

export function gpuScore(gpu: GpuInfo): GpuScore {
  const n = gpu.name.toLowerCase().replace(/\(tm\)|\(r\)/g, ' ').replace(/\s+/g, ' ')
  const laptop = isLaptopGpuName(n)
  if (gpu.vendor === 'nvidia') {
    const s = nvidiaScore(n, laptop)
    const maxq = /max-?\s?q/.test(n) ? 0.85 : 1
    return { score: s === null ? null : Math.round(s * maxq), integrated: false, laptop }
  }
  if (gpu.vendor === 'amd') {
    const r = amdScore(n)
    return r ? { score: r.score, integrated: r.integrated, laptop: laptop || r.laptop } : { score: null, integrated: false, laptop }
  }
  if (gpu.vendor === 'intel') {
    const r = intelScore(n)
    return { score: r.score, integrated: r.integrated, laptop: laptop || r.laptop }
  }
  if (gpu.vendor === 'apple') return { score: appleScore(n), integrated: true, laptop }
  return { score: null, integrated: false, laptop }
}

/** Placa fora da tabela: estimativa pela memória de vídeo (null = nem isso). */
export function scoreFromVram(vramMb: number | null): number | null {
  if (vramMb === null || vramMb <= 0) return null
  const gb = vramMb / 1024
  // Conservador: placa desconhecida com muita VRAM pode ser fraca (Moore Threads, placas de servidor).
  // A medição do launcher corrige depois.
  return gb >= 5.5 ? 110 : gb >= 3.5 ? 70 : gb >= 1.8 ? 40 : 20
}

// ---------------------------------------------------------------- CPU

export interface CpuScore {
  /** null = modelo não reconhecido (decide só pelas threads). */
  score: number | null
}

function intelCoreScore(n: string): number | null {
  let m: RegExpMatchArray | null
  // Core Ultra 5 125H (série 1), Core Ultra 7 265K (série 2)
  if ((m = n.match(/core\s*ultra\s*\d\s*(\d)(\d{2})([a-z]*)/))) {
    const base = m[1] === '1' ? 120 : 145
    return Math.round(base * (/^u/.test(m[3]) || /v$/.test(m[3]) ? 0.85 : 1))
  }
  // Core 5 120U, Core 7 150U (Raptor Lake renomeado)
  if ((m = n.match(/\bcore\s*[357]\s*(\d{3})([a-z]*)/))) return Math.round(135 * (/^u/.test(m[2]) ? 0.8 : 1))
  if ((m = n.match(/\bi[3579]-?\s*(\d{4,5})([a-z]*\d?)/))) {
    const digits = m[1]
    const suffix = m[2] ?? ''
    // 4 dígitos: geração 2 a 9 (8400); 5 dígitos: 10 a 14 (12400). Notebooks 10/11 têm 4 dígitos + G (1135G7).
    let gen = digits.length === 5 ? Number(digits.slice(0, 2)) : Number(digits[0])
    if (digits.length === 4 && /^1[0-4]/.test(digits) && /^g\d/.test(suffix)) gen = Number(digits.slice(0, 2))
    if (digits.length === 4 && /^1[0-4]/.test(digits) && /^[uph]/.test(suffix)) gen = Number(digits.slice(0, 2))
    const byGen: Record<number, number> = { 2: 50, 3: 55, 4: 65, 5: 68, 6: 80, 7: 85, 8: 92, 9: 98, 10: 100, 11: 112, 12: 130, 13: 140, 14: 145 }
    const base = byGen[gen] ?? (gen > 14 ? 145 : 45)
    const cls = /\bi3/.test(n) ? 0.9 : 1
    // U e Y (notebook fino) seguram pouco tempo no turbo.
    const mobile = /^[uy]/.test(suffix) || /^g\d/.test(suffix) ? 0.8 : 1
    return Math.round(base * cls * mobile)
  }
  if (/celeron|pentium|atom|\bn\d{3,4}\b/.test(n)) return 45
  return null
}

function amdCpuScore(n: string): number | null {
  let m: RegExpMatchArray | null
  if ((m = n.match(/ryzen\s*ai\s*(max\+?\s*)?\d*\s*(?:hx\s*)?(\d{3})/))) return 150
  if ((m = n.match(/ryzen\s*(?:threadripper\s*)?\d?\s*(?:pro\s*)?(\d)(\d)(\d{2})([a-z0-9]*)/))) {
    const series = Number(m[1])
    const suffix = m[4] ?? ''
    // 3000G/3000U e 1000/2000: Zen e Zen+; 4000 e 5x00U pares: Zen 2; 5000: Zen 3; 7000/8000: Zen 4; 9000: Zen 5.
    let base: number
    if (series <= 2) base = 80
    else if (series === 3) base = /g|u/.test(suffix) ? 78 : 95
    else if (series === 4) base = 92
    else if (series === 5) base = 120
    else if (series === 6) base = 125
    else if (series === 7 || series === 8) base = 145
    else base = 160
    const mobile = /^u/.test(suffix) ? 0.85 : 1
    return Math.round(base * mobile)
  }
  if (/athlon|\bfx-?\d|\ba\d{1,2}-\d{4}/.test(n)) return 45
  return null
}

export function cpuScore(model: string): CpuScore {
  const n = model.toLowerCase().replace(/\(tm\)|\(r\)/g, ' ').replace(/\s+/g, ' ')
  let score: number | null = null
  if (/intel/.test(n)) score = intelCoreScore(n)
  else if (/amd|ryzen|athlon/.test(n)) score = amdCpuScore(n)
  else if (/apple\s*m(\d)/.test(n)) score = 120 + (Number(n.match(/apple\s*m(\d)/)![1]) - 1) * 15
  return { score }
}

/** Processador sem modelo reconhecido: estimativa pelas threads. */
export function scoreFromThreads(threads: number): number {
  return threads >= 12 ? 100 : threads >= 8 ? 90 : threads >= 6 ? 80 : threads >= 4 ? 60 : 40
}
