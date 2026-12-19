import type { MessageKey } from './i18n'
import type { TextureKind } from './types'

export interface GalleryTheme {
  /** Termo em inglês buscado no SkinMC: a maioria dos títulos e tags está em inglês. */
  search: string
  label: MessageKey
}

/**
 * Temas prontos da galeria (o primeiro abre sozinho). As listas por ordem do SkinMC ("em alta", "novas") passaram
 * a exigir a verificação de navegador da Cloudflare em dezembro de 2026; a busca continua aberta, e é ela que os
 * temas usam.
 */
export const GALLERY_THEMES: Record<TextureKind, readonly GalleryTheme[]> = {
  skin: [
    { search: 'knight', label: 'gallery.theme.knights' },
    { search: 'king', label: 'gallery.theme.kings' },
    { search: 'wizard', label: 'gallery.theme.wizards' },
    { search: 'pirate', label: 'gallery.theme.pirates' },
    { search: 'dragon', label: 'gallery.theme.dragons' },
    { search: 'demon', label: 'gallery.theme.demons' },
    { search: 'robot', label: 'gallery.theme.robots' },
    { search: 'anime', label: 'gallery.theme.anime' },
    { search: 'hoodie', label: 'gallery.theme.hoodies' },
    { search: 'princess', label: 'gallery.theme.princesses' },
    { search: 'cat', label: 'gallery.theme.cats' },
    { search: 'christmas', label: 'gallery.theme.christmas' }
  ],
  cape: [
    { search: 'cape', label: 'gallery.theme.mixed' },
    { search: 'fire', label: 'gallery.theme.fire' },
    { search: 'ice', label: 'gallery.theme.ice' },
    { search: 'dragon', label: 'gallery.theme.dragons' },
    { search: 'galaxy', label: 'gallery.theme.galaxy' },
    { search: 'moon', label: 'gallery.theme.moon' },
    { search: 'heart', label: 'gallery.theme.hearts' },
    { search: 'flower', label: 'gallery.theme.flowers' },
    { search: 'crown', label: 'gallery.theme.crowns' },
    { search: 'skull', label: 'gallery.theme.skulls' },
    { search: 'christmas', label: 'gallery.theme.christmas' }
  ]
}
