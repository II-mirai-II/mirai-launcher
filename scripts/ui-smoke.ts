/**
 * Smoke test da interface: abre a janela real (preload + renderer + handlers IPC reais) com dados
 * isolados, navega por todas as telas e salva um screenshot de cada uma.
 *
 *   BUILD_SMOKE=1 npx electron-vite build
 *   SMOKE_DIR=<dados> SHOTS_DIR=<saida> electron out/main/ui-smoke.js
 *
 * Opcionais: SMOKE_LANG=en roda a interface em inglês (padrão: o idioma salvo, português na primeira vez);
 * SMOKE_GALLERY=1 percorre a galeria do SkinMC nas boas-vindas e em Personalizar (usa a internet); SMOKE_PERF=1 mede os
 * quadros da aba Personalizar (fps, p95, quadros > 25 ms) e anota a GPU no log; SMOKE_UPDATE=1 mostra cada
 * estado da atualização do launcher (estados falsos: nada é baixado nem instalado); SMOKE_ACCESS=1 percorre as
 * janelas de liberação na whitelist, com um servidor de sessão local (só o modpack e a abertura do jogo são falsos);
 * SMOKE_CRASH=1 percorre a janela de erro do jogo, com um servidor de sessão local que recebe o relato;
 * SMOKE_VRR=1 mostra os avisos de G-Sync e FreeSync: primeiro com o que este PC responder, depois com respostas falsas
 * do driver; SMOKE_PACK=<mirai-pack.json> cria uma instância com o catálogo desse manifesto e percorre as páginas
 * Shaders (escolher, comparar, cenas, níveis) e Horizontes (ligar baixa o mod de verdade: usa a internet); com SMOKE_ZIPS=<pasta com os zips>, também aplica cada shader em cada
 * nível, como o Jogar faz, e grava o resultado em shaders-aplicados.json (usa a internet). As subabas de Configurações são sempre percorridas.
 */
import { app, BrowserWindow, ipcMain, type WebContentsView } from 'electron'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { FLUIDITY_FILE } from '../src/shared/fluidity'
import { isLanguage, translate, type Language, type MessageKey } from '../src/shared/i18n'
import type { HorizonConfig } from '../src/shared/horizon'
import type { AppConfig, AppInfo, GraphicsStatus, HorizonStatus, PackShader, PackState, UpdateState } from '../src/shared/types'

const dir = process.env.SMOKE_DIR
const shots = process.env.SHOTS_DIR
if (!dir || !shots) throw new Error('Defina SMOKE_DIR e SHOTS_DIR.')
mkdirSync(dir, { recursive: true })
mkdirSync(shots, { recursive: true })
// Teste oculto e mudo (regra do usuário): a janela quem esconde é o mirai-pack/tools/janela.mjs.
app.commandLine.appendSwitch('mute-audio')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.setPath('appData', dir)

const logFile = join(shots, 'ui-smoke.log')
const say = (msg: string): void => appendFileSync(logFile, `${msg}\n`)
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Espera uma expressão do renderer ficar verdadeira (falha depois de `ms`). */
async function waitFor(win: BrowserWindow, expr: string, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await win.webContents.executeJavaScript(`Boolean(${expr})`)) return
    await wait(250)
  }
  throw new Error(`tempo esgotado esperando: ${what}`)
}

/**
 * Galeria do SkinMC (SMOKE_GALLERY=1, usa a internet): lista, busca por título, prévia, Usar e
 * histórico, para skin e capa.
 */
async function galleryFlow(win: BrowserWindow, clickButton: (label: string) => Promise<unknown>): Promise<void> {
  const shot = async (name: string): Promise<void> => {
    await wait(600)
    writeFileSync(join(shots!, `4${name}.png`), (await win.webContents.capturePage()).toPNG())
    say(`ok: ${name}`)
  }
  const thumbs = `document.querySelectorAll('[data-gallery-item] img').length`
  const hasButton = (label: string): string => `[...document.querySelectorAll('button')].some((b) => b.textContent.trim().startsWith(${JSON.stringify(label)}))`

  await clickButton('Galeria de skins')
  await waitFor(win, `${thumbs} >= 18`, 'miniaturas de skins')
  await waitFor(win, `[...document.querySelectorAll('[data-gallery-item] img')].slice(0, 6).every((i) => i.complete && i.naturalWidth > 0)`, 'imagens das miniaturas', 30_000)
  await shot('c-Galeria-skins')

  await win.webContents.executeJavaScript(`
    (() => {
      const input = document.querySelector('input[placeholder^="Buscar"]')
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(input, 'dragon')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.form.requestSubmit()
    })()
  `)
  await wait(500)
  await waitFor(win, `${thumbs} >= 5 && !document.querySelector('.animate-pulse')`, 'resultado da busca')
  const titles = await win.webContents.executeJavaScript(`[...document.querySelectorAll('[data-gallery-item] span')].map((s) => s.textContent).slice(0, 6).join(' | ')`)
  say(`busca "dragon": ${titles}`)
  await shot('d-Galeria-busca')

  // Primeira skin que deixa baixar (algumas da busca são trancadas pelo autor).
  for (let i = 0; i < 6; i++) {
    await win.webContents.executeJavaScript(`document.querySelectorAll('[data-gallery-item]')[${i}].click()`)
    try {
      await waitFor(win, hasButton('Usar esta skin'), 'prévia da skin', 15_000)
      break
    } catch {
      say(`item ${i} sem prévia (download trancado?)`)
    }
  }
  await shot('e-Previa-skin')
  await clickButton('Usar esta skin')
  await waitFor(win, `!(${hasButton('Usar esta skin')})`, 'aplicar skin')
  await clickButton('Fechar galeria')
  await waitFor(win, `document.body.textContent.includes('Usadas recentemente')`, 'histórico de skins')
  await shot('f-Historico-skin')

  await clickButton('Galeria de capas')
  await waitFor(win, `${thumbs} >= 18`, 'miniaturas de capas')
  await shot('g-Galeria-capas')
  await win.webContents.executeJavaScript(`document.querySelectorAll('[data-gallery-item]')[0].click()`)
  await waitFor(win, hasButton('Usar esta capa'), 'prévia da capa')
  await shot('h-Previa-capa')
  await clickButton('Usar esta capa')
  await waitFor(win, `!(${hasButton('Usar esta capa')})`, 'aplicar capa')
  await clickButton('Fechar galeria')
  await win.webContents.executeJavaScript(`[...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY)).forEach((e) => e.scrollTo(0, e.scrollHeight))`)
  await shot('i-Historico-capa')

  // Uma do histórico volta para a prévia.
  await win.webContents.executeJavaScript(`document.querySelector('button[title^="Skin anterior"], button[title*="·"]').click()`)
  await waitFor(win, `${hasButton('Usar esta')}`, 'prévia do histórico')
  await clickButton('Descartar')
  say('ok: galeria completa')
}

/**
 * Galeria nas boas-vindas (SMOKE_GALLERY=1): o site fora do ar não trava a tela, usar uma skin volta ao
 * formulário com o nick digitado, e fechar sem usar (mesmo com um download no meio) não muda nada.
 */
