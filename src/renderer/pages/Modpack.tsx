import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MinecraftNeoForgeGroup } from '@shared/neoforge'
import { Badge, Button, Card, Field, PageHeader, Select, TaskProgress, TextInput } from '../components/ui'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'

const FOLDER_CHOICES = ['mods', 'config', 'defaultconfigs', 'kubejs', 'resourcepacks', 'scripts']
const FILE_CHOICES = [
  { name: 'options.txt', hint: 'modpack.file.options' },
  { name: 'servers.dat', hint: 'modpack.file.servers' }
] as const

export function Modpack() {
  const config = useStore((s) => s.config)!
  const task = useStore((s) => s.tasks.modpack)
  const packCheck = useStore((s) => s.packCheck)
  const game = useStore((s) => s.game)
  const saveConfig = useStore((s) => s.saveConfig)
  const installPack = useStore((s) => s.installPack)
  const t = useT()

  const savedRepo = config.modpack.repo
  const savedRef = config.modpack.ref
  const [repo, setRepo] = useState(savedRepo)
  const [ref, setRef] = useState(savedRef)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)

  const syncing = Boolean(task && !task.done)
  const repoDirty = repo.trim() !== savedRepo || (ref.trim() || 'main') !== savedRef

  // Verifica o repositório salvo ao abrir a aba e sempre que ele muda; o erro fica visível aqui.
  const check = useCallback(async (): Promise<void> => {
    setCheckError(null)
    if (!savedRepo) {
      useStore.setState({ packCheck: null })
      return
    }
    setChecking(true)
    try {
      useStore.setState({ packCheck: await window.mirai.invoke('modpack:check') })
    } catch (err) {
      useStore.setState({ packCheck: null })
      setCheckError(err instanceof Error ? err.message : String(err))
    } finally {
      setChecking(false)
    }
  }, [savedRepo, savedRef])

  useEffect(() => {
    void check()
  }, [check])

  const save = (): Promise<boolean> => saveConfig({ modpack: { repo: repo.trim(), ref: ref.trim() || 'main' } })

  const discard = (): void => {
    setRepo(savedRepo)
    setRef(savedRef)
  }

  const sync = async (): Promise<void> => {
    if (repoDirty && !(await save())) return
    await installPack()
  }

  const action = !packCheck ? null : !packCheck.updateAvailable ? t('modpack.repair') : packCheck.installedVersion ? t('modpack.update') : t('modpack.install')

  return (
    <div>
      <PageHeader title={t('nav.modpack')} description={t('modpack.description')} />

      <div className="space-y-5">
        <Card title={t('modpack.repoCard')}>
          <div className="grid gap-4 md:grid-cols-[1fr_200px]">
            <Field label={t('modpack.repo')} hint={t('modpack.repoHint')}>
              <TextInput value={repo} onChange={(e) => setRepo(e.target.value)} placeholder={t('modpack.repoPlaceholder')} />
            </Field>
            <Field label={t('modpack.ref')}>
              <TextInput value={ref} onChange={(e) => setRef(e.target.value)} placeholder="main" />
            </Field>
          </div>

          {repoDirty ? (
            <div className="mt-4 flex gap-2">
              <Button variant="primary" onClick={() => void save()}>
                {t('common.save')}
              </Button>
              <Button variant="ghost" onClick={discard}>
                {t('customize.discard')}
              </Button>
            </div>
          ) : !savedRepo ? (
            <p className="mt-4 text-sm text-muted">{t('modpack.none')}</p>
          ) : checking && !packCheck ? (
            <p className="mt-4 text-sm text-muted">{t('modpack.checking')}</p>
          ) : checkError ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
              <span className="selectable text-danger">{checkError}</span>
              <Button variant="ghost" onClick={() => void check()}>
                {t('common.retry')}
              </Button>
            </div>
          ) : (
            packCheck && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-line bg-bg p-4 text-sm">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{packCheck.remote.name}</span>
                    <Badge tone="accent">v{packCheck.remote.version}</Badge>
                    {packCheck.updateAvailable ? <Badge tone="warn">{packCheck.installedVersion ? t('modpack.installedVersion', { version: packCheck.installedVersion }) : t('modpack.notInstalled')}</Badge> : <Badge tone="ok">{t('modpack.upToDate')}</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    Minecraft {packCheck.remote.minecraft} · NeoForge {packCheck.remote.neoforge} · {t.plural('modpack.files', packCheck.remote.fileCount)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" onClick={() => void check()} busy={checking} disabled={syncing}>
                    {t('modpack.checkAgain')}
                  </Button>
                  <Button variant={packCheck.updateAvailable ? 'primary' : 'secondary'} onClick={() => void sync()} busy={syncing} disabled={game.running}>
                    {action}
                  </Button>
                </div>
              </div>
            )
          )}

          {game.running && savedRepo && (
            <p className="mt-3 text-xs text-warn">{t('modpack.closeGame')}</p>
          )}
          <div className="mt-4 space-y-3 empty:hidden">
            <TaskProgress event={task} />
          </div>

          <PrivateRepoToken />
        </Card>

        <ManifestGenerator />
      </div>
    </div>
  )
}

