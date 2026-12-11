import type { CSSProperties } from 'react'

/** Blocos que sobem devagar pelo fundo. Posições fixas (pseudoaleatórias) para não mudarem a cada render. */
const BLOCKS = Array.from({ length: 18 }, (_, i) => {
  const r = (n: number): number => {
    const x = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453
    return x - Math.floor(x)
  }
  return {
    left: `${(r(1) * 100).toFixed(1)}%`,
    size: 4 + Math.round(r(2) * 9),
    duration: 22 + r(3) * 26,
    delay: -r(4) * 40,
    opacity: 0.12 + r(5) * 0.28,
    teal: r(6) > 0.6
  }
})

/** Fundo vivo do launcher: luzes em degradê que derivam, grade sutil e blocos subindo. */
export function Backdrop({ quiet = false }: { quiet?: boolean }) {
  return (
    <div aria-hidden className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden transition-opacity duration-700 ${quiet ? 'opacity-55' : 'opacity-100'}`}>
      <div className="backdrop-blob absolute -top-[25vh] -left-[15vw] h-[70vh] w-[60vw] rounded-full bg-accent/25 blur-[120px]" />
      <div className="backdrop-blob absolute -right-[15vw] -bottom-[30vh] h-[70vh] w-[55vw] rounded-full bg-teal/15 blur-[120px]" style={{ animationDelay: '-11s' }} />
      <div
        className="absolute inset-0 opacity-[0.05]"
        style={{
          backgroundImage: 'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at 50% 40%, black 10%, transparent 70%)'
        }}
      />
      {BLOCKS.map((b, i) => (
        <span
          key={i}
          className={`backdrop-block absolute -bottom-6 rounded-[3px] ${b.teal ? 'bg-teal' : 'bg-accent'}`}
          style={
            {
              left: b.left,
              width: b.size,
              height: b.size,
              '--d': `${b.duration}s`,
              '--delay': `${b.delay}s`,
              '--o': b.opacity
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}