async function welcomeGalleryFlow(win: BrowserWindow, clickButton: (label: string) => Promise<unknown>): Promise<void> {
  const js = <T,>(code: string): Promise<T> => win.webContents.executeJavaScript(code) as Promise<T>
  const shot = async (name: string): Promise<void> => {
    await wait(700)
    writeFileSync(join(shots!, `0${name}.png`), (await win.webContents.capturePage()).toPNG())
    say(`ok: ${name}`)
  }
  const thumbs = `document.querySelectorAll('[data-gallery-item] img').length`
  const hasButton = (key: MessageKey): string => `[...document.querySelectorAll('button')].some((b) => b.textContent.trim().startsWith(${JSON.stringify(L(key))}))`
  const inForm = hasButton('welcome.start')
  const nick = `document.querySelector('input[maxlength="16"]')?.value`
  const saved = (kind: 'skin' | 'cape'): Promise<string | null> => js(`window.mirai.invoke('${kind}:get').then((i) => i.dataUrl)`)
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`boas-vindas: ${what}`)
  }
  const backToForm = async (what: string): Promise<void> => {
    await waitFor(win, inForm, what)
    check((await js(nick)) === 'TesteNick', `o nick se perdeu (${what})`)
  }

  const fold = await js<string>(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(L('welcome.start'))})).getBoundingClientRect()
    return 'Começar termina em y=' + Math.round(b.bottom) + ' de ' + innerHeight
  })()`)
  say(fold)

  await js(`(() => {
    const input = document.querySelector('input[maxlength="16"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'TesteNick')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)

  // Site fora do ar: aviso na galeria e a volta ao formulário.
  const realFetch = globalThis.fetch
  globalThis.fetch = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch
  await clickButton(L('customize.skinGallery'))
  await waitFor(win, hasButton('gallery.openSkinmc'), 'aviso de site fora do ar')
  await shot('b-BoasVindas-sem-site')
  await clickButton(L('gallery.close'))
  await backToForm('voltar com o site fora do ar')
  globalThis.fetch = realFetch

  // Skin: prévia, usar, e o formulário de volta com a skin gravada.
  await clickButton(L('customize.skinGallery'))
  await waitFor(win, `${thumbs} >= 18`, 'miniaturas de skins nas boas-vindas')
  await waitFor(win, `[...document.querySelectorAll('[data-gallery-item] img')].slice(0, 6).every((i) => i.complete && i.naturalWidth > 0)`, 'imagens das miniaturas', 30_000)
  await shot('c-BoasVindas-galeria')
  for (let i = 0; i < 6 && !(await js(hasButton('customize.useSkin'))); i++) {
    await js(`document.querySelectorAll('[data-gallery-item]')[${i}].click()`)
    await waitFor(win, hasButton('customize.useSkin'), 'prévia da skin', 15_000).catch(() => say(`item ${i} sem prévia (download trancado?)`))
  }
  check((await saved('skin')) === null, 'a prévia gravou a skin antes do Usar')
  await shot('d-BoasVindas-previa')
  await clickButton(L('customize.useSkin'))
  await backToForm('usar a skin')
  check((await saved('skin')) !== null, 'a skin usada não foi gravada')
  await shot('e-BoasVindas-com-skin')

  // Capa: fechar com o download no meio e fechar com a prévia aberta não gravam nem deixam prévia para trás.
  const capeBefore = await saved('cape')
  await clickButton(L('customize.capeGallery'))
  await waitFor(win, `${thumbs} >= 18`, 'miniaturas de capas nas boas-vindas')
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    await wait(1500)
    return realFetch(...args)
  }) as typeof fetch
  await js(`document.querySelectorAll('[data-gallery-item]')[0].click()`)
  await clickButton(L('gallery.close'))
  await backToForm('fechar com o download no meio')
  await wait(4000)
  globalThis.fetch = realFetch
  await clickButton(L('customize.capeGallery'))
  await waitFor(win, `${thumbs} >= 18`, 'miniaturas de capas de novo')
  check(!(await js(hasButton('customize.useCape'))), 'a prévia atrasada apareceu')
  await js(`document.querySelectorAll('[data-gallery-item]')[1].click()`)
  await waitFor(win, hasButton('customize.useCape'), 'prévia da capa nas boas-vindas')
  await shot('f-BoasVindas-previa-capa')
  await clickButton(L('gallery.close'))
  await backToForm('fechar com a prévia aberta')
  check((await saved('cape')) === capeBefore, 'fechar sem usar mudou a capa')

  // Janela no menor tamanho permitido.
  win.setSize(900, 600)
  await shot('g-BoasVindas-minima')
  await clickButton(L('customize.skinGallery'))
  await waitFor(win, `${thumbs} >= 18`, 'miniaturas na janela mínima')
  await shot('h-BoasVindas-galeria-minima')
  await clickButton(L('gallery.close'))
  await backToForm('fechar na janela mínima')
  win.setSize(1120, 740)
  await wait(500)
  say('ok: galeria das boas-vindas completa')
}

/**
 * Mede os quadros da aba Personalizar (SMOKE_PERF=1) com o mouse se mexendo, ligando e desligando
 * cada suspeito de custo: desfoque dos cards, fundo animado e o boneco 3D.
 */
async function perfProbe(win: BrowserWindow): Promise<void> {
  const measure = (setup: string, undo: string): Promise<string> =>
    win.webContents.executeJavaScript(`
      new Promise((resolve) => {
        ${setup}
        const times = []
        let last = performance.now()
        let x = 0
        const start = last
        const step = (t) => {
          times.push(t - last)
          last = t
          x = (x + 9) % 900
          window.dispatchEvent(new MouseEvent('mousemove', { clientX: 100 + x, clientY: 200 + (x % 200) }))
          if (t - start < 4000) requestAnimationFrame(step)
          else {
            ${undo}
            times.shift()
            const sorted = [...times].sort((a, b) => a - b)
            const avg = times.reduce((a, b) => a + b, 0) / times.length
            const p95 = sorted[Math.floor(sorted.length * 0.95)]
            const long = times.filter((d) => d > 25).length
            resolve(\`fps=\${(1000 / avg).toFixed(1)} p95=\${p95.toFixed(1)}ms >25ms=\${long}/\${times.length}\`)
          }
        }
        requestAnimationFrame(() => requestAnimationFrame((t) => { last = t; requestAnimationFrame(step) }))
      })
    `)
  const style = (css: string): string => `const st = document.createElement('style'); st.id = 'perf'; st.textContent = ${JSON.stringify(css)}; document.head.appendChild(st)`
  const unstyle = `document.getElementById('perf').remove()`
  const cases: [string, string, string][] = [
    ['base', '', ''],
    ['sem backdrop-filter', style('* { backdrop-filter: none !important }'), unstyle],
    ['fundo parado', style('.backdrop-blob, .backdrop-block { animation: none !important }'), unstyle],
    ['sem fundo', style('.backdrop-blob, .backdrop-block { display: none !important }'), unstyle],
    ['sem filtro e fundo parado', style('* { backdrop-filter: none !important } .backdrop-blob, .backdrop-block { animation: none !important }'), unstyle],
    ['sem boneco', style('canvas[title^="Arraste"] { visibility: hidden !important }'), unstyle],
    ['base de novo', '', '']
  ]
  const gl = await win.webContents.executeJavaScript(`(() => {
    const c = document.createElement('canvas').getContext('webgl2')
    const ext = c && c.getExtension('WEBGL_debug_renderer_info')
    return [ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'sem webgl2', 'dpr=' + devicePixelRatio, 'tela=' + screen.width + 'x' + screen.height, 'janela=' + innerWidth + 'x' + innerHeight].join(' | ')
  })()`)
  say(`gpu: ${gl}`)
  say(`gpu status: ${JSON.stringify(app.getGPUFeatureStatus())}`)
  for (const [name, setup, undo] of cases) say(`perf ${name}: ${await measure(setup, undo)}`)
}

/**
 * Telas e avisos da atualização do launcher (SMOKE_UPDATE=1): emite estados pelo mesmo canal do updater e salva
 * um screenshot de cada. Inclui os que não dá para ver sem o caso real (permissão negada, instalação que falhou).
 */
