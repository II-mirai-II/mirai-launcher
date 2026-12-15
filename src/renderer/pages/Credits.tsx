import { Banner, Button, Card, PageHeader } from '../components/ui'
import type { MessageKey } from '@shared/i18n'
import { useT } from '../i18n'
import { attempt } from '../store'

interface Credit {
  name: string
  role: MessageKey
  license: string
  url: string
}

const CREDITS: Credit[] = [
  { name: 'NeoForge', role: 'credits.neoforge', license: 'LGPL-2.1', url: 'https://neoforged.net' },
  { name: 'Eclipse Temurin (Adoptium)', role: 'credits.temurin', license: 'GPL-2.0 + Classpath Exception', url: 'https://adoptium.net' },
  { name: 'authlib-injector', role: 'credits.authlib', license: 'AGPL-3.0', url: 'https://github.com/yushijinhun/authlib-injector' },
  { name: 'skinview3d', role: 'credits.skinview', license: 'MIT', url: 'https://github.com/bs-community/skinview3d' },
  { name: 'X Minecraft Launcher Core (@xmcl)', role: 'credits.xmcl', license: 'MIT', url: 'https://github.com/Voxelum/minecraft-launcher-core-node' },
  { name: 'Electron', role: 'credits.electron', license: 'MIT', url: 'https://www.electronjs.org' },
  { name: 'React', role: 'credits.react', license: 'MIT', url: 'https://react.dev' }
]

export function Credits() {
  const open = (url: string): void => void attempt(() => window.mirai.invoke('app:openExternal', url))
  const t = useT()

  return (
    <div>
      <PageHeader title={t('credits.title')} />

      <Banner tone="warn">
        {t.rich('credits.disclaimer', { notOfficial: <strong>{t('credits.notOfficial')}</strong>, notAffiliated: <strong>{t('credits.notAffiliated')}</strong> })}
      </Banner>

      <div className="space-y-5">
        <Card title={t('credits.thirdParty')} subtitle={t('credits.thanks')}>
          <ul className="divide-y divide-line">
            {CREDITS.map((c) => (
              <li key={c.name} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <div>
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-muted">
                    {t(c.role)} · {c.license}
                  </div>
                </div>
                <Button variant="ghost" onClick={() => open(c.url)}>
                  {t('credits.openSite')}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}
