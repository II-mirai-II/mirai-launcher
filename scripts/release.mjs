#!/usr/bin/env node
/**
 * Publica a versão do package.json como Release no GitHub (rode com "npm run release", que gera o instalador antes).
 *
 * O electron-builder publicando sozinho (--publish always) sobe o .exe e o .blockmap em paralelo e as duas
 * tentativas disputam a criação do Release (erro 422 e Release sem latest.yml). Aqui o build já terminou: os três
 * arquivos saem do mesmo build e o Release é criado de uma vez pelo gh, depois conferido pela URL pública.
 *
 * Link fixo para quem instala pela primeira vez: cada Release leva também uma cópia do instalador chamada sempre
 * Mirai-Launcher-Setup.exe, então releases/latest/download/Mirai-Launcher-Setup.exe entrega sempre a última versão
 * (é o link da mensagem fixa do Discord). A atualização automática não usa essa cópia: ela segue o latest.yml.
 *
 * Requisitos: gh logado (gh auth login), árvore limpa e o commit atual já enviado para o GitHub.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = 'II-mirai-II/mirai-launcher'
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
const tag = `v${version}`
const exe = join(ROOT, 'release', `Mirai-Launcher-Setup-${version}.exe`)
const files = [exe, `${exe}.blockmap`, join(ROOT, 'release', 'latest.yml')]
/** Cópia com nome fixo, para o link releases/latest/download/Mirai-Launcher-Setup.exe. */
const FIXED_NAME = 'Mirai-Launcher-Setup.exe'
const fixed = join(ROOT, 'release', FIXED_NAME)

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opts })
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const fail = (msg) => {
  console.error(`\nERRO: ${msg}`)
  process.exit(1)
}
const sha512 = (buf) => createHash('sha512').update(buf).digest('base64')

// 1. pré-condições
if (!run('gh', ['auth', 'status']).ok) fail('o gh não está logado. Rode: gh auth login')
if (run('git', ['status', '--porcelain']).out) fail('há mudanças sem commit. Faça o commit antes de publicar.')
const head = run('git', ['rev-parse', 'HEAD']).out
run('git', ['fetch', '-q', 'origin'])
if (!run('git', ['branch', '-r', '--contains', head]).out) fail('o commit atual não está no GitHub. Rode git push antes.')
if (run('gh', ['release', 'view', tag, '-R', REPO]).ok) fail(`o Release ${tag} já existe. Suba a "version" do package.json.`)
for (const f of files) if (!existsSync(f)) fail(`falta ${f}. Rode npm run dist.`)

// 2. o latest.yml precisa descrever exatamente este instalador
const buf = readFileSync(exe)
const yml = readFileSync(files[2], 'utf8')
if (!yml.includes(`version: ${version}`) || !yml.includes(sha512(buf)) || !yml.includes(`size: ${buf.length}`)) {
  fail('o latest.yml não corresponde ao instalador desta versão. Rode npm run dist de novo.')
}

// 3. cria o Release com os três arquivos e a cópia de nome fixo
console.log(`Publicando ${tag} em ${REPO} (commit ${head.slice(0, 7)})...`)
copyFileSync(exe, fixed)
const created = run('gh', ['release', 'create', tag, ...files, fixed, '-R', REPO, '--target', head, '--title', version, '--notes', `Mirai Launcher ${version}. Os launchers instalados se atualizam sozinhos ao abrir.`, '--latest'], { stdio: ['ignore', 'pipe', 'pipe'] })
rmSync(fixed, { force: true })
if (!created.ok) fail(`gh release create falhou:\n${created.err}`)

// 4. confere pela URL pública, como o launcher dos jogadores vai ler
const res = await fetch(`https://github.com/${REPO}/releases/latest/download/latest.yml`)
const published = res.ok ? await res.text() : ''
if (!published.includes(`version: ${version}`) || !published.includes(sha512(buf))) {
  fail(`o latest.yml público não confere (HTTP ${res.status}). Veja o Release ${tag} no GitHub.`)
}
// 5. o link fixo do Discord precisa entregar este instalador (o GitHub pode levar uns minutos para trocar o latest)
const fixedUrl = `https://github.com/${REPO}/releases/latest/download/${FIXED_NAME}`
let fixedOk = false
for (let i = 0; i < 12 && !fixedOk; i++) {
  if (i) await new Promise((r) => setTimeout(r, 15000))
  const r = await fetch(fixedUrl, { method: 'HEAD' }).catch(() => null)
  fixedOk = !!r?.ok && Number(r.headers.get('content-length')) === buf.length
}
if (!fixedOk) console.warn(`AVISO: ${fixedUrl} ainda não entrega o instalador ${version}. Confira daqui a pouco.`)
console.log(`OK: ${tag} publicado. Os launchers instalados recebem a versão ao abrir.`)
console.log(`Link fixo para quem vai instalar: ${fixedUrl}`)
