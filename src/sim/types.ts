import type { Body, MoveInput } from './movement'

export type Phase =
  | 'lobby'
  | 'briefing'
  | 'scavenge'
  | 'rampage'
  | 'results'
  | 'tour-end'

/** True while a round is being played, not before or between rounds. */
export function isLivePhase(phase: Phase): boolean {
  return phase === 'scavenge' || phase === 'rampage'
}

/** One slice of a player's controls. */
export interface InputCmd extends MoveInput {
  /** Counts up by one per command, so the server can say which it has applied. */
  seq: number
  /** Seconds this command covers. */
  dt: number
  pitch: number
  fire: boolean
}

export interface PlayerState extends Body {
  id: string
  name: string
  color: string
  isBot: boolean
  connected: boolean
  yaw: number
  pitch: number
  /** The last InputCmd.seq the server applied. */
  ack: number
  hp: number
  ammo: number
  alive: boolean
  /** Server time of the next respawn, while knocked out. */
  respawnAt: number | null
  /** Server time until which the player cannot be hurt. */
  shieldUntil: number
  escaped: boolean
  /** 0..1 progress toward escaping while standing in an evac zone. */
  extract: number
  /** Supplies held right now. Lost if knocked out or left behind. */
  carrying: number
  /** Points safe for the whole tour. */
  banked: number
  /** Points banked this round. */
  roundBanked: number
  /** Damage dealt to Slopzilla this round. */
  damage: number
  /** Players knocked out this tour. */
  knockouts: number
}

export type CrateKind = 'supply' | 'cache' | 'ammo' | 'medkit' | 'drop'

export interface Crate {
  id: number
  kind: CrateKind
  x: number
  z: number
  /** Points for supply, cache and drop. Zero for ammo and medkits. */
  value: number
}

export interface SlopzillaState {
  x: number
  z: number
  yaw: number
  mode: 'hunting' | 'staggered'
  /** 0..1 stagger bar. Full means he goes down. */
  pressure: number
  staggers: number
  /** Server time he gets back up, while staggered. */
  staggerUntil: number
  targetId: string | null
  /** Speed multiplier that grows as the rampage goes on. */
  enrage: number
}

/** A slop glob in the air. It lands on (x, z) at landsAt. */
export interface Hazard {
  id: number
  x: number
  z: number
  radius: number
  firedAt: number
  landsAt: number
}

export interface EvacZone {
  id: number
  label: string
  x: number
  z: number
  radius: number
  opensAt: number
}

export type ShotHit = 'none' | 'world' | 'player' | 'slopzilla' | 'head'
export type DamageSource = string | 'slopzilla'
export type Tone = 'info' | 'warning' | 'success' | 'chaos'

/** Things that happened since the last snapshot. Used for effects and the feed. */
export type GameEvent =
  | {
      type: 'shot'
      by: string
      from: [number, number, number]
      to: [number, number, number]
      hit: ShotHit
      targetId?: string
    }
  | { type: 'pickup'; by: string; kind: CrateKind; value: number }
  | { type: 'knockout'; id: string; by: DamageSource; dropped: number }
  | { type: 'respawn'; id: string }
  | { type: 'escape'; id: string; amount: number }
  | { type: 'stomp'; x: number; z: number }
  | { type: 'splash'; x: number; z: number; radius: number }
  | { type: 'stagger'; by: string }
  | { type: 'crush'; building: number }
  | { type: 'announce'; text: string; tone: Tone }

export interface Snapshot {
  /** Server clock when this was built. */
  t: number
  tick: number
  phase: Phase
  phaseEndsAt: number | null
  lobbyCountdownAt: number | null
  round: number
  totalRounds: number
  tourCities: string[]
  cityId: string | null
  /** Seed for generateWorld. Zero when there is no city. */
  seed: number
  players: PlayerState[]
  /** Goes up whenever crates or destroyed buildings change. */
  rev: number
  /** Present only when rev changed, and in the first snapshot a client gets. */
  crates?: Crate[]
  destroyed?: number[]
  slopzilla: SlopzillaState | null
  hazards: Hazard[]
  evac: EvacZone[]
  events: GameEvent[]
  winnerId: string | null
  humanCount: number
}
