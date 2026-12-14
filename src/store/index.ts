import PartySocket from 'partysocket'
import { create } from 'zustand'
import { assignGameRoom } from '../multiplayer/matchmaking'
import {
  PARTYKIT_ROOM_ID,
  type ClientMessage,
  type ServerMessage,
} from '../multiplayer/contracts'
import { CONFIG } from '../sim/config'
import type {
  Crate,
  CrateKind,
  GameEvent,
  InputCmd,
  PlayerState,
  Snapshot,
} from '../sim/types'
import type { Toast } from '../types'
import { generateId } from '../utils/formatters'
import { loadPlayerName } from '../utils/playerIdentity'

type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error'

/** A snapshot with the crate and rubble lists always filled in. */
export interface GameFrame extends Snapshot {
  crates: Crate[]
  destroyed: number[]
}

/** The last thing the player picked up, for the "+10" that floats off the pack. */
export interface Pickup {
  at: number
  kind: CrateKind
  value: number
}

interface GameStore {
  connectionStatus: ConnectionStatus
  partyRoomId: string | null
  playerId: string
  /** The latest state of the match, or null before the first one arrives. */
  frame: GameFrame | null
  toasts: Toast[]
  /** Local times of the last hit landed and the last damage taken. */
  hitAt: number
  hitWasHead: boolean
  hurtAt: number
  pickup: Pickup | null
  /** True while the mouse is captured for looking around. */
  pointerLocked: boolean
  error: string | null
  connectPlayer: () => void
  removeToast: (id: string) => void
  setDisplayName: (name: string) => void
  setPointerLocked: (locked: boolean) => void
}

const PLAYER_ID_STORAGE_KEY = 'heist.player-id'

let socket: PartySocket | null = null
let clockOffset = 0
let hasClockOffset = false
const frameListeners = new Set<(frame: GameFrame) => void>()

/** The server's clock, estimated from snapshot timestamps. */
export function serverNow() {
  return Date.now() + clockOffset
}

/** Calls back with every snapshot as it arrives, outside of React. */
export function subscribeFrames(listener: (frame: GameFrame) => void) {
  frameListeners.add(listener)
  return () => {
    frameListeners.delete(listener)
  }
}

export function sendInput(cmd: InputCmd) {
  sendClientMessage({ type: 'input', ...cmd })
}

function loadPlayerId() {
  if (typeof window === 'undefined') {
    return `merc-${Math.random().toString(36).slice(2, 9)}`
  }
  const existing = window.localStorage.getItem(PLAYER_ID_STORAGE_KEY)
  if (existing) return existing
  const created = `merc-${generateId()}`
  window.localStorage.setItem(PLAYER_ID_STORAGE_KEY, created)
  return created
}

function getPartyHost() {
  if (import.meta.env.VITE_PARTYKIT_HOST) {
    return import.meta.env.VITE_PARTYKIT_HOST
  }
  if (typeof window !== 'undefined' && window.location.hostname) {
    return `${window.location.hostname}:1999`
  }
  return '127.0.0.1:1999'
}

function pushToast(toasts: Toast[], toast: Toast) {
  return [...toasts.slice(-CONFIG.ui.MAX_TOASTS + 1), toast]
}

function makeLocalToast(message: string, type: Toast['type']): Toast {
  return {
    id: generateId(),
    message,
    type,
    timestamp: Date.now(),
  }
}

function sendClientMessage(message: ClientMessage) {
  if (socket?.readyState !== WebSocket.OPEN) return
  socket.send(JSON.stringify(message))
}

function syncClock(serverTime: number) {
  const sample = serverTime - Date.now()
  clockOffset = hasClockOffset ? clockOffset * 0.9 + sample * 0.1 : sample
  hasClockOffset = true
}

function nameOf(players: PlayerState[], id: string) {
  return players.find((player) => player.id === id)?.name ?? 'Someone'
}

