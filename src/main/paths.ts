import { app } from 'electron'
import { access, rename } from 'node:fs/promises'
import { join } from 'node:path'

const DATA_DIR_NAME = 'MiraiLauncher'
/** Nome da pasta de dados até a versão 1.1 ("Mirai Mine Launcher"). */
const LEGACY_DATA_DIR_NAME = 'MiraiMineLauncher'

/** Definida só se a migração da pasta antiga falhar: aí o launcher segue usando a antiga. */
let rootOverride: string | null = null

/** Raiz de dados: %APPDATA%/MiraiLauncher. */
export function dataRoot(): string {
  return rootOverride ?? join(app.getPath('appData'), DATA_DIR_NAME)
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/**
 * Instalações anteriores guardam tudo (Java, Minecraft, instâncias, skins, config) em
 * %APPDATA%/MiraiMineLauncher. Na primeira abertura com o nome novo, a pasta é renomeada (instantâneo
 * no mesmo disco). Se não der (arquivo em uso, permissão), continua usando a pasta antiga.
 * Deve rodar antes de qualquer leitura de dados.
 */
export async function migrateLegacyDataDir(): Promise<'none' | 'migrated' | 'legacy'> {
  const appData = app.getPath('appData')
  const target = join(appData, DATA_DIR_NAME)
  const legacy = join(appData, LEGACY_DATA_DIR_NAME)
  if ((await exists(target)) || !(await exists(legacy))) return 'none'
  try {
    await rename(legacy, target)
    return 'migrated'
  } catch (err) {
    console.error('Não foi possível renomear a pasta de dados antiga; ela continua em uso:', err)
    rootOverride = legacy
    return 'legacy'
  }
}

export const paths = {
  config: () => join(dataRoot(), 'config.json'),
  secrets: () => join(dataRoot(), 'secrets.json'),
  cache: () => join(dataRoot(), 'cache'),
  runtime: () => join(dataRoot(), 'runtime'),
  javaDir: (major: number) => join(dataRoot(), 'runtime', `java-${major}`),
  /** Pasta compartilhada: versions/, libraries/, assets/. */
  minecraft: () => join(dataRoot(), 'minecraft'),
  instances: () => join(dataRoot(), 'instances'),
  instanceDir: (id: string) => join(dataRoot(), 'instances', id),
  skins: () => join(dataRoot(), 'skins'),
  currentSkin: () => join(dataRoot(), 'skins', 'current.png'),
  currentCape: () => join(dataRoot(), 'skins', 'cape.png'),
  authlibDir: () => join(dataRoot(), 'authlib'),
  authlibJar: () => join(dataRoot(), 'authlib', 'authlib-injector.jar'),
  authlibMeta: () => join(dataRoot(), 'authlib', 'meta.json'),
  session: () => join(dataRoot(), 'session')
}
