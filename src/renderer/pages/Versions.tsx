import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MinecraftNeoForgeGroup } from '@shared/neoforge'
import { Badge, Button, Card, Field, PageHeader, Select, TaskProgress, TextInput, Toggle } from '../components/ui'
import { JavaCard } from '../components/JavaCard'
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
    await attempt(() => window.mirai.invoke('instances:install', { id: inst.id }), `Instância "${inst.name}" pronta para jogar.`)
    await refreshInstances()
  }

  const install = async (id: string, label: string): Promise<void> => {
    await attempt(() => window.mirai.invoke('instances:install', { id }), `"${label}" instalada.`)
    await refreshInstances()
  }

  const remove = async (id: string): Promise<void> => {
    setConfirmDelete(null)
    await attempt(() => window.mirai.invoke('instances:delete', { id }), 'Instância removida.')
    await refreshInstances()
    await refreshConfig() // o main limpa a instância ativa se ela foi removida
  }

  return (
    <div>
      <PageHeader title="Versões" description="Escolha a versão do Minecraft e do NeoForge que deseja jogar. Cada instância tem a própria pasta de mods, configurações e mundos." />

      <div className="space-y-5">
        <JavaCard />

        <Card
          title="Nova instância"
          subtitle="Mostra só versões do Minecraft que têm NeoForge disponível."
          actions={
            <Button variant="ghost" onClick={() => load(true)} disabled={loading} busy={loading}>
              Atualizar lista
            </Button>
          }
        >
          {offline && <p className="mb-3 text-xs text-warn">Sem conexão: usando a lista salva anteriormente.</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Versão do Minecraft">
              <Select value={mc} onChange={(e) => setMc(e.target.value)} disabled={loading || installing}>
                {groups.map((g) => (
                  <option key={g.minecraft} value={g.minecraft}>
                    {g.minecraft}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Versão da API NeoForge">
              <Select value={neoforge} onChange={(e) => setNeoforge(e.target.value)} disabled={loading || installing || !group}>
                {group?.versions.map((v, i) => (
                  <option key={v.version} value={v.version}>
                    {v.version}
                    {i === 0 ? ' (mais recente)' : ''}
                    {v.beta ? ' · beta' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nome da instância">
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
              <Toggle checked={config.showBetas} onChange={(v) => void saveConfig({ showBetas: v })} label="Mostrar versões beta do NeoForge" />
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <Button variant="primary" onClick={createAndInstall} disabled={!mc || !neoforge || !name.trim() || installing} busy={installing}>
              Criar e instalar
            </Button>
            <TaskProgress event={task} />
          </div>
        </Card>

        <Card title="Suas instâncias">
          {instances.length === 0 ? (
            <p className="text-sm text-muted">Nenhuma instância criada ainda.</p>
          ) : (
            <ul className="divide-y divide-line">
              {instances.map((inst) => {
                const active = config.activeInstanceId === inst.id
                return (
                  <li key={inst.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium">{inst.name}</span>
                        {active && <Badge tone="accent">Ativa</Badge>}
                        {inst.origin === 'modpack' && <Badge tone="neutral">Modpack</Badge>}
                        {!inst.installed && <Badge tone="warn">Não instalada</Badge>}
                      </div>
                      <div className="text-xs text-muted">
                        Minecraft {inst.minecraft} · NeoForge {inst.neoforge}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!active && (
                        <Button onClick={() => void saveConfig({ activeInstanceId: inst.id })} disabled={game.running}>
                          Usar
                        </Button>
                      )}
                      <Button onClick={() => install(inst.id, inst.name)} disabled={installing}>
                        {inst.installed ? 'Reparar' : 'Instalar'}
                      </Button>
                      <Button variant="ghost" onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'instance', instanceId: inst.id }))}>
                        Abrir pasta
                      </Button>
                      {confirmDelete === inst.id ? (
                        <>
                          <Button variant="danger" onClick={() => remove(inst.id)}>
                            Confirmar exclusão
                          </Button>
                          <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
                            Cancelar
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="danger"
                          disabled={game.running}
                          onClick={() => {
                            setConfirmDelete(inst.id)
                            notify('info', 'Isto apaga mods, configs e mundos da instância.')
                          }}
                        >
                          Remover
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
