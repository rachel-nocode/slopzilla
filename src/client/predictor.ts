import { CONFIG } from '../sim/config'
import { lerp } from '../sim/geometry'
import { copyBody, createBody, stepBody, type Body } from '../sim/movement'
import type { InputCmd, PlayerState } from '../sim/types'
import type { IsDestroyed, World } from '../sim/world'
import type { ControlState } from './controls'

const STEP = 1 / CONFIG.net.INPUT_HZ
/** Corrections bigger than this are shown at once instead of being smoothed. */
const SNAP_DISTANCE = 4
/** Commands kept for replay while the server is silent. About two seconds. */
const MAX_PENDING = CONFIG.net.INPUT_HZ * 2

export interface PredictContext {
  world: World
  isDestroyed: IsDestroyed
  /** The player exists in the round and may move their body. */
  canMove: boolean
  /** Controls are ignored (briefing, results) but the body still settles. */
  frozen: boolean
}

/**
 * Moves the player's own body right away instead of waiting for the server.
 *
 * Every 1/30s it samples the controls, applies them locally and sends them.
 * When the server replies with where it thinks the player is, the predictor
 * rewinds to that and replays whatever the server has not seen yet.
 */
export class Predictor {
  private body: Body = createBody()
  private previous: Body = createBody()
  private pending: InputCmd[] = []
  private seq = 0
  private carry = 0
  /** Leftover error from the last correction, faded out over a few frames. */
  private errorX = 0
  private errorY = 0
  private errorZ = 0

  /** Advances by real time. Returns the commands to send to the server. */
  advance(dt: number, sample: () => ControlState, context: PredictContext): InputCmd[] {
    const produced: InputCmd[] = []
    this.carry = Math.min(this.carry + dt, CONFIG.net.MAX_BUDGET)

    while (this.carry >= STEP) {
      this.carry -= STEP
      const cmd: InputCmd = { ...sample(), seq: (this.seq += 1), dt: STEP }
      copyBody(this.body, this.previous)
      if (context.canMove) {
        stepBody(this.body, cmd, STEP, context.world, context.isDestroyed, context.frozen)
      }
      this.pending.push(cmd)
      produced.push(cmd)
    }

    const fade = Math.exp(-12 * dt)
    this.errorX *= fade
    this.errorY *= fade
    this.errorZ *= fade
    return produced
  }

  /** Takes the server's word for where the player is, then replays unseen input. */
  reconcile(server: PlayerState, context: PredictContext) {
    const guessX = this.body.x
    const guessY = this.body.y
    const guessZ = this.body.z

    this.pending = this.pending.filter((cmd) => cmd.seq > server.ack).slice(-MAX_PENDING)
    // A new connection restarts the server's count; never fall behind it.
    this.seq = Math.max(this.seq, server.ack)

    copyBody(server, this.body)
    if (context.canMove) {
      for (const cmd of this.pending) {
        stepBody(this.body, cmd, cmd.dt, context.world, context.isDestroyed, context.frozen)
      }
    }

    // Shift the drawn position by the size of the correction, then keep the
    // old on-screen spot as an error that fades. A right guess changes nothing.
    const shiftX = this.body.x - guessX
    const shiftY = this.body.y - guessY
    const shiftZ = this.body.z - guessZ
    this.previous.x += shiftX
    this.previous.y += shiftY
    this.previous.z += shiftZ
    this.errorX -= shiftX
    this.errorY -= shiftY
    this.errorZ -= shiftZ
    if (Math.hypot(this.errorX, this.errorY, this.errorZ) > SNAP_DISTANCE) this.snap()
  }

  /** Drops any smoothing, for a respawn or a new round. */
  snap() {
    this.errorX = 0
    this.errorY = 0
    this.errorZ = 0
  }

  /** Where to draw the player this frame. */
  position() {
    const blend = this.carry / STEP
    return {
      x: lerp(this.previous.x, this.body.x, blend) + this.errorX,
      y: lerp(this.previous.y, this.body.y, blend) + this.errorY,
      z: lerp(this.previous.z, this.body.z, blend) + this.errorZ,
    }
  }

  get stamina() {
    return this.body.stamina
  }
}
