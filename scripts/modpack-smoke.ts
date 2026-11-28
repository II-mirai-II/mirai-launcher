/**
 * Smoke test do fluxo de modpack sob o Electron: gerar manifesto -> instalar -> atualizar -> remover.
 * Um servidor HTTP local imita o raw.githubusercontent.com (via MIRAI_RAW_BASE_URL).
 * Reaproveita Java/Minecraft/NeoForge já instalados em SMOKE_DIR (instância "smoke": 1.21.1).
 *
 *   BUILD_SMOKE=1 npx electron-vite build
 *   SMOKE_DIR=<dados> electron out/main/modpack-smoke.js
 */
import { app } from 'electron'
import { createServer } from 'node:http'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = process.env.SMOKE_DIR
if (!dir) throw new Error('Defina SMOKE_DIR.')
mkdirSync(dir, { recursive: true })
app.setPath('appData', dir)

const logFile = join(dir, 'modpack-smoke.log')
const say = (msg: string): void => {
  appendFileSync(logFile, `${msg}\n`)
}
const assert = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`ASSERT: ${msg}`)
  say(`  ✓ ${msg}`)
}

void app.whenReady().then(async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'mirai-pack-src-'))
  const server = createServer((req, res) => {
    // /<dono>/<repo>/<ref>/<caminho...>
    const parts = decodeURIComponent((req.url ?? '').split('?')[0]).split('/').filter(Boolean)
    const rel = parts.slice(3).join('/')
    const file = join(packDir, rel)
    if (!rel || !existsSync(file)) {
      res.writeHead(404).end()
      return
    }
    const body = readFileSync(file)
    res.writeHead(200, { 'Content-Length': body.length }).end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  process.env.MIRAI_RAW_BASE_URL = `http://127.0.0.1:${port}`

  try {
    const { loadConfig, updateConfig } = await import('../src/main/config')
    const { checkPack, syncPack, generatePack } = await import('../src/main/modpack')
    const { listInstances } = await import('../src/main/instances')
    await loadConfig()
    await updateConfig({ modpack: { repo: 'equipe/pack-teste', ref: 'main' } })

    const write = (rel: string, content: string): void => {
      mkdirSync(join(packDir, rel, '..'), { recursive: true })
      writeFileSync(join(packDir, rel), content)
    }
    const publish = async (version: string): Promise<void> => {
      await generatePack({ dir: packDir, name: 'Pack de Teste', version, minecraft: '1.21.1', neoforge: '21.1.252', folders: ['mods', 'config'] })
    }

    say('1) instalação inicial')
    write('mods/a.jar', 'conteudo A v1')
    write('mods/b.jar', 'conteudo B v1')
    write('config/pack.toml', 'valor = 1')
    await publish('1.0.0')
    const first = await checkPack()
    assert(first.updateAvailable && first.installedVersion === null, 'check: há atualização, nada instalado')
    const r1 = await syncPack()
    assert(r1.downloaded === 3 && r1.removed === 0, `sync inicial baixou 3 arquivos (baixou ${r1.downloaded})`)
    const inst = (await listInstances()).find((i) => i.origin === 'modpack')
    assert(inst?.installed === true, 'instância do modpack criada e instalada')
    const base = inst!.dir
    assert(readFileSync(join(base, 'mods/a.jar'), 'utf8') === 'conteudo A v1', 'mods/a.jar baixado com o conteúdo certo')

    say('2) sem mudanças')
    const again = await checkPack()
    assert(!again.updateAvailable && again.installedVersion === '1.0.0', 'check: já atualizado')
    const r2 = await syncPack()
    assert(r2.downloaded === 0 && r2.removed === 0, 'segundo sync não baixa nada')

    say('3) atualização no repositório + mod manual do dev + edição de config')
    writeFileSync(join(base, 'mods/meu-mod-em-teste.jar'), 'DEV')
    writeFileSync(join(base, 'config/pack.toml'), 'valor = 999 # editado pelo jogador')
    write('mods/a.jar', 'conteudo A v2')
    rmSync(join(packDir, 'mods/b.jar'))
    write('mods/c.jar', 'conteudo C v1')
    write('config/pack.toml', 'valor = 2')
    await publish('1.1.0')
    const upd = await checkPack()
    assert(upd.updateAvailable && upd.installedVersion === '1.0.0', 'check: atualização 1.0.0 -> 1.1.0 detectada')
    const r3 = await syncPack()
    assert(r3.downloaded === 2 && r3.removed === 1, `atualizou a.jar, baixou c.jar e removeu b.jar (baixou ${r3.downloaded}, removeu ${r3.removed})`)
    assert(readFileSync(join(base, 'mods/a.jar'), 'utf8') === 'conteudo A v2', 'a.jar atualizado')
    assert(!existsSync(join(base, 'mods/b.jar')), 'b.jar removido (saiu do manifesto)')
    assert(existsSync(join(base, 'mods/c.jar')), 'c.jar novo baixado')
    assert(readFileSync(join(base, 'mods/meu-mod-em-teste.jar'), 'utf8') === 'DEV', 'mod manual do dev preservado')
    assert(readFileSync(join(base, 'config/pack.toml'), 'utf8').includes('999'), 'config editada pelo jogador não foi sobrescrita (overwrite:false)')

    say('4) manifesto adulterado é recusado')
    writeFileSync(join(packDir, 'mirai-pack.json'), JSON.stringify({ formatVersion: 1, name: 'x', version: '9', minecraft: '1.21.1', neoforge: '21.1.252', files: [{ path: '../fora.jar', sha1: 'a'.repeat(40), size: 1 }] }))
    let rejected = ''
    try {
      await syncPack()
    } catch (err) {
      rejected = err instanceof Error ? err.message : String(err)
    }
    assert(rejected.includes('inseguro'), `caminho com ".." recusado (${rejected})`)

    say('MODPACK SMOKE OK')
  } catch (err) {
    say(`MODPACK SMOKE FALHOU: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    process.exitCode = 1
  } finally {
    server.close()
    rmSync(packDir, { recursive: true, force: true })
    app.quit()
  }
})
