import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setOption } from '@shared/graphics'
import { planKeybinds, readKeybinds } from '@shared/keybinds'
import type { PackState } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from './config'
import { t } from './i18n'

/**
 * Teclas do pack (client.keybinds) a cada abertura do jogo: só age quando a revisão do mapa muda. Preserva o que
 * o jogador mudou, com prioridade para o mapa novo (regra em src/shared/keybinds.ts). Nada aqui impede o jogo de
 * abrir: uma falha vira só uma linha no log.
 */

const RECORD_FILE = '.mirai-keys.json'

/** instância/.mirai-keys.json */
interface KeysRecord {
  revision: number
  /** Mapa que o launcher aplicou (o do pack, sem as teclas do jogador). */
  applied: Record<string, string>
}

export async function applyKeybinds(instanceDir: string, state: PackState, log: (line: string) => void): Promise<void> {
  const map = state.client?.keybinds
  if (!map) return
  try {
    const recordPath = join(instanceDir, RECORD_FILE)
    const record = await readJsonFile<KeysRecord>(recordPath)
    if (record && record.revision === map.revision) return

    const optionsPath = join(instanceDir, 'options.txt')
    let options: string
    try {
      options = await readFile(optionsPath, 'utf8')
    } catch {
      return // primeira abertura sem options.txt: o pack ainda não instalou o dele; fica para a próxima vez
    }
    const previous = record?.applied ?? map.baseline ?? {}
    const plan = planKeybinds(readKeybinds(options), map.keys, previous, { guiOnly: map.guiOnly, vehicleOnly: map.vehicleOnly, shared: map.shared })
    for (const [action, key] of Object.entries(plan.set)) options = setOption(options, `key_${action}`, key)
    if (Object.keys(plan.set).length) await writeFile(optionsPath, options, 'utf8')
    await writeJsonAtomic(recordPath, { revision: map.revision, applied: map.keys } satisfies KeysRecord)

    const changed = Object.keys(plan.set).length
    if (changed) log(t('log.keysApplied', { count: changed }))
    if (plan.kept.length) log(t('log.keysKept', { count: plan.kept.length }))
    if (plan.conflicts.length) log(t('log.keysConflict', { list: plan.conflicts.join(', ') }))
    if (plan.unbound.length) log(`⚠ ${t('log.keysUnbound', { list: plan.unbound.join(', ') })}`)
  } catch (err) {
    log(`⚠ ${t('log.keysFailed', { error: (err as Error).message })}`)
  }
}
