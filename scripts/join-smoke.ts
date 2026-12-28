/**
 * Teste de ponta a ponta "um amigo entrando no servidor", sob o Electron e com dados isolados:
 * sincroniza um modpack de uma pasta local (servidor HTTP imitando o raw.githubusercontent.com),
 * registra o jogador num servidor de sessão real e abre o jogo já conectando no servidor Minecraft.
 *
 *   BUILD_SMOKE=1 npx electron-vite build
 *   SMOKE_DIR=<dados> PACK_DIR=<pasta do modpack> JOIN_SESSION=host:porta JOIN_PASSWORD=<senha> JOIN_SERVER=host:porta \
 *     electron out/main/join-smoke.js
 *
 * JOIN_SESSION vazio joga sem servidor de sessão; JOIN_MEMORY=<MB> fixa a memória do jogo; JOIN_HORIZON=<json> grava a
 * escolha da página Horizontes antes de abrir (ex.: {"enabled":true}).
 * JOIN_CRASH=<mod.jar> tira esse mod antes de abrir, derruba o jogo quando o erro aparece e manda o relato para o servidor
 * de sessão de JOIN_SESSION (ponha um local, com --minecraft).
 * SMOKE_WAIT_MS: quanto tempo o jogo fica aberto antes de ser encerrado (padrão 240 s).
 */
import { app } from 'electron'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.SMOKE_DIR
const packDir = process.env.PACK_DIR
if (!dir || !packDir) throw new Error('Defina SMOKE_DIR e PACK_DIR.')
mkdirSync(dir, { recursive: true })
app.setPath('appData', dir)

const logFile = join(dir, 'join-smoke.log')
const say = (msg: string): void => {
  appendFileSync(logFile, `[${new Date().toISOString().slice(11, 19)}] ${msg}\n`)
}
process.on('uncaughtException', (err) => say(`uncaughtException: ${err.stack ?? err}`))
process.on('unhandledRejection', (err) => say(`unhandledRejection: ${err instanceof Error ? (err.stack ?? err.message) : err}`))

let lastStage = ''
const progress = (stage: string, message: string, current = 0, total = 0): void => {
  // Downloads emitem milhares de eventos: registra só a mudança de etapa e o fim de cada uma.
  if (stage === lastStage && !(total > 0 && current === total)) return
  lastStage = stage
  say(total > 0 ? `${stage}: ${message} ${current}/${total}` : `${stage}: ${message}`)
}

void app.whenReady().then(async () => {
  const server = createServer((req, res) => {
    // /<dono>/<repo>/<ref>/<caminho...>
    const parts = decodeURIComponent((req.url ?? '').split('?')[0]).split('/').filter(Boolean)
    const rel = parts.slice(3).join('/')
    const file = join(packDir, rel)
    if (!rel || rel.includes('..') || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end()
      return
    }
    const body = readFileSync(file)
    res.writeHead(200, { 'Content-Length': body.length }).end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  process.env.MIRAI_RAW_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`

  try {
    const { loadConfig, updateConfig } = await import('../src/main/config')
    const { tapEvents } = await import('../src/main/events')
    let crashed = false
    tapEvents((channel, payload) => {
      if (channel === 'game:crash') {
        crashed = true
        say(`erro: ${JSON.stringify(payload)}`)
      }
      if (channel === 'game:log') {
        const { stream, line } = payload as { stream: string; line: string }
        say(`game/${stream}: ${line}`)
      } else if (channel === 'game:state') {
        say(`estado: ${JSON.stringify(payload)}`)
      } else if (channel === 'task:progress') {
        const p = payload as { stage: string; message: string; current: number; total: number }
        progress(p.stage, p.message, p.current, p.total)
      }
    })
    await loadConfig()
    await updateConfig({
      nickname: process.env.JOIN_NICK ?? 'TesteMirai',
      modpack: { repo: process.env.JOIN_REPO ?? 'local/mirai-modpack', ref: 'main' },
      session: { mode: process.env.JOIN_SESSION ? 'join' : 'solo', joinAddress: process.env.JOIN_SESSION ?? '', joinPassword: process.env.JOIN_PASSWORD ?? '' },
      ...(process.env.JOIN_MEMORY ? { memoryAuto: false, memoryMb: Number(process.env.JOIN_MEMORY) } : {}),
      ...(process.env.JOIN_HORIZON ? { horizon: JSON.parse(process.env.JOIN_HORIZON) } : {})
    })

    const { checkPack, syncPack } = await import('../src/main/modpack')
    const check = await checkPack()
    say(`Pack remoto: ${JSON.stringify(check.remote)}`)
    const t0 = Date.now()
    const result = await syncPack()
    say(`Sync OK em ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(result)}`)

    const { launchGame, stopGame, isGameRunning } = await import('../src/main/launch')
    const waitMs = Number(process.env.SMOKE_WAIT_MS ?? 240_000)
    const instance = join(dir, 'MiraiLauncher', 'instances', result.instanceId)
    if (process.env.JOIN_CRASH) rmSync(join(instance, 'mods', process.env.JOIN_CRASH))
    say(`Lançando e entrando em ${process.env.JOIN_SERVER} (fica aberto ${waitMs / 1000} s)...`)
    await launchGame({ instanceId: result.instanceId, joinServer: process.env.JOIN_SERVER })
    const deadline = Date.now() + waitMs
    while (Date.now() < deadline && isGameRunning()) {
      await new Promise((r) => setTimeout(r, 2000))
      const reports = process.env.JOIN_CRASH && existsSync(join(instance, 'crash-reports')) ? readdirSync(join(instance, 'crash-reports')) : []
      const { pid } = (await import('../src/main/launch')).gameState()
      // O jogo fica parado na tela de erro: fecha como o Gerenciador de Tarefas.
      if (reports.length && pid) execFileSync('taskkill', ['/F', '/PID', String(pid)])
    }
    if (process.env.JOIN_CRASH) {
      await new Promise((r) => setTimeout(r, 2000))
      if (!crashed) throw new Error('o launcher não percebeu o erro')
      const { deliverCrash, prepareCrash } = await import('../src/main/crash')
      say(`relato: ${JSON.stringify(await prepareCrash())} ${JSON.stringify(await deliverCrash('teste do launcher'))}`)
    }
    if (isGameRunning()) {
      stopGame()
      await new Promise((r) => setTimeout(r, 5000))
    } else {
      say('O jogo fechou antes do tempo.')
    }
    say('JOIN SMOKE FIM')
  } catch (err) {
    say(`JOIN SMOKE FALHOU: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    process.exitCode = 1
  } finally {
    server.close()
    const { shutdownSession } = await import('../src/main/session')
    await shutdownSession()
    app.quit()
  }
})
