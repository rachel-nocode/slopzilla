import type * as Party from 'partykit/server'
import type { ClientMessage, ServerMessage } from '../src/multiplayer/contracts'
import { CONFIG } from '../src/sim/config'
import { Match } from '../src/sim/match'
import type { Toast } from '../src/types'
import { generateId } from '../src/utils/formatters'
import { json } from './http'

type ConnectionState = {
  playerId: string
}

const ADJECTIVES = ['Slop', 'Clean', 'Token', 'Neon', 'Frost', 'Bold', 'Flash', 'Wired']
const NOUNS = ['Raider', 'Runner', 'Scraper', 'Bandit', 'Courier', 'Phantom', 'Miner']

function generateDisplayName(seed: string) {
  let hash = 0
  for (const ch of seed) {
    hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  }
  return `${ADJECTIVES[hash % ADJECTIVES.length]} ${NOUNS[(hash >>> 5) % NOUNS.length]}`
}

function send(connection: Party.Connection, message: ServerMessage) {
  connection.send(JSON.stringify(message))
}

function toast(message: string, type: Toast['type']): Toast {
  return { id: generateId(), message, type, timestamp: Date.now() }
}

/**
 * One city room. All the rules live in Match; this class only moves
 * messages between the players' browsers and the game.
 */
export default class CityRoom implements Party.Server {
  readonly options = {
    hibernate: false,
  }

  private match = new Match(Date.now())
  private ticker: ReturnType<typeof setInterval> | null = null
  private room: Party.Room

  constructor(room: Party.Room) {
    this.room = room
  }

  onRequest(req: Party.Request) {
    const url = new URL(req.url)
    if (url.searchParams.get('meta') !== '1') {
      return new Response('Slopzilla city room', {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    }
    return json({ ...this.match.meta(), roomId: this.room.id })
  }

  onConnect(connection: Party.Connection, ctx: Party.ConnectionContext) {
    const url = new URL(ctx.request.url)
    const playerId = (url.searchParams.get('playerId')?.trim() || generateId()).slice(0, 64)
    const name = url.searchParams.get('name')?.trim() || generateDisplayName(playerId)
    const meta = this.match.meta()
    const returning = this.match.getPlayer(playerId)?.connected === false

    if (!meta.hasSpace && !returning) {
      connection.close(4000, 'City full')
      return
    }
    if (!meta.acceptingPlayers) {
      connection.close(4000, 'Round ending')
      return
    }

    connection.setState({ playerId } satisfies ConnectionState)
    this.ticker ??= setInterval(() => this.advance(), CONFIG.time.TICK_MS)
    const player = this.match.join(playerId, name)
    const now = Date.now()

    send(connection, { type: 'user-state', userState: { playerId } })
    send(connection, { type: 'snapshot', snapshot: this.match.fullSnapshot(now) })
    send(connection, { type: 'toast', toast: toast(`Welcome, ${player.name}.`, 'info') })
  }

  onClose(connection: Party.Connection) {
    const state = connection.state as ConnectionState | null
    if (!state?.playerId) return
    // A second tab for the same player keeps them in the game.
    const stillHere = [...this.room.getConnections<ConnectionState>()].some(
      (other) => other.id !== connection.id && other.state?.playerId === state.playerId,
    )
    if (!stillHere) this.match.leave(state.playerId)
  }

  onMessage(message: string, sender: Party.Connection) {
    const state = sender.state as ConnectionState | null
    if (!state?.playerId) return

    let parsed: ClientMessage
    try {
      parsed = JSON.parse(message) as ClientMessage
    } catch {
      return
    }

    if (parsed?.type === 'input') {
      this.match.input(state.playerId, parsed, Date.now())
    } else if (parsed?.type === 'set-display-name' && typeof parsed.name === 'string') {
      this.match.rename(state.playerId, parsed.name)
    }
  }

  private advance() {
    const now = Date.now()
    this.match.tick(now)
    const snapshot = this.match.flush(now)
    if (snapshot.humanCount === 0) {
      // An empty room back in the lobby has nothing to do: let it sleep.
      if (snapshot.phase === 'lobby' && this.ticker) {
        clearInterval(this.ticker)
        this.ticker = null
      }
      return
    }
    this.room.broadcast(JSON.stringify({ type: 'snapshot', snapshot } satisfies ServerMessage))
  }
}
