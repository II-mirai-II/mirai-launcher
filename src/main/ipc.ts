import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { normalizeHorizon } from '@shared/horizon'
import type { InvokeChannel, InvokeReq, InvokeRes, IpcResult } from '@shared/ipc'
import { autoMemoryMb, maxMemoryMb } from '@shared/memory'
import type { AppInfo, GraphicsStatus, HorizonStatus, PackState } from '@shared/types'
import { DEFAULT_JAVA_MAJOR, getConfig, loadConfig, updateConfig } from './config'
import { deliverCrash, openCrashChat, prepareCrash, showCrashFiles } from './crash'
import { createDedicatedServer } from './dedicated'
import { errorMessage, runTask } from './events'
import { createInstance, deleteInstance, findInstance, getInstance, listInstances } from './instances'
import { installJava, listJavaRuntimes } from './java'
import { gameState, isGameBusy, isGameRunning, launchGame, stopGame } from './launch'
import { checkDisplay, dismissDisplayNotice, requestDisplayRestore } from './display'
import { graphicsStatus, horizonStatus, requestGraphicsRestore, requestRenderDistance, requestShaderChange } from './graphics'
import { clearHorizonMap, ensureHorizon, removeHorizon, requestHorizonRewrite } from './horizon'
import { applyFluidity } from './fluidity'
import { applyHud } from './hud'
import { checkPack, generatePack, readLocalManifest, readPackState, setGithubToken, syncPack } from './modpack'
import { dataRoot, paths } from './paths'
import { applySession, checkAccess, registerBusyCheck, registerPlayer, sessionStatus, setDiscovery, testRemote } from './session'
import { ensureShader, importShader, shaderCatalog } from './shaders'
import { getDefaultSkins } from './default-skin'
import { clearCape, clearSkin, getCape, getSkin, importCape, importSkin, readCapePng, readSkinPng } from './skin'
import { installInstance, listNeoForgeGroups } from './versions'
import { installDownloaded, skipStartupInstall, waitStartupCheck } from './updater'
import { applyPreview, deleteFromHistory, discardPreview, fetchTexture, listGallery, listHistory, previewFromBytes, previewFromFile, previewFromHistory } from './textures'
import { t } from './i18n'

/** Instância de modpack ativa (é nela que os gráficos automáticos valem). */
async function activePack(): Promise<{ dir: string | null; state: PackState | null }> {
  const id = getConfig().activeInstanceId
  const inst = id ? await findInstance(id) : null
  if (!inst || inst.origin !== 'modpack') return { dir: null, state: null }
  const dir = paths.instanceDir(inst.id)
  return { dir, state: await readPackState(dir) }
}

const statusOf = (dir: string | null, state: PackState | null): Promise<GraphicsStatus> => {
  const { graphicsTier, gpuBenchmark, shader, horizon, fluidity } = getConfig()
  return graphicsStatus(graphicsTier, dir, state, gpuBenchmark, shader, horizon, fluidity)
}

const horizonOf = (dir: string | null, state: PackState | null): Promise<HorizonStatus> => {
  const { graphicsTier, gpuBenchmark, shader, horizon, fluidity } = getConfig()
  return horizonStatus(graphicsTier, dir, state, horizon, shader, gpuBenchmark, fluidity)
}

/** Shader escolhido na página Shaders. Se o jogo está com outro (escolhido lá dentro), a próxima abertura troca. */
async function useShader(dir: string, state: PackState | null, id: string): Promise<GraphicsStatus> {
  const before = await statusOf(dir, state)
  await updateConfig({ shader: id })
  if (before.applied && before.applied.shaderId !== id) await requestShaderChange(dir)
  return statusOf(dir, state)
}

type Handlers = { [K in InvokeChannel]: (req: InvokeReq<K>) => Promise<InvokeRes<K>> | InvokeRes<K> }

