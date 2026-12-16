import { routePartykitRequest } from 'partyserver'
import type { Env } from './env'

export { CityRoom } from './city'
export { MatchmakerServer } from './matchmaker'

/** The game server's front door: sends each request to the room it names. */
export default {
  async fetch(request, env) {
    // cors: the game page is served from another address and reads these replies.
    const routed = await routePartykitRequest(request, env, { cors: true })
    return routed ?? new Response('Slopzilla game server', { status: 404 })
  },
} satisfies ExportedHandler<Env>
