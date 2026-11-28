import { app } from 'electron'
import { join } from 'node:path'

/** Raiz de dados: %APPDATA%/MiraiMineLauncher. */
export function dataRoot(): string {
  return join(app.getPath('appData'), 'MiraiMineLauncher')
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
