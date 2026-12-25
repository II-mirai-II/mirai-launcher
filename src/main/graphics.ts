import { copyFile, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  appliedByLauncher,
  applyResourcePacks,
  classifyHardware,
  GRAPHICS_PRESETS,
  isPackCompatible,
  minPreset,
  packBaseName,
  PRESET_KEY,
  PRESET_LEGACY_TIER,
  parseProperties,
  planShaders,
  planVideo,
  playerShaderOptions,
  policyKey,
  readJsonPath,
  readOption,
  reasonText,
  resourcePackFormat,
  setOption,
  setProperties,
  shaderProfileOptions,
  targetVideo,
  videoKey,
  writeJsonPath,
  writeProperties,
  type GraphicsChoice,
  type GraphicsPreset,
  type GraphicsRecord,
  type HardwareInfo,
  type IrisState,
  type PresetPolicy
} from '@shared/graphics'
import { DEFAULT_SHADER, fitShader } from '@shared/shaders'
import type { GraphicsStatus, PackShader, PackState, ShaderInfo } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from './config'
import { detectHardware, preferDedicatedGpu } from './hardware'
import { t } from './i18n'
import { readShaderProperties, shaderCatalog, shaderFile } from './shaders'
import { readZipEntry } from './unzip'
import { readVrr } from './vrr'

/**
 * Padrões do jogador aplicados a cada abertura do jogo, depois da sincronização do pack:
 *  - texture packs do pack ligados (uma vez cada; quem o jogador desligar continua desligado);
 *  - preset de gráficos pelo PC (placa de vídeo, processador, RAM, monitor) ou pela escolha no launcher:
 *    shader e perfil, opções de vídeo do options.txt e do Sodium. O que o jogador mudar no jogo continua dele.
 * Nada aqui pode impedir o jogo de abrir: qualquer falha vira só uma linha no log.
 */

const RECORD_FILE = '.mirai-graphics.json'
const IRIS_FILE = 'config/iris.properties'
const SODIUM_FILE = 'config/sodium-options.json'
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

function irisState(text: string | null): IrisState | null {
  if (text === null) return null
  const p = parseProperties(text)
  return { shaderPack: p.get('shaderPack') ?? '', enabled: (p.get('enableShaders') ?? 'true').trim().toLowerCase() !== 'false' }
}

/** Shader do catálogo escolhido no launcher; null = o recomendado (os níveis do pack já são dele). */
export function chosenShader(state: PackState | null, id: string): PackShader | null {
  return id === DEFAULT_SHADER ? null : (shaderCatalog(state).find((s) => s.id === id) ?? null)
}

/** Nível de outro shader: as opções de vídeo são as do pack; perfil e opções, as do shader. */
export function withShader(base: PresetPolicy, preset: GraphicsPreset, shader: PackShader, file: string): PresetPolicy {
  const level = shader.levels[preset === 'minimo' ? 'muito-baixo' : preset]
  return { ...base, shader: file, profile: level.profile ?? '', shaderOptions: level.shaderOptions ?? {} }
}

/** O que um nível aplica neste pack. Pack sem client.presets (versão antiga): a faixa equivalente, só o shader. */
export function policyFor(state: PackState | null, preset: GraphicsPreset): PresetPolicy | null {
  const client = state?.client
  const p = client?.presets?.[preset]
  if (p) {
    return {
      shader: fileName(p.shader),
      profile: p.profile,
      enabled: p.enabled !== false,
      shaderOptions: p.shaderOptions ?? {},
      options: p.options ?? {},
      sodium: p.sodium ?? {}
    }
  }
  const legacy = client?.graphics?.[PRESET_LEGACY_TIER[preset]]
  if (!legacy) return null
  return { shader: fileName(legacy.shader), profile: legacy.profile, enabled: legacy.enabled !== false, shaderOptions: {}, options: {}, sodium: {} }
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
  /** Última aplicação de gráficos (null = ainda nenhuma). */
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
  /** Shader escolhido no launcher (id do catálogo). */
  shader?: string
  /** Versão do Minecraft da instância (decide quais texture packs são de outra versão). */
  minecraft: string
  /** java.exe que vai abrir o jogo (para mandar o jogo à placa dedicada em notebooks). */
  javaExe?: string
  /** Medição salva de uma placa fora da tabela. */
  benchmark?: HardwareInfo['benchmark']
  log: (line: string) => void
}

/**
 * Nível a usar: o escolhido no launcher ou o da análise (shader) e o de detalhe (distância, entidades). Com outro
 * shader que não o recomendado, o automático é o nível que a análise dá para ele.
 */
