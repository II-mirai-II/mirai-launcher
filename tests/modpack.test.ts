import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PackFile, PackManifest, PackState } from '../src/shared/types'
import { isSafeRelativePath, PackError, resolveCommitSha, resolveInside, sha1Hex, validatePackManifest } from '../src/main/modpack-core'
import { generateManifest, syncPackFiles } from '../src/main/modpack-sync'
import { upsertJavaAgent, upsertProperties } from '../src/main/dedicated-core'

const file = (path: string, content: string, extra: Partial<PackFile> = {}): PackFile => ({
  path,
  sha1: sha1Hex(content),
  size: Buffer.byteLength(content),
  ...extra
})

const manifestOf = (files: PackFile[], version = '1.0.0'): PackManifest => ({
  formatVersion: 1,
  name: 'Pack',
  version,
  minecraft: '1.21.1',
  neoforge: '21.1.80',
  files
})

describe('segurança de caminhos', () => {
  it.each(['mods/a.jar', 'config/sub/x.toml', 'a.txt'])('aceita %s', (p) => expect(isSafeRelativePath(p)).toBe(true))
  it.each(['../fora.jar', 'mods/../../x', '/abs/x', 'C:/x.jar', 'C:\\x.jar', 'mods\\a.jar', '', 'mods//a.jar', './a', 'mods/./a', 'a\0b'])('recusa %j', (p) =>
    expect(isSafeRelativePath(p)).toBe(false)
  )

  it('resolveInside mantém dentro da pasta', () => {
    expect(resolveInside('C:\\base', 'mods/a.jar').replace(/\\/g, '/')).toMatch(/base\/mods\/a\.jar$/)
    expect(() => resolveInside('C:\\base', '../x')).toThrow(PackError)
  })
})

describe('validatePackManifest', () => {
  const valid = manifestOf([file('mods/a.jar', 'A')])

  it('aceita um manifesto válido e normaliza o sha1 para minúsculas', () => {
    const raw = JSON.parse(JSON.stringify(valid))
    raw.files[0].sha1 = raw.files[0].sha1.toUpperCase()
    expect(validatePackManifest(raw).files[0].sha1).toBe(valid.files[0].sha1)
  })

  it.each([
    ['não é objeto', 'texto'],
    ['formatVersion errado', { ...valid, formatVersion: 2 }],
    ['sem nome', { ...valid, name: '' }],
    ['sem files', { ...valid, files: undefined }],
    ['sha1 inválido', { ...valid, files: [{ path: 'mods/a.jar', sha1: 'xyz', size: 1 }] }],
    ['size negativo', { ...valid, files: [{ ...valid.files[0], size: -1 }] }],
    ['caminho com ..', { ...valid, files: [{ ...valid.files[0], path: '../a.jar' }] }],
    ['url http', { ...valid, files: [{ ...valid.files[0], url: 'http://x.com/a.jar' }] }],
    ['caminho duplicado (sem diferenciar maiúsculas)', manifestOf([file('mods/A.jar', 'A'), file('mods/a.jar', 'B')])]
  ])('recusa: %s', (_name, raw) => {
    expect(() => validatePackManifest(raw)).toThrow(PackError)
  })
})

