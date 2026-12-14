import { CONFIG } from './config'
import {
  aimDirection,
  dist2d,
  pitchToward,
  segmentHitsBox,
  yawToward,
  type Point,
  type Vec3,
} from './geometry'
import { pick, randRange, type Rng } from './rng'
import { slopzillaHead } from './slopzilla'
import type { Player, Sim } from './state'
import type { Crate, InputCmd } from './types'
import { rayWorld } from './world'

const B = CONFIG.bots
const P = CONFIG.player

type Foe = { kind: 'slopzilla' } | { kind: 'player'; id: string } | null

export interface BotBrain {
  /** 0..1. Above 0.6 the bot mugs players who carry a lot. */
  aggression: number
  nextThinkAt: number
  /** Where the bot wants to end up. */
  goal: Point | null
  /** The crate the goal points at, if any. */
  goalCrate: number | null
  /** Somewhere to walk when there is nothing to pick up. */
  wander: Point | null
  /** Stop on arrival instead of looking for something new. */
  hold: boolean
  /** The next straight-line step on the way to the goal. */
  waypoint: Point | null
  foe: Foe
  sprint: boolean
  aimYawError: number
  aimPitchError: number
  strafe: number
  /** Crate to ignore for a while after getting stuck on the way to it. */
  avoidCrate: number | null
  detourUntil: number
  lastX: number
  lastZ: number
  lastMovedAt: number
}

export function createBotBrain(rng: Rng): BotBrain {
  return {
    aggression: rng(),
    nextThinkAt: 0,
    goal: null,
    goalCrate: null,
    wander: null,
    hold: false,
    waypoint: null,
    foe: null,
    sprint: false,
    aimYawError: 0,
    aimPitchError: 0,
    strafe: rng() < 0.5 ? -1 : 1,
    avoidCrate: null,
    detourUntil: 0,
    lastX: 0,
    lastZ: 0,
    lastMovedAt: 0,
  }
}

function eyeOf(player: Player): Vec3 {
  return { x: player.x, y: player.y + P.EYE_HEIGHT, z: player.z }
}

/** Can a bot walk in a straight line between two ground points? */
function clearPath(sim: Sim, ax: number, az: number, bx: number, bz: number) {
  for (const building of sim.world.buildings) {
    if (sim.isDestroyed(building.id)) continue
    if (segmentHitsBox(ax, az, bx, bz, building, P.RADIUS + 0.3)) return false
  }
  return true
}

/** Can a shot travel from one point to another without hitting a building? */
function clearShot(sim: Sim, from: Vec3, to: Vec3) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dz = to.z - from.z
  const distance = Math.hypot(dx, dy, dz)
  if (distance < 0.01) return true
  const direction = { x: dx / distance, y: dy / distance, z: dz / distance }
  return rayWorld(sim.world, from, direction, sim.isDestroyed, distance - 0.5) == null
}

/**
 * Streets form a full grid, so a bot can always get closer by walking to a
 * crossing it can see that cuts the remaining street distance.
 */
function nextWaypoint(sim: Sim, bot: Player, goal: Point): Point {
  if (clearPath(sim, bot.x, bot.z, goal.x, goal.z)) return goal

  let best: Point = goal
  let bestCost = Infinity
  for (const crossing of sim.world.intersections) {
    const leg = dist2d(bot.x, bot.z, crossing.x, crossing.z)
    if (leg > CONFIG.world.PITCH * 1.5) continue
    if (!clearPath(sim, bot.x, bot.z, crossing.x, crossing.z)) continue
    // The leg counts slightly less than the rest, so the bot keeps moving on.
    const cost =
      leg * 0.9 + Math.abs(crossing.x - goal.x) + Math.abs(crossing.z - goal.z)
    if (cost < bestCost) {
      bestCost = cost
      best = crossing
    }
  }
  return best
}

/** How much a bot wants a crate. Lower is better; Infinity means never. */
function crateCost(bot: Player, crate: Crate): number {
  const distance = dist2d(bot.x, bot.z, crate.x, crate.z)
  switch (crate.kind) {
    case 'ammo':
      if (bot.ammo >= CONFIG.weapon.MAX_AMMO) return Infinity
      return distance * (bot.ammo < 10 ? 0.4 : 1.5)
    case 'medkit':
      if (bot.hp >= P.MAX_HP) return Infinity
      return distance * (bot.hp < 50 ? 0.3 : 2)
    case 'cache':
    case 'drop':
      return distance * 0.5
    default:
      return distance
  }
}

function bestCrate(sim: Sim, bot: Player, brain: BotBrain): Crate | null {
  let best: Crate | null = null
  let bestCost = Infinity
  for (const crate of sim.crates.values()) {
    if (crate.id === brain.avoidCrate) continue
    const cost = crateCost(bot, crate)
    if (cost < bestCost) {
      bestCost = cost
      best = crate
    }
  }
  return best
}

