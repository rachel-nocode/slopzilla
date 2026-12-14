import type { Phase, PlayerState, SlopzillaState } from '../../sim/types'
import type { GameFrame } from '../../store'
import Compass, { type CompassMark } from './Compass'
import { bearingTo, cityName, clockText, secondsLeft } from './format'
import { Meter } from './parts'

/** With this little time left the clock turns red. */
const URGENT_SECONDS = 10

const COUNTDOWN: Partial<Record<Phase, string>> = {
  scavenge: 'Slopzilla lands in',
  rampage: 'Get out in',
}

const OBJECTIVE: Partial<Record<Phase, string>> = {
  scavenge: 'Walk over crates to fill your pack',
  rampage: 'Shoot Slopzilla to slow him · Reach an evac point to bank your pack',
}

function compassMarks(frame: GameFrame, self: PlayerState): CompassMark[] {
  const marks: CompassMark[] = frame.evac.map((zone) => ({
    id: `evac-${zone.id}`,
    bearing: bearingTo(self.x, self.z, zone.x, zone.z),
    label: 'Evac',
    tone: frame.t >= zone.opensAt ? 'evac' : 'amber',
  }))
  if (frame.slopzilla) {
    marks.push({
      id: 'slopzilla',
      bearing: bearingTo(self.x, self.z, frame.slopzilla.x, frame.slopzilla.z),
      label: 'Slop',
      tone: 'slop',
    })
  }
  return marks
}

/** How close Slopzilla is to falling over. */
function StaggerMeter({ slopzilla, now }: { slopzilla: SlopzillaState; now: number }) {
  const down = slopzilla.mode === 'staggered'
  return (
    <div className="mt-3 w-[min(20rem,58vw)]">
      <div className="mb-1.5 flex justify-between">
        <span className="label text-slop">Slopzilla</span>
        <span className={`label ${down ? 'text-evac' : ''}`}>
          {down
            ? `Down · hit him now · ${secondsLeft(slopzilla.staggerUntil, now)}s`
            : slopzilla.staggers > 0
              ? `Knocked down × ${slopzilla.staggers}`
              : 'Fill the bar to drop him'}
        </span>
      </div>
      <Meter value={down ? 1 : slopzilla.pressure} tone={down ? 'evac' : 'slop'} className="h-1" />
    </div>
  )
}

/** Top of the view during a round: compass, clock and Slopzilla's bar. */
export default function TopBar({
  frame,
  self,
  playing,
}: {
  frame: GameFrame
  self: PlayerState | null
  playing: boolean
}) {
  const seconds = secondsLeft(frame.phaseEndsAt, frame.t) ?? 0
  const rampage = frame.phase === 'rampage'
  const clockColor = seconds <= URGENT_SECONDS ? 'text-danger' : rampage ? 'text-amber' : ''

  return (
    <div className="absolute inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] flex flex-col items-center px-3">
      {playing && self ? <Compass marks={compassMarks(frame, self)} /> : null}

      <div className="mt-6 flex items-baseline gap-3 short:mt-5">
        <span className="label">{COUNTDOWN[frame.phase]}</span>
        <span className={`figure text-4xl ${clockColor}`}>{clockText(seconds)}</span>
      </div>
      <p className="label mt-1.5 text-bone/75 short:hidden">
        Round {frame.round}/{frame.totalRounds} · {cityName(frame.cityId)}
      </p>

      {rampage && frame.slopzilla ? (
        <StaggerMeter slopzilla={frame.slopzilla} now={frame.t} />
      ) : null}
      {playing ? (
        // The reminder of what to do shows as each phase starts, then gets out of the way.
        <p
          key={frame.phase}
          className="label mt-3 max-w-[90vw] animate-linger text-center leading-relaxed short:hidden"
        >
          {OBJECTIVE[frame.phase]}
        </p>
      ) : null}
    </div>
  )
}
