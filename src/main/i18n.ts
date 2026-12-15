import { activeLanguage, tr, translatePlural, type MessageKey, type Params } from '@shared/i18n'

/**
 * Texto no idioma escolhido no launcher (erros, progresso e log que aparecem na tela). O idioma vem de
 * setActiveLanguage, que a config chama ao carregar e ao mudar: este módulo não depende do Electron.
 */
export function t(key: MessageKey, params?: Params): string {
  return tr(key, params)
}

export function tp(key: string, count: number, params?: Params): string {
  return translatePlural(activeLanguage(), key, count, params)
}