describe('validatePackManifest: bloco client', () => {
  const shader = 'shaderpacks/C.zip'
  const files = [file(shader, 'S')]
  const preset = (profile: string, extra: Record<string, unknown> = {}) => ({ shader, profile, ...extra })
  const presets = {
    ultra: preset('HIGH', { options: { renderDistance: 12 } }),
    alto: preset('MEDIUM'),
    medio: preset('LOW', { shaderOptions: { WAVING_LEAVES: false, 'X=Y': '1' }, sodium: { 'quality.leaves_quality': 'FAST', '../x': 'a' } }),
    baixo: preset('VERYLOW'),
    'muito-baixo': preset('POTATO', { options: { key_key_jump: 'x', 'renderClouds': '"fast"', 'bad\nkey': '1' } }),
    minimo: preset('POTATO', { enabled: false })
  }
  const client = (c: unknown) => validatePackManifest({ ...manifestOf(files), client: c }).client

  it('presets: só valem os seis, com opções filtradas', () => {
    const c = client({ presets, videoBaseline: { 'options:renderDistance': 12, 'sodium:quality.leaves_quality': 'DEFAULT', 'outro:x': '1' } })!
    expect(c.presets!.ultra).toEqual({ shader, profile: 'HIGH', options: { renderDistance: '12' } })
    expect(c.presets!.medio).toEqual({ shader, profile: 'LOW', shaderOptions: { WAVING_LEAVES: 'false' }, sodium: { 'quality.leaves_quality': 'FAST' } })
    expect(c.presets!['muito-baixo'].options).toEqual({ renderClouds: '"fast"' })
    expect(c.presets!.minimo.enabled).toBe(false)
    expect(c.videoBaseline).toEqual({ 'options:renderDistance': '12', 'sodium:quality.leaves_quality': 'DEFAULT' })
    const { baixo: _, ...five } = presets
    expect(client({ presets: five })).toBeUndefined()
    expect(client({ presets: { ...presets, alto: { shader: 'shaderpacks/Fora.zip', profile: 'MEDIUM' } } })).toBeUndefined()
  })

  it('teclas: revisão, teclas válidas e prefixos de contexto', () => {
    const c = client({
      keybinds: {
        revision: 1,
        keys: { 'key.jump': 'key.keyboard.space', 'Toggle Suit Flight': 'key.keyboard.j:NONE', 'key.x': 'rm -rf', 'key.y': 'key.mouse.4:SHIFT' },
        baseline: { 'key.jump': 'key.keyboard.space' },
        guiOnly: ['key.trade_cycling.', 3]
      }
    })!
    expect(c.keybinds).toEqual({
      revision: 1,
      keys: { 'key.jump': 'key.keyboard.space', 'Toggle Suit Flight': 'key.keyboard.j:NONE', 'key.y': 'key.mouse.4:SHIFT' },
      baseline: { 'key.jump': 'key.keyboard.space' },
      guiOnly: ['key.trade_cycling.']
    })
    expect(client({ keybinds: { revision: 0, keys: { 'key.jump': 'key.keyboard.space' } } })).toBeUndefined()
  })
})

