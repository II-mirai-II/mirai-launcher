import { app, dialog } from 'electron'
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { shaderProfileOptions } from '@shared/graphics'
import { SHADER_LEVELS } from '@shared/shaders'
import type { PackShader, PackState, ShaderImport } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from './config'
import { downloadFile, hashFile } from './download'
import { runTask } from './events'
import { t } from './i18n'
import { downloadFromPage } from './shader-page'
import { readZipEntry } from './unzip'

/**
 * Arquivos dos shaders do catálogo (client.shaders). Os do modpack já vêm na sincronização; aqui ficam os que só quem
 * escolhe recebe: baixados do endereço oficial do autor, ou, quando o autor só libera o download no site dele, pela
 * página dele aberta numa janela do launcher (shader-page.ts). Nada disso passa pelo nosso repositório.
 */

const RECORD_FILE = '.mirai-shaders.json'

/** instância/.mirai-shaders.json: id do shader -> arquivo que o launcher pôs em shaderpacks/. */
type ShaderFiles = Record<string, { file: string; sha1?: string }>

const readFiles = async (instanceDir: string): Promise<ShaderFiles> => (await readJsonFile<ShaderFiles>(join(instanceDir, RECORD_FILE))) ?? {}

export const shaderCatalog = (state: PackState | null): PackShader[] => (state?.client?.presets ? (state.client.shaders ?? []) : [])

async function sizeOf(path: string): Promise<number | null> {
  try {
    const s = await stat(path)
    return s.isFile() ? s.size : null
  } catch {
    return null
  }
}

/** Texto do shaders.properties. Alguns zips trazem tudo dentro de uma pasta (os do GitHub, por exemplo). */
export async function readShaderProperties(zipPath: string): Promise<string | null> {
  const isProps = (name: string): boolean => name === 'shaders/shaders.properties' || /^[^/]+\/shaders\/shaders\.properties$/.test(name)
  return (await readZipEntry(zipPath, isProps))?.toString('utf8') ?? null
}

/** Arquivo do shader em shaderpacks/, se já está lá (null = falta baixar). */
export async function shaderFile(instanceDir: string, shader: PackShader): Promise<string | null> {
  const dir = join(instanceDir, 'shaderpacks')
  if (shader.source.type === 'pack') return shader.file && (await sizeOf(join(dir, shader.file))) !== null ? shader.file : null
  const saved = (await readFiles(instanceDir))[shader.id]
  if (saved && (await sizeOf(join(dir, saved.file))) === null) return null
  if (shader.source.type === 'page') return saved?.file ?? null
  // Baixado: precisa ser a versão que o pack pede agora.
  return saved && saved.sha1 === shader.source.sha1 && saved.file === shader.file ? saved.file : null
}

/** Garante o arquivo de um shader baixado à parte. Devolve o nome dele, ou null se depende do jogador (source page). */
export async function ensureShader(instanceDir: string, shader: PackShader): Promise<string | null> {
  const have = await shaderFile(instanceDir, shader)
  if (have || shader.source.type !== 'download' || !shader.file) return have
  const { url, sha1, size } = shader.source
  const dest = join(instanceDir, 'shaderpacks', shader.file)
  await mkdir(join(instanceDir, 'shaderpacks'), { recursive: true })
  if ((await sizeOf(dest)) !== size || (await hashFile(dest, 'sha1')) !== sha1) {
    await runTask('shader', async (progress) => {
      const message = t('progress.shader', { shader: shader.name })
      progress('download', message, 0, size)
      await downloadFile(url, dest, { sha1, size, onProgress: (received) => progress('download', message, received, size) })
    })
  }
  const files = await readFiles(instanceDir)
  const old = files[shader.id]?.file
  await writeJsonAtomic(join(instanceDir, RECORD_FILE), { ...files, [shader.id]: { file: shader.file, sha1 } } satisfies ShaderFiles)
  // Versão nova com outro nome: a antiga, que o launcher tinha baixado, sai.
  if (old && old !== shader.file) await rm(join(instanceDir, 'shaderpacks', old), { force: true }).catch(() => undefined)
  return shader.file
}

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** O zip é mesmo este shader? Basta trazer os perfis que o catálogo usa. */
async function isShaderZip(path: string, shader: PackShader): Promise<boolean> {
  const props = await readShaderProperties(path).catch(() => null)
  return props !== null && SHADER_LEVELS.some((l) => shader.levels[l].profile !== undefined && shaderProfileOptions(props, shader.levels[l].profile!) !== null)
}

/** O mais novo da pasta cujo nome lembra o shader e cujo conteúdo confere. */
export async function findShaderZip(dir: string, shader: PackShader): Promise<string | null> {
  if (shader.source.type !== 'page') return null
  const wanted = plain(shader.source.match)
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => /\.zip$/i.test(n) && plain(n).includes(wanted))
  const dated = await Promise.all(names.map(async (n) => ({ path: join(dir, n), at: (await stat(join(dir, n)).catch(() => null))?.mtimeMs ?? 0 })))
  for (const { path } of dated.sort((a, b) => b.at - a.at)) if (await isShaderZip(path, shader)) return path
  return null
}

async function addShaderZip(instanceDir: string, shader: PackShader, from: string): Promise<void> {
  const dir = join(instanceDir, 'shaderpacks')
  await mkdir(dir, { recursive: true })
  const file = basename(from)
  await copyFile(from, join(dir, file))
  const files = await readFiles(instanceDir)
  await writeJsonAtomic(join(instanceDir, RECORD_FILE), { ...files, [shader.id]: { file } } satisfies ShaderFiles)
}

/**
 * Shader que só sai no site do autor: `page` abre a página dele numa janela e recebe o download, `file` abre o seletor
 * de arquivos e `downloads` procura na pasta Downloads. Devolve false quando não achou (ou o jogador desistiu).
 */
export async function importShader(instanceDir: string, shader: PackShader, how: ShaderImport): Promise<boolean> {
  if (shader.source.type !== 'page') return false
  let from: string | null
  if (how === 'page') {
    from = await downloadFromPage(shader.page, shader.name)
    if (!from) return false
    try {
      if (!(await isShaderZip(from, shader))) throw new Error(t('err.shaderZip', { shader: shader.name }))
      await addShaderZip(instanceDir, shader, from)
      return true
    } finally {
      await rm(dirname(from), { recursive: true, force: true }).catch(() => undefined)
    }
  }
  if (how === 'file') {
    const r = await dialog.showOpenDialog({
      title: t('dialog.pickShader', { shader: shader.name }),
      defaultPath: app.getPath('downloads'),
      filters: [{ name: 'Shader (.zip)', extensions: ['zip'] }],
      properties: ['openFile']
    })
    from = r.canceled ? null : (r.filePaths[0] ?? null)
    if (from && !(await isShaderZip(from, shader))) throw new Error(t('err.shaderZip', { shader: shader.name }))
  } else {
    from = (await findShaderZip(join(instanceDir, 'shaderpacks'), shader)) ?? (await findShaderZip(app.getPath('downloads'), shader))
  }
  if (!from) return false
  await addShaderZip(instanceDir, shader, from)
  return true
}
