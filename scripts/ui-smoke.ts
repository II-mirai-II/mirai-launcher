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

    // A primeira abertura mostra as boas-vindas: registra a tela e segue pelo botão de pular.
    const welcome = await win.webContents.executeJavaScript(`
      (() => {
        const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Pular por enquanto'))
        return Boolean(btn)
      })()
    `)
    if (welcome) {
      writeFileSync(join(shots, '0-BoasVindas.png'), (await win.webContents.capturePage()).toPNG())
      say('ok: Boas-vindas')
      await win.webContents.executeJavaScript(`
        [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Pular por enquanto')).click()
      `)
      await wait(1200)
    }

    // Menu inicial: botões centrais e atalhos nos cantos.
    await wait(800)
    writeFileSync(join(shots, '00-Inicio.png'), (await win.webContents.capturePage()).toPNG())
    say('ok: Início')

    const clickButton = (label: string): Promise<unknown> =>
      win.webContents.executeJavaScript(`
        (() => {
          const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)}))
          if (!btn) throw new Error('botão não encontrado: ' + ${JSON.stringify(label)})
          btn.click()
        })()
      `)

    for (const [index, label] of PAGES.entries()) {
      if (index > 0) {
        // Alterna as duas formas de voltar ao menu: o botão Voltar e a tecla Esc.
        if (index % 2) await clickButton('←')
        else {
          win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
          win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
        }
        await wait(700)
        const home = await win.webContents.executeJavaScript(`document.body.textContent.includes('mirai significa')`)
        if (!home) throw new Error(`não voltou ao menu depois de ${PAGES[index - 1]}`)
      }
      await clickButton(label)
      await wait(label === 'Personalizar' ? 2500 : 1200)
      const image = await win.webContents.capturePage()
      writeFileSync(join(shots, `${PAGES.indexOf(label) + 1}-${label.normalize('NFD').replace(/[^\w]/g, '')}.png`), image.toPNG())
      say(`ok: ${label}`)

      if (label === 'Personalizar') {
        // A prévia segue o mouse como no inventário: simula o cursor à direita e acima do personagem.
        await win.webContents.executeJavaScript(`
          (() => {
            const r = document.querySelector('canvas').getBoundingClientRect()
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: r.right + 200, clientY: r.top - 40 }))
          })()
        `)
        await wait(1500)
        writeFileSync(join(shots, `${PAGES.indexOf(label) + 1}b-Personalizar-mouse.png`), (await win.webContents.capturePage()).toPNG())
        say('ok: Personalizar (mouse)')
      }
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
