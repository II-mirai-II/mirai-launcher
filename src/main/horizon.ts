import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { planVideo } from '@shared/graphics'
import { horizonSettings, kmOf, type HorizonPair } from '@shared/horizon'
import { readToml, setToml, tomlValue } from '@shared/toml'
import type { PackHorizon } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from './config'
import { downloadFile, hashFile } from './download'
import { runTask } from './events'
import { t } from './i18n'

/**
 * O mod da página Horizontes na pasta do jogo: baixado do endereço oficial só para quem liga, e configurado a cada
 * abertura. Quem decide os números é src/shared/horizon.ts, junto com os gráficos (src/main/graphics.ts). Nada disso
 * vem na sincronização do pack, então desligar tira o que ligar pôs.
 */

const RECORD_FILE = '.mirai-horizon.json'
/** Onde o mod guarda o terreno que recebe dos servidores. O dos mundos locais fica dentro de cada mundo. */
const MAP_DIR = 'Distant_Horizons_server_data'

/** instância/.mirai-horizon.json */
interface HorizonRecord {
  /** Jar que o launcher pôs em mods/. */
  file?: string
  /** Formato da configuração gravada e o que o launcher pôs em cada chave: o que diferir foi mudado no jogo. */
  configVersion?: number
  applied?: Record<string, string>
  /** O jogador mexeu na página: a próxima abertura grava tudo, por cima do que ele mudou dentro do jogo. */
  force?: boolean
}

const readRecord = async (dir: string): Promise<HorizonRecord> => (await readJsonFile<HorizonRecord>(join(dir, RECORD_FILE))) ?? {}
const writeRecord = (dir: string, record: HorizonRecord): Promise<void> => writeJsonAtomic(join(dir, RECORD_FILE), record)

const isHorizonJar = (name: string): boolean => /^distant[-_ ]?horizons.*\.jar$/i.test(name)

const sizeOf = async (path: string): Promise<number | null> => (await stat(path).catch(() => null))?.size ?? null

/** O jar certo, inteiro, já está em mods/? */
async function isInPlace(instanceDir: string, mod: PackHorizon): Promise<boolean> {
  const path = join(instanceDir, 'mods', mod.file)
  return (await sizeOf(path)) === mod.size && (await hashFile(path, 'sha1')) === mod.sha1
}

/**
 * Põe o jar na versão que o pack pede. Outra versão do mod em mods/ sairia em conflito com ela: a que o launcher tinha
 * baixado é apagada; a que o jogador pôs à mão só muda de nome, e o jogo deixa de carregá-la.
 */
export async function ensureHorizon(instanceDir: string, mod: PackHorizon): Promise<void> {
  const modsDir = join(instanceDir, 'mods')
  if (!(await isInPlace(instanceDir, mod))) {
    await runTask('horizon', async (progress) => {
      const message = t('progress.horizon', { mod: mod.name })
      progress('download', message, 0, mod.size)
      await mkdir(modsDir, { recursive: true })
      await downloadFile(mod.url, join(modsDir, mod.file), { sha1: mod.sha1, size: mod.size, onProgress: (received) => progress('download', message, received, mod.size) })
    })
  }
  const record = await readRecord(instanceDir)
  for (const name of await readdir(modsDir)) {
    if (!isHorizonJar(name) || name.toLowerCase() === mod.file.toLowerCase()) continue
    const path = join(modsDir, name)
    if (name === record.file) await rm(path, { force: true })
    else await rename(path, `${path}.desativado`)
  }
  if (record.file !== mod.file) await writeRecord(instanceDir, { ...record, file: mod.file })
}

/** Tira o jar que o launcher pôs. O terreno salvo fica: ligar de novo não baixa tudo outra vez. */
export async function removeHorizon(instanceDir: string): Promise<boolean> {
  const { file, ...record } = await readRecord(instanceDir)
  if (!file) return false
  await rm(join(instanceDir, 'mods', file), { force: true })
  await writeRecord(instanceDir, record)
  return true
}

