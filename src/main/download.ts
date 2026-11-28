import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export const USER_AGENT = 'MiraiMineLauncher/0.1'

export class DownloadError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message)
  }
}

export interface DownloadOptions {
  sha256?: string
  sha1?: string
  size?: number
  headers?: Record<string, string>
  signal?: AbortSignal
  onProgress?: (received: number, total: number) => void
  retries?: number
}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true }
    )
  })

function isRetryable(err: unknown): boolean {
  if (err instanceof DownloadError) return err.retryable
  if (err instanceof Error && err.name === 'AbortError') return false
  return true // erros de rede / timeout
}

async function attemptDownload(url: string, dest: string, opts: DownloadOptions): Promise<void> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, ...opts.headers },
    signal: opts.signal,
    redirect: 'follow'
  })
  if (!res.ok || !res.body) {
    const retryable = res.status === 429 || res.status >= 500
    throw new DownloadError(`Falha ao baixar ${url} (HTTP ${res.status})`, retryable)
  }

  const total = Number(res.headers.get('content-length')) || opts.size || 0
  const sha256 = opts.sha256 ? createHash('sha256') : null
  const sha1 = opts.sha1 ? createHash('sha1') : null
  let received = 0

  const meter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      received += chunk.length
      sha256?.update(chunk)
      sha1?.update(chunk)
      opts.onProgress?.(received, total)
      cb(null, chunk)
    }
  })

  await mkdir(dirname(dest), { recursive: true })
  const part = `${dest}.part`
  try {
    await pipeline(Readable.fromWeb(res.body as never), meter, createWriteStream(part))
    if (sha256 && sha256.digest('hex') !== opts.sha256!.toLowerCase()) {
      throw new DownloadError(`Checksum SHA-256 inválido para ${url}`, true)
    }
    if (sha1 && sha1.digest('hex') !== opts.sha1!.toLowerCase()) {
      throw new DownloadError(`Checksum SHA-1 inválido para ${url}`, true)
    }
    if (opts.size && received !== opts.size) {
      throw new DownloadError(`Tamanho inesperado para ${url} (${received} em vez de ${opts.size})`, true)
    }
    await rename(part, dest)
  } catch (err) {
    await rm(part, { force: true })
    throw err
  }
}

/** Baixa um arquivo com retry, verificação de hash/tamanho e gravação atômica (.part -> rename). */
export async function downloadFile(url: string, dest: string, opts: DownloadOptions = {}): Promise<void> {
  const retries = opts.retries ?? 3
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await attemptDownload(url, dest, opts)
      return
    } catch (err) {
      lastError = err
      if (!isRetryable(err) || attempt === retries) break
      await sleep(500 * 2 ** attempt, opts.signal)
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

export async function fetchText(url: string, opts: { headers?: Record<string, string>; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<string> {
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 30_000)
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...opts.headers }, signal })
  if (!res.ok) throw new DownloadError(`Falha ao acessar ${url} (HTTP ${res.status})`, res.status >= 500)
  return res.text()
}

export async function fetchJson<T>(url: string, opts: { headers?: Record<string, string>; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> {
  return JSON.parse(await fetchText(url, opts)) as T
}

/** Hash de um arquivo local (streaming). Devolve null se o arquivo não existe. */
export async function hashFile(path: string, algorithm: 'sha1' | 'sha256'): Promise<string | null> {
  try {
    await stat(path)
  } catch {
    return null
  }
  const hash = createHash(algorithm)
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}
