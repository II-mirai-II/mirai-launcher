import { BrowserWindow, session, shell, WebContentsView, type DownloadItem } from 'electron'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { sameSite } from '@shared/shaders'
import { t } from './i18n'

/**
 * Janela com a página do autor de um shader que só pode ser baixado no site dele. Quem clica no download, e passa pela
 * verificação do site, é o jogador; o launcher só mostra onde clicar, recebe o arquivo e instala. O arquivo não passa
 * pelo nosso repositório nem vem dentro do launcher: o autor não autoriza ninguém a republicá-lo.
 */

const HEADER = 84
const html = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

const header = (title: string, steps: string): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><meta charset="utf-8"><title>${html(title)}</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#171a26;color:#e8eaf2;font:14px/1.45 "Segoe UI",sans-serif}
div{height:${HEADER}px;box-sizing:border-box;padding:0 20px;display:flex;flex-direction:column;justify-content:center;border-bottom:2px solid #8b7bff}b{font-size:15px}</style><div><b>${html(title)}</b><span id="s">${html(steps)}</span></div>`
  )}`

let open: { win: BrowserWindow; done: Promise<string | null> } | null = null

/** Abre a página e devolve o .zip baixado, numa pasta temporária (quem chama apaga). null = o jogador fechou a janela. */
export function downloadFromPage(url: string, name: string): Promise<string | null> {
  if (open) {
    open.win.focus()
    return open.done
  }
  const pages = session.fromPartition('shader-page')
  pages.setPermissionRequestHandler((_wc, _permission, answer) => answer(false))
  const win = new BrowserWindow({
    width: 1100,
    height: 860,
    minWidth: 720,
    minHeight: 520,
    parent: BrowserWindow.getFocusedWindow() ?? undefined,
    title: t('shaders.pageTitle', { shader: name }),
    backgroundColor: '#171a26',
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  const view = new WebContentsView({ webPreferences: { session: pages, sandbox: true, contextIsolation: true, nodeIntegration: false } })
  win.contentView.addChildView(view)
  const fit = (): void => {
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: HEADER, width, height: Math.max(0, height - HEADER) })
  }
  fit()
  win.on('resize', fit)
  const say = (text: string): void => {
    if (!win.isDestroyed()) void win.webContents.executeJavaScript(`document.getElementById('s').textContent=${JSON.stringify(text)}`).catch(() => undefined)
  }

  // Só o site do autor abre aqui dentro; anúncio e link de fora vão para o navegador.
  const outside = (to: string): void => {
    if (/^https:\/\//i.test(to)) void shell.openExternal(to)
  }
  view.webContents.setWindowOpenHandler(({ url: to }) => {
    if (sameSite(to, url)) void view.webContents.loadURL(to).catch(() => undefined)
    else outside(to)
    return { action: 'deny' }
  })
  view.webContents.on('will-navigate', (event, to) => {
    if (sameSite(to, url)) return
    event.preventDefault()
    outside(to)
  })
  view.webContents.on('did-fail-load', (_e, code, _text, _url, mainFrame) => {
    if (mainFrame && code !== -3) say(t('shaders.pageOffline')) // -3: virou download ou outra navegação
  })

  const done = new Promise<string | null>((resolve) => {
    let current: DownloadItem | null = null
    let dir: string | null = null
    let finished: string | null = null
    const ready = mkdtemp(join(tmpdir(), 'mirai-shader-')).then((d) => (dir = d))
    const receive = (event: Electron.Event, item: DownloadItem): void => {
      const file = basename(item.getFilename().replace(/[<>:"/\\|?*]/g, '-'))
      if (current || !dir || !/\.zip$/i.test(file)) {
        event.preventDefault()
        return
      }
      const path = join(dir, file)
      item.setSavePath(path)
      current = item
      let resumes = 0
      item.on('updated', (_e, state) => {
        if (state === 'interrupted') {
          // Conexão caiu: retoma de onde parou, se o site deixar; senão, desiste e pede outro clique.
          if (item.canResume() && resumes++ < 3) setTimeout(() => current === item && item.resume(), 1500)
          else item.cancel()
          return
        }
        const total = item.getTotalBytes()
        const part = total > 0 ? item.getReceivedBytes() / total : 0
        if (!win.isDestroyed()) win.setProgressBar(part || 2)
        say(t('shaders.pageDownloading', { shader: name, percent: Math.round(part * 100) }))
      })
      item.once('done', (_e, state) => {
        current = null
        if (state === 'completed') {
          finished = path
          if (!win.isDestroyed()) win.close()
        } else if (!win.isDestroyed()) {
          win.setProgressBar(-1)
          say(t('shaders.pageRetry'))
        }
      })
    }
    pages.on('will-download', receive)
    win.once('closed', () => {
      pages.off('will-download', receive)
      current?.cancel()
      if (!view.webContents.isDestroyed()) view.webContents.close()
      open = null
      if (!finished) void ready.then((d) => rm(d, { recursive: true, force: true })).catch(() => undefined)
      resolve(finished)
    })
  })
  open = { win, done }
  void win.loadURL(header(t('shaders.pageTitle', { shader: name }), t('shaders.pageSteps')))
  void view.webContents.loadURL(url).catch(() => undefined)
  return done
}