function goForLoot(sim: Sim, bot: Player, brain: BotBrain) {
  const crate = bestCrate(sim, bot, brain)
  if (crate) {
    brain.goal = { x: crate.x, z: crate.z }
    brain.goalCrate = crate.id
    return
  }
  if (!brain.wander || dist2d(bot.x, bot.z, brain.wander.x, brain.wander.z) < 3) {
    brain.wander = pick(sim.rng, sim.world.intersections)
  }
  brain.goal = brain.wander
}

/** A player worth shooting: one who just shot this bot, or one loaded with loot. */
function pickRival(sim: Sim, bot: Player, brain: BotBrain, now: number, grudgeOnly: boolean): Foe {
  if (bot.ammo <= 0) return null
  let best: Player | null = null
  let bestDistance: number = B.PVP_RANGE
  for (const other of sim.targets()) {
    if (other.id === bot.id || now < other.shieldUntil) continue
    const distance = dist2d(bot.x, bot.z, other.x, other.z)
    if (distance > bestDistance) continue
    const grudge =
      bot.lastAttackerId === other.id && now - bot.lastHurtAt < B.RETALIATE_MS
    const greedy =
      !grudgeOnly && brain.aggression > 0.6 && other.carrying >= B.PVP_MIN_CARRY
    if (!grudge && !greedy) continue
    if (!clearShot(sim, eyeOf(bot), eyeOf(other))) continue
    best = other
    bestDistance = distance
  }
  return best ? { kind: 'player', id: best.id } : null
}

/** The crossing that is far from Slopzilla without being a long walk. */
function fleePoint(sim: Sim, bot: Player): Point {
  const slopzilla = sim.slopzilla
  let best = sim.world.intersections[0]
  let bestScore = -Infinity
  for (const crossing of sim.world.intersections) {
    const walk = dist2d(bot.x, bot.z, crossing.x, crossing.z)
    const safety = slopzilla
      ? dist2d(slopzilla.x, slopzilla.z, crossing.x, crossing.z)
      : 0
    const score = safety - walk * 0.5
    if (score > bestScore) {
      bestScore = score
      best = crossing
    }
  }
  return best
}

function nearestEvac(sim: Sim, bot: Player, now: number, openOnly: boolean) {
  let best: Point | null = null
  let bestDistance = Infinity
  for (const zone of sim.evac) {
    if (openOnly && now < zone.opensAt) continue
    const distance = dist2d(bot.x, bot.z, zone.x, zone.z)
    if (distance < bestDistance) {
      bestDistance = distance
      best = zone
    }
  }
  return best
}

function planScavenge(sim: Sim, bot: Player, brain: BotBrain, now: number) {
  brain.foe = pickRival(sim, bot, brain, now, false)
  goForLoot(sim, bot, brain)
}

function planRampage(sim: Sim, bot: Player, brain: BotBrain, now: number) {
  const slopzilla = sim.slopzilla
  if (!slopzilla) {
    planScavenge(sim, bot, brain, now)
    return
  }

  const danger = dist2d(bot.x, bot.z, slopzilla.x, slopzilla.z)
  const timeLeft = (sim.phaseEndsAt ?? now) - now
  const armed = bot.ammo > 0
  const canSeeHim = armed && clearShot(sim, eyeOf(bot), slopzillaHead(slopzilla))
  brain.foe =
    pickRival(sim, bot, brain, now, true) ?? (canSeeHim ? { kind: 'slopzilla' } : null)

  const incoming = sim.hazards.find(
    (hazard) => dist2d(bot.x, bot.z, hazard.x, hazard.z) < hazard.radius + 2,
  )
  if (incoming) {
    // Step out of the landing circle, straight away from its centre.
    const away = dist2d(bot.x, bot.z, incoming.x, incoming.z) || 1
    const reach = incoming.radius + 6
    brain.goal = {
      x: incoming.x + ((bot.x - incoming.x) / away) * reach,
      z: incoming.z + ((bot.z - incoming.z) / away) * reach,
    }
    brain.sprint = true
    return
  }

  const openEvac = nearestEvac(sim, bot, now, true)

  if (danger < B.FLEE_RANGE && slopzilla.mode !== 'staggered') {
    brain.goal = openEvac ?? fleePoint(sim, bot)
    brain.hold = openEvac != null
    brain.sprint = true
    return
  }

  const wantsOut =
    bot.carrying >= B.EXTRACT_CARRY || timeLeft < B.EXTRACT_TIME_LEFT_MS
  if (wantsOut) {
    brain.goal = openEvac ?? nearestEvac(sim, bot, now, false)
    brain.hold = true
    brain.sprint = timeLeft < B.EXTRACT_TIME_LEFT_MS
    if (brain.goal) return
  }

  if (canSeeHim && danger < B.FIGHT_RANGE) {
    // Good firing spot: stay put and keep shooting.
    brain.goal = null
    return
  }
  if (armed) {
    brain.goal = { x: slopzilla.x, z: slopzilla.z }
    return
  }
  goForLoot(sim, bot, brain)
}

