import { useEffect, type ReactNode } from 'react'
import { PRESET } from '@shared/preset'
import logo from './assets/logo.png'
import { Credits } from './pages/Credits'
import { Customize } from './pages/Customize'
import { Modpack } from './pages/Modpack'
import { Play } from './pages/Play'
import { Session } from './pages/Session'
import { Settings } from './pages/Settings'
import { Versions } from './pages/Versions'
import { Welcome } from './pages/Welcome'
import { useStore, type Page } from './store'

const NAV: { id: Page; label: string; icon: string }[] = [
  { id: 'play', label: 'Jogar', icon: '▶' },
  { id: 'versions', label: 'Versões', icon: '◆' },
  { id: 'modpack', label: 'Modpack', icon: '❖' },
  { id: 'customize', label: 'Personalizar', icon: '☺' },
  { id: 'session', label: 'Sessão', icon: '⇄' },
  { id: 'settings', label: 'Configurações', icon: '⚙' },
  { id: 'credits', label: 'Créditos', icon: 'ⓘ' }
]

const PAGES: Record<Page, () => ReactNode> = {
  play: () => <Play />,
  versions: () => <Versions />,
  modpack: () => <Modpack />,
  customize: () => <Customize />,
  session: () => <Session />,
  settings: () => <Settings />,
  credits: () => <Credits />
}

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  const tones = { ok: 'border-ok/50', error: 'border-danger/60', info: 'border-accent/50' }
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-96 max-w-[90vw] flex-col gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className={`selectable pointer-events-auto rounded-lg border bg-panel2 px-4 py-3 text-left text-sm shadow-lg ${tones[t.kind]}`}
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
  const setPage = useStore((s) => s.setPage)
  const game = useStore((s) => s.game)
  const onboarded = useStore((s) => s.config?.onboarded ?? true)
  const init = useStore((s) => s.init)

  useEffect(() => {
    void init()
  }, [init])

  if (!ready) {
    return <div className="flex h-full items-center justify-center text-muted">Carregando...</div>
  }

  if (PRESET && !onboarded) {
    return (
      <>
        <Welcome preset={PRESET} />
        <Toasts />
      </>
    )
  }

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex items-center gap-3 px-5 pt-6 pb-5">
          <img src={logo} alt="" className="h-9 w-9" draggable={false} />
          <div className="bg-gradient-to-r from-accent to-teal bg-clip-text text-lg font-bold text-transparent">Mirai Mine</div>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPage(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors ${page === item.id ? 'bg-accent/15 text-ink' : 'text-muted hover:bg-panel2 hover:text-ink'}`}
            >
              <span className="w-4 text-center text-accent">{item.icon}</span>
              {item.label}
              {item.id === 'play' && game.running && <span className="ml-auto h-2 w-2 rounded-full bg-ok" />}
            </button>
          ))}
        </nav>
        <div className="border-t border-line px-4 py-3 text-[11px] leading-snug text-muted">
          Não é um produto oficial Minecraft. Não é afiliado à Mojang nem à Microsoft.
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto p-8">
        <div className="mx-auto max-w-4xl">{PAGES[page]()}</div>
      </main>
      <Toasts />
    </div>
  )
}
