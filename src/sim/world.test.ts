import { describe, expect, it } from 'vitest'
import { CONFIG } from './config'
import { createBody, stepBody, type MoveInput } from './movement'
import { createRng } from './rng'
import { buildingAt, generateWorld, randomLootPoint } from './world'

const P = CONFIG.player
const standing = () => false
const still: MoveInput = { mx: 0, mz: 0, yaw: 0, sprint: false, jump: false }

describe('city generation', () => {
  it('builds the same city from the same seed', () => {
    expect(generateWorld(42)).toEqual(generateWorld(42))
    expect(generateWorld(42).buildings).not.toEqual(generateWorld(43).buildings)
  })

  it('keeps streets, crossings and evac spots clear of buildings', () => {
    for (const seed of [1, 2, 3, 99]) {
      const world = generateWorld(seed)
      expect(world.buildings.length).toBeGreaterThan(20)
      for (const spot of [...world.intersections, ...world.evacSpots]) {
        expect(buildingAt(world, spot.x, spot.z, standing, 4)).toBeNull()
      }
      for (const building of world.buildings) {
        expect(Math.abs(building.minX)).toBeLessThan(world.half)
        expect(Math.abs(building.maxZ)).toBeLessThan(world.half)
      }
    }
  })

  it('only offers loot spots a player can walk to', () => {
    const world = generateWorld(5)
    const rng = createRng(5)
    for (let index = 0; index < 500; index += 1) {
      const point = randomLootPoint(world, rng)
      expect(buildingAt(world, point.x, point.z, standing, 1)).toBeNull()
      expect(Math.abs(point.x)).toBeLessThan(world.half)
      expect(Math.abs(point.z)).toBeLessThan(world.half)
    }
  })

  it('leaves the middle of the city open', () => {
    expect(buildingAt(generateWorld(8), 0, 0, standing)).toBeNull()
  })
})

describe('movement', () => {
  const world = generateWorld(11)
  const street = world.streets[2]

  function walk(input: Partial<MoveInput>, seconds: number, body = createBody(street, street)) {
    for (let step = 0; step < seconds * 30; step += 1) {
      stepBody(body, { ...still, ...input }, 1 / 30, world, standing)
    }
    return body
  }

  it('walks forward along -Z and strafes along +X at yaw 0', () => {
    const forward = walk({ mz: 1 }, 1)
    expect(forward.z).toBeCloseTo(street - P.WALK_SPEED)
    expect(forward.x).toBeCloseTo(street)

    const strafe = walk({ mx: 1 }, 0.5)
    expect(strafe.x).toBeCloseTo(street + P.WALK_SPEED / 2)
  })

  it('does not go faster on a diagonal', () => {
    const body = walk({ mx: 1, mz: 1 }, 0.5)
    expect(Math.hypot(body.x - street, body.z - street)).toBeCloseTo(P.WALK_SPEED / 2)
  })

  it('stops at walls and at the edge of the city', () => {
    const building = world.buildings[0]
    const midZ = (building.minZ + building.maxZ) / 2
    // Start just west of the wall and walk east into it.
    const blocked = walk(
      { mz: 1, yaw: -Math.PI / 2 },
      3,
      createBody(building.minX - 3, midZ),
    )
    expect(blocked.x).toBeCloseTo(building.minX - P.RADIUS)

    const edge = walk({ mz: 1, sprint: true }, 30)
    expect(edge.z).toBeCloseTo(-(world.half - P.RADIUS))
  })

  it('walks through a building once it is destroyed', () => {
    const building = world.buildings[0]
    const midZ = (building.minZ + building.maxZ) / 2
    const body = createBody(building.minX - 3, midZ)
    for (let step = 0; step < 60; step += 1) {
      stepBody(body, { ...still, mz: 1, yaw: -Math.PI / 2 }, 1 / 30, world, () => true)
    }
    expect(body.x).toBeGreaterThan(building.minX)
  })

  it('sprints until out of breath, then needs a rest', () => {
    const sprinting = walk({ mz: 1, sprint: true }, 1)
    expect(street - sprinting.z).toBeCloseTo(P.SPRINT_SPEED)
    expect(sprinting.stamina).toBeLessThan(1)

    const spent = walk({ mz: 1, sprint: true }, P.SPRINT_SECONDS + 0.5, createBody(street, 80))
    expect(spent.winded).toBe(true)

    const before = spent.z
    walk({ mz: 1, sprint: true }, 0.5, spent)
    expect(before - spent.z).toBeLessThan(P.SPRINT_SPEED * 0.5 * 0.8)

    walk({}, P.STAMINA_REGEN_SECONDS * P.WINDED_RECOVER + 0.2, spent)
    expect(spent.winded).toBe(false)
  })

  it('jumps and lands', () => {
    const body = createBody(street, street)
    stepBody(body, { ...still, jump: true }, 1 / 30, world, standing)
    expect(body.grounded).toBe(false)
    expect(body.y).toBeGreaterThan(0)
    walk({}, 2, body)
    expect(body.grounded).toBe(true)
    expect(body.y).toBe(0)
  })

  it('is slowed by slop and frozen when told to be', () => {
    const slimed = createBody(street, street)
    slimed.slowT = 10
    walk({ mz: 1 }, 1, slimed)
    expect(street - slimed.z).toBeCloseTo(P.WALK_SPEED * P.SLIME_SLOW)

    const frozen = createBody(street, street)
    stepBody(frozen, { ...still, mz: 1, jump: true }, 1, world, standing, true)
    expect(frozen.z).toBe(street)
    expect(frozen.grounded).toBe(true)
  })

  it('slides to a stop after a knockback', () => {
    const body = createBody(street, street)
    body.kx = 12
    walk({}, 3, body)
    expect(body.x).toBeGreaterThan(street + 1)
    expect(body.kx).toBe(0)
  })
})
