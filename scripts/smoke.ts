/**
 * Smoke test do caminho crítico, executado dentro do Electron com dados isolados.
 *
 *   npx tsup scripts/smoke.ts --format cjs --platform node --external electron --tsconfig tsconfig.node.json --out-dir <dir>
 *   SMOKE_DIR=<pasta de dados> SMOKE_STEPS=java25,install,launch electron <dir>/smoke.cjs
 *
 * SMOKE_MC / SMOKE_NEOFORGE escolhem a versão (padrão: o NeoForge estável mais recente do Minecraft 1.21.1).
 * SMOKE_WAIT_MS define por quanto tempo o jogo fica aberto antes de ser encerrado.
 */
import { app } from 'electron'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.SMOKE_DIR
if (!dir) throw new Error('Defina SMOKE_DIR.')
mkdirSync(dir, { recursive: true })
app.setPath('appData', dir)

const steps = new Set((process.env.SMOKE_STEPS ?? 'java25,install,launch').split(','))
// O Electron é um app GUI no Windows: o stdout não chega ao terminal, então o log vai para arquivo.
const logFile = join(dir, 'smoke.log')
const say = (msg: string): void => {
  const line = `[smoke ${new Date().toISOString().slice(11, 19)}] ${msg}\n`
  appendFileSync(logFile, line)
  process.stdout.write(line)
}
process.on('uncaughtException', (err) => say(`uncaughtException: ${err.stack ?? err}`))
process.on('unhandledRejection', (err) => say(`unhandledRejection: ${err instanceof Error ? (err.stack ?? err.message) : err}`))

let lastKey = ''
const progress = (stage: string, message: string, current = 0, total = 0): void => {
  const key = `${stage}:${message}`
  // Downloads emitem centenas de eventos: mostra só a primeira e a última de cada etapa.
  if (total > 0 && key === lastKey && current !== total) return
  lastKey = key
  say(total > 0 ? `${stage}: ${message} ${current}/${total}` : `${stage}: ${message}`)
}

void app.whenReady().then(async () => {
  try {
    const { loadConfig, updateConfig } = await import('../src/main/config')
    const { tapEvents } = await import('../src/main/events')
    tapEvents((channel, payload) => {
      if (channel === 'game:log') {
        const { stream, line } = payload as { stream: string; line: string }
        say(`game/${stream}: ${line}`)
      } else if (channel === 'task:progress') {
        const p = payload as { stage: string; message: string; current: number; total: number }
        progress(p.stage, p.message, p.current, p.total)
      }
    })
    await loadConfig()
    await updateConfig({ nickname: 'SmokeTester' })

    if (steps.has('java25')) {
      const { installJava } = await import('../src/main/java')
      const info = await installJava(25, progress)
      say(`Java 25 OK: ${info.version} em ${info.path}`)
    }

    const { listNeoForgeGroups, installInstance } = await import('../src/main/versions')
    const { groups } = await listNeoForgeGroups(false, true)
    say(`Versões: ${groups.length} grupos; mais novo = ${groups[0].minecraft} (${groups[0].versions[0].version})`)

    const mc = process.env.SMOKE_MC ?? '1.21.1'
    const group = groups.find((g) => g.minecraft === mc)
    if (!group) throw new Error(`Sem NeoForge para ${mc}`)
    const neoforge = process.env.SMOKE_NEOFORGE ?? group.versions[0].version

    const { createInstance, findInstance } = await import('../src/main/instances')
    let inst = await findInstance('smoke')
    if (!inst) inst = await createInstance({ id: 'smoke', name: 'Smoke', minecraft: mc, neoforge })

    if (steps.has('install')) {
      say(`Instalando MC ${mc} + NeoForge ${neoforge}...`)
      inst = await installInstance(inst, progress)
      say(`Instalado: versionId=${inst.versionId}`)
    }

    if (steps.has('launch')) {
      const { launchGame, stopGame } = await import('../src/main/launch')
      const { sessionStatus } = await import('../src/main/session')
      const waitMs = Number(process.env.SMOKE_WAIT_MS ?? 90_000)
      say(`Lançando o jogo (fica aberto ${waitMs / 1000}s)...`)
      await launchGame({ instanceId: 'smoke' })
      say(`Sessão: ${JSON.stringify(sessionStatus())}`)
      await new Promise((r) => setTimeout(r, waitMs))
      stopGame()
      await new Promise((r) => setTimeout(r, 3000))
    }

    say('SMOKE OK')
  } catch (err) {
    say(`SMOKE FALHOU: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    process.exitCode = 1
  } finally {
    const { shutdownSession } = await import('../src/main/session')
    await shutdownSession()
    app.quit()
  }
})
