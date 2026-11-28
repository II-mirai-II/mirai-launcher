const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export const MAX_SKIN_BYTES = 1024 * 1024

export interface PngInfo {
  width: number
  height: number
}

export class InvalidSkinError extends Error {}

/** Lê largura/altura do cabeçalho IHDR. Lança InvalidSkinError se não for um PNG válido. */
export function parsePngHeader(buf: Buffer): PngInfo {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new InvalidSkinError('O arquivo não é um PNG válido.')
  }
  if (buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw new InvalidSkinError('PNG corrompido (cabeçalho IHDR ausente).')
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

/** Skins do Minecraft: PNG 64x64 (moderna) ou 64x32 (antiga), até 1 MiB. */
export function validateSkinPng(buf: Buffer): PngInfo {
  if (buf.length > MAX_SKIN_BYTES) {
    throw new InvalidSkinError('A skin é grande demais (máximo 1 MB).')
  }
  const info = parsePngHeader(buf)
  const ok = info.width === 64 && (info.height === 64 || info.height === 32)
  if (!ok) {
    throw new InvalidSkinError(`Tamanho de skin inválido (${info.width}x${info.height}). Use 64x64 ou 64x32.`)
  }
  return info
}

/** Capas do Minecraft: PNG 64x32 (inclui a textura do élitro), até 1 MiB. */
export function validateCapePng(buf: Buffer): PngInfo {
  if (buf.length > MAX_SKIN_BYTES) {
    throw new InvalidSkinError('A capa é grande demais (máximo 1 MB).')
  }
  const info = parsePngHeader(buf)
  if (info.width !== 64 || info.height !== 32) {
    throw new InvalidSkinError(`Tamanho de capa inválido (${info.width}x${info.height}). Use 64x32.`)
  }
  return info
}
