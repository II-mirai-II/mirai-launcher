import { Banner, Button, Card, PageHeader } from '../components/ui'
import { attempt, useStore } from '../store'

interface Credit {
  name: string
  role: string
  license: string
  url: string
}

const CREDITS: Credit[] = [
  { name: 'NeoForge', role: 'Loader de mods usado nas instâncias', license: 'LGPL-2.1', url: 'https://neoforged.net' },
  { name: 'Eclipse Temurin (Adoptium)', role: 'Java baixado pelo botão “Instalar Java”', license: 'GPL-2.0 com Classpath Exception', url: 'https://adoptium.net' },
  { name: 'authlib-injector', role: 'Skins em sessões LAN/servidor (baixado em execução, não embutido)', license: 'AGPL-3.0', url: 'https://github.com/yushijinhun/authlib-injector' },
  { name: 'skinview3d', role: 'Pré-visualização 3D da skin', license: 'MIT', url: 'https://github.com/bs-community/skinview3d' },
  { name: 'X Minecraft Launcher Core (@xmcl)', role: 'Instalação e execução do Minecraft', license: 'MIT', url: 'https://github.com/Voxelum/minecraft-launcher-core-node' },
  { name: 'Electron', role: 'Aplicativo desktop', license: 'MIT', url: 'https://www.electronjs.org' },
  { name: 'React', role: 'Interface', license: 'MIT', url: 'https://react.dev' }
]

export function Credits() {
  const version = useStore((s) => s.appInfo?.version)
  const open = (url: string): void => void attempt(() => window.mirai.invoke('app:openExternal', url))

  return (
    <div>
      <PageHeader title="Créditos e aviso legal" />

      <Banner tone="warn">
        <strong>Este NÃO é um produto oficial do Minecraft.</strong> O Mirai Mine Launcher é uma ferramenta independente, <strong>não aprovada, não afiliada e não associada à Mojang Studios nem à Microsoft</strong>.
      </Banner>

      <div className="space-y-5">
        <Card title="Sobre">
          <div className="selectable space-y-3 text-sm leading-relaxed text-muted">
            <p>
              Mirai Mine Launcher {version && `v${version}`} é um launcher feito para <strong className="text-ink">desenvolvedores de mods</strong> testarem seus mods com NeoForge, de forma rápida e compartilhada em equipe.
            </p>
            <p>
              “Minecraft” é uma marca registrada da Mojang Synergies AB. Todos os direitos sobre o jogo, nome, marca e arte pertencem aos seus respectivos donos. Este launcher não contém nem distribui arquivos do jogo: tudo é baixado dos servidores oficiais da Mojang e do NeoForge.
            </p>
            <p>
              Para jogar é necessário possuir uma licença legítima do Minecraft: Java Edition. O launcher usa um modo de teste local por nickname, voltado exclusivamente a desenvolvimento de mods, e não substitui a conta oficial nem dá acesso a servidores que exijam autenticação da Microsoft.
            </p>
            <p>
              O uso do Minecraft está sujeito ao{' '}
              <button type="button" className="text-accent underline" onClick={() => open('https://www.minecraft.net/eula')}>
                EULA da Mojang
              </button>{' '}
              e às{' '}
              <button type="button" className="text-accent underline" onClick={() => open('https://www.minecraft.net/usage-guidelines')}>
                diretrizes de uso
              </button>
              .
            </p>
          </div>
        </Card>

        <Card title="Software de terceiros" subtitle="Obrigado aos projetos que tornam isto possível.">
          <ul className="divide-y divide-line">
            {CREDITS.map((c) => (
              <li key={c.name} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <div>
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-muted">
                    {c.role} · {c.license}
                  </div>
                </div>
                <Button variant="ghost" onClick={() => open(c.url)}>
                  Abrir site
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}