async function updateStates(win: BrowserWindow): Promise<void> {
  const { emit } = await import('../src/main/events')
  const base = { current: '2.5.0', version: '2.5.1' }
  const states: Array<[string, UpdateState]> = [
    ['baixando', { ...base, phase: 'downloading', percent: 42, transferred: 47e6, total: 112e6, bytesPerSecond: 9e6 }],
    ['pronta', { ...base, phase: 'ready', percent: 100 }],
    ['instalando-uac', { ...base, phase: 'installing', perMachine: true, elevating: true }],
    ['instalando', { ...base, phase: 'installing', perMachine: false }],
    ['negada', { ...base, phase: 'ready', installIssue: 'declined' }],
    ['falhou', { ...base, phase: 'ready', installIssue: 'failed', manualOnly: true }],
    ['atualizado', { current: '2.5.1', phase: 'none', applied: { from: '2.5.0', to: '2.5.1' } }]
  ]
  for (const [name, state] of states) {
    emit('update:state', state)
    await wait(700)
    writeFileSync(join(shots!, `U-${name}.png`), (await win.webContents.capturePage()).toPNG())
    say(`ok: atualização ${name}`)
  }
  emit('update:state', { current: '2.5.0', phase: 'none' })
  await wait(500)
}

/**
 * Jogar sem estar liberado (SMOKE_ACCESS=1): espera, liberação, nick com outras maiúsculas e abrir mesmo assim. O
 * servidor de sessão e a whitelist são de verdade, numa pasta temporária.
 */
async function accessFlow(win: BrowserWindow, clickButton: (label: string) => Promise<unknown>): Promise<void> {
  const { createSessionServer, REQUESTS_FILE } = await import('../src/session-server/server')
  const { applySession, checkAccess, registerPlayer } = await import('../src/main/session')
  const { getConfig, updateConfig } = await import('../src/main/config')
  const { offlineUuid } = await import('../src/shared/uuid')
  const js = <T,>(code: string): Promise<T> => win.webContents.executeJavaScript(code) as Promise<T>
  const screen = (name: string): string => `document.querySelector('dialog[open][data-screen="${name}"]')`
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`liberação: ${what}`)
    say(`ok: ${what}`)
  }
  const shot = async (name: string): Promise<void> => {
    await wait(700)
    // Logo depois de recarregar a página, a captura pode falhar uma vez (UnknownVizError).
    const image = await win.webContents.capturePage().catch(() => wait(1000).then(() => win.webContents.capturePage()))
    writeFileSync(join(shots!, `A-${name}.png`), image.toPNG())
  }
  const replace = (channel: string, fn: (req: never) => unknown): void => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (_e, req: unknown) => ({ ok: true, data: await fn(req as never) }))
  }

  const base = join(dir!, 'liberacao')
  const mc = join(base, 'minecraft')
  mkdirSync(mc, { recursive: true })
  const whitelist = (...names: string[]): void =>
    writeFileSync(join(mc, 'whitelist.json'), JSON.stringify(names.map((name) => ({ uuid: offlineUuid(name), name }))))
  writeFileSync(join(mc, 'server.properties'), 'white-list=true\n')
  whitelist('destru')
  const server = createSessionServer({ dataDir: join(base, 'dados'), port: 0, minecraftDir: mc })
  const { port } = await server.start()
  await updateConfig({ nickname: 'Novato', onboarded: true, session: { mode: 'join', joinAddress: `127.0.0.1:${port}` }, activeInstanceId: 'pack' })

  const launches: Array<{ joinServer?: string; checkAccess?: boolean; opened: boolean }> = []
  replace('modpack:check', () => ({ remote: { name: 'Survival Plus', version: '1' }, installedVersion: '1', updateAvailable: false }))
  replace('instances:list', () => [{ id: 'pack', name: 'Survival Plus', minecraft: '1.21.1', neoforge: '21.1.268', origin: 'modpack', installed: true }])
  replace('game:launch', async (req: { joinServer?: string; checkAccess?: boolean }) => {
    await applySession()
    await registerPlayer(null, null)
    const access = req.checkAccess ? await checkAccess() : null
    const blocked = access?.status === 'waiting' ? access : null
    launches.push({ ...req, opened: blocked === null })
    return blocked
  })
  await win.reload()
  await waitFor(win, `document.querySelectorAll('button').length > 2`, 'interface pronta de novo')
  await wait(1500)

  try {
    await clickButton(L('nav.play'))
    await wait(900)
    await clickButton(L('nav.play'))
    await waitFor(win, screen('acesso-esperando'), 'janela de espera')
    await shot('esperando')
    check(readFileSync(join(base, 'dados', REQUESTS_FILE), 'utf8') === 'Novato\n', 'o pedido foi registrado uma vez')
    check(!launches.at(-1)!.opened, 'o jogo não abriu')

    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await waitFor(win, `!document.querySelector('dialog')`, 'Esc fecha a janela')
    check(!(await js<boolean>(`document.body.textContent.includes(${JSON.stringify(L('home.tagline'))})`)), 'Esc fecha a janela e continua na tela Jogar')

    await clickButton(L('nav.play'))
    await waitFor(win, screen('acesso-esperando'), 'janela de espera de novo')
    win.setSize(900, 600)
    await shot('esperando-minima')
    win.setSize(1120, 740)
    whitelist('destru', 'Novato')
    await waitFor(win, screen('acesso-liberado'), 'liberação percebida', 12_000)
    await shot('liberado')
    await js(`${screen('acesso-liberado')}.querySelector('button:last-of-type').click()`)
    await waitFor(win, `!document.querySelector('dialog')`, 'Jogar fecha a janela')
    await wait(500)
    check(launches.at(-1)!.opened && Boolean(launches.at(-1)!.joinServer), 'liberado: o jogo abre e entra no servidor')

    await js(`window.mirai.invoke('config:set', { nickname: 'Outro1' })`)
    await clickButton(L('nav.play'))
    await waitFor(win, screen('acesso-esperando'), 'espera do segundo nick')
    await clickButton(L('access.openAnyway'))
    await wait(700)
    check(launches.at(-1)!.opened && !launches.at(-1)!.joinServer, 'abrir mesmo assim: o jogo abre sem entrar no servidor')

    await js(`window.mirai.invoke('config:set', { nickname: 'DESTRU' })`)
    await win.reload()
    await waitFor(win, `document.querySelectorAll('button').length > 2`, 'interface pronta com o nick trocado')
    await wait(1500)
    await clickButton(L('nav.play'))
    await wait(900)
    await clickButton(L('nav.play'))
    await waitFor(win, screen('acesso-maiusculas'), 'janela das maiúsculas')
    await shot('maiusculas')
    await js(`${screen('acesso-maiusculas')}.querySelector('button:last-of-type').click()`)
    await waitFor(win, `!document.querySelector('dialog')`, 'trocar o nick fecha a janela')
    await wait(700)
    check(getConfig().nickname === 'destru' && launches.at(-1)!.opened, 'trocou para o nick liberado e abriu o jogo')

    await server.stop()
    replace('game:launch', async () => {
      const access = await checkAccess()
      launches.push({ opened: access.status !== 'waiting' })
      return access.status === 'waiting' ? access : null
    })
    await clickButton(L('nav.play'))
    await wait(1500)
    check(launches.at(-1)!.opened, 'servidor de sessão fora do ar: a liberação não impede o jogo de abrir')
    say('ok: liberação completa')
  } finally {
    await server.stop()
  }
}

