import { randomBytes } from 'node:crypto'
import { access, mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Instance, InstanceView } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from './config'
import { paths } from './paths'

const ID_REGEX = /^[a-z0-9][a-z0-9-]{0,63}$/

export function assertValidId(id: string): void {
  if (!ID_REGEX.test(id)) throw new Error('Identificador de instância inválido.')
}

export function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'instancia'
  )
}

const instanceFile = (id: string): string => join(paths.instanceDir(id), 'instance.json')

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export async function isInstalled(inst: Instance): Promise<boolean> {
  if (!inst.versionId) return false
  return exists(join(paths.minecraft(), 'versions', inst.versionId, `${inst.versionId}.json`))
}

export async function getInstance(id: string): Promise<Instance> {
  assertValidId(id)
  const inst = await readJsonFile<Instance>(instanceFile(id))
  if (!inst) throw new Error('Instância não encontrada.')
  return inst
}

export async function findInstance(id: string): Promise<Instance | null> {
  try {
    return await getInstance(id)
  } catch {
    return null
  }
}

export async function saveInstance(inst: Instance): Promise<void> {
  assertValidId(inst.id)
  await writeJsonAtomic(instanceFile(inst.id), inst)
}

export async function listInstances(): Promise<InstanceView[]> {
  let ids: string[]
  try {
    ids = await readdir(paths.instances())
  } catch {
    return []
  }
  const views: InstanceView[] = []
  for (const id of ids) {
    if (!ID_REGEX.test(id)) continue
    const inst = await readJsonFile<Instance>(instanceFile(id))
    if (!inst) continue
    views.push({ ...inst, installed: await isInstalled(inst), dir: paths.instanceDir(id) })
  }
  return views.sort((a, b) => b.createdAt - a.createdAt)
}

export interface CreateInstanceInput {
  name: string
  minecraft: string
  neoforge: string
  origin?: Instance['origin']
  /** Id fixo (usado pela instância do modpack para ser única por repositório). */
  id?: string
}

export async function createInstance(input: CreateInstanceInput): Promise<Instance> {
  const name = input.name.trim()
  if (!name) throw new Error('Informe um nome para a instância.')
  if (!input.minecraft || !input.neoforge) throw new Error('Escolha a versão do Minecraft e do NeoForge.')

  const id = input.id ?? `${slugify(name)}-${randomBytes(2).toString('hex')}`
  assertValidId(id)
  if (await exists(instanceFile(id))) throw new Error('Já existe uma instância com esse identificador.')

  const inst: Instance = {
    id,
    name,
    minecraft: input.minecraft,
    neoforge: input.neoforge,
    origin: input.origin ?? 'manual',
    createdAt: Date.now()
  }
  await mkdir(join(paths.instanceDir(id), 'mods'), { recursive: true })
  await saveInstance(inst)
  return inst
}

export async function deleteInstance(id: string): Promise<void> {
  assertValidId(id)
  await rm(paths.instanceDir(id), { recursive: true, force: true })
}
