import { useEffect, useRef } from 'react'
import { NameTagObject, SkinViewer, WalkingAnimation } from 'skinview3d'
import type { SkinModel } from '@shared/types'

/** Skin genérica (estilo "Steve") usada quando o jogador ainda não escolheu uma. */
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

interface Props {
  skin: string | null
  cape: string | null
  model: SkinModel
  nickname: string
  width?: number
  height?: number
}

const nameTag = (text: string): NameTagObject =>
  new NameTagObject(text, { font: '600 40px "Segoe UI", system-ui, sans-serif', backgroundStyle: 'rgba(0,0,0,0.45)' })

export function SkinPreview({ skin, cape, model, nickname, width = 280, height = 380 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewerRef = useRef<SkinViewer | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const viewer = new SkinViewer({ canvas, width, height, zoom: 0.85 })
    viewer.animation = new WalkingAnimation()
    viewer.autoRotate = true
    viewer.autoRotateSpeed = 0.6
    viewer.controls.enableZoom = false
    viewerRef.current = viewer
    return () => {
      viewer.dispose()
      viewerRef.current = null
    }
  }, [width, height])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    const options = { model: model === 'slim' ? ('slim' as const) : ('default' as const) }
    if (skin) void Promise.resolve(viewer.loadSkin(skin, options))
    else viewer.loadSkin(placeholderSkin(), options)
  }, [skin, model, width, height])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    if (cape) void Promise.resolve(viewer.loadCape(cape))
    else viewer.loadCape(null)
  }, [cape, width, height])

  useEffect(() => {
    if (viewerRef.current) viewerRef.current.nameTag = nameTag(nickname)
  }, [nickname, width, height])

  return <canvas ref={canvasRef} width={width} height={height} className="rounded-xl bg-bg" />
}
