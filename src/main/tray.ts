import { app, Menu, Tray, type BrowserWindow } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { getConfig } from './config'
import type { GameState } from '@shared/types'
import { tapEvents } from './events'
import { stopGame } from './launch'
import { t } from './i18n'

/**
 * Com o jogo aberto, o launcher sai da barra de tarefas e fica só na bandeja do Windows;
 * quando o jogo fecha, a janela volta. Fechar a janela no X durante o jogo só a esconde
 * (sair do launcher derrubaria o jogo junto).
 */

let tray: Tray | null = null
let quitting = false

function iconPath(): string | undefined {
  const candidates = [join(process.resourcesPath, 'icon.ico'), join(app.getAppPath(), 'build', 'icon.ico'), join(process.cwd(), 'build', 'icon.ico')]
  return candidates.find((p) => existsSync(p))
}

export function showWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function toTray(win: BrowserWindow): void {
  if (!tray) {
    const icon = iconPath()
    // Sem ícone não há bandeja: a janela continua visível (escondida, ficaria inacessível).
    if (!icon) return
    tray = new Tray(icon)
    tray.setToolTip(t('tray.tooltip'))
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: t('tray.open'), click: () => showWindow(win) },
        { type: 'separator' },
        { label: t('tray.stop'), click: () => stopGame() }
      ])
    )
    tray.on('click', () => showWindow(win))
  }
  if (!win.isDestroyed()) win.hide()
}

function leaveTray(win: BrowserWindow): void {
  if (!tray) return
  tray.destroy()
  tray = null
  showWindow(win)
}

/** Usado pelo teste de fumaça: o launcher está na bandeja agora? */
export function inTray(): boolean {
  return tray !== null
}

export function setupTray(win: BrowserWindow): void {
  app.on('before-quit', () => {
    quitting = true
  })
  win.on('close', (event) => {
    if (tray && !quitting) {
      event.preventDefault()
      win.hide()
    }
  })
  tapEvents((channel, payload) => {
    // Sem a bandeja (opção desligada), a janela pode estar atrás de tudo: o aviso do erro precisa aparecer.
    if (channel === 'game:crash') showWindow(win)
    if (channel !== 'game:state') return
    // Uma falha aqui não pode atrapalhar quem emitiu o evento (o lançamento do jogo).
    try {
      const game = payload as GameState
      if (game.running) {
        // Abrindo sem a janela de carregamento: some só quando a do jogo aparecer, ou a tela ficaria vazia.
        if (!game.opening && getConfig().trayWhilePlaying) toTray(win)
      } else {
        leaveTray(win)
      }
    } catch (err) {
      tray?.destroy()
      tray = null
      showWindow(win)
      console.error('Bandeja indisponível:', err)
    }
  })
}
