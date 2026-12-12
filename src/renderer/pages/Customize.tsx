import { useEffect, useRef, useState } from 'react'
import type { GalleryItem, HistoryItem, TextureKind, TexturePreview } from '@shared/types'
import { isValidNickname } from '@shared/nickname'
import { CapePicker, ModelPicker, useSkinModel, useTextures } from '../components/Appearance'
import { Gallery } from '../components/Gallery'
import { SkinPreview } from '../components/SkinPreview'
import { DropZone, HistoryStrip, useTextureHistory } from '../components/TextureTools'
import { Badge, Button, Card, Field, PageHeader, TextInput } from '../components/ui'
import { attempt, useStore } from '../store'

const NAME: Record<TextureKind, string> = { skin: 'Skin', cape: 'Capa' }

export function Customize() {
  const config = useStore((s) => s.config)!
  const saveConfig = useStore((s) => s.saveConfig)
  const notify = useStore((s) => s.notify)
  const gameRunning = useStore((s) => s.game.running)
  const { model, setModel, applyDetected } = useSkinModel()
  const textures = useTextures(applyDetected)
  const skinHistory = useTextureHistory('skin')
  const capeHistory = useTextureHistory('cape')

  const [nickname, setNickname] = useState(config.nickname)
  const nickValid = isValidNickname(nickname)
  const dirty = nickname !== config.nickname

  // Prévia: a textura escolhida aparece no boneco e só é gravada com "Usar".
  const [preview, setPreview] = useState<TexturePreview | null>(null)
  const [previewSource, setPreviewSource] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)
  const [galleryKind, setGalleryKind] = useState<TextureKind | null>(null)
  const pendingToken = useRef<string | null>(null)

  const showPreview = (next: TexturePreview, source: string | null = null): void => {
    const old = pendingToken.current
    if (old && old !== next.token) void window.mirai.invoke('texture:discard', { token: old }).catch(() => undefined)
    pendingToken.current = next.token
    setPreview(next)
    setPreviewSource(source)
  }

  const clearPreview = (): void => {
    const token = pendingToken.current
    pendingToken.current = null
    setPreview(null)
    setPreviewSource(null)
    if (token) void window.mirai.invoke('texture:discard', { token }).catch(() => undefined)
  }

  // Saiu da página com uma prévia aberta: libera a textura guardada no processo principal.
  useEffect(
    () => () => {
      const token = pendingToken.current
      if (token) void window.mirai.invoke('texture:discard', { token }).catch(() => undefined)
    },
    []
  )

  const applyPreview = async (): Promise<void> => {
    if (!preview) return
    setApplying(true)
    const info = await attempt(() => window.mirai.invoke('texture:apply', { token: preview.token }))
    setApplying(false)
    if (!info) return
    pendingToken.current = null
    textures.applied(preview.kind, info)
    if (preview.kind === 'skin') {
      applyDetected(preview.detectedModel)
      void skinHistory.reload()
    } else {
      void capeHistory.reload()
    }
    notify('ok', `${NAME[preview.kind]} atualizada.`)
    setPreview(null)
    setPreviewSource(null)
  }

  const fromFile = async (kind: TextureKind): Promise<void> => {
    const p = await attempt(() => window.mirai.invoke('texture:fromFile', { kind }))
    if (p) showPreview(p)
  }
  const fromDrop = async (kind: TextureKind, base64: string, name: string): Promise<void> => {
    const p = await attempt(() => window.mirai.invoke('texture:fromBytes', { kind, base64, name }))
    if (p) showPreview(p)
  }
  const fromGallery = async (kind: TextureKind, item: GalleryItem): Promise<void> => {
    const p = await attempt(() => window.mirai.invoke('texture:fetch', { kind, id: item.id, title: item.title }))
    if (p) showPreview(p, `${kind}:${item.id}`)
  }
  const fromHistory = async (kind: TextureKind, item: HistoryItem): Promise<void> => {
    const p = await attempt(() => window.mirai.invoke('history:preview', { kind, id: item.id }))
    if (p) showPreview(p)
  }

  const save = async (): Promise<void> => {
    if (!nickValid) return
    if (await saveConfig({ nickname })) notify('ok', 'Nickname salvo.')
  }

  const shownSkin = preview?.kind === 'skin' ? preview.dataUrl : textures.skin
  const shownCape = preview?.kind === 'cape' ? preview.dataUrl : textures.cape
  const shownModel = preview?.kind === 'skin' ? (preview.detectedModel ?? model) : model

  return (
    <div>
      <PageHeader title="Personalizar" description="Seu nick, sua skin e sua capa. Jogando com outras pessoas (LAN ou servidor), todos veem a skin e a capa uns dos outros. Mudanças valem na próxima vez que o jogo abrir." />

      <div className="grid items-start gap-5 md:grid-cols-[340px_1fr]">
        <Card className="flex flex-col items-center md:sticky md:top-0">
          <SkinPreview skin={shownSkin} cape={shownCape} model={shownModel} nickname={nickname} width={300} height={400} showBack={preview?.kind === 'cape'} />
          {preview && (
            <div className="animate-rise mt-3 w-full space-y-3 border-t border-line/70 pt-3">
              <div className="flex items-center gap-2">
                <Badge tone="accent">Prévia</Badge>
                <span className="truncate text-sm" title={preview.title}>
                  {preview.title ?? `${NAME[preview.kind]} nova`}
                </span>
              </div>
              {preview.page && (
                <button type="button" className="text-xs text-muted underline hover:text-ink" onClick={() => void window.mirai.invoke('app:openExternal', preview.page!)}>
                  Ver no SkinMC (autor e detalhes)
                </button>
              )}
              <div className="flex gap-2">
                <Button variant="primary" className="flex-1" busy={applying} onClick={() => void applyPreview()}>
                  Usar esta {preview.kind === 'skin' ? 'skin' : 'capa'}
                </Button>
                <Button variant="ghost" onClick={clearPreview} disabled={applying}>
                  Descartar
                </Button>
              </div>
            </div>
          )}
        </Card>

        <div className="space-y-5">
          {galleryKind ? (
            <Gallery
              kind={galleryKind}
              onKindChange={setGalleryKind}
              onPick={(item) => fromGallery(galleryKind, item)}
              onClose={() => setGalleryKind(null)}
              selectedId={previewSource?.startsWith(`${galleryKind}:`) ? previewSource.slice(galleryKind.length + 1) : null}
            />
          ) : (
            <>
              <Card title="Nickname">
                <Field label="Nickname" hint={nickValid ? 'O mesmo nickname gera sempre o mesmo UUID, em qualquer máquina.' : '3 a 16 caracteres: letras, números e _ (sem espaços).'}>
                  <TextInput value={nickname} maxLength={16} onChange={(e) => setNickname(e.target.value)} aria-invalid={!nickValid} />
                </Field>
                <div className="mt-3 flex items-center gap-3">
                  <Button variant="primary" onClick={save} disabled={!nickValid || !dirty || gameRunning}>
                    Salvar nickname
                  </Button>
                  {gameRunning && <Badge tone="warn">Feche o jogo para alterar o nickname</Badge>}
                </div>
              </Card>

              <Card title="Skin" subtitle="Escolha na galeria ou use um arquivo seu: PNG de 64×64 (ou 64×32 no formato antigo), até 1 MB. Dá para arrastar o arquivo para cá. Sem skin, você aparece como o Steve (ou a Alex).">
                <DropZone label="Solte o PNG para ver a skin no boneco" onFile={(b64, name) => fromDrop('skin', b64, name)}>
                  <div className="space-y-4">
                    <ModelPicker model={model} onChange={setModel} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" onClick={() => setGalleryKind('skin')}>
                        Galeria de skins
                      </Button>
                      <Button onClick={() => void fromFile('skin')}>{textures.skin ? 'Trocar por arquivo...' : 'Escolher arquivo...'}</Button>
                      {textures.skin && (
                        <Button variant="ghost" onClick={() => void textures.removeSkin()}>
                          Remover skin
                        </Button>
                      )}
                    </div>
                    <HistoryStrip kind="skin" items={skinHistory.items} onPick={(i) => void fromHistory('skin', i)} onDelete={(i) => void skinHistory.remove(i.id)} />
                  </div>
                </DropZone>
              </Card>

              <Card title="Capa" subtitle="Aparece nas costas e no élitro, para você e para quem joga junto. Arquivo próprio: PNG de 64×32, até 1 MB (dá para arrastar para cá).">
                <DropZone label="Solte o PNG para ver a capa no boneco" onFile={(b64, name) => fromDrop('cape', b64, name)}>
                  <div className="space-y-4">
                    <CapePicker source={textures.capeSource} onBuiltIn={(c) => void textures.useBuiltInCape(c)} onPick={() => void fromFile('cape')} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" onClick={() => setGalleryKind('cape')}>
                        Galeria de capas
                      </Button>
                    </div>
                    <HistoryStrip kind="cape" items={capeHistory.items} onPick={(i) => void fromHistory('cape', i)} onDelete={(i) => void capeHistory.remove(i.id)} />
                  </div>
                </DropZone>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
