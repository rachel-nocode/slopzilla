import type { InputCmd, Snapshot } from '../sim/types'
import type { Toast } from '../types'

/** Fallback room when the matchmaker cannot be reached. */
export const PARTYKIT_ROOM_ID = 'city-0'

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
