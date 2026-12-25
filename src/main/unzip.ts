import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'
import { t } from './i18n'

/** Extrai um zip em destDir, recusando entradas que escapariam da pasta (zip-slip). */
export function extractZip(zipPath: string, destDir: string, onProgress?: (done: number, total: number) => void): Promise<void> {
  const root = resolve(destDir)
  return new Promise<void>((resolvePromise, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openErr, zip) => {
      if (openErr || !zip) {
        reject(openErr ?? new Error(t('err.zipOpen')))
        return
      }
      const total = zip.entryCount
      let done = 0
      zip.on('error', reject)
      zip.on('end', () => resolvePromise())
      zip.on('entry', (entry: yauzl.Entry) => {
        const target = resolve(root, entry.fileName)
        if (target !== root && !target.startsWith(root + sep)) {
          zip.close()
          reject(new Error(t('err.zipUnsafe', { name: entry.fileName })))
          return
        }
        const next = (): void => {
          onProgress?.(++done, total)
          zip.readEntry()
        }
        if (entry.fileName.endsWith('/')) {
          mkdir(target, { recursive: true }).then(next, reject)
          return
        }
        mkdir(dirname(target), { recursive: true })
          .then(
            () =>
              new Promise<void>((res, rej) => {
                zip.openReadStream(entry, (streamErr, stream) => {
                  if (streamErr || !stream) {
                    rej(streamErr ?? new Error(t('err.zipEntry')))
                    return
                  }
                  pipeline(stream, createWriteStream(target)).then(res, rej)
                })
              })
          )
          .then(next, reject)
      })
      zip.readEntry()
    })
  })
}

/** Lê uma entrada do zip (pelo nome ou por um teste) para a memória; null se não existir. Para arquivos pequenos. */
export function readZipEntry(zipPath: string, entryName: string | ((name: string) => boolean), maxBytes = 4 * 1024 * 1024): Promise<Buffer | null> {
  return new Promise<Buffer | null>((resolvePromise, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openErr, zip) => {
      if (openErr || !zip) {
        reject(openErr ?? new Error(t('err.zipOpen')))
        return
      }
      let found = false
      zip.on('error', reject)
      zip.on('end', () => {
        if (!found) resolvePromise(null)
      })
      zip.on('entry', (entry: yauzl.Entry) => {
        if (typeof entryName === 'string' ? entry.fileName !== entryName : !entryName(entry.fileName)) {
          zip.readEntry()
          return
        }
        found = true
        if (entry.uncompressedSize > maxBytes) {
          zip.close()
          reject(new Error(t('err.zipEntryTooBig', { name: entry.fileName })))
          return
        }
        zip.openReadStream(entry, (streamErr, stream) => {
          if (streamErr || !stream) {
            reject(streamErr ?? new Error(t('err.zipEntry')))
            return
          }
          const chunks: Buffer[] = []
          stream.on('data', (c: Buffer) => chunks.push(c))
          stream.on('error', reject)
          stream.on('end', () => {
            zip.close()
            resolvePromise(Buffer.concat(chunks))
          })
        })
      })
      zip.readEntry()
    })
  })
}
