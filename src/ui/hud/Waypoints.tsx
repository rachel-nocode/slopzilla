import { useCallback, useRef } from 'react'
import { toScreen } from '../../client/viewport'
import { useAnimationFrame } from '../../hooks/useAnimationFrame'
import { clamp } from '../../sim/geometry'
import { TEXT, type Tone } from './tones'

export interface Waypoint {
  id: string
  x: number
  /** Height above the ground to pin the marker at. */
  y: number
  z: number
  letter: string
  note: string
  tone: Tone
}

/** Markers that stay pinned to places in the city as the view moves. */
export default function Waypoints({ points }: { points: Waypoint[] }) {
  const layer = useRef<HTMLDivElement>(null)

  const follow = useCallback(() => {
    if (!layer.current) return
    const { clientWidth, clientHeight } = layer.current
    for (const pin of layer.current.children as HTMLCollectionOf<HTMLElement>) {
      const spot = toScreen(Number(pin.dataset.x), Number(pin.dataset.y), Number(pin.dataset.z))
      if (!spot || spot.x < -0.1 || spot.x > 1.1) {
        pin.style.visibility = 'hidden'
        continue
      }
      pin.style.visibility = 'visible'
      const x = clamp(spot.x, 0.04, 0.96) * clientWidth
      const y = clamp(spot.y, 0.16, 0.8) * clientHeight
      pin.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`
    }
  }, [])
  useAnimationFrame(follow)

  return (
    <div ref={layer} className="absolute inset-0 overflow-hidden">
      {points.map((point) => (
        <div
          key={point.id}
          data-x={point.x}
          data-y={point.y}
          data-z={point.z}
          className={`absolute left-0 top-0 flex flex-col items-center gap-1 will-change-transform ${TEXT[point.tone]}`}
          style={{ visibility: 'hidden' }}
        >
          <span className="label text-[0.55rem] text-bone">{point.note}</span>
          <span className="flex h-6 w-6 rotate-45 items-center justify-center border-2 border-current bg-ink/55">
            <span className="figure -rotate-45 text-base text-bone">{point.letter}</span>
          </span>
          <span className="h-3 w-px bg-current" />
        </div>
      ))}
    </div>
  )
}
