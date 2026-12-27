/**
 * Smoke test da abertura: abre a janela real com uma pasta de dados já instalada e confere que o modpack
 * desatualizado é atualizado antes do menu aparecer (tela "Procurando atualizações" com as linhas de status do
 * launcher e do modpack, depois "Atualizando o <pack>", depois o menu), registrando quanto tempo ficou em cada tela.
 *
 *   BUILD_SMOKE=1 npx electron-vite build
 *   SMOKE_DIR=<appData> SHOTS_DIR=<saida> electron out/main/startup-smoke.js
 *
 * SMOKE_DIR é o appData de teste: precisa ter MiraiLauncher/ dentro (copie a de %APPDATA% para não mexer na
 * real). Para forçar uma atualização, deixe o .mirai-pack-state.json da instância numa versão antiga do pack.
 * A checagem do launcher não roda aqui (startUpdater fica de fora, como no ui-smoke): o caminho testado é o do
 * modpack; o do launcher se testa com MIRAI_UPDATE_URL no app empacotado.
 */
import { app, BrowserWindow } from 'electron'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.SMOKE_DIR
const shots = process.env.SHOTS_DIR
if (!dir || !shots) throw new Error('Defina SMOKE_DIR e SHOTS_DIR.')
mkdirSync(shots, { recursive: true })
// Teste oculto e mudo (regra do usuário): a janela quem esconde é o mirai-pack/tools/janela.mjs.
app.commandLine.appendSwitch('mute-audio')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.setPath('appData', dir)

const logFile = join(shots, 'startup-smoke.log')
writeFileSync(logFile, '')
const say = (msg: string): void => appendFileSync(logFile, `${msg}\n`)
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

void app.whenReady().then(async () => {
  try {
    const { loadConfig } = await import('../src/main/config')
    const { registerIpc } = await import('../src/main/ipc')
    const { paths } = await import('../src/main/paths')
    const config = await loadConfig()
    registerIpc()
    const stateFile = config.activeInstanceId ? join(paths.instanceDir(config.activeInstanceId), '.mirai-pack-state.json') : null
    const version = (): string => (stateFile ? JSON.parse(readFileSync(stateFile, 'utf8')).version : '(sem instância)')
    say(`pack instalado antes: ${version()}`)

    const win = new BrowserWindow({
      width: 1120,
      height: 740,
      show: true,
      x: -2000, // fora da tela: não incomoda quem está usando o computador
      y: 0,
      webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
    })
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error') say(`[console error] ${event.message}`)
    })

    const t0 = Date.now()
    await win.loadFile(join(__dirname, '../renderer/index.html'))

    // Cada tela da abertura, na ordem em que aparece: a primeira vez de cada uma vira screenshot.
    // As telas de abertura e de atualização têm data-screen (src/renderer/components/UpdateScreen.tsx).
    const screenOf = `(() => {
      const el = document.querySelector('[data-screen]')
      if (el) return el.dataset.screen + ': ' + el.textContent.trim()
      return document.querySelectorAll('button').length > 2 ? 'menu' : 'carregando'
    })()`
    const seen: string[] = []
    const deadline = Date.now() + 15 * 60_000
    let last = ''
    while (Date.now() < deadline) {
      const screen: string = await win.webContents.executeJavaScript(screenOf)
      const kind = screen.split(':')[0]
      // Na tela de abertura as linhas de status mudam: cada mudança vai para o log.
      if (screen !== last && kind === 'checando' && seen[seen.length - 1] === kind) say(`${((Date.now() - t0) / 1000).toFixed(1)} s: ${screen}`)
      last = screen
      if (seen[seen.length - 1] !== kind) {
        seen.push(kind)
        say(`${((Date.now() - t0) / 1000).toFixed(1)} s: ${screen}`)
        try {
          writeFileSync(join(shots, `${seen.length}-${kind}.png`), (await win.webContents.capturePage()).toPNG())
        } catch (err) {
          say(`  (sem screenshot: ${err instanceof Error ? err.message : String(err)})`) // a janela ainda não pintou
        }
      }
      if (kind === 'menu') break
      await wait(200)
    }
    await wait(1500)
    const toasts: string = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.animate-toast')].map((t) => t.textContent).join(' | ')`)
    say(`avisos: ${toasts || '(nenhum)'}`)
    say(`pack instalado depois: ${version()}`)
    say(`sequência: ${seen.join(' -> ')}`)
    say(seen[seen.length - 1] === 'menu' ? 'STARTUP SMOKE OK' : 'STARTUP SMOKE FALHOU: o menu não apareceu')
  } catch (err) {
    say(`STARTUP SMOKE FALHOU: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
  } finally {
    app.exit(0)
  }
})
