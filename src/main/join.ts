import type { LaunchOption } from '@xmcl/core'
import { t } from './i18n'

/** Opções de "entrar direto num servidor" para o LaunchOption, conforme a versão do Minecraft. */
export function joinServerOptions(minecraft: string, address: string): Pick<LaunchOption, 'server' | 'quickPlayMultiplayer'> {
  const [ip, rawPort] = address.trim().split(':')
  if (!ip || !/^[A-Za-z0-9.-]+$/.test(ip)) throw new Error(t('err.serverAddress'))
  const port = rawPort ? Number(rawPort) : undefined
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error(t('err.serverPort'))

  // O 1.20 trocou --server/--port (ignorados a partir dele) por --quickPlayMultiplayer host:porta.
  const [major, minor] = minecraft.split('.').map(Number)
  const quickPlay = major > 1 || (major === 1 && minor >= 20)
  return quickPlay ? { quickPlayMultiplayer: `${ip}:${port ?? 25565}` } : { server: { ip, port } }
}
