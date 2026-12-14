import { useEffect, useRef, type ReactNode } from 'react'
import { controls } from '../client/controls'
import { CITIES } from '../data/cities'
import { useIsTouchDevice } from '../hooks/useIsTouchDevice'
import { formatRoomLabel } from '../multiplayer/matchmaking'
import { CONFIG } from '../sim/config'
import { dist2d, yawToward } from '../sim/geometry'
import type { EvacZone, Phase, PlayerState, SlopzillaState } from '../sim/types'
import { useGameStore, type GameFrame } from '../store'

/**
 * A plain, working HUD. It shows every number the game has and nothing more;
 * the real visual design replaces this file.
 */

const PHASE_LABELS: Record<Phase, string> = {
  lobby: 'Lobby',
  briefing: 'Get ready',
  scavenge: 'Grab supplies',
  rampage: 'Slopzilla is here',
  results: 'Round over',
  'tour-end': 'Final scores',
}

const PHASE_HINTS: Partial<Record<Phase, string>> = {
  scavenge: 'Walk over crates to collect them. Slopzilla arrives when the timer runs out.',
  rampage: 'Shoot Slopzilla to slow him. Stand in an evac zone to keep your supplies.',
}

const PANEL = 'rounded-md bg-black/65 px-3 py-2 text-white'
const LABEL = 'text-[10px] uppercase tracking-widest text-white/60'

function secondsLeft(endsAt: number | null, now: number) {
  return endsAt == null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000))
}

function Bar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-sm bg-white/15">
      <div
        className={`h-full ${color}`}
        style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }}
      />
    </div>
  )
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-16">
      <p className={LABEL}>{label}</p>
      <div className="mt-1 text-lg font-semibold tabular-nums leading-none">{children}</div>
    </div>
  )
}

function TopBar({ frame }: { frame: GameFrame }) {
  const city = CITIES.find((item) => item.id === frame.cityId)
  const seconds = secondsLeft(
    frame.phase === 'lobby' ? frame.lobbyCountdownAt : frame.phaseEndsAt,
    frame.t,
  )
  return (
    <div className={`${PANEL} text-center`}>
      <p className={LABEL}>
        {frame.round > 0
          ? `Round ${frame.round}/${frame.totalRounds} · ${city?.name ?? 'City'}`
          : 'Slopzilla'}
      </p>
      <p className="text-base font-semibold">
        {PHASE_LABELS[frame.phase]}
        {seconds != null ? <span className="ml-2 tabular-nums">{seconds}s</span> : null}
      </p>
    </div>
  )
}

function StaggerBar({ slopzilla, now }: { slopzilla: SlopzillaState; now: number }) {
  const down = slopzilla.mode === 'staggered'
  return (
    <div className={`${PANEL} w-64`}>
      <p className={LABEL}>
        {down
          ? `Slopzilla is down · ${secondsLeft(slopzilla.staggerUntil, now)}s`
          : `Knock him down · ${slopzilla.staggers} so far`}
      </p>
      <div className="mt-1">
        <Bar value={down ? 1 : slopzilla.pressure} color={down ? 'bg-emerald-400' : 'bg-orange-400'} />
      </div>
    </div>
  )
}

/** An arrow that keeps pointing at a spot as the player turns. */
function Pointer({ bearing }: { bearing: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const spin = () => {
      raf = requestAnimationFrame(spin)
      if (ref.current) ref.current.style.transform = `rotate(${controls.yaw - bearing}rad)`
    }
    spin()
    return () => cancelAnimationFrame(raf)
  }, [bearing])
  return (
    <span ref={ref} className="inline-block w-4 text-center">
      ↑
    </span>
  )
}

function EvacList({ zones, self, now }: { zones: EvacZone[]; self: PlayerState; now: number }) {
  return (
    <div className={`${PANEL} text-sm`}>
      {zones.map((zone) => {
        const wait = secondsLeft(zone.opensAt, now) ?? 0
        return (
          <p key={zone.id} className="flex items-center gap-2 tabular-nums">
            <Pointer bearing={yawToward(self.x, self.z, zone.x, zone.z)} />
            <span className="font-semibold">Evac {zone.label}</span>
            <span>{Math.round(dist2d(self.x, self.z, zone.x, zone.z))} m</span>
            <span className={wait > 0 ? 'text-amber-300' : 'text-emerald-300'}>
              {wait > 0 ? `opens in ${wait}s` : 'open'}
            </span>
          </p>
        )
      })}
    </div>
  )
}

