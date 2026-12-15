import { readJsonFile, writeJsonAtomic } from './config'
import { downloadFile, fetchJson, hashFile } from './download'
import type { ProgressFn } from './events'
import { paths } from './paths'
import { t } from './i18n'

const LATEST_URL = 'https://authlib-injector.yushi.moe/artifact/latest.json'

interface AuthlibLatest {
  version: string
  download_url: string
  checksums: { sha256: string }
}

interface AuthlibMeta {
  version: string
  sha256: string
}

/**
 * Garante o authlib-injector (AGPL-3.0) em disco. É baixado em runtime, não embutido no app.
 * Sem internet, usa a cópia já baixada, se houver.
 */
export async function ensureAuthlib(progress: ProgressFn): Promise<string> {
  const jar = paths.authlibJar()
  const meta = await readJsonFile<AuthlibMeta>(paths.authlibMeta())
  const localHash = await hashFile(jar, 'sha256')
  const localValid = localHash !== null && meta?.sha256 === localHash

  let latest: AuthlibLatest
  try {
    latest = await fetchJson<AuthlibLatest>(LATEST_URL, { timeoutMs: 10_000 })
  } catch (err) {
    if (localValid) return jar
    throw new Error(t('err.authlib', { error: err instanceof Error ? err.message : String(err) }))
  }

  if (localValid && meta?.version === latest.version) return jar

  progress('authlib', t('progress.authlibDownload', { version: latest.version }))
  await downloadFile(latest.download_url, jar, { sha256: latest.checksums.sha256 })
  await writeJsonAtomic(paths.authlibMeta(), { version: latest.version, sha256: latest.checksums.sha256 } satisfies AuthlibMeta)
  return jar
}