/** Token do GitHub para repositório privado: recolhido por padrão, já que a maioria dos modpacks é público. */
function PrivateRepoToken() {
  const [token, setToken] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [open, setOpen] = useState(false)
  const t = useT()

  useEffect(() => {
    void attempt(() => window.mirai.invoke('modpack:token', {})).then((r) => setHasToken(Boolean(r?.hasToken)))
  }, [])

  const saveToken = async (value: string): Promise<void> => {
    const res = await attempt(() => window.mirai.invoke('modpack:token', { token: value }), value ? t('modpack.tokenSaved') : t('modpack.tokenRemoved'))
    if (res) {
      setHasToken(res.hasToken)
      setToken('')
      setOpen(false)
    }
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      {!open ? (
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          {hasToken ? <Badge tone="ok">{t('modpack.tokenSavedBadge')}</Badge> : <span>{t('modpack.privateRepo')}</span>}
          <button type="button" className="text-accent underline" onClick={() => setOpen(true)}>
            {hasToken ? t('modpack.changeToken') : t('modpack.setToken')}
          </button>
          {hasToken && (
            <button type="button" className="text-danger underline" onClick={() => void saveToken('')}>
              {t('modpack.remove')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[1fr_auto]">
          <Field label={t('modpack.token')} hint={t('modpack.tokenHint')}>
            <TextInput type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="ghp_..." autoComplete="off" autoFocus />
          </Field>
          <div className="flex items-end gap-2">
            <Button variant="primary" onClick={() => void saveToken(token)} disabled={!token.trim()}>
              {t('modpack.saveToken')}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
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
  const [open, setOpen] = useState(false)
  const t = useT()

  useEffect(() => {
    if (!open) return
    void attempt(() => window.mirai.invoke('versions:list', { includeBeta: showBetas })).then((res) => {
      if (res) {
        setGroups(res.groups)
        setMc((cur) => cur || (res.groups[0]?.minecraft ?? ''))
      }
    })
  }, [open, showBetas])

  const group = useMemo(() => groups.find((g) => g.minecraft === mc), [groups, mc])
  useEffect(() => {
    setNeoforge((cur) => (group?.versions.some((v) => v.version === cur) ? cur : (group?.versions[0]?.version ?? '')))
  }, [group])

  const pickDir = async (): Promise<void> => {
    const picked = await attempt(() => window.mirai.invoke('dialog:pickDir', { title: t('manifest.pickTitle') }))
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
      notify('info', t('manifest.loaded'))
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
    <Card
      title={t('manifest.title')}
      subtitle={t('manifest.subtitle')}
      actions={
        <Button variant="ghost" onClick={() => setOpen((o) => !o)}>
          {open ? t('common.hide') : t('common.open')}
        </Button>
      }
    >
      {open && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <Field label={t('manifest.folder')}>
                <div className="flex gap-2">
                  <TextInput value={dir} readOnly placeholder={t('dedicated.noFolder')} />
                  <Button onClick={pickDir}>{t('common.choose')}</Button>
                </div>
              </Field>
            </div>
            <Field label={t('manifest.name')}>
              <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder={t('manifest.namePlaceholder')} />
            </Field>
            <Field label={t('manifest.version')} hint={t('manifest.versionHint')}>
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
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">{t('manifest.folders')}</span>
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
            <p className="mt-2 text-xs text-muted">{t('manifest.foldersHint')}</p>
          </div>

          <div className="mt-4">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">{t('manifest.files')}</span>
            <div className="flex flex-wrap gap-2">
              {FILE_CHOICES.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  title={t(f.hint)}
                  onClick={() => toggleFile(f.name)}
                  className={`rounded-full border px-3 py-1 text-xs transition-colors ${rootFiles.includes(f.name) ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted hover:border-muted'}`}
                >
                  {f.name} <span className="text-muted">· {t(f.hint)}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">{t.rich('manifest.optionsHint', { file: <span className="font-mono">options.txt</span> })}</p>
          </div>

          <div className="mt-5">
            <Button variant="primary" onClick={generate} busy={busy} disabled={!ready}>
              {t('manifest.generate')}
            </Button>
          </div>

          {output && (
            <div className="mt-4 rounded-lg border border-ok/40 bg-ok/10 p-4 text-sm">
              <p className="font-medium text-ok">{t('manifest.generated', { count: output.fileCount })}</p>
              <p className="selectable mt-1 break-all text-xs text-muted">{output.path}</p>
              {output.warnings.map((w) => (
                <p key={w} className="mt-2 text-xs text-warn">
                  ⚠ {w}
                </p>
              ))}
              <p className="mt-3 text-xs text-muted">{t.rich('manifest.next', { cmd: <span className="font-mono text-ink">git add . &amp;&amp; git commit &amp;&amp; git push</span> })}</p>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
