import type { ReactNode } from 'react'
import { formatRoomLabel } from '../../multiplayer/matchmaking'
import { CONFIG } from '../../sim/config'
import type { PlayerState } from '../../sim/types'
import { useGameStore, type GameFrame } from '../../store'
import { cityName, secondsLeft } from './format'
import { Enter, Key, Tick, Wordmark } from './parts'

const STEPS = [
  ['Grab', 'Walk over crates to fill your pack.'],
  ['Shoot', 'Hit Slopzilla to slow him. Fill his bar and he falls over.'],
  ['Escape', 'Stand in an evac point to bank what you carry.'],
]

export function ControlsHelp({ isTouch }: { isTouch: boolean }) {
  if (isTouch) {
    return (
      <p className="label leading-relaxed text-dust">
        Left stick moves · push it far to sprint · drag to look · buttons fire and jump
      </p>
    )
  }
  return (
    <p className="label flex flex-wrap gap-x-4 gap-y-1.5 text-dust">
      <span>Move <Key>WASD</Key></span>
      <span>Look <Key>Mouse</Key></span>
      <span>Fire <Key>Click</Key></span>
      <span>Sprint <Key>Shift</Key></span>
      <span>Jump <Key>Space</Key></span>
    </p>
  )
}

/** The waiting room, laid over the city with Slopzilla standing in it. */
export function Lobby({ frame, isTouch }: { frame: GameFrame; isTouch: boolean }) {
  const partyRoomId = useGameStore((state) => state.partyRoomId)
  const seconds = secondsLeft(frame.lobbyCountdownAt, frame.t)

  return (
    <div className="scrim-left absolute inset-0 flex flex-col justify-center px-6 sm:px-14">
      <div className="max-w-xl">
        <Enter>
          <p className="label text-amber">Evacuation notice · {formatRoomLabel(partyRoomId)}</p>
        </Enter>
        <Enter step={1} className="mt-3">
          <Wordmark />
          <div className="tape mt-3 w-40" />
        </Enter>

        <Enter step={2} className="mt-6 flex flex-col gap-2.5 short:mt-3 short:gap-1">
          {STEPS.map(([name, text], index) => (
            <p key={name} className="flex items-baseline gap-3 text-xs leading-relaxed">
              <span className="figure w-4 text-xl text-amber">{index + 1}</span>
              <span className="figure w-16 text-xl">{name}</span>
              <span className="flex-1 text-bone/85">{text}</span>
            </p>
          ))}
          <p className="pl-7 text-xs leading-relaxed text-dust short:hidden">
            Get knocked out and you drop the lot. Other players can shoot you for it.
          </p>
        </Enter>

        <Enter step={3} className="mt-7 short:mt-4">
          <p className="figure text-5xl short:text-3xl">
            {seconds != null ? (
              <>
                Starts in <span className="text-amber">{seconds}</span>
              </>
            ) : (
              'Waiting for players'
            )}
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {frame.players.map((player) => (
              <li key={player.id} className="figure flex items-center gap-1.5 text-base">
                <Tick color={player.color} />
                {player.name}
              </li>
            ))}
          </ul>
        </Enter>

        <Enter step={4} className="mt-6 short:hidden">
          <ControlsHelp isTouch={isTouch} />
        </Enter>
      </div>
    </div>
  )
}

/** A few seconds to look at the new city before the round starts. */
export function Briefing({ frame, isTouch }: { frame: GameFrame; isTouch: boolean }) {
  const seconds = secondsLeft(frame.phaseEndsAt, frame.t)
  return (
    <div className="scrim-center absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
      <Enter>
        <p className="label text-amber">
          Round {frame.round} of {frame.totalRounds}
        </p>
      </Enter>
      <Enter step={1} className="mt-3 flex flex-col items-center">
        <h2 className="figure title-xl font-black">{cityName(frame.cityId)}</h2>
        <div className="tape mt-3 w-40" />
      </Enter>
      <Enter step={2} className="mt-6 max-w-md short:mt-3">
        <p className="text-xs leading-relaxed text-bone/90">
          You have {CONFIG.time.SCAVENGE_MS / 1000} seconds to grab supplies before Slopzilla lands.
        </p>
        <div className="mt-4 flex justify-center">
          <ControlsHelp isTouch={isTouch} />
        </div>
      </Enter>
      <Enter step={3} className="mt-7 short:mt-3">
        <p className="figure text-4xl">
          Go in <span className="text-amber">{seconds ?? 0}</span>
        </p>
      </Enter>
    </div>
  )
}

