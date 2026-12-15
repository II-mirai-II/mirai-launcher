import { en } from './locales/en'
import { pt } from './locales/pt'

/**
 * Traduções do launcher. O dicionário `pt` é a referência: cada chave dele precisa existir nos outros idiomas
 * (o TypeScript recusa compilar um idioma incompleto). Para um idioma novo: crie locales/<id>.ts com o tipo
 * Messages, acrescente o id em LANGUAGES e o dicionário em DICTIONARIES.
 *
 * Valores podem ter parâmetros entre chaves: "Olá, {nick}" + { nick: 'Alex' }.
 */

export const LANGUAGES = ['pt', 'en'] as const
export type Language = (typeof LANGUAGES)[number]
export const DEFAULT_LANGUAGE: Language = 'pt'

export type MessageKey = keyof typeof pt
export type Messages = Record<MessageKey, string>
export type Params = Record<string, string | number>

const DICTIONARIES: Record<Language, Messages> = { pt, en }

/** Nome do idioma escrito nele mesmo (o seletor mostra assim). */
export const LANGUAGE_LABELS: Record<Language, string> = { pt: 'Português', en: 'English' }
/** Sigla curta para o botão do menu. */
export const LANGUAGE_SHORT: Record<Language, string> = { pt: 'PT', en: 'EN' }
/** Tag BCP 47 para datas e números (toLocaleString) e para o <html lang>. */
export const LANGUAGE_LOCALES: Record<Language, string> = { pt: 'pt-BR', en: 'en-US' }

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}

/** Troca {nome} pelos parâmetros; parâmetro ausente fica como está, para o erro aparecer na tela. */
export function format(template: string, params?: Params): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole))
}

let active: Language = DEFAULT_LANGUAGE

/** Idioma das mensagens geradas fora da interface (erros, progresso, log). Quem muda: a config, no main e na interface. */
export function setActiveLanguage(lang: Language): void {
  active = lang
}

export function activeLanguage(): Language {
  return active
}

/** Texto no idioma ativo. */
export function tr(key: MessageKey, params?: Params): string {
  return translate(active, key, params)
}

export function translate(lang: Language, key: MessageKey, params?: Params): string {
  return format(DICTIONARIES[lang]?.[key] ?? pt[key] ?? key, params)
}

/** "1 mod" / "3 mods": usa `<key>.one` quando count é 1 e `<key>.other` nos demais. */
export function translatePlural(lang: Language, key: string, count: number, params?: Params): string {
  const suffix = count === 1 ? 'one' : 'other'
  return translate(lang, `${key}.${suffix}` as MessageKey, { count, ...params })
}
