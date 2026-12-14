import { describe, expect, it } from 'vitest'
import { CONFIG } from '../sim/config'
import { dist2d } from '../sim/geometry'
import { Harness } from '../sim/test-helpers'
import type { ControlState } from './controls'
import { Predictor, type PredictContext } from './predictor'

const FRAME = 1 / 60
const WALK = CONFIG.player.WALK_SPEED

/** A browser's predictor wired to a real match, with the bots out of the way. */
function setup() {
  const game = new Harness()
  const me = game.join('me')
  game.until('scavenge')
  game.parkBots()

  const predictor = new Predictor()
  const controls: ControlState = {
    mx: 0,
    mz: 0,
    yaw: me.yaw,
    pitch: 0,
    sprint: false,
    jump: false,
    fire: false,
  }
  const context = (): PredictContext => ({
    world: game.match.world,
    isDestroyed: game.match.isDestroyed,
    canMove: me.alive && !me.escaped,
    frozen: false,
  })
  const hearServer = () => predictor.reconcile({ ...me }, context())
  hearServer()

  /** Plays some time at 60 frames a second with the server answering at 20. */
  const play = (seconds: number, eachFrame?: () => void) => {
    for (let frame = 0; frame < Math.round(seconds / FRAME); frame += 1) {
      for (const cmd of predictor.advance(FRAME, () => controls, context())) {
        game.match.input(me.id, cmd, game.now)
      }
      if (frame % 3 === 2) {
        game.tick()
        hearServer()
      }
      eachFrame?.()
    }
  }
  const offBy = () => {
    const at = predictor.position()
    return dist2d(at.x, at.z, me.x, me.z)
  }
  return { game, me, predictor, controls, play, hearServer, offBy }
}

describe('predictor', () => {
  it('walks at once, smoothly, and agrees with the server', () => {
    const { me, predictor, controls, play, offBy } = setup()
    const start = predictor.position()
    controls.mz = 1

    let last = start
    let biggestStep = 0
    play(2, () => {
      const at = predictor.position()
      biggestStep = Math.max(biggestStep, dist2d(at.x, at.z, last.x, last.z))
      last = at
    })

    expect(dist2d(last.x, last.z, start.x, start.z)).toBeGreaterThan(WALK * 1.8)
    // Never more than a frame and a half of walking in one frame: no jolts.
    expect(biggestStep).toBeLessThan(WALK * FRAME * 1.5)
    // The server is only behind by the commands still on their way to it.
    expect(offBy()).toBeLessThan(WALK * 0.1)
    expect(me.ack).toBeGreaterThan(50)
  })

  it('eases into a small correction instead of jumping', () => {
    const { game, me, predictor, play, hearServer, offBy } = setup()
    const before = predictor.position()

    game.teleport(me, me.x + 1, me.z)
    hearServer()
    const after = predictor.position()
    expect(dist2d(after.x, after.z, before.x, before.z)).toBeLessThan(0.01)

    play(0.5)
    expect(offBy()).toBeLessThan(0.02)
  })

  it('jumps straight to a far correction, like a respawn', () => {
    const { game, me, hearServer, offBy } = setup()
    game.teleport(me, -me.x, -me.z)
    hearServer()
    expect(offBy()).toBeLessThan(0.01)
  })

  it('does not move a knocked-out player', () => {
    const { me, predictor, controls, play } = setup()
    const start = predictor.position()
    me.alive = false
    controls.mz = 1
    play(0.5)
    const at = predictor.position()
    expect(dist2d(at.x, at.z, start.x, start.z)).toBe(0)
  })
})
