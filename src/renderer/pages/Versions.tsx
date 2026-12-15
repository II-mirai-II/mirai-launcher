import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MinecraftNeoForgeGroup } from '@shared/neoforge'
import { Badge, Button, Card, Field, PageHeader, Select, TaskProgress, TextInput, Toggle } from '../components/ui'
import { JavaCard } from '../components/JavaCard'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'

export function Versions() {
  const config = useStore((s) => s.config)!
  const instances = useStore((s) => s.instances)
  const game = useStore((s) => s.game)
  const task = useStore((s) => s.tasks.version)
  const saveConfig = useStore((s) => s.saveConfig)
  const refreshInstances = useStore((s) => s.refreshInstances)
  const refreshConfig = useStore((s) => s.refreshConfig)
  const notify = useStore((s) => s.notify)
  const t = useT()

  const [groups, setGroups] = useState<MinecraftNeoForgeGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [mc, setMc] = useState('')
  const [neoforge, setNeoforge] = useState('')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const installing = Boolean(task && !task.done)

  const load = useCallback(
    async (refresh: boolean) => {
      setLoading(true)
      const res = await attempt(() => window.mirai.invoke('versions:list', { includeBeta: config.showBetas, refresh }))
      setLoading(false)
      if (!res) return
      setGroups(res.groups)
      setOffline(res.fromCache && refresh)
      setMc((current) => (res.groups.some((g) => g.minecraft === current) ? current : (res.groups[0]?.minecraft ?? '')))
    },
    [config.showBetas]
  )

  useEffect(() => {
    void load(false)
  }, [load])

  const group = useMemo(() => groups.find((g) => g.minecraft === mc), [groups, mc])

  useEffect(() => {
    setNeoforge(group?.versions[0]?.version ?? '')
  }, [group])

  useEffect(() => {
    if (!nameTouched) setName(mc ? `Minecraft ${mc}` : '')
  }, [mc, nameTouched])

  const createAndInstall = async (): Promise<void> => {
    const inst = await attempt(() => window.mirai.invoke('instances:create', { name, minecraft: mc, neoforge }))
    if (!inst) return
    await refreshInstances()
    await refreshConfig()
    setNameTouched(false)
    await attempt(() => window.mirai.invoke('instances:install', { id: inst.id }), t('versions.ready', { name: inst.name }))
    await refreshInstances()
  }

  const install = async (id: string, label: string): Promise<void> => {
    await attempt(() => window.mirai.invoke('instances:install', { id }), t('versions.installed', { name: label }))
    await refreshInstances()
  }

  const remove = async (id: string): Promise<void> => {
    setConfirmDelete(null)
    await attempt(() => window.mirai.invoke('instances:delete', { id }), t('versions.removed'))
    await refreshInstances()
    await refreshConfig() // o main limpa a instância ativa se ela foi removida
  }

  return (
    <div>
      <PageHeader title={t('nav.versions')} description={t('versions.description')} />

      <div className="space-y-5">
        <JavaCard />

        <Card
          title={t('versions.new')}
          subtitle={t('versions.newHint')}
          actions={
            <Button variant="ghost" onClick={() => load(true)} disabled={loading} busy={loading}>
              {t('versions.refresh')}
            </Button>
          }
        >
          {offline && <p className="mb-3 text-xs text-warn">{t('versions.offline')}</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('versions.minecraft')}>
              <Select value={mc} onChange={(e) => setMc(e.target.value)} disabled={loading || installing}>
                {groups.map((g) => (
                  <option key={g.minecraft} value={g.minecraft}>
                    {g.minecraft}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('versions.neoforge')}>
              <Select value={neoforge} onChange={(e) => setNeoforge(e.target.value)} disabled={loading || installing || !group}>
                {group?.versions.map((v, i) => (
                  <option key={v.version} value={v.version}>
                    {v.version}
                    {i === 0 ? ` (${t('versions.latest')})` : ''}
                    {v.beta ? ' · beta' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('versions.name')}>
              <TextInput
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setNameTouched(true)
                }}
                disabled={installing}
              />
            </Field>
            <div className="flex items-end">
              <Toggle checked={config.showBetas} onChange={(v) => void saveConfig({ showBetas: v })} label={t('versions.betas')} />
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <Button variant="primary" onClick={createAndInstall} disabled={!mc || !neoforge || !name.trim() || installing} busy={installing}>
              {t('versions.create')}
            </Button>
            <TaskProgress event={task} />
          </div>
        </Card>

        <Card title={t('versions.yours')}>
          {instances.length === 0 ? (
            <p className="text-sm text-muted">{t('versions.none')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {instances.map((inst) => {
                const active = config.activeInstanceId === inst.id
                return (
                  <li key={inst.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium">{inst.name}</span>
                        {active && <Badge tone="accent">{t('versions.active')}</Badge>}
                        {inst.origin === 'modpack' && <Badge tone="neutral">Modpack</Badge>}
                        {!inst.installed && <Badge tone="warn">{t('versions.notInstalled')}</Badge>}
                      </div>
                      <div className="text-xs text-muted">
                        Minecraft {inst.minecraft} · NeoForge {inst.neoforge}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!active && (
                        <Button onClick={() => void saveConfig({ activeInstanceId: inst.id })} disabled={game.running}>
                          {t('versions.use')}
                        </Button>
                      )}
                      <Button onClick={() => install(inst.id, inst.name)} disabled={installing}>
                        {inst.installed ? t('versions.repair') : t('versions.install')}
                      </Button>
                      <Button variant="ghost" onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'instance', instanceId: inst.id }))}>
                        {t('versions.openFolder')}
                      </Button>
                      {confirmDelete === inst.id ? (
                        <>
                          <Button variant="danger" onClick={() => remove(inst.id)}>
                            {t('versions.confirmDelete')}
                          </Button>
                          <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
                            {t('common.cancel')}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="danger"
                          disabled={game.running}
                          onClick={() => {
                            setConfirmDelete(inst.id)
                            notify('info', t('versions.deleteWarning'))
                          }}
                        >
                          {t('modpack.remove')}
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
