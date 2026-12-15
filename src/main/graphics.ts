import { createHash } from 'node:crypto'
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  applyResourcePacks,
  classifyHardware,
  isPackCompatible,
  resourcePackFormat,
  parseProperties,
  planShaders,
  policyKey,
  readOption,
  setOption,
  setProperties,
  shaderProfileOptions,
  reasonText,
  TIER_KEY,
  writeProperties,
  type GraphicsChoice,
  type GraphicsRecord,
  type GraphicsTier,
  type IrisState,
  type TierPolicy
} from '@shared/graphics'
import type { GraphicsStatus, PackState } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from './config'
import { detectHardware, preferDedicatedGpu } from './hardware'
import { t } from './i18n'
import { readZipEntry } from './unzip'

/**
 * Padrões do jogador aplicados a cada abertura do jogo, depois da sincronização do pack:
 *  - texture packs do pack ligados (uma vez cada; quem o jogador desligar continua desligado);
 *  - shader e perfil pela faixa do PC (placa de vídeo, RAM, processador) ou pela escolha no launcher.
 * Nada aqui pode impedir o jogo de abrir: qualquer falha vira só uma linha no log.
 */

const RECORD_FILE = '.mirai-graphics.json'
const IRIS_FILE = 'config/iris.properties'
/** Lista inicial do options.txt quando o jogo ainda não gravou a dele (os packs obrigatórios o jogo põe sozinho). */
const BASE_RESOURCE_PACKS = ['vanilla', 'mod_resources']

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

function irisState(text: string | null): IrisState | null {
  if (text === null) return null
  const p = parseProperties(text)
  return { shaderPack: p.get('shaderPack') ?? '', enabled: (p.get('enableShaders') ?? 'true').trim().toLowerCase() !== 'false' }
}

function policyFor(state: PackState, tier: GraphicsTier): TierPolicy | null {
  const t = state.client?.graphics?.[tier]
  if (!t) return null
  return { shader: fileName(t.shader), profile: t.profile, enabled: t.enabled !== false, renderDistance: t.renderDistance }
}

