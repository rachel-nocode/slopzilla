import type { GameFrame } from '../store'

const KEEP = 24

/**
 * Recent snapshots, used to draw other players and Slopzilla slightly in the
 * past so they glide between updates instead of jumping.
 */
export class FrameBuffer {
  private frames: GameFrame[] = []

  push(frame: GameFrame) {
    this.frames.push(frame)
    if (this.frames.length > KEEP) this.frames.shift()
  }

  get latest(): GameFrame | null {
    return this.frames[this.frames.length - 1] ?? null
  }

  /** The two snapshots around a server time, and how far between them (0..1). */
  around(time: number): { from: GameFrame; to: GameFrame; blend: number } | null {
    const { frames } = this
    if (frames.length === 0) return null

    for (let index = frames.length - 1; index > 0; index -= 1) {
      const from = frames[index - 1]
      const to = frames[index]
      if (from.t > time) continue
      const span = to.t - from.t
      return { from, to, blend: span > 0 ? Math.min(1, (time - from.t) / span) : 1 }
    }
    return { from: frames[0], to: frames[0], blend: 1 }
  }
}
