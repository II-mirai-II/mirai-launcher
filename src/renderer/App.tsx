import { useEffect, type ReactNode } from 'react'
import { Backdrop } from './components/Backdrop'
import { CrashDialog } from './components/CrashDialog'
import { DisplayNotice } from './components/DisplayNotice'
import { PackUpdateScreen, StartupScreen, UpdateBar, UpdateScreen } from './components/UpdateScreen'
import { Credits } from './pages/Credits'
import { Customize } from './pages/Customize'
import { Home } from './pages/Home'
import { Horizons } from './pages/Horizons'
import { Modpack } from './pages/Modpack'
import { Play } from './pages/Play'
import { Session } from './pages/Session'
import { Settings } from './pages/Settings'
import { Shaders } from './pages/Shaders'
import { Versions } from './pages/Versions'
import { Welcome } from './pages/Welcome'
import { LANGUAGE_LOCALES, setActiveLanguage } from '@shared/i18n'
import { useLanguage } from './i18n'
import { benchmarkGpu } from './gpu-benchmark'
import { installUiSounds, setUiVolume, sfx } from './sound'
import { useStore, type Page } from './store'

const PAGES: Record<Exclude<Page, 'home'>, () => ReactNode> = {
  play: () => <Play />,
  versions: () => <Versions />,
  modpack: () => <Modpack />,
  customize: () => <Customize />,
  shaders: () => <Shaders />,
  horizons: () => <Horizons />,
  session: () => <Session />,
  settings: () => <Settings />,
  credits: () => <Credits />
}

/** Avisos no canto de baixo: à direita; nas boas-vindas, à esquerda, para não cobrir o botão Começar. */
function Toasts({ side }: { side: 'left' | 'right' }) {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  const tones = { ok: 'before:bg-ok', error: 'before:bg-danger', info: 'before:bg-accent' }
  return (
    <div className={`pointer-events-none fixed ${side === 'left' ? 'left-5' : 'right-5'} bottom-5 z-50 flex w-96 max-w-[90vw] flex-col gap-2`}>
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          data-sfx="none"
          onClick={() => dismiss(t.id)}
          className={`selectable animate-toast pointer-events-auto relative overflow-hidden rounded-xl border border-line/80 bg-panel2/90 py-3 pr-4 pl-5 text-left text-sm shadow-[0_16px_40px_-16px_rgb(0_0_0/0.9)] backdrop-blur-md before:absolute before:inset-y-0 before:left-0 before:w-1 ${tones[t.kind]}`}
        >
          {t.message}
        </button>
      ))}
    </div>
  )
}

export function App() {
  const ready = useStore((s) => s.ready)
  const page = useStore((s) => s.page)
  const section = useStore((s) => s.settingsSection)
  const setPage = useStore((s) => s.setPage)
  const onboarded = useStore((s) => s.config?.onboarded ?? true)
  const volume = useStore((s) => s.config?.uiVolume)
  const language = useLanguage()
  const init = useStore((s) => s.init)
  // Tela cheia da atualização: sempre que o instalador está sendo chamado (também pelo botão do aviso) e, na
  // abertura, enquanto baixa a versão achada ou quando a instalação não foi (tentar de novo / agora não).
  const updating = useStore((s) => {
    const phase = s.update?.phase
    if (phase === 'installing') return true
    if (!s.updateBlocking || s.updateSkipped) return false
    return phase === 'downloading' || (phase === 'ready' && s.update?.installIssue !== undefined)
  })
  const packUpdating = useStore((s) => s.packStartup)
  const displayNotice = useStore((s) => s.displayNotice)
  const closeDisplayNotice = useStore((s) => s.closeDisplayNotice)
  const crash = useStore((s) => s.crash)
  const closeCrash = useStore((s) => s.closeCrash)
  const checkDisplay = useStore((s) => s.checkDisplay)
  const gameRunning = useStore((s) => s.game.running)
  const packBusy = useStore((s) => s.tasks.modpack !== undefined && !s.tasks.modpack.done)
  /** O menu está livre: sem atualização, boas-vindas, jogo aberto nem modpack sendo baixado. */
  const idle = ready && !updating && !packUpdating && onboarded && !gameRunning && !packBusy

  useEffect(() => {
    installUiSounds()
    void init()
  }, [init])

  useEffect(() => {
    if (volume !== undefined) setUiVolume(volume)
  }, [volume])

  useEffect(() => {
    document.documentElement.lang = LANGUAGE_LOCALES[language]
    setActiveLanguage(language)
  }, [language])

  // Placa fora da tabela do launcher (e PC sem vídeo duplo): mede uma vez, em segundo plano, depois que o menu
  // abre. A nota fica no config e a próxima abertura do jogo já escolhe o nível com ela.
  useEffect(() => {
    if (!ready || updating || packUpdating) return
    const timer = setTimeout(() => {
      void window.mirai
        .invoke('graphics:status')
        .then(async (s) => {
          if (!s.detected?.needsBenchmark || !s.detected.gpu || useStore.getState().game.running) return
          const score = await benchmarkGpu()
          if (score !== null) await window.mirai.invoke('graphics:benchmark', { gpu: s.detected.gpu, score })
        })
        .catch(() => undefined)
    }, 4000)
    return () => clearTimeout(timer)
  }, [ready, updating, packUpdating])

  // Monitor (Hz, G-Sync, FreeSync): confere quando o menu fica livre (na abertura, depois de instalar o modpack, ao
  // fechar o jogo) e quando o jogador volta para a janela, que é o caminho de quem foi ligar o G-Sync.
  useEffect(() => {
    if (!idle) return
    void checkDisplay(true)
    const onFocus = (): void => void checkDisplay()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [idle, checkDisplay])

  // Esc volta uma tela, como no jogo: da subaba para as Configurações, e do resto para o menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = useStore.getState()
      if (e.key !== 'Escape' || e.defaultPrevented || s.page === 'home') return
      sfx.back()
      if (s.settingsSection) s.setSettingsSection(null)
      else setPage('home')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setPage])

  if (!ready) return <StartupScreen />

  const modal = idle && page === 'home' ? displayNotice : null

  return (
    <div className="relative h-full">
      {/* Com o aviso aberto, o teclado também não alcança o que está atrás dele. */}
      <div className="h-full" inert={modal !== null}>
        <Backdrop quiet={!onboarded ? false : page !== 'home'} />
        {updating ? (
          <UpdateScreen />
        ) : packUpdating ? (
          <PackUpdateScreen />
        ) : !onboarded ? (
          <Welcome />
        ) : page === 'home' ? (
          <div key="home" className="animate-page h-full">
            <Home />
          </div>
        ) : (
          <main key={`${page}/${section ?? ''}`} className="animate-page h-full overflow-y-auto px-10 pt-7 pb-12">
            <div className="mx-auto max-w-5xl">{PAGES[page]()}</div>
          </main>
        )}
        {!updating && <UpdateBar />}
      </div>
      {modal && <DisplayNotice notice={modal} onClose={closeDisplayNotice} />}
      {crash && !updating && !packUpdating && <CrashDialog crash={crash} onClose={closeCrash} />}
      <Toasts side={onboarded ? 'right' : 'left'} />
    </div>
  )
}
