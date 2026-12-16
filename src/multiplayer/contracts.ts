import type { InputCmd, Snapshot } from '../sim/types'
import type { Toast } from '../types'

/** Fallback room when the matchmaker cannot be reached. */
export const DEFAULT_ROOM_ID = 'city-0'

export interface UserState {
  playerId: string
}

/** Browser to server. */
export type ClientMessage =
  | ({ type: 'input' } & InputCmd)
  | { type: 'set-display-name'; name: string }

/** Server to browser. */
export type ServerMessage =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'toast'; toast: Toast }
  | { type: 'user-state'; userState: UserState }

/** A city room's answer to /parties/main/<room>?meta=1. */
export type RoomMeta = {
  humanCount: number
  phase: string
  maxPlayers: number
  hasSpace: boolean
  acceptingPlayers: boolean
  roomId: string
}

/** The matchmaker's answer to /parties/matchmaker/lobby?assign=1. */
export type RoomAssignment = {
  roomId: string
  humanCount: number
  maxPlayers: number
  phase: string
  created?: boolean
}
