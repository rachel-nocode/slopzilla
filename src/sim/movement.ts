import { CONFIG } from './config'
import { clamp, pushOutOfBox } from './geometry'
import type { IsDestroyed, World } from './world'

/**
 * Everything that decides where a player moves next.
 * The server and the player's own browser both run stepBody on this,
 * so it must hold no hidden state.
 */
export interface Body {
  x: number
  y: number
  z: number
  /** Upward speed. */
  vy: number
  /** Knockback speed, fading over time. */
  kx: number
  kz: number
  /** 0..1 sprint energy. */
  stamina: number
  /** True after running dry, until stamina partly refills. */
  winded: boolean
  /** Seconds of slop slowdown left. */
  slowT: number
  grounded: boolean
}

export interface MoveInput {
  /** Strafe: -1 left, +1 right. */
  mx: number
  /** -1 back, +1 forward. */
  mz: number
  yaw: number
  sprint: boolean
  jump: boolean
}

const P = CONFIG.player

export function createBody(x = 0, z = 0): Body {
  return {
    x,
    y: 0,
    z,
    vy: 0,
    kx: 0,
    kz: 0,
    stamina: 1,
    winded: false,
    slowT: 0,
    grounded: true,
  }
}

/** Copies only the Body fields, so richer objects can be used on either side. */
export function copyBody(from: Body, into: Body): Body {
  into.x = from.x
  into.y = from.y
  into.z = from.z
  into.vy = from.vy
  into.kx = from.kx
  into.kz = from.kz
  into.stamina = from.stamina
  into.winded = from.winded
  into.slowT = from.slowT
  into.grounded = from.grounded
  return into
}

function updateStamina(body: Body, sprinting: boolean, dt: number) {
  if (sprinting) {
    body.stamina = Math.max(0, body.stamina - dt / P.SPRINT_SECONDS)
    if (body.stamina === 0) body.winded = true
    return
  }
  body.stamina = Math.min(1, body.stamina + dt / P.STAMINA_REGEN_SECONDS)
  if (body.stamina >= P.WINDED_RECOVER) body.winded = false
}

/**
 * Advances a body by dt seconds.
 * A frozen body ignores its controls but still falls and slides to a stop.
 */
export function stepBody(
  body: Body,
  input: MoveInput,
  dt: number,
  world: World,
  isDestroyed: IsDestroyed,
  frozen = false,
): void {
  if (dt <= 0) return

  let strafe = frozen ? 0 : clamp(input.mx, -1, 1)
  let forward = frozen ? 0 : clamp(input.mz, -1, 1)
  const length = Math.hypot(strafe, forward)
  if (length > 1) {
    strafe /= length
    forward /= length
  }

  const sprinting = !frozen && input.sprint && length > 0.1 && !body.winded
  updateStamina(body, sprinting, dt)

  let speed = sprinting ? P.SPRINT_SPEED : P.WALK_SPEED
  if (body.slowT > 0) {
    speed *= P.SLIME_SLOW
    body.slowT = Math.max(0, body.slowT - dt)
  }

  const sin = Math.sin(input.yaw)
  const cos = Math.cos(input.yaw)
  const velocityX = (cos * strafe - sin * forward) * speed
  const velocityZ = (-sin * strafe - cos * forward) * speed

  body.x += (velocityX + body.kx) * dt
  body.z += (velocityZ + body.kz) * dt

  const fade = Math.exp(-P.KNOCKBACK_DAMPING * dt)
  body.kx *= fade
  body.kz *= fade
  if (Math.hypot(body.kx, body.kz) < 0.05) {
    body.kx = 0
    body.kz = 0
  }

  if (!frozen && input.jump && body.grounded) {
    body.vy = P.JUMP_SPEED
    body.grounded = false
  }
  if (!body.grounded) {
    body.vy -= P.GRAVITY * dt
    body.y += body.vy * dt
    if (body.y <= 0) {
      body.y = 0
      body.vy = 0
      body.grounded = true
    }
  }

  for (const building of world.buildings) {
    if (isDestroyed(building.id)) continue
    pushOutOfBox(body, P.RADIUS, building)
  }

  const edge = world.half - P.RADIUS
  body.x = clamp(body.x, -edge, edge)
  body.z = clamp(body.z, -edge, edge)
}
