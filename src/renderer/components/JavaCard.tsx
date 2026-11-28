import { useState } from 'react'
import { Badge, Button, Card, Select, TaskProgress } from './ui'
import { attempt, useStore } from '../store'

const OTHER_MAJORS = [8, 17, 21]

export function JavaCard() {
  const java = useStore((s) => s.java)
  const task = useStore((s) => s.tasks.java)
  const defaultMajor = useStore((s) => s.appInfo?.defaultJavaMajor ?? 25)
  const refreshJava = useStore((s) => s.refreshJava)
  const [other, setOther] = useState(21)
  const busy = Boolean(task && !task.done)

  const install = async (major: number): Promise<void> => {
    await attempt(() => window.mirai.invoke('java:install', { major }), `Java ${major} instalado.`)
    await refreshJava()
  }

  const hasDefault = java.some((j) => j.major === defaultMajor)

  return (
    <Card
      title="Java"
      subtitle="Instalação gerenciada pelo launcher (Eclipse Temurin, do Adoptium). Não altera o Java do seu sistema."
      actions={
        <Button variant="primary" busy={busy} onClick={() => install(defaultMajor)}>
          {hasDefault ? `Reinstalar Java ${defaultMajor}` : `Instalar Java ${defaultMajor} (LTS)`}
        </Button>
      }
    >
      {java.length === 0 ? (
        <p className="text-sm text-muted">Nenhum Java instalado ainda. Clique em “Instalar Java {defaultMajor}” para começar.</p>
      ) : (
        <ul className="mb-3 space-y-1.5">
          {java.map((j) => (
            <li key={j.major} className="flex items-center gap-3 text-sm">
              <Badge tone="ok">Java {j.major}</Badge>
              <span className="text-muted">versão {j.version}</span>
            </li>
          ))}
        </ul>
      )}
      <TaskProgress event={task} />
      <div className="mt-4 flex items-center gap-2 border-t border-line pt-4">
        <span className="text-xs text-muted">Versões mais antigas do Minecraft pedem outro Java:</span>
        <Select className="!w-28" value={other} onChange={(e) => setOther(Number(e.target.value))} disabled={busy}>
          {OTHER_MAJORS.map((m) => (
            <option key={m} value={m}>
              Java {m}
            </option>
          ))}
        </Select>
        <Button variant="secondary" disabled={busy} onClick={() => install(other)}>
          Instalar
        </Button>
      </div>
    </Card>
  )
}