/** Instância de modpack de mentira, só com os arquivos que o ajuste do monitor lê e grava. */
async function fakePackInstance(): Promise<string> {
  const { createInstance } = await import('../src/main/instances')
  const { updateConfig } = await import('../src/main/config')
  const { paths } = await import('../src/main/paths')
  const inst = await createInstance({ id: 'teste-monitor', name: 'Teste do monitor', minecraft: '1.21.1', neoforge: '21.1.268', origin: 'modpack' })
  await updateConfig({ activeInstanceId: inst.id, displayNoticesSeen: [] })
  const root = paths.instanceDir(inst.id)
  mkdirSync(join(root, 'config'), { recursive: true })
  writeFileSync(join(root, 'options.txt'), 'fullscreen:false\nmaxFps:260\n')
  writeFileSync(join(root, 'config/sodium-options.json'), JSON.stringify({ advanced: { cpu_render_ahead_limit: 3 } }))
  return root
}

/**
 * Avisos de G-Sync/FreeSync (SMOKE_VRR=1). Precisa de um monitor de 120 Hz ou mais. Confere também que só o X fecha, que
 * o aviso fechado não volta e que ligar a tecnologia com o launcher aberto troca a recomendação pelo ajuste.
 */
async function vrrNotices(win: BrowserWindow, root: string): Promise<void> {
  const { vrrProbe } = await import('../src/main/vrr')
  const real = vrrProbe.run
  const js = <T,>(code: string): Promise<T> => win.webContents.executeJavaScript(code) as Promise<T>
  const open = (kind: 'on' | 'off'): string => `document.querySelector('[data-screen="vrr-${kind}"]')`
  const x = `document.querySelector('[role="dialog"] button')`
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`aviso do monitor: ${what}`)
  }
  const shot = async (name: string): Promise<void> => {
    await wait(700)
    // Logo depois de recarregar, a captura às vezes falha (UnknownVizError): tenta de novo.
    const image = await win.webContents.capturePage().catch(() => wait(1000).then(() => win.webContents.capturePage()))
    writeFileSync(join(shots!, `V-${name}.png`), image.toPNG())
    const fits = await js<boolean>(`(() => { const b = document.querySelector('[role="dialog"] > div'); return b.scrollHeight <= b.clientHeight + 1 })()`)
    say(`ok: aviso ${name}${fits ? '' : ' (com rolagem)'}`)
  }
  const files = (): string => `${readFileSync(join(root, 'options.txt'), 'utf8').trim().replace(/\n/g, ' ')} | ${readFileSync(join(root, 'config/sodium-options.json'), 'utf8').replace(/\s+/g, '')}`
  const driver = (answer: object): void => void (vrrProbe.run = async () => JSON.stringify(answer))
  const reload = async (): Promise<void> => {
    win.webContents.reload()
    await wait(1500)
    await waitFor(win, `document.body.textContent.includes(${JSON.stringify(L('home.tagline'))})`, 'menu depois de recarregar', 40_000)
  }

  say(`driver deste PC: ${(await real()).trim().replace(/"edid":"\w+",?/, '')}`)
  await waitFor(win, open('on'), 'aviso com a resposta deste PC')
  await shot('1-este-pc')
  say(`arquivos: ${files()}`)
  say(`Configurações: ${await js(`window.mirai.invoke('graphics:status').then((s) => JSON.stringify(s.hardware.vrr))`)}`)

  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  win.webContents.sendInputEvent({ type: 'mouseDown', x: 30, y: 300, button: 'left', clickCount: 1 })
  win.webContents.sendInputEvent({ type: 'mouseUp', x: 30, y: 300, button: 'left', clickCount: 1 })
  await wait(600)
  check(await js(`Boolean(${open('on')})`), 'fechou sem ser no X')
  await js(`${x}.click()`)
  await wait(400)
  check(!(await js(`Boolean(${open('on')})`)), 'o X não fechou')
  await reload()
  await wait(3000)
  check(!(await js(`Boolean(${open('on')})`)), 'o aviso fechado voltou')

  const nvidia = { pci: 'PCI\\VEN_10DE&DEV_2184', monitor: 'TESTE-NV' }
  driver({ ...nvidia, nvVrr: 2, nvCaps: 1, nvMode: 0 })
  await reload()
  await waitFor(win, open('off'), 'recomendação da NVIDIA')
  await shot('2-gsync-desligado')
  win.setSize(900, 600)
  await shot('2b-gsync-desligado-minima')
  win.setSize(1120, 740)
  say(`arquivos: ${files()}`)
  driver({ ...nvidia, nvVrr: 26, nvCaps: 17, nvMode: 1 })
  await wait(5500)
  await js(`window.dispatchEvent(new Event('focus'))`)
  await waitFor(win, open('on'), 'ajuste ao voltar com o G-Sync ligado')
  await shot('3-gsync-so-tela-cheia')
  say(`arquivos: ${files()}`)
  const [w, h] = win.getSize()
  win.setSize(900, 600)
  await shot('4-janela-minima')
  win.setSize(w, h)
  await js(`${x}.click()`)

  driver({ pci: 'PCI\\VEN_1002&DEV_73DF', monitor: 'TESTE-AMD', amdCaps: 13, amdState: 0 })
  await reload()
  await waitFor(win, open('off'), 'recomendação da AMD')
  await shot('5-freesync-desligado')
  await js(`${x}.click()`)
  vrrProbe.run = real
  await wait(400)
}

/** Instância com o catálogo de shaders de um manifesto de verdade (SMOKE_PACK): os zips do pack entram vazios. */
async function fakeShaderInstance(manifestPath: string): Promise<string> {
  const { createInstance } = await import('../src/main/instances')
  const { updateConfig } = await import('../src/main/config')
  const { paths } = await import('../src/main/paths')
  const { CLIENT_FORMAT, validatePackManifest } = await import('../src/main/modpack-core')
  const manifest = validatePackManifest(JSON.parse(readFileSync(manifestPath, 'utf8')))
  const inst = await createInstance({ id: 'teste-shaders', name: 'Teste dos shaders', minecraft: '1.21.1', neoforge: '21.1.268', origin: 'modpack' })
  await updateConfig({ activeInstanceId: inst.id })
  const root = paths.instanceDir(inst.id)
  mkdirSync(join(root, 'config'), { recursive: true })
  mkdirSync(join(root, 'shaderpacks'), { recursive: true })
  const zips = new Map<string, string>()
  for (const n of process.env.SMOKE_ZIPS ? readdirSync(process.env.SMOKE_ZIPS) : []) {
    const file = join(process.env.SMOKE_ZIPS!, n)
    zips.set(createHash('sha1').update(readFileSync(file)).digest('hex'), file)
  }
  for (const f of manifest.files) {
    if (!f.path.startsWith('shaderpacks/') || !f.path.endsWith('.zip')) continue
    const real = zips.get(f.sha1)
    if (real) copyFileSync(real, join(root, f.path))
    else writeFileSync(join(root, f.path), '')
  }
  const state = { repo: 'x/y', ref: 'main', name: manifest.name, version: manifest.version, manifestSha1: '', files: {}, syncedAt: Date.now(), clientFormat: CLIENT_FORMAT, client: manifest.client }
  writeFileSync(join(root, '.mirai-pack-state.json'), JSON.stringify(state))
  return root
}

/**
 * Shader que só sai no site do autor: primeiro o "Já baixei" (com a pasta dos zips no papel da Downloads), depois a janela
 * da página, com um site de mentira: fechar sem baixar, um arquivo errado, um download que cai e o certo.
 */
