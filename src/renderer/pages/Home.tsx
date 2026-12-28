import { useEffect, useState, type ReactNode } from 'react'
import logo from '../assets/logo.png'
import { PlayerHead, useEffectiveSkin } from '../components/Appearance'
import { Icon, type IconName } from '../components/Icon'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { MenuButton } from '../components/MenuButton'
import { useT } from '../i18n'
import { useStore, type Page } from '../store'

/**
 * Menu inicial, no espírito do menu do jogo: logo no alto e os botões centralizados, do mais usado
 * (Jogar) para o menos. Atalhos de configuração e créditos nos cantos.
 */

interface MenuItem {
  page: Page
  icon: IconName
  label: string
  detail: ReactNode
}

function CornerButton({ page, icon, label, index }: { page: Page; icon: IconName; label: string; index: number }) {
  const setPage = useStore((s) => s.setPage)
  return (
    <button
      type="button"
      data-sfx="open"
      data-sfx-hover
      onClick={() => setPage(page)}
      title={label}
      style={{ animationDelay: `${400 + index * 80}ms` }}
      className="menu-button animate-rise group flex h-11 items-center gap-2 rounded-full border border-line/80 bg-panel/70 px-3.5 text-sm text-muted backdrop-blur-md hover:border-accent/60 hover:text-ink"
    >
      <Icon name={icon} className="h-[18px] w-[18px] transition-transform duration-500 ease-[var(--ease-spring)] group-hover:rotate-[20deg]" />
      {label}
    </button>
  )
}

const SESSION_KEY = { solo: 'home.session.solo', host: 'home.session.host', join: 'home.session.join' } as const

