/* Entrada standalone do servidor de sessão (servidor dedicado). Uso:
 *   node mirai-session-server.cjs --public-host meu.dominio [--port 25585] [--password xyz] [--data ./dados]
 */
import { resolve } from 'node:path'
import { DEFAULT_SESSION_PORT } from '../shared/types'
import { publicKeyFingerprint } from './keys'
import { createSessionServer } from './server'

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) {
      out[key] = 'true'
    } else {
      out[key] = next
      i++
    }
  }
  return out
}

function printUsage(): void {
  console.log(`Mirai Session Server (servidor de skins compatível com authlib-injector)

Uso: node mirai-session-server.cjs --public-host <host-ou-ip> [opções]

  --public-host <h>   OBRIGATÓRIO. Endereço pelo qual os jogadores alcançam este servidor.
                      Vai dentro das URLs de skin que os outros clientes baixam.
  --port <n>          Porta (padrão ${DEFAULT_SESSION_PORT})
  --public-port <n>   Porta pública, se houver redirecionamento (padrão = --port)
  --host <ip>         Interface de escuta (padrão 0.0.0.0)
  --password <s>      Senha exigida para registrar jogadores
  --name <s>          Nome exibido (padrão "Mirai Session")
  --data <dir>        Pasta de dados (padrão ./mirai-session-data)
  --minecraft <dir>   Pasta do servidor Minecraft nesta máquina. Com ela, o launcher avisa quem ainda não está na
                      whitelist antes de abrir o jogo, e o nick vai para pedidos-liberacao.txt, na pasta de dados
`)
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || args.h) {
    printUsage()
    return
  }
  if (!args['public-host']) {
    console.error('Erro: --public-host é obrigatório.\n')
    printUsage()
    process.exit(1)
  }

  const port = Number(args.port ?? DEFAULT_SESSION_PORT)
  const publicPort = args['public-port'] ? Number(args['public-port']) : undefined
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Erro: --port inválida.')
    process.exit(1)
  }

  const server = createSessionServer({
    dataDir: resolve(args.data ?? './mirai-session-data'),
    host: args.host ?? '0.0.0.0',
    port,
    publicHost: args['public-host'],
    publicPort,
    password: args.password,
    serverName: args.name,
    minecraftDir: args.minecraft ? resolve(args.minecraft) : undefined
  })
  const { port: boundPort } = await server.start()
  const apiRoot = `http://${args['public-host']}:${publicPort ?? boundPort}`

  console.log('Servidor de sessão em execução.')
  console.log(`  API root:        ${apiRoot}`)
  console.log(`  Chave pública:   ${publicKeyFingerprint(server.publicKeyPem)} (fingerprint)`)
  console.log(`  Senha:           ${args.password ? 'sim' : 'não'}`)
  console.log('')
  console.log('No servidor do Minecraft, adicione em user_jvm_args.txt:')
  console.log(`  -javaagent:authlib-injector.jar=${apiRoot}`)
  console.log('E em server.properties: online-mode=true e enforce-secure-profile=false')

  const shutdown = (): void => {
    server.stop().finally(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((err: unknown) => {
  console.error('Falha ao iniciar:', err instanceof Error ? err.message : err)
  process.exit(1)
})
