import type { BotBrain } from './bots'
import type { Rng } from './rng'
import type {
  Crate,
  DamageSource,
  EvacZone,
  GameEvent,
  Hazard,
  Phase,
  PlayerState,
  SlopzillaState,
} from './types'
import type { Building, World } from './world'

/** A player as the server tracks them: the public state plus private bookkeeping. */
export interface Player extends PlayerState {
  /** Seconds of movement the client may still send. Stops speed cheats. */
  budget: number
  nextFireAt: number
  nextTrickleAt: number
  lastHurtAt: number
  lastAttackerId: string | null
  /** How much Slopzilla wants this player. Grows with damage dealt, then fades. */
  aggro: number
  /** Fraction of a bounty point not yet paid out. */
  bountyRemainder: number
  brain: BotBrain | null
}

export interface Slopzilla extends SlopzillaState {
  /** Damage needed to fill the stagger bar right now. */
  threshold: number
  nextStompAt: number
  nextSpitAt: number
  nextRetargetAt: number
}

/** The slice of the match that Slopzilla and the bots are allowed to touch. */
export interface Sim {
  readonly world: World
  readonly rng: Rng
  readonly phase: Phase
  readonly phaseEndsAt: number | null
  readonly rampageStartedAt: number
  readonly crates: ReadonlyMap<number, Crate>
  readonly hazards: readonly Hazard[]
  readonly evac: readonly EvacZone[]
  readonly slopzilla: Slopzilla | null
  isDestroyed(buildingId: number): boolean
  /** Players who can be seen, hurt and hunted right now. */
  targets(): Player[]
  hurtPlayer(player: Player, amount: number, source: DamageSource, now: number): void
  destroyBuilding(building: Building): void
  addHazard(x: number, z: number, now: number): void
  emit(event: GameEvent): void
}

/** Can this player be seen, hurt and hunted? */
export function isTargetable(player: Player): boolean {
  return player.alive && !player.escaped && (player.isBot || player.connected)
}
