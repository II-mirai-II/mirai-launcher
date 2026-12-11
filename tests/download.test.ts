import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DownloadError, downloadFile } from '../src/main/download'

const BODY = Buffer.alloc(64 * 1024, 7)
const BODY_SHA1 = createHash('sha1').update(BODY).digest('hex')

let server: Server
let base: string
let dir: string
/** Quantas requisições ainda devem travar no meio do corpo antes de o servidor responder normalmente. */
let stallsLeft = 0
let requests = 0
const stalled: ServerResponse[] = []

beforeAll(async () => {
  server = createServer((_req, res) => {
    requests++
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': BODY.length })
    if (stallsLeft > 0) {
      stallsLeft--
      res.write(BODY.subarray(0, 1024)) // manda um pedaço e para de responder
      stalled.push(res)
      return
    }
    res.end(BODY)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  dir = await mkdtemp(join(tmpdir(), 'mirai-download-'))
})

afterEach(() => {
  for (const res of stalled.splice(0)) res.destroy()
  stallsLeft = 0
  requests = 0
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(dir, { recursive: true, force: true })
})

describe('downloadFile: conexão parada', () => {
  it('desiste da tentativa após o tempo de inatividade, com erro recuperável, sem deixar .part', async () => {
    stallsLeft = 1
    const dest = join(dir, 'parado.bin')
    const started = Date.now()
    const err = await downloadFile(`${base}/a`, dest, { sha1: BODY_SHA1, idleTimeoutMs: 300, retries: 0 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(DownloadError)
    expect((err as DownloadError).retryable).toBe(true)
    expect((err as Error).message).toContain('parada')
    expect(Date.now() - started).toBeLessThan(5000)
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.part`)).toBe(false)
  })

  it('tenta de novo e conclui quando a conexão seguinte responde', async () => {
    stallsLeft = 1
    const dest = join(dir, 'retomado.bin')
    await downloadFile(`${base}/b`, dest, { sha1: BODY_SHA1, idleTimeoutMs: 300, retries: 2 })
    expect(requests).toBe(2)
    expect(readFileSync(dest).equals(BODY)).toBe(true)
  })

  it('um download normal não é afetado pelo timeout', async () => {
    const dest = join(dir, 'normal.bin')
    await downloadFile(`${base}/c`, dest, { sha1: BODY_SHA1, idleTimeoutMs: 300, retries: 0 })
    expect(readFileSync(dest).equals(BODY)).toBe(true)
  })

  it('cancelamento pelo chamador continua não recuperável', async () => {
    stallsLeft = 1
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 100)
    const err = await downloadFile(`${base}/d`, join(dir, 'cancelado.bin'), { signal: controller.signal, idleTimeoutMs: 5000, retries: 3 }).catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(DownloadError)
    expect(requests).toBe(1)
  })
})
