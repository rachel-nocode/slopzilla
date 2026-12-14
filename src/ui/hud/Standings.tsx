import type { PlayerState } from '../../sim/types'
import { Tick } from './parts'

/** Everyone in the room, richest first. The server sends them in that order. */
export default function Standings({ players, selfId }: { players: PlayerState[]; selfId: string }) {
  return (
    <ul className="flex w-48 flex-col gap-1.5">
      {players.map((player) => {
        const out = !player.alive || !player.connected
        return (
          <li
            key={player.id}
            className={`flex items-center gap-2 ${player.id === selfId ? '' : 'opacity-75'} ${out ? 'opacity-40' : ''}`}
          >
            <Tick color={player.color} />
            <span className="figure flex-1 truncate text-base">{player.name}</span>
            {player.escaped ? <span className="label text-evac">Out</span> : null}
            {player.carrying > 0 ? (
              <span className="figure text-sm text-amber">+{player.carrying}</span>
            ) : null}
            <span className="figure w-9 text-right text-base">{player.banked}</span>
          </li>
        )
      })}
    </ul>
  )
}
