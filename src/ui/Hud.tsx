import { useIsTouchDevice } from '../hooks/useIsTouchDevice'
import { CONFIG } from '../sim/config'
import { dist2d } from '../sim/geometry'
import { isLivePhase, type PlayerState } from '../sim/types'
import { useGameStore, type GameFrame } from '../store'
import { LOW_HEALTH, secondsLeft } from './hud/format'
import Loadout from './hud/Loadout'
import Reticle from './hud/Reticle'
import { Briefing, ControlsHelp, Lobby, Notice, Results } from './hud/Screens'
import Standings from './hud/Standings'
import TopBar from './hud/TopBar'
import Vitals from './hud/Vitals'
import Waypoints, { type Waypoint } from './hud/Waypoints'

/** How high over an escape point its marker floats, in metres. */
const WAYPOINT_HEIGHT = 3.2

function evacWaypoints(frame: GameFrame, self: PlayerState): Waypoint[] {
  return frame.evac
    .filter((zone) => dist2d(self.x, self.z, zone.x, zone.z) > zone.radius)
    .map((zone) => {
      const wait = secondsLeft(zone.opensAt, frame.t) ?? 0
      const metres = Math.round(dist2d(self.x, self.z, zone.x, zone.z))
      return {
        id: `evac-${zone.id}`,
        x: zone.x,
        y: WAYPOINT_HEIGHT,
        z: zone.z,
        letter: zone.label.charAt(0),
        note: wait > 0 ? `${zone.label} · opens ${wait}s` : `${zone.label} · ${metres} m`,
        tone: wait > 0 ? 'amber' : 'evac',
      }
    })
}

/** The one message in the lower middle of the view, if the moment calls for one. */
function StatusNotice({
  frame,
  self,
  needsClick,
  isTouch,
}: {
  frame: GameFrame
  self: PlayerState | null
  needsClick: boolean
  isTouch: boolean
}) {
  if (!self) return <Notice title="Watching">You join at the next round.</Notice>
  if (self.escaped) {
    return (
      <Notice title="You got out" color="text-evac">
        Your supplies are banked. Watching the rest.
      </Notice>
    )
  }
  if (!self.alive) {
    const seconds = secondsLeft(self.respawnAt, frame.t)
    return (
      <Notice title="Knocked out" color="text-danger">
        {seconds != null ? `Back in ${seconds}s · ` : ''}You dropped what you were carrying.
      </Notice>
    )
  }
  if (needsClick) {
    return (
      <Notice title="Click to play">
        <ControlsHelp isTouch={isTouch} />
      </Notice>
    )
  }
  return null
}

/**
 * Everything drawn over the 3D view. During a round it stays out of the
 * way: a compass and clock up top, vitals bottom left, pack and ammo bottom
 * right. Between rounds a full screen takes over.
 */
export default function Hud() {
  const isTouch = useIsTouchDevice()
  const frame = useGameStore((state) => state.frame)
  const selfId = useGameStore((state) => state.playerId)
  const pointerLocked = useGameStore((state) => state.pointerLocked)
  const hitAt = useGameStore((state) => state.hitAt)
  const hitWasHead = useGameStore((state) => state.hitWasHead)
  const hurtAt = useGameStore((state) => state.hurtAt)
  const pickup = useGameStore((state) => state.pickup)
  const error = useGameStore((state) => state.error)

  if (!frame) {
    return error ? (
      <p className="hud label pointer-events-none absolute inset-x-0 bottom-8 z-10 text-center">
        {error}
      </p>
    ) : null
  }

  const self = frame.players.find((player) => player.id === selfId) ?? null
  const live = isLivePhase(frame.phase)
  const playing = live && self != null && self.alive && !self.escaped
  // A phone's bottom corners belong to the thumbs. Held sideways, the readouts
  // take the top corners; held upright, they sit just above the controls.
  const corner = isTouch ? 'top-3 portrait:top-auto portrait:bottom-40' : 'bottom-6'
  const left = isTouch ? 'left-[max(0.75rem,env(safe-area-inset-left))]' : 'left-6'
  const right = isTouch ? 'right-[max(0.75rem,env(safe-area-inset-right))]' : 'right-6'

  return (
    <div className="hud pointer-events-none absolute inset-0 z-10 select-none">
      {playing && self.slowT > 0 ? <div className="edge-slime absolute inset-0" /> : null}
      {playing && self.hp / CONFIG.player.MAX_HP < LOW_HEALTH ? (
        <div className="edge-hurt absolute inset-0 animate-throb" />
      ) : null}
      {hurtAt > 0 ? <div key={hurtAt} className="edge-hurt absolute inset-0 animate-flash" /> : null}

      {live ? <div className="scrim-top absolute inset-x-0 top-0 h-44" /> : null}
      {playing ? <Waypoints points={evacWaypoints(frame, self)} /> : null}
      {playing ? <Reticle hitAt={hitAt} hitWasHead={hitWasHead} extract={self.extract} /> : null}

      {live ? <TopBar frame={frame} self={self} playing={playing} /> : null}
      {live && !isTouch ? (
        <div className="absolute right-6 top-5">
          <Standings players={frame.players} selfId={selfId} />
        </div>
      ) : null}
      {live && self && !self.escaped ? (
        <>
          <div className={`absolute ${corner} ${left}`}>
            <Vitals self={self} now={frame.t} compact={isTouch} />
          </div>
          <div className={`absolute ${corner} ${right}`}>
            <Loadout self={self} pickup={pickup} compact={isTouch} />
          </div>
        </>
      ) : null}

      {frame.phase === 'lobby' ? <Lobby frame={frame} isTouch={isTouch} /> : null}
      {frame.phase === 'briefing' ? <Briefing frame={frame} isTouch={isTouch} /> : null}
      {frame.phase === 'results' || frame.phase === 'tour-end' ? (
        <Results frame={frame} selfId={selfId} />
      ) : null}
      {live ? (
        <StatusNotice
          frame={frame}
          self={self}
          needsClick={playing && !pointerLocked && !isTouch}
          isTouch={isTouch}
        />
      ) : null}
    </div>
  )
}
