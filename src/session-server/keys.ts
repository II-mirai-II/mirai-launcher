import { createHash, createSign, generateKeyPair } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const generateKeyPairAsync = promisify(generateKeyPair)

export interface KeyPair {
  publicKeyPem: string
  privateKeyPem: string
}

/** Carrega o par RSA persistido ou gera um novo (4096 bits, assíncrono para não travar a UI). */
export async function loadOrCreateKeys(dir: string): Promise<KeyPair> {
  const privPath = join(dir, 'private.pem')
  const pubPath = join(dir, 'public.pem')
  try {
    const [privateKeyPem, publicKeyPem] = await Promise.all([readFile(privPath, 'utf8'), readFile(pubPath, 'utf8')])
    if (privateKeyPem.includes('PRIVATE KEY') && publicKeyPem.includes('PUBLIC KEY')) {
      return { privateKeyPem, publicKeyPem }
    }
  } catch {
    // não existe ainda: gera abaixo
  }

  const { publicKey, privateKey } = await generateKeyPairAsync('rsa', {
    modulusLength: 4096,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  })
  await mkdir(dir, { recursive: true })
  // Grava a privada primeiro e escreve por arquivo temporário para nunca deixar um par pela metade.
  await writeFile(`${privPath}.tmp`, privateKey, { mode: 0o600 })
  await rename(`${privPath}.tmp`, privPath)
  await writeFile(`${pubPath}.tmp`, publicKey)
  await rename(`${pubPath}.tmp`, pubPath)
  return { privateKeyPem: privateKey, publicKeyPem: publicKey }
}

/** Assinatura SHA1withRSA em base64, o formato esperado pelo cliente do Minecraft. */
export function signBase64(privateKeyPem: string, data: string): string {
  const signer = createSign('RSA-SHA1')
  signer.update(data, 'utf8')
  return signer.sign(privateKeyPem, 'base64')
}

export function publicKeyFingerprint(publicKeyPem: string): string {
  return createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 16)
}
