import { useState } from 'react'
import { isValidNickname } from '@shared/nickname'
import { CapePicker, ModelPicker, TextureActions, useSkinModel, useTextures } from '../components/Appearance'
import { SkinPreview } from '../components/SkinPreview'
import { Badge, Button, Card, Field, PageHeader, TextInput } from '../components/ui'
import { useStore } from '../store'

export function Customize() {
  const config = useStore((s) => s.config)!
  const saveConfig = useStore((s) => s.saveConfig)
  const notify = useStore((s) => s.notify)
  const gameRunning = useStore((s) => s.game.running)
  const { model, setModel, applyDetected } = useSkinModel()
  const textures = useTextures(applyDetected)

  const [nickname, setNickname] = useState(config.nickname)

  const nickValid = isValidNickname(nickname)
  const dirty = nickname !== config.nickname

  const save = async (): Promise<void> => {
    if (!nickValid) return
    if (await saveConfig({ nickname })) notify('ok', 'Nickname salvo.')
  }

  return (
    <div>
      <PageHeader title="Personalizar" description="Seu nick, sua skin e sua capa. Jogando com outras pessoas (LAN ou servidor), todos veem a skin e a capa uns dos outros. Mudanças valem na próxima vez que o jogo abrir." />

      <div className="grid items-start gap-5 md:grid-cols-[340px_1fr]">
        <Card className="flex flex-col items-center md:sticky md:top-0">
          <SkinPreview skin={textures.skin} cape={textures.cape} model={model} nickname={nickname} width={300} height={400} />
        </Card>

        <div className="space-y-5">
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

          <Card title="Skin" subtitle="PNG de 64×64 (ou 64×32 no formato antigo), até 1 MB. Sem skin, você aparece como o Steve (ou a Alex). O modelo é detectado ao escolher a skin.">
            <div className="space-y-3">
              <ModelPicker model={model} onChange={setModel} />
              <TextureActions has={Boolean(textures.skin)} onPick={() => void textures.pickSkin()} onRemove={() => void textures.removeSkin()} removeLabel="Remover skin" />
            </div>
          </Card>

          <Card title="Capa" subtitle="Aparece nas costas e no élitro, para você e para quem joga junto. Arquivo próprio: PNG de 64×32, até 1 MB.">
            <CapePicker source={textures.capeSource} onBuiltIn={(c) => void textures.useBuiltInCape(c)} onPick={() => void textures.pickCape()} />
          </Card>
        </div>
      </div>
    </div>
  )
}
