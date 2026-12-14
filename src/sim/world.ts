import { CONFIG } from './config'
import { pointInBox, rayBox, type Box, type Point, type Vec3 } from './geometry'
import { createRng, randRange, type Rng } from './rng'

export interface Building extends Box {
  id: number
}

export interface EvacSpot extends Point {
  label: string
}

export interface World {
  seed: number
  /** Players stay inside -half..half on both axes. */
  half: number
  /** Centre lines of the streets. The same list runs both ways. */
  streets: number[]
  buildings: Building[]
  /** Open blocks with no buildings. */
  plazas: Box[]
  /** Street crossings. Used for spawns and bot routes. */
  intersections: Point[]
  evacSpots: EvacSpot[]
}

const W = CONFIG.world

/** Half the width of the street grid, measured to the outer street centres. */
const GRID_HALF = (W.BLOCKS * W.PITCH) / 2
const LOT = W.PITCH - W.STREET

function lotStart(index: number) {
  return -GRID_HALF + index * W.PITCH + W.STREET / 2
}

/** Buildings are taller toward the middle of the city. */
function buildingHeight(rng: Rng, centerX: number, centerZ: number) {
  const downtown = 1 - Math.min(1, Math.hypot(centerX, centerZ) / GRID_HALF)
  if (downtown > 0.55 && rng() < 0.3) {
    return Math.round(randRange(rng, W.MAX_HEIGHT, W.TOWER_HEIGHT))
  }
  const ceiling = W.MIN_HEIGHT + (W.MAX_HEIGHT - W.MIN_HEIGHT) * (0.45 + 0.55 * downtown)
  return Math.round(randRange(rng, W.MIN_HEIGHT, ceiling))
}

/** Splits a lot into one, two or four buildings with alleys between them. */
function lotFootprints(rng: Rng, minX: number, minZ: number): Omit<Box, 'height'>[] {
  const maxX = minX + LOT
  const maxZ = minZ + LOT
  const gap = W.ALLEY / 2
  const midX = minX + LOT * randRange(rng, 0.4, 0.6)
  const midZ = minZ + LOT * randRange(rng, 0.4, 0.6)
  const layout = rng()

  if (layout < 0.3) {
    return [{ minX, maxX, minZ, maxZ }]
  }
  if (layout < 0.5) {
    return [
      { minX, maxX: midX - gap, minZ, maxZ },
      { minX: midX + gap, maxX, minZ, maxZ },
    ]
  }
  if (layout < 0.7) {
    return [
      { minX, maxX, minZ, maxZ: midZ - gap },
      { minX, maxX, minZ: midZ + gap, maxZ },
    ]
  }
  return [
    { minX, maxX: midX - gap, minZ, maxZ: midZ - gap },
    { minX: midX + gap, maxX, minZ, maxZ: midZ - gap },
    { minX, maxX: midX - gap, minZ: midZ + gap, maxZ },
    { minX: midX + gap, maxX, minZ: midZ + gap, maxZ },
  ]
}

/** Builds the city for a round. The same seed always gives the same city. */
export function generateWorld(seed: number): World {
  const rng = createRng(seed)
  const streets: number[] = []
  for (let index = 0; index <= W.BLOCKS; index += 1) {
    streets.push(-GRID_HALF + index * W.PITCH)
  }

  const buildings: Building[] = []
  const plazas: Box[] = []
  const centerBlock = Math.floor(W.BLOCKS / 2)

  for (let blockX = 0; blockX < W.BLOCKS; blockX += 1) {
    for (let blockZ = 0; blockZ < W.BLOCKS; blockZ += 1) {
      const minX = lotStart(blockX)
      const minZ = lotStart(blockZ)
      const isCenter = blockX === centerBlock && blockZ === centerBlock

      if (isCenter || rng() < W.PLAZA_CHANCE) {
        plazas.push({ minX, maxX: minX + LOT, minZ, maxZ: minZ + LOT, height: 0 })
        continue
      }

      for (const footprint of lotFootprints(rng, minX, minZ)) {
        buildings.push({
          ...footprint,
          id: buildings.length,
          height: buildingHeight(
            rng,
            (footprint.minX + footprint.maxX) / 2,
            (footprint.minZ + footprint.maxZ) / 2,
          ),
        })
      }
    }
  }

  const intersections: Point[] = []
  for (const x of streets) {
    for (const z of streets) {
      intersections.push({ x, z })
    }
  }

  return {
    seed,
    half: GRID_HALF + W.STREET / 2,
    streets,
    buildings,
    plazas,
    intersections,
    evacSpots: [
      { label: 'North Gate', x: 0, z: -GRID_HALF },
      { label: 'East Pier', x: GRID_HALF, z: 0 },
      { label: 'South Gate', x: 0, z: GRID_HALF },
      { label: 'West Tunnel', x: -GRID_HALF, z: 0 },
    ],
  }
}

export type IsDestroyed = (buildingId: number) => boolean

/** The building standing at a ground point, if any. */
export function buildingAt(
  world: World,
  x: number,
  z: number,
  isDestroyed: IsDestroyed,
  pad = 0,
): Building | null {
  for (const building of world.buildings) {
    if (isDestroyed(building.id)) continue
    if (pointInBox(x, z, building, pad)) return building
  }
  return null
}

/**
 * How far a ray travels before it hits the ground or a standing building.
 * Null when nothing is in the way within `reach`.
 */
export function rayWorld(
  world: World,
  origin: Vec3,
  direction: Vec3,
  isDestroyed: IsDestroyed,
  reach: number,
): number | null {
  let nearest = reach
  if (direction.y < 0) nearest = Math.min(nearest, -origin.y / direction.y)
  for (const building of world.buildings) {
    if (isDestroyed(building.id)) continue
    const at = rayBox(origin, direction, building)
    if (at != null && at < nearest) nearest = at
  }
  return nearest < reach ? nearest : null
}

/** A random walkable spot for loot: mostly on streets, sometimes in a plaza. */
export function randomLootPoint(world: World, rng: Rng): Point {
  const edge = world.half - 2
  if (world.plazas.length > 0 && rng() < 0.2) {
    const plaza = world.plazas[Math.floor(rng() * world.plazas.length)]
    return {
      x: randRange(rng, plaza.minX + 2, plaza.maxX - 2),
      z: randRange(rng, plaza.minZ + 2, plaza.maxZ - 2),
    }
  }

  const street = world.streets[Math.floor(rng() * world.streets.length)]
  const across = street + randRange(rng, -1, 1) * (W.STREET / 2 - 1.5)
  const along = randRange(rng, -edge, edge)
  return rng() < 0.5 ? { x: across, z: along } : { x: along, z: across }
}
