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
 * estado da atualização do launcher (estados falsos: nada é baixado nem instalado).
 */
import { app, BrowserWindow } from 'electron'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isLanguage, translate, type Language, type MessageKey } from '../src/shared/i18n'
import type { UpdateState } from '../src/shared/types'

const dir = process.env.SMOKE_DIR
const shots = process.env.SHOTS_DIR
if (!dir || !shots) throw new Error('Defina SMOKE_DIR e SHOTS_DIR.')
mkdirSync(dir, { recursive: true })
mkdirSync(shots, { recursive: true })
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

const LANG: Language = isLanguage(process.env.SMOKE_LANG) ? process.env.SMOKE_LANG : 'pt'
const L = (key: MessageKey): string => translate(LANG, key)
const PAGES = (['nav.play', 'nav.versions', 'nav.modpack', 'nav.customize', 'nav.session', 'nav.settings', 'nav.credits'] as const).map(L)

void app.whenReady().then(async () => {
  try {
    const { loadConfig, updateConfig } = await import('../src/main/config')
    const { registerIpc } = await import('../src/main/ipc')
    await loadConfig()
    if (process.env.SMOKE_LANG) await updateConfig({ language: LANG })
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
    if (process.env.SMOKE_UPDATE === '1') await updateStates(win)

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
