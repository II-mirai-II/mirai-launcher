import { DEFAULT_SESSION_PORT } from './types'
import { tr } from './i18n'

export class AddressError extends Error {}

/** Normaliza "http://host/", "host" ou "host:porta" para "host:porta" (porta padrão 25585). */
export function normalizeAddress(input: string): string {
  const cleaned = input.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  const match = /^([A-Za-z0-9.-]+)(?::(\d{1,5}))?$/.exec(cleaned)
  if (!match || (match[2] !== undefined && (Number(match[2]) < 1 || Number(match[2]) > 65535))) {
    throw new AddressError(tr('err.address'))
  }
  return `${match[1]}:${match[2] ?? DEFAULT_SESSION_PORT}`
}
