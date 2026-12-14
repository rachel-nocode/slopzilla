import { CONFIG } from '../../sim/config'
import type { PlayerState } from '../../sim/types'
import { LOW_HEALTH } from './format'
import { Meter, Tick } from './parts'

function stateOf(self: PlayerState, shielded: boolean) {
  if (self.slowT > 0) return { text: 'Slimed', color: 'text-slop' }
  if (shielded) return { text: 'Shielded', color: 'text-breath' }
  if (self.winded) return { text: 'Winded', color: 'text-dust' }
  return null
}

/** The player's own name, health and breath. */
export default function Vitals({
  self,
  now,
  compact,
}: {
  self: PlayerState
  now: number
  compact: boolean
}) {
  const health = self.hp / CONFIG.player.MAX_HP
  const state = stateOf(self, now < self.shieldUntil)

  return (
    <div className={compact ? 'w-28' : 'w-52'}>
      <div className="mb-1.5 flex items-end justify-between gap-2">
        <p className={`figure flex items-center gap-2 truncate ${compact ? 'text-lg' : 'text-2xl'}`}>
          <Tick color={self.color} className={compact ? 'h-3.5 w-1' : 'h-5 w-1.5'} />
          {self.name}
        </p>
        <p className="figure text-lg text-dust">{Math.ceil(self.hp)}</p>
      </div>
      <Meter value={health} tone={health < LOW_HEALTH ? 'danger' : 'bone'} />
      <Meter value={self.stamina} tone={self.winded ? 'bone' : 'breath'} className="mt-1 h-[3px]" />
      <p className={`label mt-2 h-2.5 ${state?.color ?? ''}`}>{state?.text}</p>
    </div>
  )
}