const COLUMNS = 'grid grid-cols-[1.5rem_minmax(0,1fr)_3.5rem_3.5rem_3.5rem_2.5rem] items-baseline gap-x-3'

function ScoreTable({ players, selfId }: { players: PlayerState[]; selfId: string }) {
  return (
    <div className="mt-6 w-full short:mt-3">
      <div className={`${COLUMNS} label border-b border-bone/25 pb-2 text-dust`}>
        <span />
        <span>Player</span>
        <span className="text-right">Round</span>
        <span className="text-right">Total</span>
        <span className="text-right">Damage</span>
        <span className="text-right">KOs</span>
      </div>
      {players.map((player, index) => (
        <div
          key={player.id}
          className={`${COLUMNS} figure border-b border-bone/10 py-1.5 text-xl short:py-0.5 short:text-base ${
            player.id === selfId ? '' : 'text-dust'
          }`}
        >
          <span className="text-base text-dust">{index + 1}</span>
          <span className="flex items-center gap-2 truncate">
            <Tick color={player.color} />
            {player.name}
          </span>
          <span className="text-right text-amber">+{player.roundBanked}</span>
          <span className="text-right text-2xl text-bone short:text-lg">{player.banked}</span>
          <span className="text-right">{Math.round(player.damage)}</span>
          <span className="text-right">{player.knockouts}</span>
        </div>
      ))}
    </div>
  )
}

/** The scores after a round, or after the whole tour. */
export function Results({ frame, selfId }: { frame: GameFrame; selfId: string }) {
  const tourOver = frame.phase === 'tour-end'
  const winner = frame.players.find((player) => player.id === frame.winnerId)
  const seconds = secondsLeft(frame.phaseEndsAt, frame.t) ?? 0
  const title = !tourOver
    ? cityName(frame.cityId)
    : !winner
      ? 'Tour over'
      : winner.id === selfId
        ? 'You win'
        : `${winner.name} wins`

  return (
    <div className="scrim-center absolute inset-0 flex items-center justify-center px-4">
      <div className="flex w-full max-w-xl flex-col items-center">
        <Enter>
          <p className="label text-amber">
            {tourOver ? 'Final scores' : `Round ${frame.round} of ${frame.totalRounds} · Results`}
          </p>
        </Enter>
        <Enter step={1} className="mt-3 flex flex-col items-center text-center">
          <h2 className="figure title-lg font-black">{title}</h2>
          <div className="tape mt-3 w-40" />
        </Enter>
        <Enter step={2} className="w-full">
          <ScoreTable players={frame.players} selfId={selfId} />
        </Enter>
        <Enter step={3} className="mt-5 short:mt-3">
          <p className="label text-dust">
            {tourOver ? 'New tour' : frame.round < frame.totalRounds ? 'Next city' : 'Final scores'} in{' '}
            {seconds}s
          </p>
        </Enter>
      </div>
    </div>
  )
}

/** A short message low in the view: knocked out, escaped, click to play. */
export function Notice({
  title,
  color = '',
  children,
}: {
  title: string
  color?: string
  children?: ReactNode
}) {
  return (
    <div className="scrim-spot absolute inset-x-0 top-[50%] mx-auto flex max-w-2xl flex-col items-center px-6 py-12 text-center">
      <p className={`figure animate-enter text-5xl font-black ${color}`}>{title}</p>
      {children ? <div className="label mt-3 max-w-md leading-relaxed text-bone">{children}</div> : null}
    </div>
  )
}
