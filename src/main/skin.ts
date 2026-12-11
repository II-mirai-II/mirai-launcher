import { dialog } from 'electron'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { validateCapePng, validateSkinPng } from '@shared/png'
import type { SkinInfo } from '@shared/types'
import { getConfig } from './config'
import { miraiCapePng } from './mirai-cape'
import { paths } from './paths'
import { detectSkinModel } from './skin-model'

/** Skin e capa são PNGs guardados em disco e tratados do mesmo jeito; só mudam arquivo, validação e textos. */
interface TextureKind {
  file: () => string
  validate: (png: Buffer) => unknown
  dialogTitle: string
  filterName: string
}

const SKIN: TextureKind = {
  file: () => paths.currentSkin(),
  validate: validateSkinPng,
  dialogTitle: 'Escolher skin',
  filterName: 'Skin do Minecraft (PNG)'
}

const CAPE: TextureKind = {
  file: () => paths.currentCape(),
  validate: validateCapePng,
  dialogTitle: 'Escolher capa',
  filterName: 'Capa do Minecraft (PNG)'
}

async function readPng(kind: TextureKind): Promise<Buffer | null> {
  try {
    return await readFile(kind.file())
  } catch {
    return null
  }
}

async function getTexture(kind: TextureKind): Promise<SkinInfo> {
  const png = await readPng(kind)
  return { dataUrl: png ? `data:image/png;base64,${png.toString('base64')}` : null }
}

/** Abre o seletor de arquivo, valida o PNG e o salva. Devolve null se cancelado. */
async function importTexture(kind: TextureKind): Promise<SkinInfo | null> {
  const result = await dialog.showOpenDialog({
    title: kind.dialogTitle,
    filters: [{ name: kind.filterName, extensions: ['png'] }],
    properties: ['openFile']
  })
  if (result.canceled || result.filePaths.length === 0) return null

  const png = await readFile(result.filePaths[0])
  kind.validate(png) // lança InvalidSkinError com mensagem em português
  await mkdir(dirname(kind.file()), { recursive: true })
  await writeFile(kind.file(), png)
  const info = await getTexture(kind)
  return kind === SKIN ? { ...info, detectedModel: detectSkinModel(png) } : info
}

/** Lê a skin atual do disco (ou null). */
export const readSkinPng = (): Promise<Buffer | null> => readPng(SKIN)
export const getSkin = (): Promise<SkinInfo> => getTexture(SKIN)
export const importSkin = (): Promise<SkinInfo | null> => importTexture(SKIN)
export const clearSkin = (): Promise<void> => rm(SKIN.file(), { force: true })

/** Capa que o jogador usa: a escolhida por ele; sem ela, a do Mirai (se ligada); senão nenhuma. */
export async function readCapePng(): Promise<Buffer | null> {
  return (await readPng(CAPE)) ?? (getConfig().miraiCape ? miraiCapePng() : null)
}

async function capeInfo(): Promise<SkinInfo> {
  const custom = await readPng(CAPE)
  const png = custom ?? (getConfig().miraiCape ? miraiCapePng() : null)
  return { dataUrl: png ? `data:image/png;base64,${png.toString('base64')}` : null, source: custom ? 'custom' : png ? 'mirai' : null }
}

export const getCape = (): Promise<SkinInfo> => capeInfo()
export async function importCape(): Promise<SkinInfo | null> {
  return (await importTexture(CAPE)) ? capeInfo() : null
}
export const clearCape = (): Promise<void> => rm(CAPE.file(), { force: true })