export function Home() {
  const config = useStore((s) => s.config)!
  const instances = useStore((s) => s.instances)
  const game = useStore((s) => s.game)
  const packCheck = useStore((s) => s.packCheck)
  const packCheckFailed = useStore((s) => s.packCheckFailed)
  const version = useStore((s) => s.appInfo?.version)
  const setPage = useStore((s) => s.setPage)
  const t = useT()

  const [skin, setSkin] = useState<string | null>(null)
  useEffect(() => {
    void window.mirai
      .invoke('skin:get')
      .then((info) => setSkin(info.dataUrl))
      .catch(() => undefined)
  }, [])
  const head = useEffectiveSkin(skin, config.skinModel)

  const active = instances.find((i) => i.id === config.activeInstanceId)
  const packName = packCheck?.remote.name
  const updateReady = Boolean(packCheck?.updateAvailable && packCheck.installedVersion)

  const play: MenuItem = {
    page: 'play',
    icon: 'play',
    label: game.opening ? t('play.opening') : game.running ? t('home.gameRunning') : t('nav.play'),
    detail: game.running ? t('home.gameRunningDetail') : active ? `${active.name} · NeoForge ${active.neoforge}` : t('home.noInstance')
  }
  // Uma linha com dois itens é uma linha dividida: o menu cabe inteiro na janela mínima.
  const rows: MenuItem[][] = [
    [{ page: 'customize', icon: 'user', label: t('nav.customize'), detail: t('home.customizeDetail') }],
    [
      { page: 'shaders', icon: 'shaders', label: t('nav.shaders'), detail: t('home.shadersDetail') },
      { page: 'horizons', icon: 'horizon', label: t('nav.horizons'), detail: t('home.horizonsDetail') }
    ],
    [{ page: 'session', icon: 'session', label: t('nav.session'), detail: t(SESSION_KEY[config.session.mode]) }],
    [
      { page: 'modpack', icon: 'pack', label: t('nav.modpack'), detail: packName ?? (config.modpack.repo ? config.modpack.repo : t('home.modpackNone')) },
      { page: 'versions', icon: 'versions', label: t('nav.versions'), detail: t.plural('home.instances', instances.length) }
    ]
  ]
  const packUpdate = <span className="h-2 w-2 shrink-0 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]" title={t('home.updateAvailable')} />

  return (
    <div className="relative flex h-full flex-col">
      <header className="flex items-start justify-between p-5">
        <button
          type="button"
          data-sfx="open"
          data-sfx-hover
          onClick={() => setPage('customize')}
          title={t('nav.customize')}
          className="menu-button animate-rise flex items-center gap-3 rounded-full border border-line/80 bg-panel/70 py-1.5 pr-4 pl-1.5 backdrop-blur-md hover:border-accent/60"
        >
          <PlayerHead src={head} size={32} className="rounded-full" />
          <span className="text-left leading-tight">
            <span className="block text-sm font-semibold">{config.nickname}</span>
            <span className="block text-[11px] text-muted">{game.running ? t('home.playingNow') : t('home.readyToPlay')}</span>
          </span>
        </button>
        <div className="flex gap-2">
          <LanguageSwitcher className="animate-rise" style={{ animationDelay: '400ms' }} />
          <CornerButton page="settings" icon="settings" label={t('nav.settings')} index={1} />
          <CornerButton page="credits" icon="info" label={t('nav.credits')} index={2} />
        </div>
      </header>

      <main className="-mt-6 flex flex-1 flex-col items-center justify-center px-6">
        <div className="animate-rise mb-7 flex flex-col items-center text-center [@media(max-height:660px)]:mb-4">
          <div className="animate-float relative mb-3 [@media(max-height:660px)]:hidden">
            <div className="absolute inset-2 rounded-[28px] bg-accent/40 blur-2xl" />
            <img src={logo} alt="" draggable={false} className="relative h-20 w-20 drop-shadow-[0_10px_24px_rgb(0_0_0/0.5)]" />
          </div>
          <h1 className="bg-gradient-to-r from-[#b3a8ff] via-accent to-teal bg-clip-text text-5xl font-bold tracking-tight text-transparent [@media(max-height:660px)]:text-4xl">Mirai Launcher</h1>
          <p className="mt-2 text-sm tracking-wide text-muted">{t('home.tagline')}</p>
        </div>

        <nav className="flex w-full max-w-[420px] flex-col gap-2.5">
          <MenuButton
            {...play}
            onClick={() => setPage(play.page)}
            index={0}
            primary
            badge={game.running ? <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-ok shadow-[0_0_10px_var(--color-ok)]" /> : null}
          />
          {rows.map((row, i) => {
            const before = 1 + rows.slice(0, i).flat().length
            const buttons = row.map((item, j) => (
              <MenuButton
                key={item.page}
                {...item}
                onClick={() => setPage(item.page)}
                index={before + j}
                compact={row.length > 1}
                badge={item.page === 'modpack' && updateReady ? packUpdate : null}
              />
            ))
            return row.length === 1 ? (
              buttons[0]
            ) : (
              <div key={row[0].page} className="grid grid-cols-2 gap-2.5">
                {buttons}
              </div>
            )
          })}
        </nav>
      </main>

      <footer className="flex items-end justify-between px-5 pt-2 pb-4 text-xs text-muted/80">
        <span className="animate-rise" style={{ animationDelay: '600ms' }}>
          Mirai Launcher {version && `v${version}`}
        </span>
        {updateReady && packCheck ? (
          <button
            type="button"
            data-sfx="open"
            onClick={() => setPage('play')}
            title={t('home.packUpdateHint')}
            className="animate-rise rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-accent transition-colors hover:bg-accent/20"
          >
            {t('home.packUpdate', { from: packCheck.installedVersion ?? '', to: packCheck.remote.version })}
            <span className="ml-1.5 text-accent/70">· {t('home.packUpdateHint')}</span>
          </button>
        ) : packCheckFailed && config.modpack.repo ? (
          <span className="animate-rise rounded-full border border-line/60 bg-panel/60 px-3 py-1">{t('home.packCheckFailed')}</span>
        ) : null}
      </footer>
    </div>
  )
}