function StatusStrip({ self }: { self: PlayerState }) {
  return (
    <div className={`${PANEL} flex items-end gap-4`}>
      <div className="w-28">
        <p className={LABEL}>Health {Math.ceil(self.hp)}</p>
        <div className="mt-1">
          <Bar value={self.hp / CONFIG.player.MAX_HP} color="bg-red-400" />
        </div>
        <p className={`${LABEL} mt-2`}>{self.slowT > 0 ? 'Slimed' : 'Sprint'}</p>
        <div className="mt-1">
          <Bar value={self.stamina} color={self.winded ? 'bg-white/40' : 'bg-sky-400'} />
        </div>
      </div>
      <Stat label="Ammo">{self.ammo}</Stat>
      <Stat label="Carrying">{self.carrying}</Stat>
      <Stat label="Banked">{self.banked}</Stat>
    </div>
  )
}

function Scoreboard({ players, selfId }: { players: PlayerState[]; selfId: string }) {
  return (
    <table className={`${PANEL} hidden text-xs tabular-nums md:table`}>
      <tbody>
        {players.map((player) => (
          <tr key={player.id} className={player.id === selfId ? 'font-bold' : 'text-white/80'}>
            <td className="pr-3">
              <span style={{ color: player.color }}>■</span> {player.name}
              {player.escaped ? ' ✓' : ''}
            </td>
            <td className="pr-3 text-right">{player.banked}</td>
            <td className="text-right text-white/60">+{player.carrying}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Standings({ players, selfId }: { players: PlayerState[]; selfId: string }) {
  return (
    <table className="mt-3 w-full text-left text-sm tabular-nums">
      <thead className={LABEL}>
        <tr>
          <th className="pr-4 font-normal">Player</th>
          <th className="pr-4 text-right font-normal">This round</th>
          <th className="pr-4 text-right font-normal">Total</th>
          <th className="pr-4 text-right font-normal">Damage</th>
          <th className="text-right font-normal">Knockouts</th>
        </tr>
      </thead>
      <tbody>
        {players.map((player) => (
          <tr key={player.id} className={player.id === selfId ? 'font-bold' : ''}>
            <td className="pr-4">{player.name}</td>
            <td className="pr-4 text-right">+{player.roundBanked}</td>
            <td className="pr-4 text-right">{player.banked}</td>
            <td className="pr-4 text-right">{Math.round(player.damage)}</td>
            <td className="text-right">{player.knockouts}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={`${PANEL} max-w-lg px-5 py-4 text-center`}>
      <p className="text-xl font-semibold">{title}</p>
      {children ? <div className="mt-2 text-sm text-white/80">{children}</div> : null}
    </div>
  )
}

/** The one big message in the middle of the screen, if the moment calls for one. */
function CenterNotice({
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
  const partyRoomId = useGameStore((state) => state.partyRoomId)
  const selfId = self?.id ?? ''
  const controlsHelp = isTouch
    ? 'Left stick to move, push it all the way to sprint. Drag to look. Buttons to fire and jump.'
    : 'WASD to move, mouse to look, click to fire, Shift to sprint, Space to jump.'

  switch (frame.phase) {
    case 'lobby': {
      const seconds = secondsLeft(frame.lobbyCountdownAt, frame.t)
      return (
        <Notice title={seconds != null ? `Starting in ${seconds}s` : 'Waiting for players'}>
          <p>
            Collect supplies, shoot Slopzilla, and escape before he flattens you. Other players
            can shoot you to steal your supplies.
          </p>
          <p className="mt-2">{controlsHelp}</p>
          <p className="mt-2 text-white/60">
            {frame.players.length} in the room · {formatRoomLabel(partyRoomId)}
          </p>
        </Notice>
      )
    }
    case 'briefing':
      return <Notice title="Get ready">{controlsHelp}</Notice>
    case 'results':
      return (
        <Notice title={`Round ${frame.round} results`}>
          <Standings players={frame.players} selfId={selfId} />
        </Notice>
      )
    case 'tour-end': {
      const winner = frame.players.find((player) => player.id === frame.winnerId)
      return (
        <Notice title={winner ? `${winner.id === selfId ? 'You win' : `${winner.name} wins`}!` : 'Tour over'}>
          <Standings players={frame.players} selfId={selfId} />
        </Notice>
      )
    }
    default:
      break
  }

  if (!self) return <Notice title="Watching">You join at the next round.</Notice>
  if (self.escaped) {
    return <Notice title="You escaped!">Your supplies are safe. Watching the rest.</Notice>
  }
  if (!self.alive) {
    const seconds = secondsLeft(self.respawnAt, frame.t)
    return (
      <Notice title="Knocked out">
        {seconds != null ? `Back in ${seconds}s. ` : ''}You dropped what you were carrying.
      </Notice>
    )
  }
  if (needsClick) return <Notice title="Click to play">{controlsHelp}</Notice>
  return null
}

function Crosshair({ hitAt, hitWasHead }: { hitAt: number; hitWasHead: boolean }) {
  return (
    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
      <div className="h-1.5 w-1.5 rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.7)]" />
      {hitAt > 0 ? (
        <div
          key={hitAt}
          className={`hud-flash absolute -inset-2.5 rounded-full border-2 ${
            hitWasHead ? 'border-red-400' : 'border-white'
          }`}
        />
      ) : null}
    </div>
  )
}

export default function Hud() {
  const isTouch = useIsTouchDevice()
  const frame = useGameStore((state) => state.frame)
  const selfId = useGameStore((state) => state.playerId)
  const pointerLocked = useGameStore((state) => state.pointerLocked)
  const hitAt = useGameStore((state) => state.hitAt)
  const hitWasHead = useGameStore((state) => state.hitWasHead)
  const hurtAt = useGameStore((state) => state.hurtAt)
  const error = useGameStore((state) => state.error)

  if (!frame) {
    return error ? (
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
        <Notice title={error} />
      </div>
    ) : null
  }

  const self = frame.players.find((player) => player.id === selfId) ?? null
  const live = frame.phase === 'scavenge' || frame.phase === 'rampage'
  const playing = live && self != null && self.alive && !self.escaped
  const hint = PHASE_HINTS[frame.phase]

  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      {hurtAt > 0 ? (
        <div key={hurtAt} className="hud-flash absolute inset-0 bg-red-600/35" />
      ) : null}
      {playing ? <Crosshair hitAt={hitAt} hitWasHead={hitWasHead} /> : null}

      <div className="absolute inset-x-0 top-3 flex flex-col items-center gap-2 px-3">
        <TopBar frame={frame} />
        {frame.phase === 'rampage' && frame.slopzilla ? (
          <StaggerBar slopzilla={frame.slopzilla} now={frame.t} />
        ) : null}
        {playing && frame.evac.length > 0 ? (
          <EvacList zones={frame.evac} self={self} now={frame.t} />
        ) : null}
        {playing && hint ? <p className="text-center text-xs text-white/80">{hint}</p> : null}
      </div>

      {frame.phase !== 'lobby' ? (
        <div className="absolute right-3 top-3">
          <Scoreboard players={frame.players} selfId={selfId} />
        </div>
      ) : null}

      <div className="absolute inset-0 flex items-center justify-center px-4">
        <CenterNotice
          frame={frame}
          self={self}
          needsClick={playing && !pointerLocked && !isTouch}
          isTouch={isTouch}
        />
      </div>

      {playing && self.extract > 0 ? (
        <div className={`${PANEL} absolute left-1/2 top-[58%] w-56 -translate-x-1/2 text-center`}>
          <p className={LABEL}>Escaping · stay in the zone</p>
          <div className="mt-1">
            <Bar value={self.extract} color="bg-emerald-400" />
          </div>
        </div>
      ) : null}

      {self && frame.phase !== 'lobby' ? (
        <div
          className={`absolute inset-x-0 bottom-4 flex justify-center px-3 ${isTouch ? 'portrait:bottom-40' : ''}`}
        >
          <StatusStrip self={self} />
        </div>
      ) : null}
    </div>
  )
}
