/**
 * Smoke test da interface: abre a janela real (preload + renderer + handlers IPC reais) com dados
 * isolados, navega por todas as telas e salva um screenshot de cada uma.
 *
 *   BUILD_SMOKE=1 npx electron-vite build
 *   SMOKE_DIR=<dados> SHOTS_DIR=<saida> electron out/main/ui-smoke.js
 */
import { app, BrowserWindow } from 'electron'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.SMOKE_DIR
const shots = process.env.SHOTS_DIR
if (!dir || !shots) throw new Error('Defina SMOKE_DIR e SHOTS_DIR.')
mkdirSync(dir, { recursive: true })
mkdirSync(shots, { recursive: true })
app.setPath('appData', dir)

const logFile = join(shots, 'ui-smoke.log')
const say = (msg: string): void => appendFileSync(logFile, `${msg}\n`)
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const PAGES = ['Jogar', 'Versões', 'Modpack', 'Personalizar', 'Sessão', 'Configurações', 'Créditos']

void app.whenReady().then(async () => {
  try {
    const { loadConfig } = await import('../src/main/config')
    const { registerIpc } = await import('../src/main/ipc')
    await loadConfig()
    registerIpc()

    const win = new BrowserWindow({
      width: 1120,
      height: 740,
      show: true,
      x: -2000, // fora da tela: não incomoda quem está usando o computador
      y: 0,
      webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
    })
    win.webContents.on('console-message', (event) => say(`[console ${event.level}] ${event.message}`))
    win.webContents.on('render-process-gone', (_e, details) => say(`render-process-gone: ${details.reason}`))
    win.webContents.on('preload-error', (_e, path, err) => say(`preload-error ${path}: ${err.message}`))

    await win.loadFile(join(__dirname, '../renderer/index.html'))
    await wait(1500)

    for (const label of PAGES) {
      await win.webContents.executeJavaScript(`
        (() => {
          const btn = [...document.querySelectorAll('nav button')].find((b) => b.textContent.includes(${JSON.stringify(label)}))
          if (!btn) throw new Error('botão não encontrado: ' + ${JSON.stringify(label)})
          btn.click()
        })()
      `)
      await wait(label === 'Personalizar' ? 2500 : 1200)
      const image = await win.webContents.capturePage()
      writeFileSync(join(shots, `${PAGES.indexOf(label) + 1}-${label.normalize('NFD').replace(/[^\w]/g, '')}.png`), image.toPNG())
      say(`ok: ${label}`)
    }
    say('UI SMOKE OK')
    win.destroy()
  } catch (err) {
    say(`UI SMOKE FALHOU: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    process.exitCode = 1
  } finally {
    app.quit()
  }
})
