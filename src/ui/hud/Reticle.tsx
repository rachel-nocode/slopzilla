import { Meter } from './parts'

const ARMS = [
  'left-1/2 top-0 h-2 w-0.5 -translate-x-1/2',
  'bottom-0 left-1/2 h-2 w-0.5 -translate-x-1/2',
  'left-0 top-1/2 h-0.5 w-2 -translate-y-1/2',
  'right-0 top-1/2 h-0.5 w-2 -translate-y-1/2',
]

const HIT_ARMS = ['rotate-45', '-rotate-45']

/**
 * The aiming mark in the middle of the view. Four ticks flash across it
 * when a shot lands, in amber for a hit on Slopzilla's head.
 */
export default function Reticle({
  hitAt,
  hitWasHead,
  extract,
}: {
  hitAt: number
  hitWasHead: boolean
  /** 0..1 progress toward escaping, shown as a bar under the mark. */
  extract: number
}) {
  return (
    <div className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2">
      {ARMS.map((arm) => (
        <span key={arm} className={`absolute bg-bone shadow-[0_0_2px_rgb(0_0_0/0.9)] ${arm}`} />
      ))}
      <span className="absolute left-1/2 top-1/2 h-0.5 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-bone" />

      {hitAt > 0 ? (
        <span key={hitAt} className="absolute inset-0 animate-flash">
          {HIT_ARMS.map((turn) => (
            <span
              key={turn}
              className={`absolute left-1/2 top-1/2 h-0.5 w-9 -translate-x-1/2 -translate-y-1/2 ${turn} ${
                hitWasHead ? 'bg-amber' : 'bg-bone'
              } [mask-image:linear-gradient(90deg,#000_30%,transparent_30%,transparent_70%,#000_70%)]`}
            />
          ))}
        </span>
      ) : null}

      {extract > 0 ? (
        <div className="absolute left-1/2 top-12 w-44 -translate-x-1/2 text-center">
          <p className="label mb-1.5 text-evac">Escaping · hold still</p>
          <Meter value={extract} tone="evac" />
        </div>
      ) : null}
    </div>
  )
}