/** Turns the events worth reading about into toast messages. */
function describeEvent(event: GameEvent, frame: GameFrame, selfId: string): Toast | null {
  switch (event.type) {
    case 'announce':
      return makeLocalToast(event.text, event.tone)
    case 'knockout': {
      const victim = event.id === selfId ? 'You' : nameOf(frame.players, event.id)
      const by =
        event.by === 'slopzilla'
          ? 'Slopzilla'
          : event.by === selfId
            ? 'you'
            : nameOf(frame.players, event.by)
      const spilled = event.dropped > 0 ? ` and dropped ${event.dropped}` : ''
      const verb = event.id === selfId ? 'were' : 'was'
      return makeLocalToast(`${victim} ${verb} knocked out by ${by}${spilled}.`, 'warning')
    }
    case 'escape': {
      const who = event.id === selfId ? 'You' : nameOf(frame.players, event.id)
      return makeLocalToast(`${who} escaped with ${event.amount}.`, 'success')
    }
    default:
      return null
  }
}

const initialPlayerId = loadPlayerId()

export const useGameStore = create<GameStore>((set, get) => ({
  connectionStatus: 'idle',
  partyRoomId: null,
  playerId: initialPlayerId,
  frame: null,
  toasts: [],
  hitAt: 0,
  hitWasHead: false,
  hurtAt: 0,
  pickup: null,
  pointerLocked: false,
  error: null,

  connectPlayer: async () => {
    if (socket) {
      socket.close()
      socket = null
    }

    set({ connectionStatus: 'connecting', error: null })

    const host = getPartyHost()
    let roomId = PARTYKIT_ROOM_ID

    try {
      const assignment = await assignGameRoom(host)
      roomId = assignment.roomId
      set({ partyRoomId: roomId })
    } catch {
      set({
        partyRoomId: roomId,
        toasts: pushToast(
          get().toasts,
          makeLocalToast('Matchmaker unavailable — joining a default city.', 'warning'),
        ),
      })
    }

    const nextSocket = new PartySocket({
      host,
      room: roomId,
      query: async () => ({
        playerId: initialPlayerId,
        name: loadPlayerName() || 'Runner',
      }),
    })

    socket = nextSocket

    nextSocket.addEventListener('open', () => {
      if (socket !== nextSocket) return
      set({ connectionStatus: 'connected', error: null })
    })

    nextSocket.addEventListener('message', (event) => {
      if (socket !== nextSocket || typeof event.data !== 'string') return

      let payload: ServerMessage
      try {
        payload = JSON.parse(event.data) as ServerMessage
      } catch {
        return
      }

      if (payload.type === 'toast') {
        set((current) => ({ toasts: pushToast(current.toasts, payload.toast) }))
        return
      }
      if (payload.type === 'user-state') {
        set({ playerId: payload.userState.playerId })
        return
      }

      const { snapshot } = payload
      syncClock(snapshot.t)
      const previous = get().frame
      const frame: GameFrame = {
        ...snapshot,
        crates: snapshot.crates ?? previous?.crates ?? [],
        destroyed: snapshot.destroyed ?? previous?.destroyed ?? [],
      }
      for (const listener of frameListeners) listener(frame)

      const selfId = get().playerId
      const self = frame.players.find((player) => player.id === selfId)
      const before = previous?.players.find((player) => player.id === selfId)
      const landed = frame.events.find(
        (item) =>
          item.type === 'shot' && item.by === selfId && item.hit !== 'none' && item.hit !== 'world',
      )
      const collected = frame.events.findLast(
        (item) => item.type === 'pickup' && item.by === selfId,
      )
      let toasts = get().toasts
      for (const item of frame.events) {
        const toast = describeEvent(item, frame, selfId)
        if (toast) toasts = pushToast(toasts, toast)
      }

      set((current) => ({
        connectionStatus: 'connected',
        error: null,
        frame,
        toasts,
        hitAt: landed ? Date.now() : current.hitAt,
        hitWasHead: landed?.type === 'shot' ? landed.hit === 'head' : current.hitWasHead,
        hurtAt: self && before && self.hp < before.hp ? Date.now() : current.hurtAt,
        pickup:
          collected?.type === 'pickup'
            ? { at: Date.now(), kind: collected.kind, value: collected.value }
            : current.pickup,
      }))
    })

    nextSocket.addEventListener('close', () => {
      if (socket !== nextSocket) return
      set({ connectionStatus: 'connecting', error: 'Reconnecting…' })
    })

    nextSocket.addEventListener('error', () => {
      if (socket !== nextSocket) return
      set({ connectionStatus: 'error', error: 'Could not reach the game room.' })
    })
  },

  removeToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

  setDisplayName: (name) => sendClientMessage({ type: 'set-display-name', name }),
  setPointerLocked: (pointerLocked) => set({ pointerLocked }),
}))