/**
 * Antes de abrir o jogo: devolve o mod pronto para usar, ou null (desligado, ou sem o arquivo). Nada aqui impede o jogo
 * de abrir: sem internet, ele abre sem o horizonte, ou com a versão que já estava lá.
 */
export async function prepareHorizon(instanceDir: string, mod: PackHorizon | undefined, enabled: boolean, log: (line: string) => void): Promise<PackHorizon | null> {
  try {
    if (!mod || !enabled) {
      if (await removeHorizon(instanceDir)) log(t('log.horizonRemoved'))
      return null
    }
    await ensureHorizon(instanceDir, mod)
    return mod
  } catch (err) {
    log(`⚠ ${t('log.horizonFailed', { error: (err as Error).message })}`)
    const { file } = await readRecord(instanceDir)
    return mod && enabled && file && (await sizeOf(join(instanceDir, 'mods', file))) !== null ? mod : null
  }
}

/** Grava na configuração do mod o par escolhido, sem mexer no que o jogador mudou dentro do jogo. */
export async function writeHorizonConfig(args: {
  instanceDir: string
  mod: PackHorizon
  pair: HorizonPair
  /** Id do shader em uso (null = nenhum). */
  shader: string | null
  threads: number
  log: (line: string) => void
}): Promise<void> {
  const { instanceDir, mod, log } = args
  try {
    const path = join(instanceDir, mod.config.file)
    const version = String(mod.config.version)
    const record = await readRecord(instanceDir)
    const saved = await readFile(path, 'utf8').catch(() => '')
    // Arquivo de outra versão do formato: o mod o apagaria. Começa do zero, e o mod completa o que falta.
    const current = readToml(saved, '_version') === version ? saved : setToml('', '_version', version)
    const target = Object.fromEntries(Object.entries(horizonSettings(mod, args.pair, args.shader, args.threads)).map(([k, v]) => [k, tomlValue(v)]))
    const before = record.configVersion === mod.config.version ? (record.applied ?? null) : null
    const plan = planVideo(Object.fromEntries(Object.keys(target).map((k) => [k, readToml(current, k)])), target, before, {}, Boolean(record.force) || before === null)
    let next = current
    for (const [key, value] of Object.entries(plan.set)) next = setToml(next, key, value)
    if (next !== saved) {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, next, 'utf8')
    }
    await writeRecord(instanceDir, { file: record.file, configVersion: mod.config.version, applied: target })
    log(t('log.horizonOn', { km: kmOf(args.pair.distance), quality: t(`horizons.${args.pair.quality}`), rd: args.pair.renderDistance }))
    if (plan.kept.length) log(t('log.horizonKept', { list: plan.kept.map((k) => k.slice(k.lastIndexOf('.') + 1)).join(', ') }))
  } catch (err) {
    log(`⚠ ${t('log.horizonFailed', { error: (err as Error).message })}`)
  }
}

/** O jogador mudou algo na página: vale por cima do que ele tiver mudado dentro do jogo. */
export async function requestHorizonRewrite(instanceDir: string): Promise<void> {
  await writeRecord(instanceDir, { ...(await readRecord(instanceDir)), force: true })
}

async function folderBytes(dir: string): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])
  const sizes = await Promise.all(entries.filter((e) => e.isFile()).map((e) => sizeOf(join(e.parentPath, e.name))))
  return sizes.reduce<number>((sum, n) => sum + (n ?? 0), 0)
}

/** O mod está pronto na pasta do jogo? Quanto o terreno salvo ocupa? */
export async function horizonFiles(instanceDir: string | null, mod: PackHorizon | undefined): Promise<{ installed: boolean; mapBytes: number }> {
  if (!instanceDir || !mod) return { installed: false, mapBytes: 0 }
  const [size, mapBytes] = await Promise.all([sizeOf(join(instanceDir, 'mods', mod.file)), folderBytes(join(instanceDir, MAP_DIR))])
  return { installed: size === mod.size, mapBytes }
}

/** Apaga o terreno recebido dos servidores. Na próxima vez, ele vem de novo. */
export const clearHorizonMap = (instanceDir: string): Promise<void> => rm(join(instanceDir, MAP_DIR), { recursive: true, force: true })
