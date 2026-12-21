import { app, BrowserWindow, session, shell } from 'electron'
import { join } from 'node:path'
import { loadConfig } from './config'
import { startDiscordPresence } from './discord'
import { registerIpc } from './ipc'
import { stopGame } from './launch'
import { shutdownSession } from './session'
import { migrateLegacyDataDir } from './paths'
import { setupTray, showWindow } from './tray'
import { finishingUpdate, recheckIfStale, startUpdater, updateState } from './updater'

const isDev = !app.isPackaged && process.env['ELECTRON_RENDERER_URL'] !== undefined

const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  // Miniaturas da galeria de skins e capas (src/main/skinmc.ts).
  "img-src 'self' data: blob: https://skinmc.net",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'"
].join('; ')

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Mirai Launcher',
    backgroundColor: '#0f1117',
    // Empacotado, a janela usa o ícone do .exe; em desenvolvimento aponta para o PNG.
    icon: app.isPackaged ? undefined : join(app.getAppPath(), 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => {
    // Primeira abertura depois de atualizar: quem abriu foi o instalador, e o Windows não deixa a janela ir para
    // a frente sozinha. "Sempre no topo" por um instante traz o launcher para a frente.
    if (updateState().applied) {
      win.setAlwaysOnTop(true)
      win.show()
      win.focus()
      setTimeout(() => !win.isDestroyed() && win.setAlwaysOnTop(false), 1500)
    } else {
      win.show()
    }
  })

  // Links externos abrem no navegador; o app nunca navega para fora.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    // A janela pode estar escondida na bandeja (jogo aberto): mostra de volta.
    const win = BrowserWindow.getAllWindows()[0]
    if (win) showWindow(win)
  })

  app.whenReady().then(async () => {
    if (!isDev) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [PROD_CSP] } })
      })
    }
    await migrateLegacyDataDir()
    await loadConfig()
    // Abriram o atalho com o instalador da versão nova ainda trabalhando: fecha e deixa o instalador reabrir.
    if (await finishingUpdate()) {
      app.quit()
      return
    }
    registerIpc()
    startUpdater()
    setupTray(createWindow())
    startDiscordPresence()
    // Voltou para o launcher (ou ele saiu da bandeja) depois de horas: confere de novo se há versão nova.
    app.on('browser-window-focus', () => recheckIfStale())
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    stopGame()
    void shutdownSession()
  })
}