/** "ComplementaryReimagined_r5.10.1.zip" -> "Complementary Reimagined". */
export function shaderDisplayName(file: string): string {
  return fileName(file)
    .replace(/\.zip$/i, '')
    .replace(/[\s_-]*[vr]?\d[\w.+-]*$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
}

/** instância/.mirai-graphics.json */
interface RecordFile {
  /** Texture packs já ligados uma vez (nome sem versão): não são religados se o jogador desligar. */
  offeredPacks: string[]
  /** Última aplicação de shader (null = ainda nenhuma). */
  shaders: GraphicsRecord | null
}

async function readRecordFile(instanceDir: string): Promise<RecordFile> {
  const f = await readJsonFile<Partial<RecordFile>>(join(instanceDir, RECORD_FILE))
  return { offeredPacks: Array.isArray(f?.offeredPacks) ? f.offeredPacks : [], shaders: f?.shaders ?? null }
}

export async function readGraphicsRecord(instanceDir: string): Promise<GraphicsRecord | null> {
  return (await readRecordFile(instanceDir)).shaders
}

export interface ApplyArgs {
  instanceDir: string
  state: PackState
  choice: GraphicsChoice
  /** Versão do Minecraft da instância (decide quais texture packs são de outra versão). */
  minecraft: string
  /** java.exe que vai abrir o jogo (para mandar o jogo à placa dedicada em notebooks). */
  javaExe?: string
  log: (line: string) => void
}

export async function applyClientDefaults(args: ApplyArgs): Promise<void> {
  const { instanceDir, state, choice, log } = args
  const client = state.client
  if (!client) return
  const file = await readRecordFile(instanceDir)
  let record = file.shaders
  let offered = file.offeredPacks
  let recordChanged = false

  const optionsPath = join(instanceDir, 'options.txt')
  let options = (await readText(optionsPath)) ?? ''
  // options.txt ainda igual ao do pack = primeira abertura (o jogo só regrava quando algo muda).
  const optionsPristine = options !== '' && state.files['options.txt'] === sha1(options)
  let optionsChanged = false

  // ---- texture packs
  try {
    const present = new Set(await readdir(join(instanceDir, 'resourcepacks')).catch(() => [] as string[]))
    const packs = client.resourcePacks.map(fileName).filter((f) => present.has(f))
    if (packs.length) {
      const format = resourcePackFormat(args.minecraft)
      const incompatible = new Set<string>()
      if (format !== null) {
        for (const f of packs) {
          const meta = await readZipEntry(join(instanceDir, 'resourcepacks', f), 'pack.mcmeta').catch(() => null)
          if (meta && !isPackCompatible(meta.toString('utf8'), format)) incompatible.add(f)
        }
      }
      const r = applyResourcePacks(options, packs, offered, BASE_RESOURCE_PACKS, incompatible)
      if (r.text !== options) {
        options = r.text
        optionsChanged = true
      }
      for (const id of r.added) log(t('log.packOn', { pack: id.slice(5) }))
      for (const [from, to] of r.renamed) log(t('log.packUpdated', { from: from.slice(5), to: to.slice(5) }))
      if (r.offered.join('\n') !== offered.join('\n')) {
        offered = r.offered
        recordChanged = true
      }
    }
  } catch (err) {
    log(`⚠ ${t('log.packFailed', { error: (err as Error).message })}`)
  }

  // ---- shaders
  if (client.graphics) {
    try {
      const hw = await detectHardware()
      const verdict = classifyHardware(hw)
      const tier = choice === 'auto' ? verdict.tier : choice
      const policy = policyFor(state, tier)
      log(
        `${t(choice === 'auto' ? 'log.graphicsDetected' : 'log.graphicsChosen', { tier: t(TIER_KEY[tier]) })} ` +
          `${verdict.reasons.map((r) => reasonText(r, t)).join(' ')} RAM ${Math.round(hw.ramMb / 1024)} GB, ${hw.threads} threads.`
      )
      if (policy) {
        const irisPath = join(instanceDir, IRIS_FILE)
        const irisText = await readText(irisPath)
        const iris = irisState(irisText)
        const shaderDir = join(instanceDir, 'shaderpacks')
        const available = (await readdir(shaderDir).catch(() => [] as string[])).filter((f) => f.toLowerCase().endsWith('.zip'))
        const txtText = record?.shaderPack ? await readText(join(shaderDir, `${record.shaderPack}.txt`)) : null
        const txt = txtText === null ? null : Object.fromEntries(parseProperties(txtText))
        const plan = planShaders({ choice, tier, policy, record, iris, txt, available })

        if (plan.action === 'apply') {
          const props = available.includes(policy.shader) ? await readZipEntry(join(shaderDir, policy.shader), 'shaders/shaders.properties') : null
          const values = props ? shaderProfileOptions(props.toString('utf8'), policy.profile) : null
          if (!values) {
            log(`⚠ ${t('log.profileMissing', { shader: policy.shader, profile: policy.profile })}`)
          } else {
            await writeFile(
              join(shaderDir, `${policy.shader}.txt`),
              writeProperties(values, `Perfil ${policy.profile} escolhido pelo Mirai Launcher (${tier})`),
              'utf8'
            )
            await writeFile(irisPath, setProperties(irisText ?? '', { shaderPack: policy.shader, enableShaders: String(policy.enabled) }), 'utf8')
            let renderDistanceDone = record?.renderDistanceDone ?? false
            if (!renderDistanceDone) {
              const rd = policy.renderDistance
              const current = Number(readOption(options, 'renderDistance') ?? NaN)
              if (rd && optionsPristine && !(current <= rd)) {
                options = setOption(options, 'renderDistance', String(rd))
                optionsChanged = true
                log(t('log.renderDistance', { chunks: rd }))
              }
              renderDistanceDone = true
            }
            record = {
              choice,
              tier,
              shaderPack: policy.shader,
              enabled: policy.enabled,
              profile: policy.profile,
              options: values,
              policyKey: policyKey(policy),
              customized: false,
              renderDistanceDone,
              appliedAt: Date.now()
            }
            recordChanged = true
            log(
              t(policy.enabled ? 'log.shaderApplied' : 'log.shaderAppliedOff', {
                shader: shaderDisplayName(policy.shader),
                profile: policy.profile,
                why: reasonText(plan.reason, t)
              })
            )
          }
        } else if (plan.action === 'migrate') {
          const fromTxt = join(shaderDir, `${plan.from}.txt`)
          const toTxt = join(shaderDir, `${plan.to}.txt`)
          if ((await readText(toTxt)) === null && (await readText(fromTxt)) !== null) await copyFile(fromTxt, toTxt)
          await writeFile(irisPath, setProperties(irisText ?? '', { shaderPack: plan.to }), 'utf8')
          record = {
            ...(record ?? baseRecord(choice, tier, iris)),
            shaderPack: plan.to,
            customized: true
          }
          recordChanged = true
          log(t('log.shaderMigrated', { shader: plan.to }))
        } else {
          if (plan.customized && (!record || !record.customized)) {
            record = { ...(record ?? baseRecord(choice, tier, iris)), customized: true }
            recordChanged = true
          }
          log(t(plan.customized ? 'log.shaderKept' : 'log.shaderUnchanged', { why: reasonText(plan.reason, t) }))
        }
      }
      if (args.javaExe && (await preferDedicatedGpu(args.javaExe, verdict)) === 'set') {
        log(t('log.hybridGpu'))
      }
    } catch (err) {
      log(`⚠ ${t('log.graphicsFailed', { error: (err as Error).message })}`)
    }
  }

  if (optionsChanged) await writeFile(optionsPath, options, 'utf8')
  if (recordChanged) await writeJsonAtomic(join(instanceDir, RECORD_FILE), { offeredPacks: offered, shaders: record } satisfies RecordFile)
}

function baseRecord(choice: GraphicsChoice, tier: GraphicsTier, iris: IrisState | null): GraphicsRecord {
  return {
    choice,
    tier,
    shaderPack: iris?.shaderPack ?? '',
    enabled: iris?.enabled ?? false,
    profile: '',
    options: {},
    policyKey: '',
    customized: false,
    renderDistanceDone: true,
    appliedAt: Date.now()
  }
}

/** Botão "Restaurar recomendado": a próxima abertura aplica o perfil de novo, mesmo com ajustes do jogador. */
export async function requestGraphicsRestore(instanceDir: string): Promise<void> {
  const file = await readRecordFile(instanceDir)
  if (file.shaders) await writeJsonAtomic(join(instanceDir, RECORD_FILE), { ...file, shaders: { ...file.shaders, force: true } } satisfies RecordFile)
}

export async function graphicsStatus(choice: GraphicsChoice, instanceDir: string | null, state: PackState | null): Promise<GraphicsStatus> {
  const hw = await detectHardware()
  const verdict = classifyHardware(hw)
  const graphics = state?.client?.graphics
  const record = instanceDir && graphics ? await readGraphicsRecord(instanceDir) : null
  const tiers: GraphicsStatus['tiers'] = {}
  if (graphics) {
    for (const [tier, t] of Object.entries(graphics) as Array<[GraphicsTier, NonNullable<typeof graphics>[GraphicsTier]]>) {
      tiers[tier] = { shader: shaderDisplayName(t.shader), profile: t.profile, enabled: t.enabled !== false }
    }
  }
  return {
    hardware: { gpus: hw.gpus.map((g) => g.name), ramMb: hw.ramMb, threads: hw.threads, cpu: hw.cpu },
    detected: { tier: verdict.tier, reasons: verdict.reasons, hybrid: verdict.hybrid },
    choice,
    packHasGraphics: Boolean(graphics),
    tiers,
    applied:
      record && record.profile
        ? {
            tier: record.tier,
            shader: shaderDisplayName(record.shaderPack),
            profile: record.profile,
            enabled: record.enabled,
            customized: record.customized,
            pendingRestore: Boolean(record.force),
            at: record.appliedAt
          }
        : record?.customized
          ? { tier: record.tier, shader: shaderDisplayName(record.shaderPack), profile: '', enabled: record.enabled, customized: true, pendingRestore: Boolean(record.force), at: record.appliedAt }
          : null
  }
}
