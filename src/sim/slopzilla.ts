import { CONFIG } from './config'
import {
  aimDirection,
  circleTouchesBox,
  clamp,
  dist2d,
  lerp,
  rayCylinder,
  raySphere,
  wrapAngle,
  yawToward,
  type Vec3,
} from './geometry'
import { pick, randRange, type Rng } from './rng'
import type { Player, Sim, Slopzilla } from './state'
import type { Hazard, SlopzillaState } from './types'

const S = CONFIG.slopzilla

/** He walks in from a random side of the city. */
export function createSlopzilla(rng: Rng, playerCount: number, now: number): Slopzilla {
  const angle = Math.floor(rng() * 4) * (Math.PI / 2) + randRange(rng, -0.4, 0.4)
  const x = Math.cos(angle) * S.SPAWN_DISTANCE
  const z = Math.sin(angle) * S.SPAWN_DISTANCE
  return {
    x,
    z,
    yaw: yawToward(x, z, 0, 0),
    mode: 'hunting',
    pressure: 0,
    staggers: 0,
    staggerUntil: 0,
    targetId: null,
    enrage: 1,
    threshold:
      S.STAGGER_BASE * (1 + S.STAGGER_PER_EXTRA_PLAYER * Math.max(0, playerCount - 1)),
    nextStompAt: now,
    nextSpitAt: now + S.SPIT_COOLDOWN_MS,
    nextRetargetAt: now,
  }
}

/** Centre of his head: the weak spot. */
export function slopzillaHead(slopzilla: SlopzillaState): Vec3 {
  const facing = aimDirection(slopzilla.yaw, 0)
  return {
    x: slopzilla.x + facing.x * S.HEAD_FORWARD,
    y: S.HEAD_HEIGHT,
    z: slopzilla.z + facing.z * S.HEAD_FORWARD,
  }
}

/** Where a shot hits him, if it does. */
export function raySlopzilla(
  origin: Vec3,
  direction: Vec3,
  slopzilla: SlopzillaState,
): { distance: number; head: boolean } | null {
  const head = raySphere(origin, direction, slopzillaHead(slopzilla), S.HEAD_RADIUS)
  const body = rayCylinder(
    origin,
    direction,
    slopzilla.x,
    slopzilla.z,
    S.BODY_RADIUS,
    0,
    S.BODY_HEIGHT,
  )
  if (head != null && (body == null || head <= body)) {
    return { distance: head, head: true }
  }
  return body == null ? null : { distance: body, head: false }
}

/**
 * Adds damage to the stagger bar.
 * Returns true when this hit knocks him down.
 */
export function pressSlopzilla(slopzilla: Slopzilla, damage: number, now: number): boolean {
  if (slopzilla.mode === 'staggered') return false
  slopzilla.pressure += damage / slopzilla.threshold
  if (slopzilla.pressure < 1) return false

  slopzilla.pressure = 1
  slopzilla.mode = 'staggered'
  slopzilla.staggerUntil = now + S.STAGGER_MS
  slopzilla.staggers += 1
  slopzilla.threshold *= S.STAGGER_GROWTH
  return true
}

function distanceTo(slopzilla: Slopzilla, player: Player) {
  return dist2d(slopzilla.x, slopzilla.z, player.x, player.z)
}

/** He goes for whoever hurts him most, carries the most, and stands closest. */
function pickTarget(slopzilla: Slopzilla, targets: Player[]): Player | null {
  let best: Player | null = null
  let bestThreat = -Infinity
  for (const player of targets) {
    const nearness = 1 - Math.min(1, distanceTo(slopzilla, player) / S.SPIT_MAX_RANGE)
    const threat =
      player.aggro + player.carrying * S.THREAT_PER_CARRY + nearness * S.THREAT_NEAR
    if (threat > bestThreat) {
      bestThreat = threat
      best = player
    }
  }
  return best
}

function chase(slopzilla: Slopzilla, targets: Player[], now: number, dt: number) {
  let target = targets.find((player) => player.id === slopzilla.targetId) ?? null
  if (!target || now >= slopzilla.nextRetargetAt) {
    target = pickTarget(slopzilla, targets)
    slopzilla.targetId = target?.id ?? null
    slopzilla.nextRetargetAt = now + S.RETARGET_MS
  }

  // With nobody left to hunt he heads downtown.
  const goalX = target?.x ?? 0
  const goalZ = target?.z ?? 0
  const distance = dist2d(slopzilla.x, slopzilla.z, goalX, goalZ)
  if (distance < 1) return

  const turn = wrapAngle(yawToward(slopzilla.x, slopzilla.z, goalX, goalZ) - slopzilla.yaw)
  const maxTurn = S.TURN_RATE * dt
  slopzilla.yaw = wrapAngle(slopzilla.yaw + clamp(turn, -maxTurn, maxTurn))

  // He only walks the way he faces, so a sharp turn makes him stall.
  const facing = Math.max(0, Math.cos(turn))
  const slow = 1 - S.MAX_SLOW * slopzilla.pressure
  const step = Math.min(S.SPEED * slopzilla.enrage * slow * facing * dt, distance)
  const heading = aimDirection(slopzilla.yaw, 0)
  slopzilla.x += heading.x * step
  slopzilla.z += heading.z * step
}

