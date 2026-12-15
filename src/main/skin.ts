import { dialog } from 'electron'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { validateCapePng, validateSkinPng } from '@shared/png'
import type { SkinInfo, TextureKind as Kind } from '@shared/types'
import { getConfig } from './config'
import { miraiCapePng } from './mirai-cape'
import { paths } from './paths'
import { detectSkinModel } from './skin-model'
import { TextureHistory, type HistoryMeta } from './texture-history'
import type { MessageKey } from '@shared/i18n'
import { t } from './i18n'

/** Últimas skins e capas aplicadas (Personalizar → histórico). */
export const textureHistory = new TextureHistory(() => join(paths.skins(), 'historico'))

/** Skin e capa são PNGs guardados em disco e tratados do mesmo jeito; só mudam arquivo, validação e textos. */
interface TextureKind {
  file: () => string
  validate: (png: Buffer) => unknown
  dialogTitle: MessageKey
  filterName: MessageKey
}

const SKIN: TextureKind = {
  file: () => paths.currentSkin(),
  validate: validateSkinPng,
  dialogTitle: 'dialog.pickSkin',
  filterName: 'dialog.skinFilter'
}

const CAPE: TextureKind = {
  file: () => paths.currentCape(),
  validate: validateCapePng,
  dialogTitle: 'dialog.pickCape',
  filterName: 'dialog.capeFilter'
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

const KINDS: Record<Kind, TextureKind> = { skin: SKIN, cape: CAPE }

/** Abre o seletor de arquivo e devolve o PNG já validado, sem aplicar. null se cancelado. */
export async function pickTexturePng(which: Kind): Promise<Buffer | null> {
  const kind = KINDS[which]
  const result = await dialog.showOpenDialog({
    title: t(kind.dialogTitle),
    filters: [{ name: t(kind.filterName), extensions: ['png'] }],
    properties: ['openFile']
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const png = await readFile(result.filePaths[0])
  kind.validate(png) // lança InvalidSkinError com mensagem em português
  return png
}

export function validateTexture(which: Kind, png: Buffer): void {
  KINDS[which].validate(png)
}

/** Grava como skin/capa atual (validando) e coloca no topo do histórico. */
export async function saveTexture(which: Kind, png: Buffer, meta: HistoryMeta = {}): Promise<SkinInfo> {
  const kind = KINDS[which]
  kind.validate(png)
  await mkdir(dirname(kind.file()), { recursive: true })
  await writeFile(kind.file(), png)
  await textureHistory.add(which, png, meta).catch(() => undefined) // histórico é conveniência: não impede aplicar
  if (which === 'cape') return capeInfo()
  return { ...(await getTexture(kind)), detectedModel: detectSkinModel(png) }
}

/** Skin/capa própria atual (sem a capa padrão do Mirai). */
export const currentTexturePng = (which: Kind): Promise<Buffer | null> => readPng(KINDS[which])

/** Abre o seletor de arquivo, valida o PNG e o salva. Devolve null se cancelado. */
async function importTexture(kind: TextureKind): Promise<SkinInfo | null> {
  const which: Kind = kind === SKIN ? 'skin' : 'cape'
  const png = await pickTexturePng(which)
  return png ? saveTexture(which, png) : null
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
  return importTexture(CAPE)
}
export const clearCape = (): Promise<void> => rm(CAPE.file(), { force: true })
