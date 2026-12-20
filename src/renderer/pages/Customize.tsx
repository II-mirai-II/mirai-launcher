import { useState } from 'react'
import type { HistoryItem, TextureKind } from '@shared/types'
import { isValidNickname } from '@shared/nickname'
import { CapePicker, ModelPicker, useSkinModel, useTextures } from '../components/Appearance'
import { Gallery } from '../components/Gallery'
import { SkinPreview } from '../components/SkinPreview'
import { PreviewBar, useTexturePreview } from '../components/TexturePreview'
import { DropZone, HistoryStrip, useTextureHistory } from '../components/TextureTools'
import { Badge, Button, Card, Field, PageHeader, TextInput } from '../components/ui'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'

export function Customize() {
  const config = useStore((s) => s.config)!
  const saveConfig = useStore((s) => s.saveConfig)
  const notify = useStore((s) => s.notify)
  const gameRunning = useStore((s) => s.game.running)
  const { model, setModel, applyDetected } = useSkinModel()
  const textures = useTextures(applyDetected)
  const skinHistory = useTextureHistory('skin')
  const capeHistory = useTextureHistory('cape')
  const t = useT()

  const [nickname, setNickname] = useState(config.nickname)
  const nickValid = isValidNickname(nickname)
  const dirty = nickname !== config.nickname

  const [galleryKind, setGalleryKind] = useState<TextureKind | null>(null)
  const preview = useTexturePreview({ textures, model, applyDetected, onApplied: (kind) => void (kind === 'skin' ? skinHistory : capeHistory).reload() })

  const fromFile = async (kind: TextureKind): Promise<void> => {
    const p = await attempt(() => window.mirai.invoke('texture:fromFile', { kind }))
    if (p) preview.show(p)
  }
  const fromDrop = async (kind: TextureKind, base64: string, name: string): Promise<void> => {
    const p = await attempt(() => window.mirai.invoke('texture:fromBytes', { kind, base64, name }))
    if (p) preview.show(p)
  }
  const fromHistory = async (kind: TextureKind, item: HistoryItem): Promise<void> => {
    const p = await attempt(() => window.mirai.invoke('history:preview', { kind, id: item.id }))
    if (p) preview.show(p)
  }

  const save = async (): Promise<void> => {
    if (!nickValid) return
    if (await saveConfig({ nickname })) notify('ok', t('customize.nickSaved'))
  }

  return (
    <div>
      <PageHeader title={t('nav.customize')} description={t('customize.description')} />

      <div className="grid items-start gap-5 md:grid-cols-[340px_1fr]">
        <Card className="flex flex-col items-center md:sticky md:top-0">
          <SkinPreview {...preview.shown} nickname={nickname} width={300} height={400} />
          <PreviewBar state={preview} />
        </Card>

        <div className="space-y-5">
          {galleryKind ? (
            <Gallery
              kind={galleryKind}
              onKindChange={setGalleryKind}
              onPick={(item) => preview.fromGallery(galleryKind, item)}
              onClose={() => setGalleryKind(null)}
              selectedId={preview.selectedId(galleryKind)}
            />
          ) : (
            <>
              <Card title={t('customize.nickname')}>
                <Field label={t('customize.nickname')} hint={nickValid ? t('customize.nickHint') : t('customize.nickInvalid')}>
                  <TextInput value={nickname} maxLength={16} onChange={(e) => setNickname(e.target.value)} aria-invalid={!nickValid} />
                </Field>
                <div className="mt-3 flex items-center gap-3">
                  <Button variant="primary" onClick={save} disabled={!nickValid || !dirty || gameRunning}>
                    {t('customize.saveNick')}
                  </Button>
                  {gameRunning && <Badge tone="warn">{t('customize.closeGameForNick')}</Badge>}
                </div>
              </Card>

              <Card title={t('customize.skin')} subtitle={t('customize.skinSubtitle')}>
                <DropZone label={t('customize.dropSkin')} onFile={(b64, name) => fromDrop('skin', b64, name)}>
                  <div className="space-y-4">
                    <ModelPicker model={model} onChange={setModel} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" onClick={() => setGalleryKind('skin')}>
                        {t('customize.skinGallery')}
                      </Button>
                      <Button onClick={() => void fromFile('skin')}>{textures.skin ? t('customize.replaceWithFile') : t('appearance.chooseFile')}</Button>
                      {textures.skin && (
                        <Button variant="ghost" onClick={() => void textures.removeSkin()}>
                          {t('appearance.removeSkin')}
                        </Button>
                      )}
                    </div>
                    <HistoryStrip kind="skin" items={skinHistory.items} onPick={(i) => void fromHistory('skin', i)} onDelete={(i) => void skinHistory.remove(i.id)} />
                  </div>
                </DropZone>
              </Card>

              <Card title={t('appearance.cape')} subtitle={t('customize.capeSubtitle')}>
                <DropZone label={t('customize.dropCape')} onFile={(b64, name) => fromDrop('cape', b64, name)}>
                  <div className="space-y-4">
                    <CapePicker source={textures.capeSource} onBuiltIn={(c) => void textures.useBuiltInCape(c)} onPick={() => void fromFile('cape')} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" onClick={() => setGalleryKind('cape')}>
                        {t('customize.capeGallery')}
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