async function importFromAuthor(root: string, shader: PackShader): Promise<void> {
  const { importShader } = await import('../src/main/shaders')
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(what)
    say(`ok: ${what}`)
  }
  const record = join(root, '.mirai-shaders.json')
  const drop = (): void => {
    const all = existsSync(record) ? (JSON.parse(readFileSync(record, 'utf8')) as Record<string, { file: string }>) : {}
    if (all[shader.id]) rmSync(join(root, 'shaderpacks', all[shader.id].file), { force: true })
    delete all[shader.id]
    writeFileSync(record, JSON.stringify(all))
  }
  app.setPath('downloads', normalize(process.env.SMOKE_ZIPS!)) // com barra normal, o Chromium trava os downloads
  check(await importShader(root, shader, 'downloads'), `${shader.id}: "Já baixei" achou o arquivo`)
  const name = (JSON.parse(readFileSync(record, 'utf8')) as Record<string, { file: string }>)[shader.id].file
  const good = readFileSync(join(root, 'shaderpacks', name))
  drop()

  const server = createServer((req, res) => {
    const send = (body: Buffer, file: string): void => {
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': body.length, 'content-disposition': `attachment; filename="${file}"` })
      if (req.url === '/cai') {
        res.write(body.subarray(0, 1_000_000))
        setTimeout(() => res.destroy(), 300)
      } else res.end(body)
    }
    if (req.url === '/certo' || req.url === '/cai') send(good, name)
    else if (req.url === '/errado') send(Buffer.from('isto não é um shader'), 'outro.zip')
    else {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<a id="certo" href="/certo" target="_blank">a</a> <a id="errado" href="/errado">b</a> <a id="cai" href="/cai">c</a>')
    }
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const fake = { ...shader, page: `http://127.0.0.1:${(server.address() as { port: number }).port}/` }
  const main = BrowserWindow.getAllWindows()
  app.on('window-all-closed', () => undefined) // sem isto, fechar a janela da página encerraria o teste
  app.on('browser-window-created', (_e, w) => w.setPosition(-2000, 0))
  const run = async (clicks: string[]): Promise<{ ok: boolean | string; text: string }> => {
    const result = importShader(root, fake, 'page').then((v): boolean | string => v, (e: Error) => e.message)
    await wait(1500)
    const win = BrowserWindow.getAllWindows().find((w) => !main.includes(w))!
    const page = (win.contentView.children[0] as WebContentsView).webContents
    let text = ''
    for (const id of clicks) {
      await page.executeJavaScript(`document.getElementById('${id}').click()`)
      // Acaba quando a janela fecha (baixou) ou a faixa avisa que o download parou.
      for (const end = Date.now() + 20_000; Date.now() < end && !win.isDestroyed() && text !== L('shaders.pageRetry'); await wait(200)) {
        text = await win.webContents.executeJavaScript("document.getElementById('s').textContent").catch(() => text)
      }
      if (id !== clicks.at(-1)) text = ''
    }
    if (!win.isDestroyed()) win.close()
    return { ok: await result, text }
  }
  check((await run([])).ok === false, `${shader.id}: fechar a janela não instala nada`)
  const wrong = await run(['errado'])
  check(typeof wrong.ok === 'string' && !existsSync(join(root, 'shaderpacks', 'outro.zip')), `${shader.id}: arquivo errado recusado (${wrong.ok})`)
  const cut = await run(['cai'])
  check(cut.ok === false && cut.text.length > 0, `${shader.id}: download que cai avisa (${cut.text})`)
  const right = await run(['cai', 'certo'])
  check(right.ok === true && readFileSync(join(root, 'shaderpacks', name)).equals(good), `${shader.id}: a janela baixou e instalou o ${name}`)
  check(!readdirSync(tmpdir()).some((n) => n.startsWith('mirai-shader-')), `${shader.id}: nada ficou na pasta temporária`)
  server.close()
}

/** Aplica cada shader em cada nível, como o Jogar faz (baixando os que vêm do autor), e guarda o que ficou no Iris. */
async function applyEveryShader(root: string): Promise<void> {
  const { applyClientDefaults } = await import('../src/main/graphics')
  const { ensureShader, shaderCatalog } = await import('../src/main/shaders')
  const { SHADER_LEVELS } = await import('../src/shared/shaders')
  const { parseProperties } = await import('../src/shared/graphics')
  const state = JSON.parse(readFileSync(join(root, '.mirai-pack-state.json'), 'utf8')) as PackState
  const result: Record<string, object> = {}
  for (const shader of shaderCatalog(state)) {
    if (shader.source.type === 'page') await importFromAuthor(root, shader)
    const file = await ensureShader(root, shader)
    if (!file) {
      say(`${shader.id}: sem arquivo (o jogador baixa)`)
      continue
    }
    for (const level of SHADER_LEVELS) {
      const lines: string[] = []
      await applyClientDefaults({ instanceDir: root, state, choice: level, shader: shader.id, minecraft: '1.21.1', log: (l) => lines.push(l) })
      const iris = Object.fromEntries(parseProperties(readFileSync(join(root, 'config/iris.properties'), 'utf8')))
      const options = Object.fromEntries(parseProperties(readFileSync(join(root, 'shaderpacks', `${file}.txt`), 'utf8')))
      result[`${shader.id}_${level}`] = { pack: iris.shaderPack, on: iris.enableShaders, options, log: lines }
    }
    say(`ok: ${shader.id} aplicado nos ${SHADER_LEVELS.length} níveis`)
  }
  writeFileSync(join(shots!, 'shaders-aplicados.json'), JSON.stringify(result, null, 1))
}

/** Página Shaders (SMOKE_PACK): cada cartão, a comparação, as cenas, os níveis e o botão de voltar ao recomendado. */
async function shadersFlow(win: BrowserWindow, shot: (name: string) => Promise<void>, root: string): Promise<void> {
  const js = <T,>(code: string): Promise<T> => win.webContents.executeJavaScript(code) as Promise<T>
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`shaders: ${what}`)
    say(`ok: ${what}`)
  }
  const config = (): Promise<AppConfig> => js(`window.mirai.invoke('config:get')`)
  const click = (selector: string): Promise<unknown> => js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) throw new Error('não achei ' + ${JSON.stringify(selector)}); e.click() })()`)
  const title = (): Promise<string> => js(`document.querySelector('h3').textContent`)

  /** Cartão Fluidez: cada tamanho da imagem e a resposta rápida vão para o arquivo do mod na hora. */
  const fluidityFlow = async (): Promise<void> => {
    const file = (): object => JSON.parse(readFileSync(join(root, FLUIDITY_FILE), 'utf8')) as object
    const { suggested, options } = (await js<GraphicsStatus>(`window.mirai.invoke('graphics:status')`)).fluidity!
    say(`imagem sugerida: ${suggested}%, opções ${JSON.stringify(options)}`)
    await js(`document.querySelector('[data-upscale="auto"]').closest('[role="group"]').scrollIntoView({ block: 'center' })`)
    await wait(250)
    await shot('f-fluidez')
    for (const value of [...options.map((o) => o.scale), 'auto' as const]) {
      await click(`[data-upscale="${value}"]`)
      await waitFor(win, `document.querySelector('[data-upscale="${value}"]').getAttribute('aria-pressed') === 'true'`, `imagem em ${value}`)
      const want = { resposta: true, escala: value === 'auto' ? suggested : value }
      check(isDeepStrictEqual(file(), want), `imagem em ${value}: o jogo recebe ${JSON.stringify(want)}`)
    }
    const toggle = `[...document.querySelectorAll('label')].find((e) => e.textContent.includes(${JSON.stringify(L('fluidity.response'))})).querySelector('input')`
    for (const on of [false, true]) {
      await js(`${toggle}.click()`)
      await waitFor(win, `${toggle}.checked === ${on}`, `resposta rápida ${on}`)
      check(isDeepStrictEqual(file(), { resposta: on, escala: suggested }), `resposta rápida ${on ? 'ligada' : 'desligada'} no arquivo do jogo`)
    }
  }
  await waitFor(win, `document.querySelector('[data-shader]')`, 'cartões dos shaders')
  const ids = await js<string[]>(`[...document.querySelectorAll('[data-shader]')].map((e) => e.dataset.shader)`)
  say(`shaders: ${ids.join(', ')}`)
  say(`recomendação: ${await js(`window.mirai.invoke('graphics:status').then((s) => s.shaders.map((x) => x.id + '=' + x.fit.level + (x.fit.heavy ? ' (pesado)' : '') + ' ' + JSON.stringify(x.fit.fps)).join(' | '))`)}`)
  const semFoto = await js<string[]>(`[...document.querySelectorAll('[data-shader]')].filter((e) => !e.querySelector('img')).map((e) => e.dataset.shader)`)
  say(`sem foto: ${semFoto.join(', ') || 'nenhum'}`)
  for (const id of ids) {
    await click(`[data-shader="${id}"]`)
    await js(`document.querySelector('[data-level]').closest('section, div')?.scrollIntoView({ block: 'start' })`)
    await wait(250)
    await shot(`s-${id}`)
  }
  const names = await js<string[]>(`[...document.querySelectorAll('[data-shader]')].map((e) => e.querySelector('.font-semibold.truncate, .truncate').textContent)`)
  await click('[data-shader="photon"]')
  await wait(200)
  check((await title()) === names[ids.indexOf('photon')], 'o painel mostra o shader clicado')
  await click('[data-action="use"]')
  await waitFor(win, `!document.querySelector('[data-action="use"]')`, 'usar o Photon')
  check((await config()).shader === 'photon', 'a escolha do shader foi gravada')
  await click('[data-level="baixo"]')
  await wait(500)
  check((await config()).graphicsTier === 'baixo', 'o nível escolhido foi gravado')
  // Compara com outro shader e muda a hora do dia.
  await js(`(() => {
    const sel = document.querySelector('select')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, 'complementary')
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    const r = document.querySelector('input[type="range"]')
    if (!r) return
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '50')
    r.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  for (const scene of ['shaders.sunset', 'shaders.night'] as const) {
    await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(L(scene))})?.click()`)
    await wait(400)
    await shot(`c-${scene.slice(8)}`)
  }
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(L('shaders.useRecommended'))}).click()`)
  await waitFor(win, `document.body.textContent.includes(${JSON.stringify(L('shaders.usingRecommended'))})`, 'voltar ao recomendado')
  const c = await config()
  check(c.shader === 'complementary' && c.graphicsTier === 'auto', 'o recomendado volta ao Complementary no automático')
  await fluidityFlow()
  win.setSize(900, 600)
  await wait(500)
  await shot('z-minima')
  win.setSize(1120, 740)
  await wait(400)
}