function crush(sim: Sim, slopzilla: Slopzilla) {
  for (const building of sim.world.buildings) {
    if (sim.isDestroyed(building.id)) continue
    if (circleTouchesBox(slopzilla.x, slopzilla.z, S.BODY_RADIUS, building)) {
      sim.destroyBuilding(building)
    }
  }
}

function stomp(sim: Sim, slopzilla: Slopzilla, targets: Player[], now: number) {
  if (now < slopzilla.nextStompAt) return
  if (!targets.some((player) => distanceTo(slopzilla, player) < S.STOMP_TRIGGER)) return

  slopzilla.nextStompAt = now + S.STOMP_COOLDOWN_MS / slopzilla.enrage
  sim.emit({ type: 'stomp', x: slopzilla.x, z: slopzilla.z })

  for (const player of targets) {
    const distance = distanceTo(slopzilla, player)
    if (distance >= S.STOMP_RADIUS) continue

    const awayX = distance > 0.01 ? (player.x - slopzilla.x) / distance : 1
    const awayZ = distance > 0.01 ? (player.z - slopzilla.z) / distance : 0
    const airborne = player.y > S.AIRBORNE_HEIGHT

    player.kx += awayX * S.STOMP_KNOCKBACK
    player.kz += awayZ * S.STOMP_KNOCKBACK
    if (player.grounded) {
      player.vy = S.STOMP_LIFT
      player.grounded = false
    }

    const damage =
      lerp(S.STOMP_MAX_DAMAGE, S.STOMP_MIN_DAMAGE, distance / S.STOMP_RADIUS) *
      (airborne ? S.STOMP_AIRBORNE_MULT : 1)
    sim.hurtPlayer(player, Math.round(damage), 'slopzilla', now)
  }
}

function spit(sim: Sim, slopzilla: Slopzilla, targets: Player[], now: number) {
  if (now < slopzilla.nextSpitAt) return
  const inRange = targets.filter((player) => {
    const distance = distanceTo(slopzilla, player)
    return distance >= S.SPIT_MIN_RANGE && distance <= S.SPIT_MAX_RANGE
  })
  if (inRange.length === 0) return

  slopzilla.nextSpitAt = now + S.SPIT_COOLDOWN_MS / slopzilla.enrage
  const hunted = inRange.find((player) => player.id === slopzilla.targetId)
  const victim = hunted && sim.rng() < S.SPIT_HUNTED_CHANCE ? hunted : pick(sim.rng, inRange)
  sim.addHazard(
    victim.x + randRange(sim.rng, -S.SPIT_SCATTER, S.SPIT_SCATTER),
    victim.z + randRange(sim.rng, -S.SPIT_SCATTER, S.SPIT_SCATTER),
    now,
  )
}

/** A slop glob lands: it hurts and slows everyone standing in it. */
export function landSpit(sim: Sim, hazard: Hazard, now: number) {
  sim.emit({ type: 'splash', x: hazard.x, z: hazard.z, radius: hazard.radius })
  for (const player of sim.targets()) {
    if (dist2d(player.x, player.z, hazard.x, hazard.z) > hazard.radius) continue
    player.slowT = Math.max(player.slowT, S.SPIT_SLOW_SECONDS)
    sim.hurtPlayer(player, S.SPIT_DAMAGE, 'slopzilla', now)
  }
}

/** One step of the rampage: recover, hunt, flatten buildings, stomp and spit. */
export function stepSlopzilla(sim: Sim, slopzilla: Slopzilla, now: number, dt: number) {
  const targets = sim.targets()
  const aggroFade = Math.exp(-S.AGGRO_DECAY_PER_S * dt)
  for (const player of targets) {
    player.aggro *= aggroFade
  }

  if (slopzilla.mode === 'staggered') {
    if (now < slopzilla.staggerUntil) return
    slopzilla.mode = 'hunting'
    slopzilla.pressure = 0
  }

  slopzilla.pressure = Math.max(0, slopzilla.pressure - S.PRESSURE_DECAY_PER_S * dt)
  const progress = clamp((now - sim.rampageStartedAt) / CONFIG.time.RAMPAGE_MS, 0, 1)
  slopzilla.enrage = 1 + S.ENRAGE_BONUS * progress

  chase(slopzilla, targets, now, dt)
  crush(sim, slopzilla)
  stomp(sim, slopzilla, targets, now)
  spit(sim, slopzilla, targets, now)
}
