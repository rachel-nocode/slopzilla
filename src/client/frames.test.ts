import { describe, expect, it } from 'vitest'
import type { GameFrame } from '../store'
import { FrameBuffer } from './frames'

function bufferOf(...times: number[]) {
  const buffer = new FrameBuffer()
  for (const t of times) buffer.push({ t } as GameFrame)
  return buffer
}

describe('frame buffer', () => {
  it('has nothing to offer before the first snapshot', () => {
    expect(bufferOf().around(100)).toBeNull()
    expect(bufferOf().latest).toBeNull()
  })

  it('finds the two snapshots around a time and how far between them', () => {
    const pair = bufferOf(100, 150, 200).around(160)
    expect(pair?.from.t).toBe(150)
    expect(pair?.to.t).toBe(200)
    expect(pair?.blend).toBeCloseTo(0.2)
  })

  it('holds the newest snapshot when the time is past it', () => {
    const pair = bufferOf(100, 150).around(400)
    expect(pair?.to.t).toBe(150)
    expect(pair?.blend).toBe(1)
  })

  it('holds the oldest snapshot when the time is before it', () => {
    const pair = bufferOf(100, 150).around(50)
    expect(pair?.to.t).toBe(100)
    expect(pair?.blend).toBe(1)
  })

  it('forgets old snapshots', () => {
    const buffer = bufferOf(...Array.from({ length: 40 }, (_, index) => index * 50))
    expect(buffer.around(0)?.to.t).toBeGreaterThan(0)
    expect(buffer.latest?.t).toBe(39 * 50)
  })
})