const handlers: Handlers = {
  'app:info': (): AppInfo => ({
    version: app.getVersion(),
    dataDir: dataRoot(),
    platform: process.platform,
    defaultJavaMajor: DEFAULT_JAVA_MAJOR,
    totalMemoryMb: Math.round(totalmem() / 1024 / 1024),
    autoMemoryMb: autoMemoryMb(totalmem()),
    maxMemoryMb: maxMemoryMb(totalmem())
  }),

  'update:startup': () => waitStartupCheck(),
  'update:install': () => installDownloaded(),
  'update:skip': () => skipStartupInstall(),

  'app:open': async ({ target, instanceId }) => {
    let dir: string
    switch (target) {
      case 'data':
        dir = dataRoot()
        break
      case 'skins':
        dir = paths.skins()
        break
      case 'instance':
        if (!instanceId) throw new Error(t('err.noInstance'))
        dir = paths.instanceDir((await getInstance(instanceId)).id)
        break
      case 'logs':
        if (!instanceId) throw new Error(t('err.noInstance'))
        dir = join(paths.instanceDir((await getInstance(instanceId)).id), 'logs')
        break
    }
    await mkdir(dir, { recursive: true })
    const error = await shell.openPath(dir)
    if (error) throw new Error(error)
  },

  'app:openExternal': async (url) => {
    if (!/^https:\/\//i.test(url)) throw new Error(t('err.httpsOnly'))
    await shell.openExternal(url)
  },
  'app:attention': () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win || win.isFocused()) return
    win.flashFrame(true)
    win.once('focus', () => win.flashFrame(false))
  },

  'config:get': () => loadConfig(),
  'config:set': async (patch) => {
    const config = await updateConfig(patch)
    if (patch.hud) {
      const { dir } = await activePack()
      if (dir) await applyHud(dir, config.hud)
    }
    if (patch.fluidity) {
      const { dir, state } = await activePack()
      const now = dir && (await statusOf(dir, state)).fluidity
      if (dir && now) await applyFluidity(dir, config.fluidity.response, now.scale)
    }
    return config
  },

  'java:list': () => listJavaRuntimes(),
  'java:install': ({ major }) => {
    if (!Number.isInteger(major) || major < 8 || major > 99) throw new Error(t('err.javaVersion'))
    return runTask('java', (progress) => installJava(major, progress))
  },

  'versions:list': ({ includeBeta, refresh }) => listNeoForgeGroups(includeBeta, refresh),

  'instances:list': () => listInstances(),
  'instances:create': async ({ name, minecraft, neoforge }) => {
    const inst = await createInstance({ name, minecraft, neoforge })
    if (!getConfig().activeInstanceId) await updateConfig({ activeInstanceId: inst.id })
    return inst
  },
  'instances:delete': async ({ id }) => {
    if (isGameRunning()) throw new Error(t('err.closeGameDelete'))
    await deleteInstance(id)
    if (getConfig().activeInstanceId === id) await updateConfig({ activeInstanceId: null })
  },
  'instances:install': async ({ id }) => {
    const inst = await getInstance(id)
    return runTask('version', (progress) => installInstance(inst, progress))
  },

  'skin:get': () => getSkin(),
  'skin:import': () => importSkin(),
  'skin:clear': () => clearSkin(),
  'skin:default': () => getDefaultSkins(),

  'cape:get': () => getCape(),
  'cape:import': () => importCape(),
  'cape:clear': () => clearCape(),

  'gallery:list': (q) => listGallery(q),
  'texture:fetch': ({ kind, id, title }) => fetchTexture(kind, id, title),
  'texture:fromBytes': ({ kind, base64, name }) => previewFromBytes(kind, base64, name),
  'texture:fromFile': ({ kind }) => previewFromFile(kind),
  'texture:apply': ({ token }) => applyPreview(token),
  'texture:discard': ({ token }) => discardPreview(token),
  'history:list': ({ kind }) => listHistory(kind),
  'history:preview': ({ kind, id }) => previewFromHistory(kind, id),
  'history:delete': ({ kind, id }) => deleteFromHistory(kind, id),

  'modpack:check': () => checkPack(),
  'modpack:sync': () => {
    if (isGameRunning()) throw new Error(t('err.closeGamePack'))
    return syncPack()
  },
  'modpack:token': ({ token }) => setGithubToken(token),
  'modpack:readLocal': ({ dir }) => readLocalManifest(dir),
  'modpack:generate': (req) => generatePack(req),

  'session:status': () => sessionStatus(),
  'session:apply': () => applySession(),
  'session:test': ({ address }) => testRemote(address),
  'session:verify': async () => {
    await applySession()
    await registerPlayer(await readSkinPng(), await readCapePng())
  },
  'session:discover': ({ enabled }) => setDiscovery(enabled),

  'game:launch': (req) => launchGame(req),
  'game:access': () => checkAccess(),
  'game:stop': () => stopGame(),
  'game:state': () => gameState(),

  'crash:prepare': () => prepareCrash(),
  'crash:send': ({ message }) => deliverCrash(message),
  'crash:files': () => showCrashFiles(),
  'crash:chat': () => openCrashChat(),

  'graphics:status': async () => {
    const { dir, state } = await activePack()
    return statusOf(dir, state)
  },
  'graphics:restore': async () => {
    const { dir, state } = await activePack()
    if (dir) {
      await requestGraphicsRestore(dir)
      await requestDisplayRestore(dir)
    }
    return statusOf(dir, state)
  },
  'shaders:select': async ({ id }) => {
    const { dir, state } = await activePack()
    const shader = shaderCatalog(state).find((s) => s.id === id)
    if (!dir || !shader) throw new Error(t('err.shaderUnknown'))
    if (!(await ensureShader(dir, shader))) throw new Error(t('err.shaderNoFile', { shader: shader.name }))
    return useShader(dir, state, id)
  },
  'shaders:import': async ({ id, from }) => {
    const { dir, state } = await activePack()
    const shader = shaderCatalog(state).find((s) => s.id === id)
    if (!dir || !shader) throw new Error(t('err.shaderUnknown'))
    return (await importShader(dir, shader, from)) ? useShader(dir, state, id) : null
  },
  'graphics:benchmark': async ({ gpu, score }) => {
    await updateConfig({ gpuBenchmark: { gpu, score, at: Date.now() } })
    const { dir, state } = await activePack()
    return statusOf(dir, state)
  },

  'horizon:status': async () => {
    const { dir, state } = await activePack()
    return horizonOf(dir, state)
  },
  'horizon:set': async (patch) => {
    const { dir, state } = await activePack()
    const mod = state?.client?.horizon
    if (!dir || !mod) throw new Error(t('err.horizonNoPack'))
    const { enabled } = normalizeHorizon(patch, getConfig().horizon)
    // Com o jogo aberto, os arquivos são dele: a próxima abertura baixa ou tira o mod.
    if (!isGameBusy()) await (enabled ? ensureHorizon(dir, mod) : removeHorizon(dir))
    await updateConfig({ horizon: normalizeHorizon(patch, getConfig().horizon) })
    await requestRenderDistance(dir, enabled)
    await requestHorizonRewrite(dir)
    return horizonOf(dir, state)
  },
  'horizon:clear-map': async () => {
    if (isGameBusy()) throw new Error(t('err.closeGameMap'))
    const { dir, state } = await activePack()
    if (dir) await clearHorizonMap(dir)
    return horizonOf(dir, state)
  },

  'display:check': async () => checkDisplay((await activePack()).dir, isGameBusy),
  'display:dismiss': ({ id }) => dismissDisplayNotice(id),

  'dedicated:create': (req) => createDedicatedServer(req),
  'dialog:pickDir': async ({ title }) => {
    const result = await dialog.showOpenDialog({ title: title ?? t('dialog.pickFolder'), properties: ['openDirectory', 'createDirectory'] })
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]
  }
}

export function registerIpc(): void {
  registerBusyCheck(isGameRunning)
  for (const channel of Object.keys(handlers) as InvokeChannel[]) {
    ipcMain.handle(channel, async (_event, req: unknown): Promise<IpcResult<unknown>> => {
      try {
        const handler = handlers[channel] as (req: unknown) => unknown
        return { ok: true, data: await handler(req) }
      } catch (err) {
        return { ok: false, error: errorMessage(err) }
      }
    })
  }
}
