import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import logo from '../assets/logo.png'
import { PlayerHead, useEffectiveSkin } from '../components/Appearance'
import { Icon, type IconName } from '../components/Icon'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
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

function MenuButton({ item, index, primary = false, compact = false, badge }: { item: MenuItem; index: number; primary?: boolean; compact?: boolean; badge?: ReactNode }) {
  const setPage = useStore((s) => s.setPage)
  return (
    // Três camadas de movimento: entrada (escalonada), flutuação contínua e o hover do próprio botão.
    <div className="animate-rise" style={{ animationDelay: `${120 + index * 70}ms` }}>
      <div className="animate-float" style={{ animationDelay: `${-index * 1.1}s` } as CSSProperties}>
        <button
          type="button"
          data-sfx="open"
          data-sfx-hover
          onClick={() => setPage(item.page)}
          className={`menu-button group flex w-full items-center gap-4 rounded-2xl border text-left backdrop-blur-md ${
            primary
              ? 'h-[72px] border-accent/60 bg-gradient-to-r from-accent/90 via-[#7a68f5]/90 to-[#5f4de0]/90 px-5 text-white shadow-[0_14px_40px_-14px_rgb(139_123_255/0.9)] hover:border-white/40 hover:shadow-[0_20px_50px_-12px_rgb(139_123_255/1)]'
              : `${compact ? 'h-14 px-4' : 'h-[60px] px-5'} border-line/80 bg-panel/70 text-ink shadow-[0_10px_30px_-18px_rgb(0_0_0/0.9)] hover:border-accent/60 hover:bg-panel2/80 hover:shadow-[0_14px_36px_-16px_rgb(139_123_255/0.55)]`
          }`}
        >
          <span
            className={`flex shrink-0 items-center justify-center rounded-xl transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-110 ${
              primary ? 'h-11 w-11 bg-white/15' : compact ? 'h-8 w-8 bg-accent/12 text-accent' : 'h-9 w-9 bg-accent/12 text-accent'
            }`}
          >
            <Icon name={item.icon} className={primary ? 'h-6 w-6' : 'h-[18px] w-[18px]'} />
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block font-semibold ${primary ? 'text-lg' : compact ? 'text-sm' : 'text-[15px]'}`}>{item.label}</span>
            {item.detail && <span className={`block truncate text-xs ${primary ? 'text-white/75' : 'text-muted'}`}>{item.detail}</span>}
          </span>
          {badge}
          <Icon
            name="chevron"
            className={`h-4 w-4 shrink-0 -translate-x-1 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-70 ${compact ? 'hidden' : ''}`}
          />
        </button>
      </div>
    </div>
  )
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
    label: game.running ? t('home.gameRunning') : t('nav.play'),
    detail: game.running ? t('home.gameRunningDetail') : active ? `${active.name} · NeoForge ${active.neoforge}` : t('home.noInstance')
  }
  const items: MenuItem[] = [
    { page: 'customize', icon: 'user', label: t('nav.customize'), detail: t('home.customizeDetail') },
    { page: 'session', icon: 'session', label: t('nav.session'), detail: t(SESSION_KEY[config.session.mode]) }
  ]
  const pair: MenuItem[] = [
    { page: 'modpack', icon: 'pack', label: t('nav.modpack'), detail: packName ?? (config.modpack.repo ? config.modpack.repo : t('home.modpackNone')) },
    { page: 'versions', icon: 'versions', label: t('nav.versions'), detail: t.plural('home.instances', instances.length) }
  ]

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
        <div className="animate-rise mb-9 flex flex-col items-center text-center">
          <div className="animate-float relative mb-4">
            <div className="absolute inset-2 rounded-[28px] bg-accent/40 blur-2xl" />
            <img src={logo} alt="" draggable={false} className="relative h-24 w-24 drop-shadow-[0_10px_24px_rgb(0_0_0/0.5)]" />
          </div>
          <h1 className="bg-gradient-to-r from-[#b3a8ff] via-accent to-teal bg-clip-text text-5xl font-bold tracking-tight text-transparent">Mirai Launcher</h1>
          <p className="mt-2 text-sm tracking-wide text-muted">{t('home.tagline')}</p>
        </div>

        <nav className="flex w-full max-w-[420px] flex-col gap-3">
          <MenuButton
            item={play}
            index={0}
            primary
            badge={game.running ? <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-ok shadow-[0_0_10px_var(--color-ok)]" /> : null}
          />
          {items.map((item, i) => (
            <MenuButton key={item.page} item={item} index={i + 1} />
          ))}
          <div className="grid grid-cols-2 gap-3">
            {pair.map((item, i) => (
              <MenuButton
                key={item.page}
                item={item}
                index={i + 3}
                compact
                badge={item.page === 'modpack' && updateReady ? <span className="h-2 w-2 shrink-0 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]" title={t('home.updateAvailable')} /> : null}
              />
            ))}
          </div>
        </nav>
      </main>

      <footer className="flex items-end justify-between p-5 text-xs text-muted/80">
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
