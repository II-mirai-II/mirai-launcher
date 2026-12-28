/**
 * Teste da bandeja sob o Electron real: simula o jogo abrindo e fechando pelo evento game:state.
 *
 *   BUILD_SMOKE=1 npx electron-vite build
 *   SMOKE_DIR=<dados> electron out/main/tray-smoke.js
 *
 * Resultado em <SMOKE_DIR>/tray-smoke.log; sai com código 0 só se tudo passar.
 */
import { app, BrowserWindow } from 'electron'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.SMOKE_DIR
if (!dir) throw new Error('Defina SMOKE_DIR.')
mkdirSync(dir, { recursive: true })
// Teste oculto e mudo (regra do usuário): a janela quem esconde é o mirai-pack/tools/janela.mjs.
app.commandLine.appendSwitch('mute-audio')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.setPath('appData', dir)
const logFile = join(dir, 'tray-smoke.log')

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

void app.whenReady().then(async () => {
  const results: string[] = []
  const check = (name: string, ok: boolean): void => {
    results.push(`${ok ? 'OK   ' : 'FALHA'} ${name}`)
  }
  try {
    const { loadConfig, updateConfig } = await import('../src/main/config')
    const { emit } = await import('../src/main/events')
    const { setupTray, inTray } = await import('../src/main/tray')
    await loadConfig()
    const win = new BrowserWindow({ width: 420, height: 300, show: true, title: 'tray-smoke' })
    await wait(500)
    setupTray(win)

    check('janela visível antes do jogo', win.isVisible())
    emit('game:state', { running: true, opening: true, instanceId: 'teste', pid: 1 })
    await wait(300)
    check('jogo abrindo, ainda sem janela: o launcher continua na tela', win.isVisible() && !inTray())
    emit('game:state', { running: true, opening: false, instanceId: 'teste', pid: 1 })
    await wait(300)
    check('jogo abriu: janela escondida (fora da barra de tarefas)', !win.isVisible())
    check('jogo abriu: ícone na bandeja', inTray())

    win.close()
    await wait(300)
    check('X durante o jogo: o launcher não fecha, só fica na bandeja', !win.isDestroyed() && !win.isVisible())

    emit('game:state', { running: false, instanceId: null, pid: null })
    await wait(300)
    check('jogo fechou: janela de volta', win.isVisible())
    check('jogo fechou: ícone sai da bandeja', !inTray())

    win.hide()
    emit('game:crash', { reason: 'unknown', detail: null, suspect: null, canSend: true })
    await wait(300)
    check('jogo fechou com erro: a janela aparece', win.isVisible())

    await updateConfig({ trayWhilePlaying: false })
    emit('game:state', { running: true, instanceId: 'teste', pid: 1 })
    await wait(300)
    check('opção desligada: janela continua visível e sem bandeja', win.isVisible() && !inTray())
    emit('game:state', { running: false, instanceId: null, pid: null })
  } catch (err) {
    results.push(`ERRO ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
  }
  appendFileSync(logFile, results.join('\n') + '\n')
  app.exit(results.every((r) => r.startsWith('OK')) ? 0 : 1)
})
