import { useCallback, useRef } from 'react'
import { controls } from '../../client/controls'
import { useAnimationFrame } from '../../hooks/useAnimationFrame'
import { clamp } from '../../sim/geometry'
import { headingOf, wrapDegrees } from './format'
import { TEXT, type Tone } from './tones'

const PIXELS_PER_DEGREE = 3.4
/** The tape is drawn two turns long so it never runs out as the view spins. */
const FIRST_DEGREE = -180
const LAST_DEGREE = 540
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

const TICKS = Array.from({ length: (LAST_DEGREE - FIRST_DEGREE) / 5 + 1 }, (_, index) => {
  const degrees = FIRST_DEGREE + index * 5
  const point = degrees % 45 === 0 ? POINTS[(((degrees / 45) % 8) + 8) % 8] : null
  return { degrees, point, tall: degrees % 15 === 0 }
})

export interface CompassMark {
  id: string
  /** Compass heading from the player to the thing, in degrees. */
  bearing: number
  label: string
  tone: Tone
}

/**
 * A strip of compass across the top of the view. It follows the mouse every
 * frame, and carries a marker for each escape point and for Slopzilla.
 */
export default function Compass({ marks }: { marks: CompassMark[] }) {
  const frame = useRef<HTMLDivElement>(null)
  const tape = useRef<HTMLDivElement>(null)
  const pins = useRef<HTMLDivElement>(null)
  const readout = useRef<HTMLSpanElement>(null)

  const follow = useCallback(() => {
    if (!frame.current || !tape.current || !pins.current || !readout.current) return
    const heading = headingOf(controls.yaw)
    const middle = frame.current.clientWidth / 2
    const reach = middle / PIXELS_PER_DEGREE - 3

    tape.current.style.transform = `translate3d(${middle - (heading - FIRST_DEGREE) * PIXELS_PER_DEGREE}px, 0, 0)`
    readout.current.textContent = String(Math.round(heading) % 360).padStart(3, '0')
    for (const pin of pins.current.children as HTMLCollectionOf<HTMLElement>) {
      const offset = wrapDegrees(Number(pin.dataset.bearing) - heading)
      const shown = clamp(offset, -reach, reach)
      pin.style.transform = `translate3d(${middle + shown * PIXELS_PER_DEGREE}px, 0, 0) translateX(-50%)`
      // Pinned to the end of the tape means "keep turning that way".
      pin.style.opacity = shown === offset ? '1' : '0.5'
    }
  }, [])
  useAnimationFrame(follow)

  return (
    <div ref={frame} className="relative h-12 w-[min(27rem,64vw)]">
      <div className="absolute inset-x-0 bottom-0 top-4 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_16%,#000_84%,transparent)]">
        <div ref={tape} className="absolute left-0 top-0 h-full will-change-transform">
          {TICKS.map(({ degrees, point, tall }) => (
            <div
              key={degrees}
              className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
              style={{ left: (degrees - FIRST_DEGREE) * PIXELS_PER_DEGREE }}
            >
              <span className={`w-px bg-bone shadow-[0_0_2px_rgb(0_0_0/0.7)] ${tall ? 'h-2' : 'h-1 opacity-60'}`} />
              {point ? (
                <span
                  className={`figure mt-1 ${point.length === 1 ? 'text-base' : 'text-xs opacity-70'}`}
                >
                  {point}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <div ref={pins} className="absolute inset-x-0 top-0">
        {marks.map((mark) => (
          <div
            key={mark.id}
            data-bearing={mark.bearing}
            className={`absolute left-0 top-0 flex flex-col items-center will-change-transform ${TEXT[mark.tone]}`}
          >
            <span className="label text-[0.55rem]">{mark.label}</span>
            <span className="mt-1.5 h-2 w-2 rotate-45 bg-current shadow-[0_0_3px_rgb(0_0_0/0.8)]" />
          </div>
        ))}
      </div>

      <div className="absolute left-1/2 top-4 h-3 w-0.5 -translate-x-1/2 bg-amber shadow-[0_0_3px_rgb(0_0_0/0.8)]" />
      <span ref={readout} className="label absolute left-1/2 top-full mt-1 -translate-x-1/2" />
    </div>
  )
}
