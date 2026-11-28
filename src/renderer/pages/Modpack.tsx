import { useEffect, useMemo, useState } from 'react'
import type { MinecraftNeoForgeGroup } from '@shared/neoforge'
import type { PackSyncResult } from '@shared/types'
import { Badge, Button, Card, Field, PageHeader, Select, TaskProgress, TextInput } from '../components/ui'
import { attempt, useStore } from '../store'

const FOLDER_CHOICES = ['mods', 'config', 'defaultconfigs', 'kubejs', 'resourcepacks', 'scripts']
const FILE_CHOICES = [
  { name: 'options.txt', hint: 'teclas, vídeo, som e demais opções do jogo' },
  { name: 'servers.dat', hint: 'lista de servidores do Multijogador' }
]

export function Modpack() {
  const config = useStore((s) => s.config)!
  const task = useStore((s) => s.tasks.modpack)
  const packCheck = useStore((s) => s.packCheck)
  const game = useStore((s) => s.game)
  const saveConfig = useStore((s) => s.saveConfig)
  const checkPackSilently = useStore((s) => s.checkPackSilently)
  const installPack = useStore((s) => s.installPack)
  const notify = useStore((s) => s.notify)

  const [repo, setRepo] = useState(config.modpack.repo)
  const [ref, setRef] = useState(config.modpack.ref)
  const [token, setToken] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<PackSyncResult | null>(null)

  const syncing = Boolean(task && !task.done)
  const repoDirty = repo.trim() !== config.modpack.repo || (ref.trim() || 'main') !== config.modpack.ref

  useEffect(() => {
    void attempt(() => window.mirai.invoke('modpack:token', {})).then((r) => setHasToken(Boolean(r?.hasToken)))
  }, [])

  const saveRepo = async (): Promise<boolean> => {
    const ok = await saveConfig({ modpack: { repo: repo.trim(), ref: ref.trim() || 'main' } })
    if (ok) await checkPackSilently()
    return ok
  }

  const saveToken = async (value: string): Promise<void> => {
    const res = await attempt(() => window.mirai.invoke('modpack:token', { token: value }), value ? 'Token salvo (criptografado).' : 'Token removido.')
    if (res) {
      setHasToken(res.hasToken)
      setToken('')
    }
  }

  const check = async (): Promise<void> => {
    if (repoDirty && !(await saveRepo())) return
    setChecking(true)
    const res = await attempt(() => window.mirai.invoke('modpack:check'))
    setChecking(false)
    if (res) {
      useStore.setState({ packCheck: res })
      notify(res.updateAvailable ? 'info' : 'ok', res.updateAvailable ? 'Há uma versão para instalar.' : 'Modpack já está atualizado.')
    }
  }

  const sync = async (): Promise<void> => {
    if (repoDirty && !(await saveRepo())) return
    setResult(null)
    const res = await installPack()
    if (res) setResult(res)
  }

  return (
    <div>
      <PageHeader title="Modpack" description="Instale e atualize um modpack direto de um repositório do GitHub. Todos jogam com a mesma base." />

      <div className="space-y-5">
        <Card title="Repositório do GitHub" subtitle="O repositório precisa ter um arquivo mirai-pack.json na raiz.">
          <div className="grid gap-4 md:grid-cols-[1fr_200px]">
            <Field label="Repositório" hint="Formato dono/repositorio, ex.: minha-equipe/meu-modpack">
              <TextInput value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="dono/repositorio" />
            </Field>
            <Field label="Branch ou tag">
              <TextInput value={ref} onChange={(e) => setRef(e.target.value)} placeholder="main" />
            </Field>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_auto]">
            <Field label="Token do GitHub (opcional, só para repositório privado)" hint={hasToken ? 'Há um token salvo, criptografado pelo Windows. Ele só é enviado ao GitHub.' : 'Use um token com permissão somente de leitura (Contents: read).'}>
              <TextInput type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={hasToken ? '••••••••••••' : 'ghp_...'} autoComplete="off" />
            </Field>
            <div className="flex items-end gap-2">
              <Button onClick={() => saveToken(token)} disabled={!token.trim()}>
                Salvar token
              </Button>
              {hasToken && (
                <Button variant="danger" onClick={() => saveToken('')}>
                  Remover
                </Button>
              )}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={check} busy={checking} disabled={!repo.trim() || syncing}>
              Verificar atualização
            </Button>
            <Button variant="primary" onClick={sync} busy={syncing} disabled={!repo.trim() || game.running}>
              {packCheck?.installedVersion ? 'Atualizar modpack' : 'Instalar modpack'}
            </Button>
            {game.running && <Badge tone="warn">Feche o jogo para atualizar</Badge>}
          </div>

          <div className="mt-4 space-y-3 empty:hidden">
            <TaskProgress event={task} />
          </div>

          {packCheck && (
            <div className="mt-4 rounded-lg border border-line bg-bg p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{packCheck.remote.name}</span>
                <Badge tone="accent">v{packCheck.remote.version}</Badge>
                {packCheck.updateAvailable ? <Badge tone="warn">{packCheck.installedVersion ? `Instalada: v${packCheck.installedVersion}` : 'Não instalado'}</Badge> : <Badge tone="ok">Atualizado</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted">
                Minecraft {packCheck.remote.minecraft} · NeoForge {packCheck.remote.neoforge} · {packCheck.remote.fileCount} arquivos
              </p>
            </div>
          )}

          {result && (
            <p className="mt-3 text-sm text-ok">
              Versão {result.version} instalada: {result.downloaded} arquivo(s) baixado(s), {result.removed} removido(s), {result.kept} mantido(s). Seus mods próprios na pasta mods/ foram preservados.
            </p>
          )}
        </Card>

        <ManifestGenerator />
      </div>
    </div>
  )
}

