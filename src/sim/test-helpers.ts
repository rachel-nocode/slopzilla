import { CONFIG } from './config'
import { pitchToward, yawToward, type Vec3 } from './geometry'
import { Match } from './match'
import { createRng } from './rng'
import type { Player } from './state'
import type { GameEvent, InputCmd, Phase } from './types'
import { buildingAt } from './world'

export const TICK = CONFIG.time.TICK_MS

/** A match with a fake clock, so tests can fast-forward through a tour. */
export class Harness {
  now = 1_000_000
  seq = 0
  events: GameEvent[] = []
  readonly match: Match

  constructor(seed = 7) {
    this.match = new Match(this.now, createRng(seed))
  }

  join(id: string, name = id): Player {
    return this.match.join(id, name)
  }

  /** One server tick. Collects the events it produced. */
  tick() {
    this.now += TICK
    this.match.tick(this.now)
    this.events.push(...this.match.flush(this.now).events)
  }

  run(ms: number, eachTick?: () => void) {
    for (let elapsed = 0; elapsed < ms; elapsed += TICK) {
      eachTick?.()
      this.tick()
    }
  }

  /** Ticks until the match reaches a phase. Fails if it takes too long. */
  until(phase: Phase, eachTick?: () => void, limitMs = 200_000) {
    for (let elapsed = 0; elapsed < limitMs; elapsed += TICK) {
      if (this.match.phase === phase) return
      eachTick?.()
      this.tick()
    }
    throw new Error(`never reached ${phase}; stuck in ${this.match.phase}`)
  }

  /** Takes the bots out of play so a test has the city to itself. */
  parkBots() {
    for (const bot of this.match.players.filter((player) => player.isBot)) bot.alive = false
  }

  /** Sends one slice of controls for a human player. */
  send(player: Player, controls: Partial<InputCmd> = {}) {
    this.match.input(
      player.id,
      {
        seq: (this.seq += 1),
        dt: TICK / 1000,
        mx: 0,
        mz: 0,
        yaw: player.yaw,
        pitch: player.pitch,
        sprint: false,
        jump: false,
        fire: false,
        ...controls,
      },
      this.now,
    )
  }

  /** Controls that point a player's gun at a spot. */
  aimAt(player: Player, target: Vec3): Pick<InputCmd, 'yaw' | 'pitch'> {
    const eye = { x: player.x, y: player.y + CONFIG.player.EYE_HEIGHT, z: player.z }
    return {
      yaw: yawToward(player.x, player.z, target.x, target.z),
      pitch: pitchToward(eye, target),
    }
  }

  /** Moves a player straight to a spot, skipping the walk. */
  teleport(player: Player, x: number, z: number) {
    player.x = x
    player.z = z
    player.y = 0
    player.vy = 0
    player.kx = 0
    player.kz = 0
    player.grounded = true
  }

  eventsOf<K extends GameEvent['type']>(type: K) {
    return this.events.filter(
      (event): event is Extract<GameEvent, { type: K }> => event.type === type,
    )
  }

  /** The names of every rule a player's position breaks right now. */
  positionProblems(player: Player): string[] {
    const problems: string[] = []
    const { world } = this.match
    if (![player.x, player.y, player.z].every(Number.isFinite)) problems.push('not finite')
    if (Math.abs(player.x) > world.half || Math.abs(player.z) > world.half) {
      problems.push('out of bounds')
    }
    if (buildingAt(world, player.x, player.z, this.match.isDestroyed, -0.01)) {
      problems.push('inside a building')
    }
    return problems
  }
}