export function choosePresets(
  choice: GraphicsChoice,
  hw: HardwareInfo,
  shader: PackShader | null = null
): { preset: GraphicsPreset; detail: GraphicsPreset; verdict: ReturnType<typeof classifyHardware> } {
  const verdict = classifyHardware(hw)
  if (choice !== 'auto') return { preset: choice, detail: choice, verdict }
  if (!shader) return { preset: verdict.preset, detail: verdict.detailPreset, verdict }
  const { level } = fitShader(shader, verdict)
  return { preset: level, detail: minPreset(level, verdict.cpuPreset), verdict }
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

  // ---- gráficos
  if (client.presets || client.graphics) {
    try {
      const hw = await detectHardware(args.benchmark)
      let shader = chosenShader(state, args.shader ?? DEFAULT_SHADER)
      const chosenFile = shader ? await shaderFile(instanceDir, shader) : null
      if (shader && !chosenFile) {
        // Sem o arquivo (o download falhou, ou o jogador ainda não o trouxe): abre com o recomendado.
        log(`⚠ ${t('log.shaderFileMissing', { shader: shader.name })}`)
        shader = null
      }
      const shaderId = shader?.id ?? DEFAULT_SHADER
      const { preset, detail, verdict } = choosePresets(choice, hw, shader)
      const packPolicy = policyFor(state, preset)
      const policy = packPolicy && shader && chosenFile ? withShader(packPolicy, preset, shader, chosenFile) : packPolicy
      const detailPolicy = policyFor(state, detail) ?? policy
      log(
        `${t(choice === 'auto' ? 'log.graphicsDetected' : 'log.graphicsChosen', { preset: t(PRESET_KEY[preset]) })} ` +
          `${verdict.reasons.map((r) => reasonText(r, t)).join(' ')} RAM ${Math.round(hw.ramMb / 1024)} GB, ${hw.threads} threads.`
      )
      if (policy && detailPolicy) {
        const force = Boolean(record?.force) || (record !== null && record.choice !== choice)

        // ---- shader
        const irisPath = join(instanceDir, IRIS_FILE)
        const irisText = await readText(irisPath)
        const iris = irisState(irisText)
        const shaderDir = join(instanceDir, 'shaderpacks')
        const available = await listShaderPacks(shaderDir)
        const txtPack = record && appliedByLauncher(record) ? record.shaderPack : policy.shader
        const txtText = record ? await readText(join(shaderDir, `${txtPack}.txt`)) : null
        const txt = txtText === null ? null : Object.fromEntries(parseProperties(txtText))
        const lastId = record?.shaderId ?? DEFAULT_SHADER
        const shaderChanged = Boolean(record?.reshade) || shaderId !== lastId
        // De volta a um shader já usado: o que o launcher tinha pedido nele separa os ajustes do jogador.
        const asked = !shaderChanged || !record ? undefined : shaderId === lastId ? record.options : record.others?.[shaderId]
        const askedTxt = asked ? await readText(join(shaderDir, `${policy.shader}.txt`)) : null
        const returning = asked && askedTxt !== null ? playerShaderOptions(asked, Object.fromEntries(parseProperties(askedTxt))) : {}
        const plan = planShaders({ choice, preset, policy, record, iris, txt, available, shaderChanged, returning })

        if (plan.action === 'apply') {
          const props = available.includes(policy.shader) ? await readShaderProperties(join(shaderDir, policy.shader)) : null
          const profile = props === null ? null : policy.profile ? shaderProfileOptions(props, policy.profile) : {}
          if (!profile) {
            log(`⚠ ${t('log.profileMissing', { shader: policy.shader, profile: policy.profile })}`)
          } else {
            const wanted = { ...profile, ...policy.shaderOptions }
            const enabled = plan.keepEnabled ?? policy.enabled
            await writeFile(
              join(shaderDir, `${policy.shader}.txt`),
              writeProperties({ ...wanted, ...plan.keep }, `Nivel ${preset} escolhido pelo Mirai Launcher${policy.profile ? ` (perfil ${policy.profile})` : ''}`),
              'utf8'
            )
            await writeFile(irisPath, setProperties(irisText ?? '', { shaderPack: policy.shader, enableShaders: String(enabled) }), 'utf8')
            const kept = Object.keys(plan.keep)
            const before = record && appliedByLauncher(record) ? { [lastId]: record.options } : {}
            const { [shaderId]: _now, ...others } = { ...record?.others, ...before }
            record = {
              ...(record ?? baseRecord(choice, preset, iris)),
              choice,
              tier: preset,
              shaderId,
              shaderPack: policy.shader,
              enabled: policy.enabled,
              profile: policy.profile,
              options: wanted,
              others,
              policyKey: policyKey(policy),
              customized: kept.length > 0 || plan.keepEnabled !== null,
              force: undefined,
              reshade: undefined,
              appliedAt: Date.now()
            }
            recordChanged = true
            log(
              t(enabled ? 'log.shaderApplied' : 'log.shaderAppliedOff', {
                shader: shader?.name ?? shaderDisplayName(policy.shader),
                profile: policy.profile || t(PRESET_KEY[preset]),
                why: reasonText(plan.reason, t)
              })
            )
            if (kept.length) log(t('log.shaderKeptOptions', { keys: kept.join(', ') }))
          }
        } else if (plan.action === 'migrate') {
          const fromTxt = join(shaderDir, `${plan.from}.txt`)
          const toTxt = join(shaderDir, `${plan.to}.txt`)
          if ((await readText(toTxt)) === null && (await readText(fromTxt)) !== null) await copyFile(fromTxt, toTxt)
          await writeFile(irisPath, setProperties(irisText ?? '', { shaderPack: plan.to }), 'utf8')
          // record.shaderPack continua sendo o que o launcher aplicou: o shader do jogador não pode entrar ali.
          record = { ...(record ?? baseRecord(choice, preset, iris)), choice, tier: preset, customized: true }
          recordChanged = true
          log(t('log.shaderMigrated', { shader: plan.to }))
        } else {
          if (record && (record.customized !== plan.customized || record.choice !== choice)) {
            record = { ...record, choice, tier: record.choice === choice ? record.tier : preset, customized: plan.customized }
            recordChanged = true
          } else if (!record && plan.customized) {
            record = { ...baseRecord(choice, preset, iris), customized: true }
            recordChanged = true
          }
          log(t(plan.customized ? 'log.shaderKept' : 'log.shaderUnchanged', { why: reasonText(plan.reason, t) }))
        }

        // ---- opções de vídeo (options.txt e Sodium)
        const target = targetVideo(policy, detailPolicy)
        const key = videoKey(preset, detail, policy, target)
        if (Object.keys(target).length && (force || !record?.videoKey || record.videoKey !== key)) {
          const sodiumPath = join(instanceDir, SODIUM_FILE)
          const sodiumText = await readText(sodiumPath)
          let sodium: Record<string, unknown> | null = null
          try {
            sodium = sodiumText === null ? null : (JSON.parse(sodiumText) as Record<string, unknown>)
          } catch {
            sodium = null
          }
          const current: Record<string, string | null> = {}
          for (const k of Object.keys(target)) {
            if (k.startsWith('options:')) current[k] = readOption(options, k.slice(8))
            else current[k] = sodium ? readJsonPath(sodium, k.slice(7)) : null
          }
          const vplan = planVideo(current, target, record?.video ?? null, client.videoBaseline ?? {}, force)
          const applied: Record<string, string> = { ...target }
          const changed: string[] = []
          for (const [k, v] of Object.entries(vplan.set)) {
            if (k.startsWith('options:')) {
              options = setOption(options, k.slice(8), v)
              optionsChanged = true
              changed.push(`${k.slice(8)}=${v}`)
            } else if (sodium) {
              writeJsonPath(sodium, k.slice(7), v)
              changed.push(`${k.slice(7)}=${v}`)
            } else {
              // O Sodium ainda não criou o arquivo (primeira abertura): fica para a próxima vez.
              delete applied[k]
            }
          }
          if (sodium && Object.keys(vplan.set).some((k) => k.startsWith('sodium:'))) await writeFile(sodiumPath, JSON.stringify(sodium, null, 2), 'utf8')
          const sodiumPending = Object.keys(target).some((k) => !(k in applied))
          record = {
            ...(record ?? baseRecord(choice, preset, iris)),
            video: applied,
            videoKey: sodiumPending ? undefined : key,
            force: undefined
          }
          recordChanged = true
          if (changed.length) log(t('log.videoApplied', { list: changed.join(', ') }))
          if (vplan.kept.length) log(t('log.videoKept', { list: vplan.kept.map((k) => k.replace(/^\w+:/, '')).join(', ') }))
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

/** Shaders que o Iris lista: zips e pastas com "shaders/" dentro. */
export async function listShaderPacks(shaderDir: string): Promise<string[]> {
  const entries = await readdir(shaderDir, { withFileTypes: true }).catch(() => [])
  const found = await Promise.all(
    entries.map(async (e) => {
      if (e.name.toLowerCase().endsWith('.zip') && !e.isDirectory()) return true
      // stat segue links: pasta ligada por atalho de sistema (junction) também vale.
      const inner = await stat(join(shaderDir, e.name, 'shaders')).catch(() => null)
      return inner?.isDirectory() ?? false
    })
  )
  return entries.filter((_, i) => found[i]).map((e) => e.name)
}

/** Registro de quem ainda não recebeu shader do launcher: sem shaderPack nem policyKey (veja appliedByLauncher). */
function baseRecord(choice: GraphicsChoice, preset: GraphicsPreset, iris: IrisState | null): GraphicsRecord {
  return {
    choice,
    tier: preset,
    shaderPack: '',
    enabled: iris?.enabled ?? false,
    profile: '',
    options: {},
    policyKey: '',
    customized: false,
    renderDistanceDone: true,
    appliedAt: Date.now()
  }
}

/** O shader em uso foi escolhido dentro do jogo e o jogador pediu o do launcher de volta: só o shader troca. */
export async function requestShaderChange(instanceDir: string): Promise<void> {
  const file = await readRecordFile(instanceDir)
  if (file.shaders) await writeJsonAtomic(join(instanceDir, RECORD_FILE), { ...file, shaders: { ...file.shaders, reshade: true } } satisfies RecordFile)
}

/** Botão "Restaurar recomendado": a próxima abertura aplica o preset de novo, mesmo com ajustes do jogador. */
export async function requestGraphicsRestore(instanceDir: string): Promise<void> {
  const file = await readRecordFile(instanceDir)
  if (file.shaders) await writeJsonAtomic(join(instanceDir, RECORD_FILE), { ...file, shaders: { ...file.shaders, force: true } } satisfies RecordFile)
}

/** Shader do catálogo a que pertence um arquivo de shaderpacks/ (a versão não importa). */
async function catalogIdOf(file: string, instanceDir: string, catalog: PackShader[]): Promise<string | null> {
  for (const s of catalog) {
    const known = s.file ?? (await shaderFile(instanceDir, s))
    if (known && packBaseName(known) === packBaseName(file)) return s.id
  }
  return null
}

export async function graphicsStatus(
  choice: GraphicsChoice,
  instanceDir: string | null,
  state: PackState | null,
  benchmark?: HardwareInfo['benchmark'],
  shader: string = DEFAULT_SHADER
): Promise<GraphicsStatus> {
  const hw = await detectHardware(benchmark)
  const vrr = await readVrr(hw.display ?? null, 10 * 60 * 1000)
  const { verdict } = choosePresets('auto', hw)
  const hasGraphics = Boolean(state?.client?.presets || state?.client?.graphics)
  const record = instanceDir && hasGraphics ? await readGraphicsRecord(instanceDir) : null
  // O shader em uso é o do iris.properties: o jogador pode ter escolhido outro no jogo.
  const iris = record && instanceDir ? irisState(await readText(join(instanceDir, IRIS_FILE))) : null
  const presets: GraphicsStatus['presets'] = {}
  if (hasGraphics) {
    for (const p of GRAPHICS_PRESETS) {
      const pol = policyFor(state, p)
      if (pol) presets[p] = { shader: shaderDisplayName(pol.shader), profile: pol.profile, enabled: pol.enabled, renderDistance: pol.options.renderDistance ?? null }
    }
  }
  const catalog = shaderCatalog(state)
  const shaders: ShaderInfo[] = await Promise.all(
    catalog.map(async (s) => ({
      id: s.id,
      name: s.name,
      author: s.author,
      page: s.page,
      about: s.about ?? {},
      source: s.source.type,
      size: s.source.type === 'download' ? s.source.size : 0,
      installed: instanceDir !== null && (await shaderFile(instanceDir, s)) !== null,
      fit: fitShader(s, verdict)
    }))
  )
  const selected = chosenShader(state, shader)?.id ?? DEFAULT_SHADER
  const inUse = iris?.shaderPack || record?.shaderPack || ''
  return {
    hardware: {
      gpus: hw.gpus.map((g) => g.name),
      ramMb: hw.ramMb,
      threads: hw.threads,
      cpu: hw.cpu,
      display: hw.display ?? null,
      vrr: vrr.tech ? { on: vrr.state === 'on', tech: vrr.tech } : null,
      laptop: verdict.laptop
    },
    detected: {
      preset: verdict.preset,
      detailPreset: verdict.detailPreset,
      reasons: verdict.reasons,
      hybrid: verdict.hybrid,
      scores: verdict.scores,
      needsBenchmark: verdict.needsBenchmark,
      gpu: verdict.gpu?.gpu.name ?? null
    },
    choice,
    packHasGraphics: hasGraphics,
    presets,
    shaders,
    shader: selected,
    applied:
      record && (record.policyKey || record.customized)
        ? {
            preset: record.tier,
            shader: shaderDisplayName(inUse),
            shaderId: instanceDir && inUse ? await catalogIdOf(inUse, instanceDir, catalog) : null,
            profile: record.profile,
            enabled: iris?.enabled ?? record.enabled,
            customized: record.customized,
            pendingRestore: Boolean(record.force),
            pendingShader: Boolean(record.reshade) || (record.shaderId ?? DEFAULT_SHADER) !== selected,
            at: record.appliedAt
          }
        : null
  }
}
