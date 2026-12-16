import { Server } from 'partyserver'
import { CONFIG } from '../src/sim/config'
import type { RoomAssignment, RoomMeta } from '../src/multiplayer/contracts'
import type { CityRoom } from './city'
import type { Env } from './env'

const SHARD_PREFIX = 'city-'
const MAX_SHARD_SCAN = 64

async function fetchRoomMeta(room: DurableObjectStub<CityRoom>): Promise<RoomMeta | null> {
  try {
    // A room only reads the query, but a request to it needs a full address.
    const response = await room.fetch('https://city-room/?meta=1')
    if (!response.ok) return null
    return (await response.json()) as RoomMeta
  } catch {
    return null
  }
}

/** The busiest room with a free seat, so people who join together play together. */
function pickBestRoom(candidates: RoomMeta[]) {
  const open = candidates.filter((meta) => meta.acceptingPlayers && meta.hasSpace)
  open.sort((left, right) => right.humanCount - left.humanCount)
  return open[0] ?? null
}

export class MatchmakerServer extends Server<Env> {
  async onRequest(request: Request) {
    const url = new URL(request.url)
    if (url.searchParams.get('assign') !== '1') {
      return Response.json({
        ok: true,
        message: 'Slopzilla matchmaker — use ?assign=1',
        maxPlayers: CONFIG.room.MAX_PLAYERS,
      })
    }

    const candidates: RoomMeta[] = []
    for (let index = 0; index < MAX_SHARD_SCAN; index += 1) {
      const meta = await fetchRoomMeta(this.env.Main.getByName(`${SHARD_PREFIX}${index}`))
      if (!meta) continue
      candidates.push(meta)
      // Rooms fill in order, so every room past the first empty one is empty too.
      if (meta.humanCount === 0) break
    }

    const best = pickBestRoom(candidates)
    if (best) {
      return Response.json({
        roomId: best.roomId,
        humanCount: best.humanCount,
        maxPlayers: CONFIG.room.MAX_PLAYERS,
        phase: best.phase,
      } satisfies RoomAssignment)
    }

    return Response.json({
      roomId: `${SHARD_PREFIX}${Date.now().toString(36)}`,
      humanCount: 0,
      maxPlayers: CONFIG.room.MAX_PLAYERS,
      phase: 'lobby',
      created: true,
    } satisfies RoomAssignment)
  }
}
