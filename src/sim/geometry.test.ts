import { describe, expect, it } from 'vitest'
import {
  aimDirection,
  pushOutOfBox,
  rayBox,
  rayCylinder,
  raySphere,
  segmentHitsBox,
  wrapAngle,
  yawToward,
  type Box,
} from './geometry'

const box: Box = { minX: -5, maxX: 5, minZ: -5, maxZ: 5, height: 10 }

describe('aiming', () => {
  it('looks down -Z at yaw 0 and up at positive pitch', () => {
    const level = aimDirection(0, 0)
    expect(level.x).toBeCloseTo(0)
    expect(level.z).toBeCloseTo(-1)
    expect(aimDirection(0, 0.5).y).toBeGreaterThan(0)
  })

  it('yawToward faces the target', () => {
    const facing = aimDirection(yawToward(3, 4, 13, -6), 0)
    const length = Math.hypot(10, -10)
    expect(facing.x).toBeCloseTo(10 / length)
    expect(facing.z).toBeCloseTo(-10 / length)
  })

  it('wraps angles into one turn', () => {
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI)
    expect(wrapAngle(-Math.PI * 2.5)).toBeCloseTo(-Math.PI / 2)
  })
})

describe('rays', () => {
  it('hits the near wall of a box', () => {
    expect(rayBox({ x: 0, y: 2, z: 20 }, { x: 0, y: 0, z: -1 }, box)).toBeCloseTo(15)
  })

  it('misses a box when aimed away or over the roof', () => {
    expect(rayBox({ x: 0, y: 2, z: 20 }, { x: 0, y: 0, z: 1 }, box)).toBeNull()
    expect(rayBox({ x: 0, y: 12, z: 20 }, { x: 0, y: 0, z: -1 }, box)).toBeNull()
  })

  it('hits an upright cylinder on its side only within its height', () => {
    const origin = { x: 0, y: 1, z: 10 }
    const ahead = { x: 0, y: 0, z: -1 }
    expect(rayCylinder(origin, ahead, 0, 0, 1, 0, 2)).toBeCloseTo(9)
    expect(rayCylinder({ ...origin, y: 3 }, ahead, 0, 0, 1, 0, 2)).toBeNull()
    expect(rayCylinder({ ...origin, x: 2 }, ahead, 0, 0, 1, 0, 2)).toBeNull()
  })

  it('hits a sphere at its surface', () => {
    const hit = raySphere({ x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 }, 3)
    expect(hit).toBeCloseTo(7)
  })
})

describe('ground collisions', () => {
  it('pushes a circle out to the wall', () => {
    const position = { x: 5.2, z: 0 }
    expect(pushOutOfBox(position, 0.5, box)).toBe(true)
    expect(position.x).toBeCloseTo(5.5)
  })

  it('leaves a circle alone when it is clear', () => {
    const position = { x: 6, z: 0 }
    expect(pushOutOfBox(position, 0.5, box)).toBe(false)
    expect(position).toEqual({ x: 6, z: 0 })
  })

  it('knows when a straight walk crosses a box', () => {
    expect(segmentHitsBox(-10, 0, 10, 0, box)).toBe(true)
    expect(segmentHitsBox(-10, 8, 10, 8, box)).toBe(false)
    expect(segmentHitsBox(-10, 5.2, 10, 5.2, box, 0.5)).toBe(true)
    expect(segmentHitsBox(-10, 0, -7, 0, box)).toBe(false)
  })
})
