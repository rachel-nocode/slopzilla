import type { ReactNode } from 'react'
import { FILL, type Tone } from './tones'

/** A slim bar that fills from the left. `value` runs from 0 to 1. */
export function Meter({
  value,
  tone = 'bone',
  className = 'h-1.5',
}: {
  value: number
  tone?: Tone
  className?: string
}) {
  return (
    <div className={`w-full overflow-hidden bg-ink/45 shadow-[0_0_0_1px_rgb(0_0_0/0.25)] ${className}`}>
      <div
        className={`h-full origin-left transition-transform duration-150 ease-out ${FILL[tone]}`}
        style={{ transform: `scaleX(${Math.min(1, Math.max(0, value))})` }}
      />
    </div>
  )
}

/** The small coloured mark that stands for a player. */
export function Tick({ color, className = 'h-3 w-1' }: { color: string; className?: string }) {
  return <span className={`inline-block shrink-0 ${className}`} style={{ backgroundColor: color }} />
}

/** A key name in square brackets. */
export function Key({ children }: { children: ReactNode }) {
  return <span className="text-bone">[{children}]</span>
}

/** The game's name, set large. */
export function Wordmark({ className = 'title-xl' }: { className?: string }) {
  return (
    <h1 className={`figure font-black tracking-tight ${className}`}>
      <span className="text-slop">Slop</span>zilla
    </h1>
  )
}

/** One step of a staggered entrance. Later steps arrive a beat later. */
export function Enter({
  step = 0,
  className = '',
  children,
}: {
  step?: number
  className?: string
  children: ReactNode
}) {
  return (
    <div className={`animate-enter ${className}`} style={{ animationDelay: `${step * 70}ms` }}>
      {children}
    </div>
  )
}
