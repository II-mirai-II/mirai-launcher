import type { AppConfig } from './types'

/**
 * O que vem embutido no instalador para um grupo: quem instala já recebe o modpack, a sessão e o
 * servidor configurados, e só escolhe o nick (e digita a senha da sessão, que nunca fica aqui).
 * Para um launcher genérico, sem nada pré-configurado: `export const PRESET: Preset | null = null`.
 */
export interface Preset {
  /** Nome mostrado nas boas-vindas e no botão de instalar. */
  name: string
  /** Repositório do modpack no GitHub. */
  modpack: { repo: string; ref: string }
  /** host:porta do servidor de sessão (modo "Entrar numa sessão"). */
  sessionAddress: string
  /** Servidor Minecraft em que o botão Jogar já entra. */
  serverAddress: string
}

export const PRESET: Preset | null = {
  name: 'The Mine Odyssey',
  modpack: { repo: 'II-mirai-II/Mirai-Client-Server-Modpack', ref: 'main' },
  sessionAddress: '100.96.77.4:25585',
  serverAddress: '100.96.77.4'
}

/**
 * Aplica o preset à configuração carregada. Uma instalação nova recebe tudo; uma já existente só tem
 * os campos vazios preenchidos, para não desfazer o que o usuário escolheu.
 */
export function applyPreset(config: AppConfig, preset: Preset | null, isNew: boolean): AppConfig {
  if (!preset) return config
  const next: AppConfig = { ...config, modpack: { ...config.modpack }, session: { ...config.session } }
  if (isNew || !next.modpack.repo) next.modpack = { ...preset.modpack }
  if (isNew || !next.session.joinAddress) next.session.joinAddress = preset.sessionAddress
  if (isNew) next.session.mode = 'join'
  return next
}
