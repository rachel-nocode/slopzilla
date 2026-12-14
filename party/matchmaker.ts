import type * as Party from 'partykit/server'
import { CONFIG } from '../src/sim/config'
import { json } from './http'

type RoomMeta = {
  humanCount: number
  phase: string
  maxPlayers: number
  hasSpace: boolean
  acceptingPlayers: boolean
}

const SHARD_PREFIX = 'city-'
const MAX_SHARD_SCAN = 64

async function fetchRoomMeta(
  stub: Party.Stub,
): Promise<RoomMeta | null> {
  try {
    const response = await stub.fetch('/?meta=1')
    if (!response.ok) return null
    return (await response.json()) as RoomMeta
  } catch {
    return null
  }
}

/** The busiest room with a free seat, so people who join together play together. */
function pickBestRoom(candidates: Array<{ roomId: string; meta: RoomMeta }>) {
  const open = candidates.filter(({ meta }) => meta.acceptingPlayers && meta.hasSpace)
  open.sort((left, right) => right.meta.humanCount - left.meta.humanCount)
  return open[0] ?? null
}

export default class MatchmakerServer implements Party.Server {
  private room: Party.Room

  constructor(room: Party.Room) {
    this.room = room
  }

  async onRequest(req: Party.Request) {
    const url = new URL(req.url)
    if (url.searchParams.get('assign') !== '1') {
      return json({
        ok: true,
        message: 'Slopzilla matchmaker — use ?assign=1',
        maxPlayers: CONFIG.room.MAX_PLAYERS,
      })
    }

    const heistParty = this.room.context.parties.main
    const candidates: Array<{ roomId: string; meta: RoomMeta }> = []

    for (let index = 0; index < MAX_SHARD_SCAN; index += 1) {
      const roomId = `${SHARD_PREFIX}${index}`
      const meta = await fetchRoomMeta(heistParty.get(roomId))
      if (!meta) continue
      candidates.push({ roomId, meta })
      // Rooms fill in order, so every room past the first empty one is empty too.
      if (meta.humanCount === 0) break
    }

    const best = pickBestRoom(candidates)
    if (best) {
      return json({
        roomId: best.roomId,
        humanCount: best.meta.humanCount,
        maxPlayers: CONFIG.room.MAX_PLAYERS,
        phase: best.meta.phase,
      })
    }

    const fallbackRoomId = `${SHARD_PREFIX}${Date.now().toString(36)}`
    return json({
      roomId: fallbackRoomId,
      humanCount: 0,
      maxPlayers: CONFIG.room.MAX_PLAYERS,
      phase: 'lobby',
      created: true,
    })
  }
}
