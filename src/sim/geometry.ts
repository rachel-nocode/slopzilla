export interface Point {
  x: number
  z: number
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

/** A box standing on the ground: a rectangle footprint plus a height. */
export interface Box {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  height: number
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount
}

export function dist2d(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz)
}

/** Wraps an angle into (-PI, PI]. */
export function wrapAngle(angle: number): number {
  let wrapped = angle % (Math.PI * 2)
  if (wrapped > Math.PI) wrapped -= Math.PI * 2
  if (wrapped <= -Math.PI) wrapped += Math.PI * 2
  return wrapped
}

/**
 * Yaw 0 looks down -Z and grows turning left. Pitch grows looking up.
 * This matches a three.js camera with rotation order YXZ.
 */
export function aimDirection(yaw: number, pitch: number): Vec3 {
  const flat = Math.cos(pitch)
  return {
    x: -Math.sin(yaw) * flat,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * flat,
  }
}

/** The yaw that faces from one ground point toward another. */
export function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(fromX - toX, fromZ - toZ)
}

export function pitchToward(from: Vec3, to: Vec3): number {
  return Math.atan2(to.y - from.y, dist2d(from.x, from.z, to.x, to.z))
}

export function pointInBox(x: number, z: number, box: Box, pad = 0): boolean {
  return (
    x > box.minX - pad &&
    x < box.maxX + pad &&
    z > box.minZ - pad &&
    z < box.maxZ + pad
  )
}

export function circleTouchesBox(x: number, z: number, radius: number, box: Box): boolean {
  const nearestX = clamp(x, box.minX, box.maxX)
  const nearestZ = clamp(z, box.minZ, box.maxZ)
  return dist2d(x, z, nearestX, nearestZ) < radius
}

/**
 * Moves a circle out of a box footprint along the shortest way out.
 * Returns true when it had to move.
 */
export function pushOutOfBox(position: Point, radius: number, box: Box): boolean {
  const nearestX = clamp(position.x, box.minX, box.maxX)
  const nearestZ = clamp(position.z, box.minZ, box.maxZ)
  const offsetX = position.x - nearestX
  const offsetZ = position.z - nearestZ
  const distance = Math.hypot(offsetX, offsetZ)

  if (distance >= radius) return false

  if (distance > 1e-9) {
    const push = radius / distance
    position.x = nearestX + offsetX * push
    position.z = nearestZ + offsetZ * push
    return true
  }

  // Centre is inside the box: leave through the nearest wall.
  const toMinX = position.x - box.minX
  const toMaxX = box.maxX - position.x
  const toMinZ = position.z - box.minZ
  const toMaxZ = box.maxZ - position.z
  const nearest = Math.min(toMinX, toMaxX, toMinZ, toMaxZ)
  if (nearest === toMinX) position.x = box.minX - radius
  else if (nearest === toMaxX) position.x = box.maxX + radius
  else if (nearest === toMinZ) position.z = box.minZ - radius
  else position.z = box.maxZ + radius
  return true
}

/** Where a ray enters and leaves a slab on one axis. Null when it misses. */
function slab(
  origin: number,
  direction: number,
  min: number,
  max: number,
): [number, number] | null {
  if (Math.abs(direction) < 1e-9) {
    return origin >= min && origin <= max ? [-Infinity, Infinity] : null
  }
  const a = (min - origin) / direction
  const b = (max - origin) / direction
  return a < b ? [a, b] : [b, a]
}

function firstHit(enter: number, exit: number): number | null {
  if (enter > exit || exit < 0) return null
  return Math.max(enter, 0)
}

/** Distance along the ray to the box, or null on a miss. */
export function rayBox(origin: Vec3, direction: Vec3, box: Box): number | null {
  const x = slab(origin.x, direction.x, box.minX, box.maxX)
  if (!x) return null
  const y = slab(origin.y, direction.y, 0, box.height)
  if (!y) return null
  const z = slab(origin.z, direction.z, box.minZ, box.maxZ)
  if (!z) return null
  return firstHit(Math.max(x[0], y[0], z[0]), Math.min(x[1], y[1], z[1]))
}

/** Distance along the ray to an upright cylinder, or null on a miss. */
export function rayCylinder(
  origin: Vec3,
  direction: Vec3,
  centerX: number,
  centerZ: number,
  radius: number,
  bottom: number,
  top: number,
): number | null {
  const y = slab(origin.y, direction.y, bottom, top)
  if (!y) return null

  const offsetX = origin.x - centerX
  const offsetZ = origin.z - centerZ
  const a = direction.x * direction.x + direction.z * direction.z
  const c = offsetX * offsetX + offsetZ * offsetZ - radius * radius

  if (a < 1e-12) {
    // Pointing straight up or down: inside the circle or not at all.
    return c <= 0 ? firstHit(y[0], y[1]) : null
  }

  const b = offsetX * direction.x + offsetZ * direction.z
  const discriminant = b * b - a * c
  if (discriminant < 0) return null
  const root = Math.sqrt(discriminant)
  return firstHit(Math.max((-b - root) / a, y[0]), Math.min((-b + root) / a, y[1]))
}

/** Distance along the ray to a sphere, or null on a miss. */
export function raySphere(
  origin: Vec3,
  direction: Vec3,
  center: Vec3,
  radius: number,
): number | null {
  const offsetX = origin.x - center.x
  const offsetY = origin.y - center.y
  const offsetZ = origin.z - center.z
  const b = offsetX * direction.x + offsetY * direction.y + offsetZ * direction.z
  const c = offsetX * offsetX + offsetY * offsetY + offsetZ * offsetZ - radius * radius
  const discriminant = b * b - c
  if (discriminant < 0) return null
  const root = Math.sqrt(discriminant)
  return firstHit(-b - root, -b + root)
}

/** True when the straight ground path between two points crosses a box. */
export function segmentHitsBox(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: Box,
  pad = 0,
): boolean {
  const x = slab(ax, bx - ax, box.minX - pad, box.maxX + pad)
  if (!x) return false
  const z = slab(az, bz - az, box.minZ - pad, box.maxZ + pad)
  if (!z) return false
  const enter = Math.max(x[0], z[0])
  const exit = Math.min(x[1], z[1])
  return enter <= exit && exit >= 0 && enter <= 1
}
