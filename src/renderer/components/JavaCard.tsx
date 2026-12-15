import { useState } from 'react'
import { Badge, Button, Card, Select, TaskProgress } from './ui'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'

const OTHER_MAJORS = [8, 17, 21]

export function JavaCard() {
  const java = useStore((s) => s.java)
  const javaReady = useStore((s) => s.javaReady)
  const task = useStore((s) => s.tasks.java)
  const defaultMajor = useStore((s) => s.appInfo?.defaultJavaMajor ?? 25)
  const refreshJava = useStore((s) => s.refreshJava)
  const [other, setOther] = useState(21)
  const busy = Boolean(task && !task.done)
  const t = useT()

  const install = async (major: number): Promise<void> => {
    await attempt(() => window.mirai.invoke('java:install', { major }), t('java.installed', { major }))
    await refreshJava()
  }

  const hasDefault = java.some((j) => j.major === defaultMajor)

  return (
    <Card
      title="Java"
      subtitle={t('java.subtitle')}
      actions={
        <Button variant="primary" busy={busy} onClick={() => install(defaultMajor)}>
          {hasDefault ? t('java.reinstall', { major: defaultMajor }) : t('java.install', { major: defaultMajor })}
        </Button>
      }
    >
      {!javaReady ? null : java.length === 0 ? (
        <p className="text-sm text-muted">{t('java.none', { major: defaultMajor })}</p>
      ) : (
        <ul className="mb-3 space-y-1.5">
          {java.map((j) => (
            <li key={j.major} className="flex items-center gap-3 text-sm">
              <Badge tone="ok">Java {j.major}</Badge>
              <span className="text-muted">{t('java.version', { version: j.version })}</span>
            </li>
          ))}
        </ul>
      )}
      <TaskProgress event={task} />
      <div className="mt-4 flex items-center gap-2 border-t border-line pt-4">
        <span className="text-xs text-muted">{t('java.older')}</span>
        <Select className="!w-28" value={other} onChange={(e) => setOther(Number(e.target.value))} disabled={busy}>
          {OTHER_MAJORS.map((m) => (
            <option key={m} value={m}>
              Java {m}
            </option>
          ))}
        </Select>
        <Button variant="secondary" disabled={busy} onClick={() => install(other)}>
          {t('java.installShort')}
        </Button>
      </div>
    </Card>
  )
}
