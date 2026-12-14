import { CONFIG } from '../../sim/config'
import type { CrateKind, PlayerState } from '../../sim/types'
import type { Pickup } from '../../store'
import { Key } from './parts'
import { TEXT, type Tone } from './tones'

const LOW_AMMO = CONFIG.weapon.TRICKLE_BELOW

const PICKUP_TEXT: Record<CrateKind, (value: number) => { text: string; tone: Tone }> = {
  supply: (value) => ({ text: `+${value}`, tone: 'amber' }),
  cache: (value) => ({ text: `+${value} cache`, tone: 'amber' }),
  drop: (value) => ({ text: `+${value} dropped pack`, tone: 'amber' }),
  ammo: () => ({ text: `+${CONFIG.loot.AMMO_CRATE} ammo`, tone: 'bone' }),
  medkit: () => ({ text: `+${CONFIG.loot.MEDKIT_HEAL} health`, tone: 'evac' }),
}

function Readout({
  label,
  value,
  tone,
  note,
  compact,
}: {
  label: string
  value: number
  tone: Tone
  note: string
  compact: boolean
}) {
  return (
    <div className="text-right">
      <p className="label text-dust">{label}</p>
      <p className={`figure mt-1 ${compact ? 'text-4xl' : 'text-6xl'} ${TEXT[tone]}`}>{value}</p>
      <p className="label mt-1.5 text-dust">{note}</p>
    </div>
  )
}

/** What the player holds: the pack on their back and the gun in their hands. */
export default function Loadout({
  self,
  pickup,
  compact,
}: {
  self: PlayerState
  pickup: Pickup | null
  compact: boolean
}) {
  const gained = pickup ? PICKUP_TEXT[pickup.kind](pickup.value) : null

  return (
    <div className="relative flex flex-col items-end gap-3">
      {gained && pickup ? (
        <p
          key={pickup.at}
          className={`figure absolute -top-8 right-0 animate-rise whitespace-nowrap text-2xl ${TEXT[gained.tone]}`}
        >
          {gained.text}
        </p>
      ) : null}

      <div className={`flex items-start ${compact ? 'gap-4' : 'gap-8'}`}>
        <Readout
          label="Carrying"
          value={self.carrying}
          tone={self.carrying > 0 ? 'amber' : 'bone'}
          note={`Banked ${self.banked}`}
          compact={compact}
        />
        <Readout
          label="Ammo"
          value={self.ammo}
          tone={self.ammo <= LOW_AMMO ? 'danger' : 'bone'}
          note="De-Slopper"
          compact={compact}
        />
      </div>

      {compact ? null : (
        <p className="label flex gap-3 text-dust/80">
          <span>
            Sprint <Key>Shift</Key>
          </span>
          <span>
            Jump <Key>Space</Key>
          </span>
        </p>
      )}
    </div>
  )
}
