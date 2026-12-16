import type { CityRoom } from './city'
import type { MatchmakerServer } from './matchmaker'

/**
 * What wrangler.json hands the Worker. Each binding name is also the room
 * kind in the address: Main serves /parties/main/<room>, Matchmaker serves
 * /parties/matchmaker/<room>.
 */
export type Env = {
  Main: DurableObjectNamespace<CityRoom>
  Matchmaker: DurableObjectNamespace<MatchmakerServer>
}
