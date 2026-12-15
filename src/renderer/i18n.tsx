import { Fragment, useMemo, type ReactNode } from 'react'
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_LOCALES,
  translate,
  translatePlural,
  type Language,
  type MessageKey,
  type Params
} from '@shared/i18n'
import { useStore } from './store'

export interface Translator {
  (key: MessageKey, params?: Params): string
  lang: Language
  /** Tag para toLocaleString/Intl ("pt-BR", "en-US"). */
  locale: string
  plural: (key: string, count: number, params?: Params) => string
  /** Texto com elementos no meio: rich('a.b', { nick: <strong>Alex</strong> }) troca {nick} pelo elemento. */
  rich: (key: MessageKey, nodes: Record<string, ReactNode>) => ReactNode
}

function makeTranslator(lang: Language): Translator {
  const t = ((key: MessageKey, params?: Params) => translate(lang, key, params)) as Translator
  t.lang = lang
  t.locale = LANGUAGE_LOCALES[lang]
  t.plural = (key, count, params) => translatePlural(lang, key, count, params)
  t.rich = (key, nodes) => {
    const parts = translate(lang, key).split(/(\{\w+\})/)
    return parts.map((part, i) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1]
      return <Fragment key={i}>{name && name in nodes ? nodes[name] : part}</Fragment>
    })
  }
  return t
}

export function useLanguage(): Language {
  return useStore((s) => s.config?.language ?? DEFAULT_LANGUAGE)
}

/** Tradutor do idioma atual; o componente re-renderiza quando o idioma muda. */
export function useT(): Translator {
  const lang = useLanguage()
  return useMemo(() => makeTranslator(lang), [lang])
}

/** Para código fora de componentes (store, callbacks): usa o idioma do momento. */
export function tNow(key: MessageKey, params?: Params): string {
  return translate(useStore.getState().config?.language ?? DEFAULT_LANGUAGE, key, params)
}
