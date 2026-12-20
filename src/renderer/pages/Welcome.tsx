import { useCallback, useEffect, useRef, useState } from 'react'
import { isValidNickname } from '@shared/nickname'
import { PRESET } from '@shared/preset'
import type { SessionTestResult, TextureKind } from '@shared/types'
import logo from '../assets/logo.png'
import { CapePicker, ModelPicker, SkinActions, useSkinModel, useTextures } from '../components/Appearance'
import { Gallery } from '../components/Gallery'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { SkinPreview } from '../components/SkinPreview'
import { PreviewBar, useTexturePreview } from '../components/TexturePreview'
import { Badge, Button, Card, Field, TextInput } from '../components/ui'
import { useT } from '../i18n'
import { useStore } from '../store'

/** Primeira abertura: nick (obrigatório), skin e capa (opcionais) e, se o grupo tiver sessão com senha, a senha. */
export function Welcome() {
  const config = useStore((s) => s.config)!
  const instances = useStore((s) => s.instances)
  const saveConfig = useStore((s) => s.saveConfig)
  const installPack = useStore((s) => s.installPack)
  const setPage = useStore((s) => s.setPage)
  const { model, setModel, applyDetected } = useSkinModel()
  const textures = useTextures(applyDetected)
  // A galeria abre no lugar do formulário; nick e senha ficam guardados aqui. Usar uma skin ou capa volta a ele.
  const [galleryKind, setGalleryKind] = useState<TextureKind | null>(null)
  const preview = useTexturePreview({ textures, model, applyDetected, onApplied: () => setGalleryKind(null) })
  const scroller = useRef<HTMLDivElement>(null)
  const t = useT()

  const sessionAddress = PRESET?.sessionAddress ?? null
  // O nick gerado na instalação ("Dev1234") não conta como escolha.
  const [nickname, setNickname] = useState(/^Dev\d{4}$/.test(config.nickname) ? '' : config.nickname)
  const [password, setPassword] = useState(config.session.joinPassword)
  const [server, setServer] = useState<SessionTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const probe = useCallback(async (): Promise<void> => {
    if (!sessionAddress) return
    setServer(null)
    setServer(await window.mirai.invoke('session:test', { address: sessionAddress }))
  }, [sessionAddress])

  useEffect(() => {
    void probe()
  }, [probe])

  // Abrir ou fechar a galeria troca a tela inteira: começa do topo.
  const galleryOpen = galleryKind !== null
  useEffect(() => {
    scroller.current?.scrollTo(0, 0)
  }, [galleryOpen])

  // Fechar sem usar descarta a prévia: o boneco volta a mostrar o que vale de verdade.
  const closeGallery = (): void => {
    preview.clear()
    setGalleryKind(null)
  }

  const probing = sessionAddress !== null && server === null
  const reachable = server?.ok === true
  // Só pede senha quando o servidor responde dizendo que exige uma; se ele estiver fora do ar agora,
  // uma senha que falte aparece como erro ao clicar em Jogar e é informada na aba Sessão.
  const showPassword = reachable && Boolean(server?.passwordRequired)
  const passwordMissing = showPassword && !password
  const nickValid = isValidNickname(nickname)

  const finish = async (): Promise<void> => {
    await saveConfig({ onboarded: true })
    setPage('home')
  }

  const start = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const saved = await saveConfig({
      nickname,
      ...(sessionAddress ? { session: { mode: 'join' as const, joinAddress: sessionAddress, joinPassword: password } } : {})
    })
    if (!saved) {
      setBusy(false)
      return
    }
    // Com o servidor do grupo no ar, confere senha e nick já aqui; senão, isso acontece ao clicar em Jogar.
    if (reachable) {
      try {
        await window.mirai.invoke('session:verify')
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setBusy(false)
        return
      }
    }
    await finish()
    if (PRESET?.modpack && !instances.some((i) => i.origin === 'modpack')) void installPack()
  }

  return (
    // my-auto centraliza quando cabe e deixa rolar normalmente quando a janela é baixa.
    <div ref={scroller} className="relative flex h-full flex-col overflow-y-auto px-8 py-4">
      {galleryKind ? (
        <div className="animate-rise mx-auto grid w-full max-w-5xl items-start gap-5 md:grid-cols-[300px_1fr]">
          <Card className="flex flex-col items-center md:sticky md:top-0">
            <SkinPreview {...preview.shown} nickname={nickname || t('common.player')} width={250} height={340} />
            <PreviewBar state={preview} />
          </Card>
          <Gallery
            kind={galleryKind}
            onKindChange={setGalleryKind}
            onPick={(item) => preview.fromGallery(galleryKind, item)}
            onClose={closeGallery}
            selectedId={preview.selectedId(galleryKind)}
          />
        </div>
      ) : (
        <>
          <div className="absolute top-5 right-5 z-20">
            <LanguageSwitcher className="animate-rise" />
          </div>
          <div className="mx-auto my-auto w-full max-w-[880px]">
            <div className="animate-rise mb-6 flex flex-col items-center text-center">
              <div className="animate-float relative mb-3">
                <div className="absolute inset-2 rounded-3xl bg-accent/40 blur-2xl" />
                <img src={logo} alt="" className="relative h-16 w-16" draggable={false} />
              </div>
              <h1 className="text-3xl font-bold tracking-tight">
                {t.rich('welcome.title', { app: <span className="bg-gradient-to-r from-[#b3a8ff] via-accent to-teal bg-clip-text text-transparent">Mirai Launcher</span> })}
              </h1>
              <p className="mt-2 text-sm text-muted">{t('welcome.subtitle')}</p>
            </div>

            <div className="animate-rise grid gap-5 md:grid-cols-[300px_1fr]" style={{ animationDelay: '120ms' }}>
              <Card className="flex flex-col items-center justify-center">
                <SkinPreview skin={textures.skin} cape={textures.cape} model={model} nickname={nickname || t('common.player')} width={250} height={310} />
              </Card>

              <Card className="p-6">
                <div className="space-y-5">
                  <Field label={t('welcome.nickLabel')} hint={t('welcome.nickHint')}>
                    <TextInput value={nickname} maxLength={16} autoFocus onChange={(e) => setNickname(e.target.value)} placeholder="Steve" />
                  </Field>

                  <div>
                    <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">{t('welcome.skinLabel')}</span>
                    <div className="space-y-2">
                      <ModelPicker model={model} onChange={setModel} />
                      <SkinActions
                        has={Boolean(textures.skin)}
                        onGallery={() => setGalleryKind('skin')}
                        onPick={() => void textures.pickSkin()}
                        onRemove={() => void textures.removeSkin()}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wide text-muted">{t('appearance.cape')}</span>
                      <button
                        type="button"
                        onClick={() => setGalleryKind('cape')}
                        className="rounded-full border border-accent/60 bg-accent/12 px-3 py-1 text-xs font-medium transition-colors hover:border-accent hover:bg-accent/20"
                      >
                        {t('customize.capeGallery')}
                      </button>
                    </div>
                    <CapePicker source={textures.capeSource} onBuiltIn={(c) => void textures.useBuiltInCape(c)} onPick={() => void textures.pickCape()} />
                  </div>

                  {showPassword && (
                    <Field label={t('welcome.passwordLabel')} hint={t('welcome.passwordHint')}>
                      <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
                    </Field>
                  )}
                </div>

                {sessionAddress && (
                  <div className="mt-4 text-xs">
                    {probing ? (
                      <span className="text-muted">{t('welcome.probing')}</span>
                    ) : reachable ? (
                      <Badge tone="ok">{t('welcome.found', { name: server?.serverName ?? '' })}</Badge>
                    ) : (
                      <p className="text-warn">
                        {t('welcome.unreachable')}{' '}
                        <button type="button" className="underline" onClick={() => void probe()}>
                          {t('common.retry')}
                        </button>
                      </p>
                    )}
                  </div>
                )}

                {error && <p className="selectable mt-3 text-sm text-danger">{error}</p>}

                <div className="mt-5 flex items-center justify-between gap-3">
                  <Button variant="ghost" onClick={() => void finish()} disabled={busy}>
                    {t('welcome.skip')}
                  </Button>
                  <Button variant="primary" data-sfx="play" className="px-8" onClick={() => void start()} busy={busy} disabled={!nickValid || passwordMissing || probing}>
                    {t('welcome.start')}
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
