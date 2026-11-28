import { app } from 'electron'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DedicatedRequest, DedicatedResult } from '@shared/types'
import { ensureAuthlib } from './authlib'
import { upsertJavaAgent, upsertProperties } from './dedicated-core'
import { runTask } from './events'
import { ensureJava } from './java'
import { downloadNeoForgeInstaller, resolveVanilla, runNeoForgeInstaller } from './versions'

async function readOrEmpty(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return ''
  }
}

/** Local do bundle do servidor de sessão: empacotado em resources/ ou, em desenvolvimento, em out/. */
function sessionBundleCandidates(): string[] {
  return [join(process.resourcesPath ?? '', 'session-server', 'mirai-session-server.cjs'), join(app.getAppPath(), 'out', 'session-server', 'mirai-session-server.cjs')]
}

async function copyFirstExisting(candidates: string[], dest: string): Promise<boolean> {
  for (const source of candidates) {
    try {
      await copyFile(source, dest)
      return true
    } catch {
      // tenta o próximo
    }
  }
  return false
}

/**
 * Monta um servidor dedicado NeoForge já integrado ao sistema de skins:
 * instala o servidor, copia o authlib-injector, aponta o javaagent e ajusta o server.properties.
 * O aceite do EULA da Mojang fica com o usuário.
 */
export async function createDedicatedServer(req: DedicatedRequest): Promise<DedicatedResult> {
  if (!/^[A-Za-z0-9.-]+$/.test(req.sessionHost)) throw new Error('Endereço do servidor de sessão inválido.')
  if (!Number.isInteger(req.sessionPort) || req.sessionPort < 1 || req.sessionPort > 65535) throw new Error('Porta do servidor de sessão inválida.')

  return runTask('dedicated', async (progress) => {
    await mkdir(req.dir, { recursive: true })

    progress('java', 'Verificando Java...')
    const vanilla = await resolveVanilla(req.minecraft)
    const java = await ensureJava(vanilla.javaVersion.majorVersion, progress)

    const installer = await downloadNeoForgeInstaller(req.neoforge, progress)
    progress('neoforge', 'Instalando o servidor NeoForge (pode levar alguns minutos)...')
    await runNeoForgeInstaller(java.runtime.path, installer, ['--installServer', req.dir], req.dir, progress)

    progress('authlib', 'Configurando as skins...')
    const authlibJar = await ensureAuthlib(progress)
    await copyFile(authlibJar, join(req.dir, 'authlib-injector.jar'))

    const apiRoot = `http://${req.sessionHost}:${req.sessionPort}`
    const jvmArgsPath = join(req.dir, 'user_jvm_args.txt')
    await writeFile(jvmArgsPath, upsertJavaAgent(await readOrEmpty(jvmArgsPath), `-javaagent:authlib-injector.jar=${apiRoot}`), 'utf8')

    const propsPath = join(req.dir, 'server.properties')
    await writeFile(propsPath, upsertProperties(await readOrEmpty(propsPath), { 'online-mode': 'true', 'enforce-secure-profile': 'false' }), 'utf8')

    const hasBundle = await copyFirstExisting(sessionBundleCandidates(), join(req.dir, 'mirai-session-server.cjs'))
    const sessionCommand = `node mirai-session-server.cjs --public-host ${req.sessionHost} --port ${req.sessionPort}`
    if (hasBundle) {
      await writeFile(join(req.dir, 'start-session-server.bat'), `@echo off\r\ncd /d "%~dp0"\r\n${sessionCommand}\r\npause\r\n`, 'utf8')
    }

    return { dir: req.dir, startCommand: 'run.bat', sessionCommand }
  })
}
