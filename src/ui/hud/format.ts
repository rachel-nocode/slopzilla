import { CITIES } from '../../data/cities'
import { yawToward } from '../../sim/geometry'

const FULL_TURN = 360

/** Health below this share counts as low. The bar and the edges of the view turn red. */
export const LOW_HEALTH = 0.3

/** Whole seconds until a server time, or null when there is none. */
export function secondsLeft(endsAt: number | null, now: number): number | null {
  return endsAt == null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000))
}

/** 75 becomes "1:15". */
export function clockText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Folds any angle in degrees into -180..180. */
export function wrapDegrees(degrees: number): number {
  return ((((degrees + 180) % FULL_TURN) + FULL_TURN) % FULL_TURN) - 180
}

/** A view direction as a compass heading: 0 is north, 90 is east. */
export function headingOf(yaw: number): number {
  return (((-yaw * 180) / Math.PI) % FULL_TURN + FULL_TURN) % FULL_TURN
}

/** The compass heading from one spot to another. */
export function bearingTo(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return headingOf(yawToward(fromX, fromZ, toX, toZ))
}

/** The display name of a city, from its id. */
export function cityName(cityId: string | null): string {
  return CITIES.find((city) => city.id === cityId)?.name ?? 'The city'
}