describe('syncPackFiles', () => {
  let dir: string
  const contents = new Map<string, string>() // "origem remota" falsa: path -> conteúdo
  const downloaded: string[] = []

  const download = async (f: PackFile, dest: string): Promise<void> => {
    const content = contents.get(f.path)
    if (content === undefined) throw new Error(`sem origem para ${f.path}`)
    downloaded.push(f.path)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, content)
  }

  const sync = async (files: PackFile[], previous: PackState | null) =>
    syncPackFiles({ manifest: manifestOf(files), instanceDir: dir, previous, download })

  const stateOf = (managed: Record<string, string>): PackState => ({
    repo: 'o/r',
    ref: 'main',
    name: 'Pack',
    version: '1',
    manifestSha1: 'x',
    files: managed,
    syncedAt: 0
  })

  const exists = async (p: string): Promise<boolean> =>
    stat(join(dir, p)).then(
      () => true,
      () => false
    )

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mirai-pack-'))
    contents.clear()
    downloaded.length = 0
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))


  it('troca só de maiúsculas/minúsculas no nome não apaga o arquivo novo (Windows)', async () => {
    contents.set('mods/Mod.jar', 'M1')
    const first = await sync([file('mods/Mod.jar', 'M1')], null)
    contents.set('mods/mod.jar', 'M2')
    const out = await sync([file('mods/mod.jar', 'M2')], stateOf(first.managed))
    expect(out.removed).toBe(0)
    expect(await readFile(join(dir, 'mods/mod.jar'), 'utf8')).toBe('M2')
  })

  it('instalação inicial baixa tudo e passa a gerenciar os arquivos', async () => {
    contents.set('mods/a.jar', 'A1')
    contents.set('mods/b.jar', 'B1')
    const out = await sync([file('mods/a.jar', 'A1'), file('mods/b.jar', 'B1')], null)
    expect(out).toMatchObject({ downloaded: 2, removed: 0, kept: 0 })
    expect(out.managed).toEqual({ 'mods/a.jar': sha1Hex('A1'), 'mods/b.jar': sha1Hex('B1') })
    expect(await readFile(join(dir, 'mods/a.jar'), 'utf8')).toBe('A1')
  })

  it('segunda sincronização sem mudanças não baixa nada', async () => {
    contents.set('mods/a.jar', 'A1')
    const first = await sync([file('mods/a.jar', 'A1')], null)
    downloaded.length = 0
    const second = await sync([file('mods/a.jar', 'A1')], stateOf(first.managed))
    expect(second).toMatchObject({ downloaded: 0, removed: 0, kept: 1 })
    expect(downloaded).toEqual([])
  })

  it('atualiza o que mudou, remove o que saiu do manifesto e preserva mods manuais', async () => {
    contents.set('mods/a.jar', 'A1')
    contents.set('mods/velho.jar', 'V1')
    const first = await sync([file('mods/a.jar', 'A1'), file('mods/velho.jar', 'V1')], null)
    await writeFile(join(dir, 'mods/meu-mod-em-teste.jar'), 'DEV') // jar do dev, fora do manifesto

    contents.set('mods/a.jar', 'A2')
    const out = await sync([file('mods/a.jar', 'A2')], stateOf(first.managed))

    expect(out).toMatchObject({ downloaded: 1, removed: 1 })
    expect(await readFile(join(dir, 'mods/a.jar'), 'utf8')).toBe('A2')
    expect(await exists('mods/velho.jar')).toBe(false)
    expect(await readFile(join(dir, 'mods/meu-mod-em-teste.jar'), 'utf8')).toBe('DEV')
  })

  it('não remove um arquivo que o usuário editou depois da instalação', async () => {
    contents.set('config/x.toml', 'padrao')
    const first = await sync([file('config/x.toml', 'padrao')], null)
    await writeFile(join(dir, 'config/x.toml'), 'editado pelo usuario')

    const out = await sync([], stateOf(first.managed))
    expect(out.removed).toBe(0)
    expect(await readFile(join(dir, 'config/x.toml'), 'utf8')).toBe('editado pelo usuario')
    expect(out.managed).toEqual({}) // deixou de ser gerenciado
  })

  it('overwrite:false só baixa se não existir e nunca sobrescreve', async () => {
    contents.set('config/c.toml', 'v1')
    const first = await sync([file('config/c.toml', 'v1', { overwrite: false })], null)
    expect(first.downloaded).toBe(1)

    await writeFile(join(dir, 'config/c.toml'), 'minha config')
    contents.set('config/c.toml', 'v2')
    const second = await sync([file('config/c.toml', 'v2', { overwrite: false })], stateOf(first.managed))
    expect(second.downloaded).toBe(0)
    expect(await readFile(join(dir, 'config/c.toml'), 'utf8')).toBe('minha config')
  })

  it('remove subpastas vazias mas mantém as pastas de primeiro nível', async () => {
    contents.set('mods/lib/x.jar', 'X')
    const first = await sync([file('mods/lib/x.jar', 'X')], null)
    await sync([], stateOf(first.managed))
    expect(await exists('mods/lib/x.jar')).toBe(false)
    expect(await exists('mods/lib')).toBe(false)
    expect(await exists('mods')).toBe(true)
  })

  it('recusa caminho que escapa da instância', async () => {
    const evil = { ...file('mods/a.jar', 'A'), path: '../fora.jar' }
    await expect(sync([evil], null)).rejects.toThrow(PackError)
  })

  it('falha de download interrompe sem marcar como gerenciado', async () => {
    await expect(sync([file('mods/sem-origem.jar', 'Z')], null)).rejects.toThrow('sem origem')
  })
})

describe('generateManifest', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mirai-gen-'))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('gera um manifesto aceito pelo validador, com config sem sobrescrita e ignorando ocultos', async () => {
    await mkdir(join(dir, 'mods/sub'), { recursive: true })
    await mkdir(join(dir, 'config'), { recursive: true })
    await writeFile(join(dir, 'mods/a.jar'), 'AAA')
    await writeFile(join(dir, 'mods/sub/b.jar'), 'BB')
    await writeFile(join(dir, 'mods/.oculto'), 'x')
    await writeFile(join(dir, 'config/c.toml'), 'cfg')

    const { manifest, warnings } = await generateManifest(dir, { name: 'P', version: '1', minecraft: '1.21.1', neoforge: '21.1.80' }, ['mods', 'config', 'naoexiste'])
    expect(warnings).toEqual([])
    expect(validatePackManifest(JSON.parse(JSON.stringify(manifest)))).toEqual(manifest)
    expect(manifest.files.map((f) => f.path)).toEqual(['config/c.toml', 'mods/a.jar', 'mods/sub/b.jar'])
    expect(manifest.files[0]).toMatchObject({ overwrite: false, sha1: sha1Hex('cfg'), size: 3 })
    expect(manifest.files[1].overwrite).toBeUndefined()
  })
})