/**
 * Página Horizontes (SMOKE_PACK): a sugestão, ligar (baixa o mod), cada opção, o aviso com o jogo aberto, voltar ao
 * recomendado e desligar (o jar sai).
 */
async function horizonsFlow(win: BrowserWindow, shot: (name: string) => Promise<void>, root: string): Promise<void> {
  const js = <T,>(code: string): Promise<T> => win.webContents.executeJavaScript(code) as Promise<T>
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`horizontes: ${what}`)
    say(`ok: ${what}`)
  }
  const config = async (): Promise<HorizonConfig> => (await js<AppConfig>(`window.mirai.invoke('config:get')`)).horizon
  const status = (): Promise<HorizonStatus> => js(`window.mirai.invoke('horizon:status')`)
  const click = (selector: string): Promise<unknown> => js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) throw new Error('não achei ' + ${JSON.stringify(selector)}); e.click() })()`)
  const has = (text: string): string => `document.body.textContent.includes(${JSON.stringify(text)})`
  const jars = (): string[] => (existsSync(join(root, 'mods')) ? readdirSync(join(root, 'mods')) : [])
  await waitFor(win, `document.querySelector('[data-option]')`, 'opções do horizonte')
  const first = await status()
  const best = first.best!
  const { file } = (JSON.parse(readFileSync(process.env.SMOKE_PACK!, 'utf8')) as { client: { horizon: { file: string } } }).client.horizon
  say(`sugestão: ${best.distance} chunks em ${best.quality}, distância de renderização ${best.renderDistance}, nível ${best.level}, FPS ${JSON.stringify(first.fps)}, falta ${JSON.stringify(best.limits)}`)
  for (const scene of ['shaders.sunset', 'shaders.night', 'shaders.day'] as const) {
    await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(L(scene))}).click()`)
    await wait(400)
    await shot(`a-${scene.slice(8)}`)
  }

  await click('[data-action="on"]')
  await wait(300)
  await shot('b-baixando')
  await waitFor(win, `document.querySelector('[data-action="off"]')`, 'baixar e ligar', 180_000)
  check((await config()).enabled && (await config()).auto, 'ligou seguindo a sugestão')
  check(jars().join() === file, 'o jar do mod entrou em mods/')
  await wait(400)
  await shot('c-ligado')

  // Um valor de cada linha que não seja o sugerido, e a volta: escolher de novo o sugerido volta a seguir a sugestão.
  const other = { distance: best.distance === 256 ? 64 : 256, near: best.renderDistance === 10 ? 8 : 10, quality: best.quality === 'alta' ? 'baixa' : 'alta' }
  for (const [name, value] of Object.entries(other)) {
    await click(`[data-option="${name}-${value}"]`)
    await waitFor(win, `document.querySelector('[data-option="${name}-${value}"]').getAttribute('aria-pressed') === 'true'`, `opção ${name} ${value}`)
  }
  const own = await config()
  check(!own.auto && own.distance === other.distance && own.renderDistance === other.near && own.quality === other.quality, 'as escolhas do jogador foram gravadas')
  await js(`document.querySelector('[data-option]').closest('section, div').scrollIntoView({ block: 'center' })`)
  await wait(300)
  await shot('d-personalizado')
  for (const [name, value] of [['distance', best.distance], ['near', best.renderDistance], ['quality', best.quality]] as const) {
    await click(`[data-option="${name}-${value}"]`)
    await waitFor(win, `document.querySelector('[data-option="${name}-${value}"]').getAttribute('aria-pressed') === 'true'`, `voltar ${name}`)
  }
  check((await config()).auto, 'escolher os valores sugeridos volta a seguir a sugestão')
  await click(`[data-option="distance-${other.distance}"]`)
  await waitFor(win, has(L('horizons.useRecommended')), 'botão de voltar ao recomendado')
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(L('horizons.useRecommended'))}).click()`)
  await waitFor(win, `!${has(L('horizons.useRecommended'))}`, 'usar o recomendado')
  check((await config()).auto, 'usar o recomendado volta a seguir a sugestão')

  // Com o jogo aberto, a página avisa que vale na próxima vez.
  win.webContents.send('game:state', { running: true, instanceId: 'teste-shaders', pid: null })
  await waitFor(win, has(L('horizons.nextLaunch')), 'aviso com o jogo aberto')
  await js(`window.scrollTo(0, 0); document.querySelector('main, [data-scroll]')?.scrollTo?.(0, 0)`)
  await wait(300)
  await shot('e-jogo-aberto')
  win.webContents.send('game:state', { running: false, instanceId: null, pid: null })
  await waitFor(win, `!${has(L('horizons.nextLaunch'))}`, 'fim do aviso')

  win.setSize(900, 600)
  await wait(500)
  await shot('f-minima')
  win.setSize(1120, 740)
  await wait(400)
  await click('[data-action="off"]')
  await waitFor(win, `document.querySelector('[data-action="on"]')`, 'desligar')
  check(!(await config()).enabled && jars().length === 0, 'desligou e o jar saiu de mods/')
}

/** Subabas de Configurações: cada botão abre a tela dele, Voltar e Esc voltam à lista, e o medidor grava na hora. */
async function settingsFlow(win: BrowserWindow, shot: (name: string) => Promise<void>, clickButton: (label: string) => Promise<unknown>): Promise<void> {
  const js = <T,>(code: string): Promise<T> => win.webContents.executeJavaScript(code) as Promise<T>
  const config = (): Promise<AppConfig> => js(`window.mirai.invoke('config:get')`)
  const sections = [
    ['memory', 'settings.memory'],
    ['hud', 'hud.title'],
    ['playing', 'settings.whilePlaying'],
    ['interface', 'settings.interface'],
    ['advanced', 'settings.advanced']
  ] as const
  for (const [i, [id, key]] of sections.entries()) {
    await clickButton(L(key))
    await waitFor(win, `document.querySelector('[data-section="${id}"]')`, `subaba ${id}`)
    await wait(500)
    await shot(`${i + 1}-${id}`)
    if (id === 'memory') {
      // Desligar o automático parte do valor recomendado; acima e abaixo dele, a tela explica; a memória que acaba vira aviso.
      const info = await js<AppInfo>(`window.mirai.invoke('app:info')`)
      const toggle = `document.querySelector('[data-section="memory"] input[type="checkbox"]').click()`
      const hint = (key: MessageKey): string => `document.querySelector('[data-section="memory"]').textContent.includes(${JSON.stringify(L(key).split('{gb}')[0])})`
      const slide = (mb: number): Promise<void> =>
        js(`(() => {
          const r = document.querySelector('[data-section="memory"] input[type="range"]')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '${mb}')
          r.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
      const release = `document.querySelector('[data-section="memory"] input[type="range"]').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))`
      await js(toggle)
      await waitFor(win, hint('settings.memoryRecommended'), 'ajuste à mão parte do recomendado')
      const manual = await config()
      if (manual.memoryAuto || manual.memoryMb !== info.autoMemoryMb) throw new Error(`o ajuste à mão começou em ${manual.memoryMb}, e não em ${info.autoMemoryMb}`)
      await slide(info.maxMemoryMb + 4096)
      await waitFor(win, hint('settings.memoryHigh'), 'aviso de memória demais')
      await wait(300)
      await js(release)
      await wait(400)
      if ((await config()).memoryMb !== info.maxMemoryMb) throw new Error(`o controle passou do máximo deste PC: ${(await config()).memoryMb}`)
      await shot(`${i + 1}b-${id}-alta`)
      await slide(1024)
      await waitFor(win, hint('settings.memoryLow'), 'aviso de memória de menos')
      await shot(`${i + 1}c-${id}-baixa`)
      await js(toggle)
      await wait(400)
      if (!(await config()).memoryAuto) throw new Error('o automático não voltou')
      say(`ok: memória automática em ${info.autoMemoryMb} MB, à mão até ${info.maxMemoryMb} MB`)
    }
    if (id === 'hud') {
      if (!(await config()).hud.enabled) await js(`document.querySelector('[data-section="hud"] [role="switch"], [data-section="hud"] input[type="checkbox"]').click()`)
      await wait(300)
      await js(`document.querySelector('[data-position="baixo-direita"]')?.click()`)
      await wait(500)
      const { hud } = await config()
      if (!hud.enabled) throw new Error('o medidor não ligou')
      say(`ok: medidor ligado em ${hud.position}`)
      await shot(`${i + 1}b-${id}-ligado`)
    }
    if (i % 2) await clickButton('←')
    else {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    }
    await waitFor(win, `!document.querySelector('[data-section]')`, `voltar da subaba ${id}`)
    await wait(500)
    if (!(await js(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim().startsWith(${JSON.stringify(L('settings.advanced'))}))`))) throw new Error(`não voltou à lista depois de ${id}`)
  }
}

/**
 * O jogo fechou com erro (SMOKE_CRASH=1): a janela, o que vai anexado, o Enter que manda e o caminho pelo Discord. A coleta
 * e o servidor de sessão são de verdade; só a resposta do caminho pelo Discord é falsa, para não mexer no Ctrl+V deste PC.
 */
async function crashFlow(win: BrowserWindow, clickButton: (label: string) => Promise<unknown>): Promise<void> {
  const { createSessionServer, REPORTS_DIR } = await import('../src/session-server/server')
  const { applySession, registerPlayer } = await import('../src/main/session')
  const { updateConfig } = await import('../src/main/config')
  const { gameClosed } = await import('../src/main/crash')
  const { emit } = await import('../src/main/events')
  const js = <T,>(code: string): Promise<T> => win.webContents.executeJavaScript(code) as Promise<T>
  const open = (step: string): string => `document.querySelector('dialog[open][data-screen="erro-${step}"]')`
  const press = (keyCode: string): void => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode })
    if (keyCode === 'Return') win.webContents.sendInputEvent({ type: 'char', keyCode })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode })
  }
  const shot = async (name: string): Promise<void> => {
    await wait(700)
    const image = await win.webContents.capturePage().catch(() => wait(1000).then(() => win.webContents.capturePage()))
    writeFileSync(join(shots!, `E-${name}.png`), image.toPNG())
  }
  const fits = async (what: string): Promise<void> => {
    const ok = await js<boolean>(`(() => { const d = document.querySelector('dialog[open]'); const r = d.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && d.scrollHeight <= d.clientHeight + 1 })()`)
    if (!ok) throw new Error(`erro do jogo: ${what} não coube na janela`)
  }

  const game = join(dir!, 'jogo-com-erro')
  const base = join(dir!, 'relatos-servidor')
  for (const d of ['crash-reports', 'logs', 'mods', 'config']) mkdirSync(join(game, d), { recursive: true })
  mkdirSync(base, { recursive: true })
  writeFileSync(join(game, 'options.txt'), 'maxFps:140\n')
  writeFileSync(join(game, 'logs', 'latest.log'), 'linha do registro\n'.repeat(5000))
  writeFileSync(join(game, 'crash-reports', 'crash-teste-client.txt'), 'Description: Rendering overlay\n\njava.lang.NullPointerException: Cannot invoke "net.minecraft.world.entity.Entity.level()" because "this.target" is null\n\tat TRANSFORMER/mowziesmobs@1.7.3/a.b(C.java:1)\n')
  const server = createSessionServer({ dataDir: base, port: 0, minecraftDir: base })
  const { port } = await server.start()
  await updateConfig({ nickname: 'Caiu', onboarded: true, modpack: { repo: 'II-mirai-II/survival-plus', ref: 'main' }, session: { mode: 'join', joinAddress: `127.0.0.1:${port}` } })
  await applySession()
  await registerPlayer(null, null)
  const run = { instance: { id: 'pack', name: 'Survival Plus', minecraft: '1.21.1', neoforge: '21.1.268', origin: 'modpack' as const, createdAt: 0 }, dir: game, startedAt: Date.now() - 60_000, output: ['saída'], accessToken: 'x', memoryMb: 6144, java: '21' }
  const fail = (): Promise<void> => gameClosed(run, { code: 4294967295, stopped: false, quit: false, memory: null })
  try {
    win.setContentSize(900, 600)
    await fail()
    await waitFor(win, open('ask'), 'janela do erro')
    press('Return') // um Enter perdido, de quem estava no chat, não manda nada
    press('Space')
    await wait(800)
    if (!(await js(`Boolean(${open('ask')})`))) throw new Error('erro do jogo: um Enter perdido saiu da primeira tela')
    await fits('a primeira tela')
    await shot(`1-aviso-${LANG}`)
    await clickButton(L('crash.send'))
    await waitFor(win, open('ready'), 'relato pronto')
    await fits('o relato pronto')
    await win.webContents.insertText('abri o mapa perto da base e a tela travou')
    await shot(`2-anexado-${LANG}`)
    press('Return')
    await waitFor(win, open('sent'), 'relato enviado')
    await shot(`3-enviado-${LANG}`)
    const names = readdirSync(join(base, REPORTS_DIR))
    const meta = JSON.parse(readFileSync(join(base, REPORTS_DIR, names.find((n) => n.endsWith('.json'))!), 'utf8')) as { message: string; suspect: string }
    if (names.length !== 2 || meta.message !== 'abri o mapa perto da base e a tela travou' || meta.suspect !== 'mowziesmobs 1.7.3') throw new Error(`relato errado: ${JSON.stringify(meta)}`)
    say(`ok: relato entregue ao servidor (${names.join(', ')})`)
    press('Return')
    await waitFor(win, `!document.querySelector('dialog[open]')`, 'fechar depois de enviado')

    ipcMain.removeHandler('crash:send')
    ipcMain.handle('crash:send', () => ({ ok: true, data: { via: 'manual' } }))
    await fail()
    await waitFor(win, open('ask'), 'janela do erro de novo')
    await clickButton(L('crash.send'))
    await waitFor(win, open('ready'), 'relato pronto de novo')
    press('Return')
    await waitFor(win, open('manual'), 'caminho pelo Discord')
    await fits('o caminho pelo Discord')
    await shot(`4-discord-${LANG}`)
    press('Escape')
    await waitFor(win, `!document.querySelector('dialog[open]')`, 'Esc fecha')

    for (const [i, reason] of (['game', 'system', 'driver', 'unknown'] as const).entries()) {
      await wait(300) // o "soltar" do Esc anterior não pode cair na janela nova
      emit('game:crash', { reason, detail: null, suspect: null, canSend: reason !== 'unknown' })
      await waitFor(win, open('ask'), `motivo ${reason}`)
      await shot(`${5 + i}-${reason}-${LANG}`)
      press('Escape')
      await waitFor(win, `!document.querySelector('dialog[open]')`, `fechar ${reason}`)
    }
  } finally {
    await server.stop()
  }
}

const LANG: Language = isLanguage(process.env.SMOKE_LANG) ? process.env.SMOKE_LANG : 'pt'
const L = (key: MessageKey): string => translate(LANG, key)
const PAGES = (['nav.play', 'nav.versions', 'nav.modpack', 'nav.customize', 'nav.shaders', 'nav.horizons', 'nav.session', 'nav.settings', 'nav.credits'] as const).map(L)

void app.whenReady().then(async () => {
  try {
    const { loadConfig, updateConfig } = await import('../src/main/config')
    const { registerIpc } = await import('../src/main/ipc')
    await loadConfig()
    if (process.env.SMOKE_LANG) await updateConfig({ language: LANG })
    registerIpc()
    const packRoot = process.env.SMOKE_VRR === '1' ? await fakePackInstance() : null
    const shaderPack = process.env.SMOKE_PACK
    const shaderRoot = shaderPack ? await fakeShaderInstance(shaderPack) : null
    if (shaderRoot && process.env.SMOKE_ZIPS) await applyEveryShader(shaderRoot)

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

    const t0 = Date.now()
    await win.loadFile(join(__dirname, '../renderer/index.html'))
    // Tempo até a interface sair do carregamento (menu ou boas-vindas na tela).
    await waitFor(win, `document.querySelectorAll('button').length > 2`, 'interface pronta')
    say(`interface pronta em ${Date.now() - t0} ms`)
    await wait(1500)

    const clickButton = (label: string): Promise<unknown> =>
      win.webContents.executeJavaScript(`
        (() => {
          const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)}))
          if (!btn) throw new Error('botão não encontrado: ' + ${JSON.stringify(label)})
          btn.click()
        })()
      `)

    // A primeira abertura mostra as boas-vindas: registra a tela e segue pelo botão de pular.
    const welcome = await win.webContents.executeJavaScript(`
      (() => {
        const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(L('welcome.skip'))}))
        return Boolean(btn)
      })()
    `)
    if (welcome) {
      writeFileSync(join(shots, '0-BoasVindas.png'), (await win.webContents.capturePage()).toPNG())
      say('ok: Boas-vindas')
      if (process.env.SMOKE_GALLERY === '1') await welcomeGalleryFlow(win, clickButton)
      await win.webContents.executeJavaScript(`
        [...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(L('welcome.skip'))})).click()
      `)
      await wait(1200)
    }

    // Menu inicial: botões centrais e atalhos nos cantos.
    await wait(800)
    writeFileSync(join(shots, '00-Inicio.png'), (await win.webContents.capturePage()).toPNG())
    say('ok: Início')
    const overflow = (): Promise<number> => win.webContents.executeJavaScript(`Math.max(0, ...[...document.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight))`)
    say(`rolagem no menu: ${await overflow()} px`)
    win.setSize(900, 600)
    await wait(500)
    writeFileSync(join(shots, '00b-Inicio-minima.png'), (await win.webContents.capturePage()).toPNG())
    say(`rolagem no menu, janela mínima: ${await overflow()} px`)
    win.setSize(1120, 740)
    await wait(400)
    if (packRoot) await vrrNotices(win, packRoot)
    if (process.env.SMOKE_UPDATE === '1') await updateStates(win)
    if (process.env.SMOKE_CRASH === '1') {
      await crashFlow(win, clickButton)
      say('UI SMOKE OK')
      win.destroy()
      return
    }
    if (process.env.SMOKE_ACCESS === '1') {
      await accessFlow(win, clickButton)
      say('UI SMOKE OK')
      win.destroy()
      return
    }

    for (const [index, label] of PAGES.entries()) {
      if (index > 0) {
        // Alterna as duas formas de voltar ao menu: o botão Voltar e a tecla Esc.
        if (index % 2) await clickButton('←')
        else {
          win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
          win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
        }
        await wait(700)
        const home = await win.webContents.executeJavaScript(`document.body.textContent.includes(${JSON.stringify(L('home.tagline'))})`)
        if (!home) throw new Error(`não voltou ao menu depois de ${PAGES[index - 1]}`)
      }
      await clickButton(label)
      await wait(label === L('nav.customize') ? 2500 : 1200)
      const image = await win.webContents.capturePage()
      writeFileSync(join(shots, `${PAGES.indexOf(label) + 1}-${label.normalize('NFD').replace(/[^\w]/g, '')}.png`), image.toPNG())
      say(`ok: ${label}`)

      if (label === L('nav.customize')) {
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
        if (process.env.SMOKE_GALLERY === '1') await galleryFlow(win, clickButton)
        if (process.env.SMOKE_PERF === '1') await perfProbe(win)
      }
      const shot = (prefix: string) => async (name: string): Promise<void> => {
        writeFileSync(join(shots, `${prefix}${name}.png`), (await win.webContents.capturePage()).toPNG())
        say(`ok: ${prefix}${name}`)
      }
      if (label === L('nav.shaders') && shaderRoot) await shadersFlow(win, shot(`${PAGES.indexOf(label) + 1}`), shaderRoot)
      if (label === L('nav.horizons') && shaderRoot) await horizonsFlow(win, shot(`${PAGES.indexOf(label) + 1}`), shaderRoot)
      if (label === L('nav.settings')) await settingsFlow(win, shot(`${PAGES.indexOf(label) + 1}-`), clickButton)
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
