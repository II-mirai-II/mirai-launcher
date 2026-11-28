import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'

/** Extrai um zip em destDir, recusando entradas que escapariam da pasta (zip-slip). */
export function extractZip(zipPath: string, destDir: string, onProgress?: (done: number, total: number) => void): Promise<void> {
  const root = resolve(destDir)
  return new Promise<void>((resolvePromise, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openErr, zip) => {
      if (openErr || !zip) {
        reject(openErr ?? new Error('Não foi possível abrir o zip.'))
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
          reject(new Error(`Entrada de zip insegura: ${entry.fileName}`))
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
                    rej(streamErr ?? new Error('Falha ao ler entrada do zip.'))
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
