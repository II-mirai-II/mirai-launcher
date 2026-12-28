/** Ícones de traço simples (24×24), desenhados para o launcher. Herdam a cor do texto. */
const PATHS = {
  play: <path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20.5c1.4-4 4.4-6 8-6s6.6 2 8 6" />
    </>
  ),
  session: (
    <>
      <circle cx="6" cy="6.5" r="2.5" />
      <circle cx="18" cy="6.5" r="2.5" />
      <circle cx="12" cy="18" r="2.5" />
      <path d="M8.5 6.5h7M7.3 8.7l3.4 7M16.7 8.7l-3.4 7" />
    </>
  ),
  pack: (
    <>
      <path d="M12 2.8 20.5 7.5v9L12 21.2l-8.5-4.7v-9z" />
      <path d="M3.5 7.5 12 12.2l8.5-4.7M12 12.2v9" />
    </>
  ),
  versions: (
    <>
      <path d="M12 3 21 8l-9 5-9-5z" />
      <path d="m3 12.5 9 5 9-5M3 17l9 5 9-5" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M18 7h2M4 17h3M12 17h8" />
      <circle cx="15.5" cy="7" r="2.5" />
      <circle cx="9.5" cy="17" r="2.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.6" r="0.6" fill="currentColor" />
    </>
  ),
  chevron: <path d="m9 6 6 6-6 6" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </>
  ),
  volume: (
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  // Sol no horizonte, com as montanhas de longe.
  horizon: (
    <>
      <path d="M8.2 12.4a4 4 0 0 1 7.6 0M12 4.6v1.5M5.6 7.2l1.1 1.1M18.4 7.2l-1.1 1.1" />
      <path d="M2.5 16.8l4-4.4 3.2 3.4 2.6-2.4 3 3 2.4-2.2 3.8 2.6" />
      <path d="M2.5 20.2h19" />
    </>
  ),
  shaders: (
    <>
      <circle cx="12" cy="9.5" r="3.6" />
      <path d="M12 2.6v1.2M5.1 9.5H3.9M20.1 9.5h-1.2M7.1 4.6l.9.9M16.9 4.6l-.9.9" />
      <path d="M3 17.2c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0M6 21c1-.8 2-.8 3 0s2 .8 3 0 2-.8 3 0 2 .8 3 0" />
    </>
  ),
  gauge: (
    <>
      <path d="M4.2 18.5a9 9 0 1 1 15.6 0" />
      <path d="m12 14 4-5" />
      <circle cx="12" cy="14" r="1.3" />
    </>
  ),
  memory: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9.5 6V3M14.5 6V3M9.5 21v-3M14.5 21v-3M6 9.5H3M6 14.5H3M21 9.5h-3M21 14.5h-3" />
    </>
  ),
  screen: (
    <>
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M8.5 20.5h7M12 16.5v4" />
    </>
  ),
  tools: <path d="M14.5 6.2a4 4 0 0 1 5-1l-2.7 2.7 1.3 1.9 2.7-2.6a4 4 0 0 1-5.4 4.9L8.6 19a2 2 0 0 1-2.9-2.9l6.9-6.8a4 4 0 0 1 1.9-3.1z" />,
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" fill="currentColor" stroke="none" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  download: <path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14" />,
  external: <path d="M13.5 5H19v5.5M19 5l-8 8M17 14v4.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5H10" />,
  compare: <path d="M12 3v18M8.5 8.5 5 12l3.5 3.5M15.5 8.5 19 12l-3.5 3.5" />
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {PATHS[name]}
    </svg>
  )
}
