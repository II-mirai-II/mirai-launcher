import { useEffect, useRef, useState } from 'react'
import { IdleAnimation, SkinViewer, WalkingAnimation, type NameTagObject, type PlayerAnimation } from 'skinview3d'
import { CanvasTexture, DirectionalLight, NearestFilter, Sprite, SpriteMaterial } from 'three'
import type { MessageKey } from '@shared/i18n'
import type { SkinModel } from '@shared/types'
import { useT } from '../i18n'
import { useDefaultSkins } from './Appearance'
import { drawPixelText, PIXEL_FONT_HEIGHT, pixelTextWidth } from './pixelFont'

/**
 * Pré-visualização no estilo do inventário do jogo: pose parada, o jogador segue o mouse com o corpo
 * e a cabeça, sombreamento por face (topo claro, laterais escuras) e o nome em letras de pixel.
 * Arrastar gira 360°, dois cliques voltam à frente.
 */

/** Skin genérica de reserva, só para quando a padrão do jogo não pôde ser obtida (offline na 1ª vez). */
function placeholderSkin(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const fill = (color: string, x: number, y: number, w: number, h: number): void => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const skin = '#c99a7a'
  const hair = '#4a3322'
  const shirt = '#3aa6a6'
  const pants = '#3b4a9c'

  fill(skin, 0, 0, 32, 16) // cabeça
  fill(hair, 8, 0, 8, 8) // topo
  fill(hair, 0, 8, 32, 3) // cabelo nas laterais, frente e costas
  fill('#ffffff', 9, 12, 2, 1) // olhos
  fill('#ffffff', 13, 12, 2, 1)
  fill('#4b3dd6', 10, 12, 1, 1)
  fill('#4b3dd6', 14, 12, 1, 1)
  fill(shirt, 16, 16, 24, 16) // torso
  fill(skin, 40, 16, 16, 16) // braço direito
  fill(pants, 0, 16, 16, 16) // perna direita
  fill(skin, 32, 48, 16, 16) // braço esquerdo
  fill(pants, 16, 48, 16, 16) // perna esquerda
  return canvas
}

/**
 * Etiqueta de nome como a do jogo: texto branco em letras de pixel sobre faixa preta a 25%, com
 * 1 pixel de margem. Desenhada 1:1 e ampliada sem suavizar (NearestFilter).
 */
function pixelNameTag(text: string): Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = pixelTextWidth(text) + 2
  canvas.height = PIXEL_FONT_HEIGHT + 1
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  drawPixelText(ctx, text, 1, 1, '#ffffff')

  const texture = new CanvasTexture(canvas)
  texture.magFilter = NearestFilter
  texture.minFilter = NearestFilter
  const sprite = new Sprite(new SpriteMaterial({ map: texture, transparent: true, depthTest: false }))
  // No jogo cada pixel da fonte mede 0,025 bloco, ou 0,4 "pixel de skin" (a cabeça tem 8).
  sprite.scale.set(canvas.width * 0.4, canvas.height * 0.4, 1)
  return sprite
}

type Pose = 'idle' | 'walk'
const POSES: { id: Pose; label: MessageKey; make: () => PlayerAnimation }[] = [
  { id: 'idle', label: 'preview.idle', make: () => new IdleAnimation() },
  { id: 'walk', label: 'preview.walk', make: () => new WalkingAnimation() }
]

const DEG = Math.PI / 180

/** Constante de tempo (s) com que o corpo e a cabeça alcançam a direção do mouse. */
const FOLLOW_SMOOTHING_S = 0.12

interface Props {
  skin: string | null
  cape: string | null
  model: SkinModel
  nickname: string
  width?: number
  height?: number
  /** Gira a câmera para as costas (prévia de capa); ao voltar a false, volta para a frente. */
  showBack?: boolean
}

