/**
 * Sons da interface, sintetizados na hora com Web Audio (sem arquivos de áudio). Cada toque tem
 * envelope próprio: entrada rápida (fade in de poucos milissegundos, para não estalar) e saída
 * exponencial (fade out suave), passando por um filtro passa-baixa e um eco curto bem baixo, que
 * dão um timbre macio, de "vidro".
 *
 * Os botões tocam sozinhos: um listener global ouve cliques em botões, checkboxes e selects.
 * Use data-sfx="open|back|play|none" num botão para trocar o som, e data-sfx-hover para ter som
 * ao passar o mouse (só nos botões do menu, para não cansar).
 */

type Wave = OscillatorType

interface Tone {
  freq: number
  /** Atraso em segundos a partir de agora. */
  at?: number
  type?: Wave
  /** Volume de pico (antes do volume geral). */
  gain?: number
  attack?: number
  release?: number
  /** Desliza a frequência até este valor durante o toque. */
  glideTo?: number
}

const MASTER_SCALE = 0.55 // volume 100% ainda é discreto

let ctx: AudioContext | null = null
let master: GainNode | null = null
let send: GainNode | null = null
let volume = 0.3

function audio(): { ctx: AudioContext; master: GainNode; send: GainNode } | null {
  if (volume <= 0) return null
  if (!ctx) {
    try {
      ctx = new AudioContext()
    } catch {
      return null
    }
    master = ctx.createGain()
    master.gain.value = volume * MASTER_SCALE
    const soften = ctx.createBiquadFilter()
    soften.type = 'lowpass'
    soften.frequency.value = 5200
    master.connect(soften).connect(ctx.destination)

    // Eco curto e baixo: dá "ar" ao som sem virar reverberação.
    send = ctx.createGain()
    send.gain.value = 0.16
    const delay = ctx.createDelay(1)
    delay.delayTime.value = 0.085
    const feedback = ctx.createGain()
    feedback.gain.value = 0.22
    const damp = ctx.createBiquadFilter()
    damp.type = 'lowpass'
    damp.frequency.value = 2400
    send.connect(delay).connect(damp).connect(feedback).connect(delay)
    damp.connect(master)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return { ctx, master: master!, send: send! }
}

function play(tones: Tone[]): void {
  const a = audio()
  if (!a) return
  const now = a.ctx.currentTime + 0.005
  for (const t of tones) {
    const start = now + (t.at ?? 0)
    const attack = t.attack ?? 0.006
    const release = t.release ?? 0.14
    const peak = t.gain ?? 0.15

    const osc = a.ctx.createOscillator()
    osc.type = t.type ?? 'sine'
    osc.frequency.setValueAtTime(t.freq, start)
    if (t.glideTo) osc.frequency.exponentialRampToValueAtTime(t.glideTo, start + attack + release * 0.7)

    const env = a.ctx.createGain()
    env.gain.setValueAtTime(0.0001, start)
    env.gain.linearRampToValueAtTime(peak, start + attack) // fade in
    env.gain.exponentialRampToValueAtTime(0.0001, start + attack + release) // fade out

    osc.connect(env)
    env.connect(a.master)
    env.connect(a.send)
    osc.start(start)
    osc.stop(start + attack + release + 0.05)
  }
}

// Notas (Hz).
const C5 = 523.25
const E5 = 659.25
const G5 = 783.99
const A5 = 880
const B5 = 987.77
const C6 = 1046.5
const E6 = 1318.51

export const sfx = {
  /** Passar o mouse num botão do menu: um "tic" agudo e curtíssimo. */
  hover: () => play([{ freq: E6, gain: 0.03, attack: 0.003, release: 0.05 }]),
  /** Clique comum: um toque macio de dois parciais. */
  click: () =>
    play([
      { freq: A5, type: 'triangle', gain: 0.12, release: 0.09 },
      { freq: E6, gain: 0.035, at: 0.012, release: 0.08 }
    ]),
  /** Abrir uma tela: arpejo curto subindo. */
  open: () =>
    play([
      { freq: C5, type: 'triangle', gain: 0.09, release: 0.16 },
      { freq: E5, type: 'triangle', gain: 0.08, at: 0.045, release: 0.16 },
      { freq: G5, type: 'triangle', gain: 0.07, at: 0.09, release: 0.22 }
    ]),
  /** Voltar: duas notas descendo. */
  back: () =>
    play([
      { freq: G5, type: 'triangle', gain: 0.09, release: 0.12 },
      { freq: C5, type: 'triangle', gain: 0.08, at: 0.06, release: 0.2 }
    ]),
  /** Jogar: acorde brilhante, com cauda mais longa. */
  play: () =>
    play([
      { freq: C5, type: 'triangle', gain: 0.08, release: 0.55 },
      { freq: E5, type: 'triangle', gain: 0.07, at: 0.04, release: 0.55 },
      { freq: G5, type: 'triangle', gain: 0.07, at: 0.08, release: 0.6 },
      { freq: C6, gain: 0.06, at: 0.12, release: 0.8 },
      { freq: C5 / 2, gain: 0.05, release: 0.5, attack: 0.03 }
    ]),
  /** Liga/desliga: sobe ao ligar, desce ao desligar. */
  toggle: (on: boolean) => play([{ freq: on ? G5 : B5, glideTo: on ? C6 : E5, type: 'triangle', gain: 0.09, release: 0.1 }]),
  success: () =>
    play([
      { freq: G5, gain: 0.08, release: 0.14 },
      { freq: C6, gain: 0.08, at: 0.07, release: 0.25 }
    ]),
  error: () =>
    play([
      { freq: 311.13, type: 'triangle', gain: 0.11, release: 0.16 },
      { freq: 233.08, type: 'triangle', gain: 0.1, at: 0.08, release: 0.26 }
    ])
}

export type SfxName = Exclude<keyof typeof sfx, 'toggle'>

/** Volume geral (0 a 1), com transição curta para não estalar. */
export function setUiVolume(next: number): void {
  volume = Math.min(1, Math.max(0, next))
  if (ctx && master) master.gain.setTargetAtTime(volume * MASTER_SCALE, ctx.currentTime, 0.02)
}

let installed = false

/** Liga os sons automáticos de clique e de passar o mouse. Chamar uma vez. */
export function installUiSounds(): void {
  if (installed) return
  installed = true

  document.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>('button, [role="button"], input[type="checkbox"], input[type="radio"]')
      if (!el || (el as HTMLButtonElement).disabled) return
      if (el instanceof HTMLInputElement) {
        sfx.toggle(el.checked)
        return
      }
      const name = (el.dataset.sfx ?? 'click') as SfxName | 'none'
      if (name !== 'none') sfx[name]()
    },
    true
  )

  document.addEventListener('pointerover', (e) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>('[data-sfx-hover]')
    if (!el || (el as HTMLButtonElement).disabled) return
    const from = e.relatedTarget as Node | null
    if (from && el.contains(from)) return // movendo dentro do mesmo botão
    sfx.hover()
  })
}
