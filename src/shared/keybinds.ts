/**
 * Mapa de teclas do pack (client.keybinds) aplicado sobre o options.txt do jogador. Puro, para testar; quem lê e
 * grava os arquivos é src/main/keybinds.ts.
 *
 * Regra (P = tecla atual do jogador, B = o que o pack aplicou da última vez ou, na primeira vez, o padrão antigo
 * do pack, N = mapa novo):
 *  - P igual a B: o jogador não mexeu, recebe N;
 *  - P diferente de B e o pack mudou a ação (N diferente de B): o mapa novo tem prioridade, recebe N;
 *  - P diferente de B e o pack não mudou a ação: fica P, a menos que P bata com a tecla de outra ação no mesmo
 *    contexto (no mundo, com uma tela aberta, num veículo). Aí recebe N; se N já for outra tecla do jogador,
 *    fica sem tecla (não tira do lugar o que o jogador arrumou).
 */

export type KeyContext = 'world' | 'gui' | 'vehicle' | 'shared'

export interface KeyContextRules {
  /** Prefixos de ações que só valem com uma tela aberta. */
  guiOnly?: string[]
  /** Prefixos de ações que só valem dentro de um veículo. */
  vehicleOnly?: string[]
  /** Prefixos de ações que dividem a tecla com outras de propósito (segurar Shift para ver detalhes, wall jump). */
  shared?: string[]
}

export const UNBOUND = 'key.keyboard.unknown'

export function keyContext(action: string, rules: KeyContextRules): KeyContext {
  if (rules.shared?.some((p) => action.startsWith(p))) return 'shared'
  if (rules.guiOnly?.some((p) => action.startsWith(p))) return 'gui'
  if (rules.vehicleOnly?.some((p) => action.startsWith(p))) return 'vehicle'
  return 'world'
}

/** "key.keyboard.b:NONE" e "key.keyboard.b" são a mesma tecla. */
export function normalizeKey(value: string): string {
  return value.trim().replace(/:NONE$/, '')
}

/** Linhas key_* do options.txt: ação -> tecla. */
export function readKeybinds(options: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of options.split(/\r?\n/)) {
    if (!line.startsWith('key_')) continue
    const i = line.indexOf(':')
    if (i <= 4) continue
    out[line.slice(4, i)] = normalizeKey(line.slice(i + 1))
  }
  return out
}

export interface KeyPlan {
  /** Ação -> tecla a gravar (só o que muda). */
  set: Record<string, string>
  /** Ações do jogador que continuam como ele deixou. */
  kept: string[]
  /** Ações do jogador que o pack mudou de propósito (o mapa novo venceu). */
  overridden: string[]
  /** Ações do jogador que batiam com o mapa novo e voltaram à tecla do pack. */
  conflicts: string[]
  /** Ações do jogador que batiam com o mapa novo e ficaram sem tecla (a do pack já era outra tecla do jogador). */
  unbound: string[]
}

export function planKeybinds(
  current: Record<string, string>,
  target: Record<string, string>,
  previous: Record<string, string>,
  rules: KeyContextRules
): KeyPlan {
  const final: Record<string, string> = {}
  const custom = new Set<string>()
  const overridden: string[] = []
  for (const [action, rawN] of Object.entries(target)) {
    const N = normalizeKey(rawN)
    const P = current[action] === undefined ? undefined : normalizeKey(current[action])
    const B = previous[action] === undefined ? undefined : normalizeKey(previous[action])
    if (P === undefined || B === undefined || P === B || P === N) {
      final[action] = N
    } else if (N !== B) {
      final[action] = N
      overridden.push(action)
    } else {
      final[action] = P
      custom.add(action)
    }
  }

  // Tecla do jogador que bate com outra ação no mesmo contexto volta para a do pack. Se a do pack já for outra
  // tecla do jogador, a ação fica sem tecla em vez de tirar aquela do lugar (sem efeito cascata). Repete até
  // estabilizar; cada ação do jogador volta no máximo uma vez.
  const conflicts: string[] = []
  const unbound: string[] = []
  const slotOf = (action: string, key: string): string | null => {
    const ctx = keyContext(action, rules)
    return key === UNBOUND || ctx === 'shared' ? null : `${ctx}|${key}`
  }
  for (let changed = true; changed; ) {
    changed = false
    const owners = new Map<string, string[]>()
    for (const [action, key] of Object.entries(final)) {
      const slot = slotOf(action, key)
      if (slot) (owners.get(slot) ?? owners.set(slot, []).get(slot)!).push(action)
    }
    for (const actions of owners.values()) {
      if (actions.length < 2) continue
      for (const action of actions) {
        if (!custom.has(action)) continue
        custom.delete(action)
        const N = normalizeKey(target[action])
        const slot = slotOf(action, N)
        const taken = slot !== null && (owners.get(slot) ?? []).some((other) => other !== action && custom.has(other))
        final[action] = taken ? UNBOUND : N
        ;(taken ? unbound : conflicts).push(action)
        changed = true
      }
    }
  }

  const set: Record<string, string> = {}
  for (const [action, key] of Object.entries(final)) {
    if (current[action] === undefined || normalizeKey(current[action]) !== key) set[action] = key
  }
  return { set, kept: [...custom].sort(), overridden: overridden.sort(), conflicts: conflicts.sort(), unbound: unbound.sort() }
}
