import { useEffect, useState } from 'react'
import { isValidNickname } from '@shared/nickname'
import type { SkinModel } from '@shared/types'
import { Badge, Button, Card, Field, PageHeader, TextInput } from '../components/ui'
import { SkinPreview } from '../components/SkinPreview'
import { attempt, useStore } from '../store'

export function Customize() {
  const config = useStore((s) => s.config)!
  const saveConfig = useStore((s) => s.saveConfig)
  const notify = useStore((s) => s.notify)
  const gameRunning = useStore((s) => s.game.running)

  const [skin, setSkin] = useState<string | null>(null)
  const [cape, setCape] = useState<string | null>(null)
  const [nickname, setNickname] = useState(config.nickname)
  const [model, setModel] = useState<SkinModel>(config.skinModel)

  useEffect(() => {
    void attempt(() => window.mirai.invoke('skin:get')).then((info) => setSkin(info?.dataUrl ?? null))
    void attempt(() => window.mirai.invoke('cape:get')).then((info) => setCape(info?.dataUrl ?? null))
  }, [])

  const nickValid = isValidNickname(nickname)
  const dirty = nickname !== config.nickname || model !== config.skinModel

  const save = async (): Promise<void> => {
    if (!nickValid) return
    if (await saveConfig({ nickname, skinModel: model })) notify('ok', 'Personalização salva.')
  }

  const pickSkin = async (): Promise<void> => {
    const info = await attempt(() => window.mirai.invoke('skin:import'))
    if (info) {
      setSkin(info.dataUrl)
      notify('ok', 'Skin atualizada. Ela será usada na próxima vez que você abrir o jogo.')
    }
  }

  const removeSkin = async (): Promise<void> => {
    await attempt(() => window.mirai.invoke('skin:clear'))
    setSkin(null)
  }

  const pickCape = async (): Promise<void> => {
    const info = await attempt(() => window.mirai.invoke('cape:import'))
    if (info) {
      setCape(info.dataUrl)
      notify('ok', 'Capa atualizada. Ela será usada na próxima vez que você abrir o jogo.')
    }
  }

  const removeCape = async (): Promise<void> => {
    await attempt(() => window.mirai.invoke('cape:clear'))
    setCape(null)
  }

  return (
    <div>
      <PageHeader title="Personalizar" description="Escolha seu nickname, sua skin e sua capa. Ao jogar com outras pessoas (LAN ou servidor dedicado), todos veem a skin e a capa uns dos outros." />

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <Card title="Pré-visualização" className="flex flex-col items-center">
          <SkinPreview skin={skin} cape={cape} model={model} nickname={nickname} />
          <p className="mt-3 text-center text-xs text-muted">{skin ? 'Arraste para girar o modelo.' : 'Sem skin personalizada: o jogo usa a skin padrão.'}</p>
        </Card>

        <div className="space-y-5">
          <Card title="Nickname" subtitle="É o nome que aparece no jogo e no servidor.">
            <Field label="Nickname" hint={nickValid ? 'O mesmo nickname gera sempre o mesmo UUID, em qualquer máquina.' : '3 a 16 caracteres: letras, números e _ (sem espaços).'}>
              <TextInput value={nickname} maxLength={16} onChange={(e) => setNickname(e.target.value)} aria-invalid={!nickValid} />
            </Field>
          </Card>

          <Card title="Skin" subtitle="Arquivo PNG de 64×64 (ou 64×32 no formato antigo), até 1 MB.">
            <div className="mb-4 flex gap-3">
              {(['classic', 'slim'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModel(m)}
                  className={`flex-1 rounded-lg border px-4 py-3 text-left text-sm transition-colors ${model === m ? 'border-accent bg-accent/10' : 'border-line bg-bg hover:border-muted'}`}
                >
                  <span className="block font-medium">{m === 'classic' ? 'Clássico (Steve)' : 'Slim (Alex)'}</span>
                  <span className="text-xs text-muted">{m === 'classic' ? 'Braços de 4 pixels' : 'Braços de 3 pixels'}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={pickSkin}>
                Escolher arquivo...
              </Button>
              <Button variant="danger" onClick={removeSkin} disabled={!skin}>
                Remover skin
              </Button>
            </div>
          </Card>

          <Card title="Capa" subtitle="Arquivo PNG de 64×32, até 1 MB. Aparece nas suas costas e no élitro.">
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={pickCape}>
                Escolher arquivo...
              </Button>
              <Button variant="danger" onClick={removeCape} disabled={!cape}>
                Remover capa
              </Button>
            </div>
          </Card>

          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={save} disabled={!nickValid || !dirty || gameRunning}>
              Salvar alterações
            </Button>
            {gameRunning && <Badge tone="warn">Feche o jogo para alterar o nickname</Badge>}
          </div>
        </div>
      </div>
    </div>
  )
}
