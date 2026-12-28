import type { AppConfig } from './types'

/**
 * Infraestrutura de um grupo embutida no instalador: quem instala já recebe a sessão de skins e,
 * se houver, o modpack configurados. A identidade é sempre a do Mirai Launcher: nada aqui é nome ou
 * marca. O nome exibido de um modpack vem do próprio manifesto (mirai-pack.json).
 * Senhas nunca ficam aqui. Para um launcher sem nada pré-configurado: `PRESET = null`.
 */
export interface Preset {
  /** host:porta do servidor de sessão (skins) do grupo; null = cada um escolhe na aba Sessão. */
  sessionAddress: string | null
  /** Servidor Minecraft do grupo: o botão Jogar entra nele ao abrir a instância do modpack abaixo. */
  serverAddress: string | null
  /** Modpack do grupo no GitHub; null = nenhum. */
  modpack: { repo: string; ref: string } | null
  /**
   * Modpacks que o grupo já usou (dono/repositorio). Uma instalação que ainda aponta para um deles passa para o
   * `modpack` atual; o repositório que o usuário escolheu por conta própria nunca é trocado.
   */
  retiredModpacks?: string[]
  /** Conta do Discord de quem recebe os relatos de erro do jogo. Só é usada quando o servidor de sessão não responde. */
  reportsTo?: string
}

export const PRESET: Preset | null = {
  // Máquina Linux do grupo, alcançada pelo Tailscale.
  sessionAddress: '100.96.77.4:25585',
  serverAddress: '100.96.77.4',
  // Survival Plus: Minecraft 1.21.1 + NeoForge. O servidor do grupo se atualiza sozinho a partir deste repositório.
  modpack: { repo: 'II-mirai-II/survival-plus', ref: 'main' },
  // The Mine Odyssey (descontinuado): quem ainda está nele passa para o Survival Plus.
  retiredModpacks: ['II-mirai-II/Mirai-Client-Server-Modpack'],
  reportsTo: '293809450790420480'
}

/** O preset tem um modpack e é este repositório? */
export function isPresetModpack(preset: Preset | null, repo: string): boolean {
  return Boolean(preset?.modpack && repo && preset.modpack.repo.toLowerCase() === repo.toLowerCase())
}

/**
 * Aplica o preset à configuração carregada. Uma instalação nova recebe tudo; uma já existente só tem
 * os campos vazios preenchidos, para não desfazer o que o usuário escolheu. A exceção é o modpack de um
 * grupo que foi aposentado (`retiredModpacks`): esse é trocado pelo atual.
 */
export function applyPreset(config: AppConfig, preset: Preset | null, isNew: boolean): AppConfig {
  if (!preset) return config
  const next: AppConfig = { ...config, modpack: { ...config.modpack }, session: { ...config.session } }
  const current = next.modpack.repo.toLowerCase()
  const retired = Boolean(current) && (preset.retiredModpacks ?? []).some((r) => r.toLowerCase() === current)
  if (preset.modpack && (isNew || !next.modpack.repo || retired)) next.modpack = { ...preset.modpack }
  if (preset.sessionAddress) {
    if (isNew || !next.session.joinAddress) next.session.joinAddress = preset.sessionAddress
    if (isNew) next.session.mode = 'join'
  }
  return next
}
