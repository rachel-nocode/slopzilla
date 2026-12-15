/**
 * Where `npm run deploy:party` puts the game server:
 * <name in partykit.json>.<PartyKit account>.partykit.dev.
 * host.test.ts fails if it stops matching partykit.json.
 */
export const DEPLOYED_HOST = 'slopzilla.witchaudio.partykit.dev'

/** The port `npm run dev:party` listens on. */
const LOCAL_PORT = 1999

/**
 * The game server this page should talk to. The Vite dev server uses the
 * PartyKit running on the same machine; a built site uses the deployed one.
 * Set VITE_GAME_SERVER_HOST to point either somewhere else.
 */
export function gameServerHost(): string {
  const override = import.meta.env.VITE_GAME_SERVER_HOST
  if (override) return override
  if (!import.meta.env.DEV) return DEPLOYED_HOST
  const page = typeof window === 'undefined' ? '' : window.location.hostname
  return `${page || '127.0.0.1'}:${LOCAL_PORT}`
}