function plan(sim: Sim, bot: Player, brain: BotBrain, now: number) {
  brain.goal = null
  brain.goalCrate = null
  brain.hold = false
  brain.sprint = false
  brain.aimYawError = randRange(sim.rng, -B.AIM_ERROR, B.AIM_ERROR)
  brain.aimPitchError = randRange(sim.rng, -B.AIM_ERROR, B.AIM_ERROR)
  if (sim.rng() < 0.2) brain.strafe = -brain.strafe

  if (sim.phase === 'rampage') planRampage(sim, bot, brain, now)
  else planScavenge(sim, bot, brain, now)

  if (now < brain.detourUntil) return
  brain.waypoint = brain.goal ? nextWaypoint(sim, bot, brain.goal) : null
}

/** A bot that has a goal but is not getting anywhere takes a side street. */
function unstick(sim: Sim, bot: Player, brain: BotBrain, now: number) {
  if (dist2d(bot.x, bot.z, brain.lastX, brain.lastZ) > 0.6 || !brain.waypoint) {
    brain.lastX = bot.x
    brain.lastZ = bot.z
    brain.lastMovedAt = now
    return
  }
  if (now - brain.lastMovedAt < B.STUCK_MS) return

  const reachable = sim.world.intersections.filter(
    (crossing) =>
      dist2d(bot.x, bot.z, crossing.x, crossing.z) > 4 &&
      dist2d(bot.x, bot.z, crossing.x, crossing.z) < CONFIG.world.PITCH * 1.5 &&
      clearPath(sim, bot.x, bot.z, crossing.x, crossing.z),
  )
  if (reachable.length > 0) brain.waypoint = pick(sim.rng, reachable)
  brain.avoidCrate = brain.goalCrate
  brain.detourUntil = now + B.STUCK_MS
  brain.lastMovedAt = now
}

function foeTarget(sim: Sim, foe: Foe): Vec3 | null {
  if (!foe) return null
  if (foe.kind === 'slopzilla') {
    return sim.slopzilla ? slopzillaHead(sim.slopzilla) : null
  }
  const rival = sim.targets().find((player) => player.id === foe.id)
  return rival ? { x: rival.x, y: rival.y + P.HEIGHT * 0.6, z: rival.z } : null
}

/** Decides what a bot does this tick, as the same controls a human would send. */
export function thinkBot(sim: Sim, bot: Player, brain: BotBrain, now: number): InputCmd {
  if (now >= brain.nextThinkAt) {
    plan(sim, bot, brain, now)
    brain.nextThinkAt = now + B.THINK_MS * randRange(sim.rng, 0.8, 1.2)
  }
  unstick(sim, bot, brain, now)

  const cmd: InputCmd = {
    seq: 0,
    dt: 0,
    mx: 0,
    mz: 0,
    yaw: bot.yaw,
    pitch: 0,
    sprint: brain.sprint,
    jump: false,
    fire: false,
  }

  // Where to walk, as a direction on the ground.
  let walkX = 0
  let walkZ = 0
  const waypoint = brain.waypoint
  if (waypoint) {
    const remaining = dist2d(bot.x, bot.z, waypoint.x, waypoint.z)
    const arrived = remaining < (brain.hold && waypoint === brain.goal ? 2.5 : 0.8)
    if (arrived) {
      // Replan straight away, unless the bot is meant to wait here.
      if (!brain.hold || waypoint !== brain.goal) brain.nextThinkAt = now
    } else {
      walkX = (waypoint.x - bot.x) / remaining
      walkZ = (waypoint.z - bot.z) / remaining
      cmd.yaw = yawToward(bot.x, bot.z, waypoint.x, waypoint.z)
    }
  }

  const target = foeTarget(sim, brain.foe)
  if (target) {
    const eye = eyeOf(bot)
    cmd.yaw = yawToward(bot.x, bot.z, target.x, target.z) + brain.aimYawError
    cmd.pitch = pitchToward(eye, target) + brain.aimPitchError
    cmd.fire = clearShot(sim, eye, target)
    if (!waypoint) {
      // Standing and shooting: sidestep so the bot is not a still target.
      cmd.mx = brain.strafe * 0.6
      return cmd
    }
  }

  // Turn the ground direction into forward/strafe relative to where it looks.
  const facing = aimDirection(cmd.yaw, 0)
  cmd.mz = walkX * facing.x + walkZ * facing.z
  cmd.mx = walkX * -facing.z + walkZ * facing.x
  return cmd
}