function ManifestGenerator() {
  const notify = useStore((s) => s.notify)
  const showBetas = useStore((s) => s.config!.showBetas)

  const [groups, setGroups] = useState<MinecraftNeoForgeGroup[]>([])
  const [dir, setDir] = useState('')
  const [name, setName] = useState('')
  const [version, setVersion] = useState('1.0.0')
  const [mc, setMc] = useState('')
  const [neoforge, setNeoforge] = useState('')
  const [folders, setFolders] = useState<string[]>(['mods', 'config'])
  const [rootFiles, setRootFiles] = useState<string[]>(['options.txt'])
  const [busy, setBusy] = useState(false)
  const [output, setOutput] = useState<{ path: string; fileCount: number; warnings: string[] } | null>(null)

  useEffect(() => {
    void attempt(() => window.mirai.invoke('versions:list', { includeBeta: showBetas })).then((res) => {
      if (res) {
        setGroups(res.groups)
        setMc((cur) => cur || (res.groups[0]?.minecraft ?? ''))
      }
    })
  }, [showBetas])

  const group = useMemo(() => groups.find((g) => g.minecraft === mc), [groups, mc])
  useEffect(() => {
    setNeoforge((cur) => (group?.versions.some((v) => v.version === cur) ? cur : (group?.versions[0]?.version ?? '')))
  }, [group])

  const pickDir = async (): Promise<void> => {
    const picked = await attempt(() => window.mirai.invoke('dialog:pickDir', { title: 'Pasta do repositório do modpack' }))
    if (!picked) return
    setDir(picked)
    setOutput(null)
    // Se já existe um manifesto, reaproveita os dados (e a versão é sugerida para incremento manual).
    const existing = await attempt(() => window.mirai.invoke('modpack:readLocal', { dir: picked }))
    if (existing) {
      setName(existing.name)
      setVersion(existing.version)
      setMc(existing.minecraft)
      setNeoforge(existing.neoforge)
      notify('info', 'Manifesto existente carregado. Lembre-se de aumentar a versão antes de gerar.')
    }
  }

  const generate = async (): Promise<void> => {
    setBusy(true)
    const res = await attempt(() => window.mirai.invoke('modpack:generate', { dir, name, version, minecraft: mc, neoforge, folders, files: rootFiles }))
    setBusy(false)
    if (res) setOutput(res)
  }

  const toggleFolder = (f: string): void => setFolders((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]))
  const toggleFile = (f: string): void => setRootFiles((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]))
  const ready = dir && name.trim() && version.trim() && mc && neoforge && (folders.length > 0 || rootFiles.length > 0)

  return (
    <Card title="Publicar o seu modpack" subtitle="Para donos de modpack: gere o mirai-pack.json a partir de uma pasta e envie ao GitHub.">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field label="Pasta do modpack (raiz do repositório)">
            <div className="flex gap-2">
              <TextInput value={dir} readOnly placeholder="Nenhuma pasta escolhida" />
              <Button onClick={pickDir}>Escolher...</Button>
            </div>
          </Field>
        </div>
        <Field label="Nome do modpack">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Pack da Equipe" />
        </Field>
        <Field label="Versão do modpack" hint="Aumente a cada publicação: os jogadores veem o aviso de atualização.">
          <TextInput value={version} onChange={(e) => setVersion(e.target.value)} />
        </Field>
        <Field label="Minecraft">
          <Select value={mc} onChange={(e) => setMc(e.target.value)}>
            {groups.map((g) => (
              <option key={g.minecraft} value={g.minecraft}>
                {g.minecraft}
              </option>
            ))}
            {mc && !groups.some((g) => g.minecraft === mc) && <option value={mc}>{mc}</option>}
          </Select>
        </Field>
        <Field label="NeoForge">
          <Select value={neoforge} onChange={(e) => setNeoforge(e.target.value)}>
            {group?.versions.map((v) => (
              <option key={v.version} value={v.version}>
                {v.version}
              </option>
            ))}
            {neoforge && !group?.versions.some((v) => v.version === neoforge) && <option value={neoforge}>{neoforge}</option>}
          </Select>
        </Field>
      </div>

      <div className="mt-4">
        <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">Pastas incluídas</span>
        <div className="flex flex-wrap gap-2">
          {FOLDER_CHOICES.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => toggleFolder(f)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${folders.includes(f) ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted hover:border-muted'}`}
            >
              {f}/
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Arquivos em config/ não sobrescrevem as configurações locais de cada jogador depois da primeira instalação.</p>
      </div>

      <div className="mt-4">
        <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">Arquivos de configurações do jogo</span>
        <div className="flex flex-wrap gap-2">
          {FILE_CHOICES.map((f) => (
            <button
              key={f.name}
              type="button"
              title={f.hint}
              onClick={() => toggleFile(f.name)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${rootFiles.includes(f.name) ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted hover:border-muted'}`}
            >
              {f.name} <span className="text-muted">· {f.hint}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          Copie o <span className="font-mono">options.txt</span> da pasta da sua instância para a pasta do modpack depois de configurar teclas, vídeo e som. Quem instalar o modpack já recebe tudo pronto; atualizações posteriores não sobrescrevem o que cada jogador mudar.
        </p>
      </div>

      <div className="mt-5">
        <Button variant="primary" onClick={generate} busy={busy} disabled={!ready}>
          Gerar mirai-pack.json
        </Button>
      </div>

      {output && (
        <div className="mt-4 rounded-lg border border-ok/40 bg-ok/10 p-4 text-sm">
          <p className="font-medium text-ok">Manifesto gerado com {output.fileCount} arquivo(s).</p>
          <p className="selectable mt-1 break-all text-xs text-muted">{output.path}</p>
          {output.warnings.map((w) => (
            <p key={w} className="mt-2 text-xs text-warn">
              ⚠ {w}
            </p>
          ))}
          <p className="mt-3 text-xs text-muted">
            Próximo passo: faça <span className="font-mono text-ink">git add . &amp;&amp; git commit &amp;&amp; git push</span> nessa pasta. Os jogadores só precisam informar o repositório na aba Modpack.
          </p>
        </div>
      )}
    </Card>
  )
}