export function SkinPreview({ skin, cape, model, nickname, width = 280, height = 380, showBack = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewerRef = useRef<SkinViewer | null>(null)
  const poseRef = useRef<Pose>('idle')
  const [pose, setPose] = useState<Pose>('idle')
  const [elytra, setElytra] = useState(false)
  const t = useT()
  const defaults = useDefaultSkins()
  // Sem skin própria: Steve ou Alex do jogo, conforme o modelo. Enquanto carrega, não troca nada.
  const fallback = defaults ? ((model === 'slim' ? defaults.slim : defaults.classic) ?? 'placeholder') : null
  const shownSkin = skin ?? fallback

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const viewer = new SkinViewer({ canvas, width, height, fov: 30, zoom: 0.72 })
    viewer.animation = new IdleAnimation()
    viewer.autoRotate = false
    viewer.controls.enableZoom = false
    viewer.controls.enablePan = false
    // Invisível até a primeira skin carregar (senão a capa aparece sozinha, flutuando).
    viewer.playerObject.visible = false

    // Iluminação de entidade do jogo: luz ambiente + uma luz direcional vinda de cima e da frente.
    // Resultado aproximado por face: topo 100%, frente 80%, laterais 50-65%, costas e base 50%.
    viewer.cameraLight.intensity = 0
    viewer.globalLight.intensity = 0.5 * Math.PI
    const sun = new DirectionalLight(0xffffff, 0.6 * Math.PI)
    sun.position.set(0.3, 1, 0.6)
    viewer.scene.add(sun)
    viewerRef.current = viewer

    // Como no inventário: o corpo vira até ~30° e a cabeça até ~60° na direção do mouse.
    const target = { yaw: 0, pitch: 0 }
    const current = { yaw: 0, pitch: 0 }
    const onMove = (e: MouseEvent): void => {
      const rect = canvas.getBoundingClientRect()
      const unit = rect.height / 6
      const dx = (e.clientX - (rect.left + rect.width / 2)) / unit
      const dy = (e.clientY - (rect.top + rect.height * 0.3)) / unit
      target.yaw = Math.atan(dx)
      target.pitch = Math.atan(dy)
    }
    window.addEventListener('mousemove', onMove)

    let frame = 0
    let last = performance.now()
    const tick = (now: number): void => {
      frame = requestAnimationFrame(tick)
      // Suavização por tempo (não por quadro): igual em 60 Hz e 144 Hz. Com um fator fixo por quadro,
      // em telas de 144 Hz o boneco seguia cada degrau do mouse e o movimento saía aos trancos.
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      const k = 1 - Math.exp(-dt / FOLLOW_SMOOTHING_S)
      // Só segue o mouse em pose parada e olhando de frente (de costas pareceria virar ao contrário).
      const facing = Math.max(0, Math.cos(viewer.controls.getAzimuthalAngle()))
      const follow = poseRef.current === 'idle' ? facing : 0
      current.yaw += (target.yaw * follow - current.yaw) * k
      current.pitch += (target.pitch * follow - current.pitch) * k
      viewer.playerObject.rotation.y = current.yaw * 20 * DEG
      if (poseRef.current === 'idle') {
        viewer.playerObject.skin.head.rotation.y = current.yaw * 20 * DEG
        viewer.playerObject.skin.head.rotation.x = current.pitch * 20 * DEG
      }
    }
    frame = requestAnimationFrame(tick)

    const onDoubleClick = (): void => viewer.resetCameraPose()
    canvas.addEventListener('dblclick', onDoubleClick)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('mousemove', onMove)
      canvas.removeEventListener('dblclick', onDoubleClick)
      viewer.dispose()
      viewerRef.current = null
    }
  }, [width, height])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    if (!shownSkin) return
    const options = { model: model === 'slim' ? ('slim' as const) : ('default' as const) }
    const show = (): void => {
      if (viewerRef.current === viewer) viewer.playerObject.visible = true
    }
    if (shownSkin === 'placeholder') {
      viewer.loadSkin(placeholderSkin(), options)
      show()
    } else void Promise.resolve(viewer.loadSkin(shownSkin, options)).then(show)
  }, [shownSkin, model, width, height])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    if (cape) void Promise.resolve(viewer.loadCape(cape, { backEquipment: elytra ? 'elytra' : 'cape' }))
    else viewer.loadCape(null)
  }, [cape, elytra, width, height])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    // A etiqueta é um Sprite próprio; o skinview3d aceita qualquer Object3D aqui.
    viewer.nameTag = nickname ? (pixelNameTag(nickname) as unknown as NameTagObject) : null
  }, [nickname, width, height])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.resetCameraPose()
    if (showBack) {
      viewer.camera.position.x *= -1
      viewer.camera.position.z *= -1
      viewer.controls.update()
    }
  }, [showBack, width, height])

  useEffect(() => {
    poseRef.current = pose
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.animation = POSES.find((p) => p.id === pose)!.make()
    viewer.playerObject.skin.head.rotation.set(0, 0, 0)
  }, [pose, width, height])

  const chip = (active: boolean): string =>
    `rounded-full border px-3 py-1 text-xs transition-all duration-200 hover:-translate-y-px ${active ? 'border-accent bg-accent/15 text-ink' : 'border-line bg-bg/50 text-muted hover:border-muted hover:text-ink'}`

  return (
    <div className="flex flex-col items-center gap-3">
      <canvas ref={canvasRef} width={width} height={height} className="cursor-grab rounded-2xl bg-[radial-gradient(ellipse_at_50%_35%,#262b48_0%,#0e1016_75%)] active:cursor-grabbing" title={t('preview.dragHint')} />
      <div className="flex flex-wrap justify-center gap-1.5">
        {POSES.map((p) => (
          <button key={p.id} type="button" className={chip(pose === p.id)} onClick={() => setPose(p.id)}>
            {t(p.label)}
          </button>
        ))}
        {cape && (
          <button type="button" className={chip(elytra)} onClick={() => setElytra((v) => !v)} title={t('preview.elytraHint')}>
            {t('preview.elytra')}
          </button>
        )}
      </div>
    </div>
  )
}
