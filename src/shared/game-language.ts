import { setOption, readOption } from './graphics'
import type { Language } from './i18n'

/** Código de idioma do Minecraft (options.txt, "lang:") para cada idioma do launcher. */
export const GAME_LANGUAGE: Record<Language, string> = { pt: 'pt_br', en: 'en_us' }
const MANAGED = new Set(Object.values(GAME_LANGUAGE))

/**
 * Faz o jogo abrir no idioma do launcher. Só troca idiomas que o próprio launcher oferece (ou o
 * padrão do jogo, quando ainda não há "lang:"): quem escolher outro idioma no jogo (es_es, pt_pt...)
 * continua com ele. Devolve o texto novo, ou null quando não há nada a mudar.
 */
export function syncGameLanguage(options: string, language: Language): string | null {
  const want = GAME_LANGUAGE[language]
  const current = readOption(options, 'lang')?.trim().toLowerCase() ?? null
  if (current === want) return null
  if (current !== null && current !== '' && !MANAGED.has(current)) return null
  return setOption(options, 'lang', want)
}