describe('generateManifest: arquivos soltos da raiz', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mirai-gen-'))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('inclui options.txt com overwrite:false, avisa se faltar e ignora nomes inseguros', async () => {
    await writeFile(join(dir, 'options.txt'), 'key_key.jump:key.keyboard.space')
    const meta = { name: 'P', version: '1', minecraft: '1.21.1', neoforge: '21.1.80' }
    const { manifest, warnings } = await generateManifest(dir, meta, [], ['options.txt', 'servers.dat', '../x.txt', 'sub/y.txt'])
    expect(manifest.files).toEqual([{ path: 'options.txt', sha1: sha1Hex('key_key.jump:key.keyboard.space'), size: 31, overwrite: false }])
    expect(warnings).toEqual(['"servers.dat" não foi encontrado na pasta e ficou fora do manifesto.'])
    expect(validatePackManifest(JSON.parse(JSON.stringify(manifest))).files).toHaveLength(1)
  })
})

describe('servidor dedicado: edição de arquivos', () => {
  it('upsertProperties atualiza chaves existentes, preserva o resto e acrescenta as novas', () => {
    const before = '#Minecraft server properties\nmotd=Meu servidor\nonline-mode=false\nmax-players=20\n'
    const after = upsertProperties(before, { 'online-mode': 'true', 'enforce-secure-profile': 'false' })
    expect(after).toBe('#Minecraft server properties\nmotd=Meu servidor\nonline-mode=true\nmax-players=20\nenforce-secure-profile=false\n')
    expect(upsertProperties('', { a: '1' })).toBe('a=1\n')
  })

  it('upsertJavaAgent mantém uma única linha do authlib-injector', () => {
    const base = '# Xmx and Xms\n-Xmx4G\n-javaagent:authlib-injector.jar=http://antigo:1\n'
    const out = upsertJavaAgent(base, '-javaagent:authlib-injector.jar=http://novo:2')
    expect(out).toBe('# Xmx and Xms\n-Xmx4G\n-javaagent:authlib-injector.jar=http://novo:2\n')
    expect(upsertJavaAgent(out, '-javaagent:authlib-injector.jar=http://novo:2')).toBe(out)
  })
})

describe('resolveCommitSha', () => {
  const SHA = 'd8d13d1a817a412db06da2f0504e52e3237898c7'
  const calls: { url: string; headers: Record<string, string> }[] = []
  const fakeFetch = (status: number, body: string): typeof fetch =>
    (async (url: string, init?: RequestInit) => {
      calls.push({ url, headers: init?.headers as Record<string, string> })
      return new Response(body, { status })
    }) as typeof fetch

  beforeEach(() => {
    calls.length = 0
  })

  it('pede o SHA da branch à API do GitHub, repassando os cabeçalhos', async () => {
    const sha = await resolveCommitSha('https://api.github.com', 'dono/pack', 'feature/x', { Authorization: 'token t' }, fakeFetch(200, `${SHA}\n`))
    expect(sha).toBe(SHA)
    expect(calls[0].url).toBe('https://api.github.com/repos/dono/pack/commits/feature%2Fx')
    expect(calls[0].headers).toMatchObject({ Accept: 'application/vnd.github.sha', Authorization: 'token t' })
  })

  it('ref que já é um SHA não consulta a rede', async () => {
    expect(await resolveCommitSha('https://api.github.com', 'dono/pack', SHA.toUpperCase(), {}, fakeFetch(500, ''))).toBe(SHA)
    expect(calls).toHaveLength(0)
  })

  it('devolve null se a API falha ou responde algo que não é SHA (quem chama usa a branch)', async () => {
    expect(await resolveCommitSha('https://api.github.com', 'dono/pack', 'main', {}, fakeFetch(403, 'rate limit'))).toBeNull()
    expect(await resolveCommitSha('https://api.github.com', 'dono/pack', 'main', {}, fakeFetch(200, '<html>'))).toBeNull()
    const offline = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    expect(await resolveCommitSha('https://api.github.com', 'dono/pack', 'main', {}, offline)).toBeNull()
  })
})
