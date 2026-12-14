import type { CrateKind } from '../sim/types'

/** The sky and light for one time of day. Angles are radians. */
export interface Atmosphere {
  zenith: number
  horizon: number
  /** Far-off things fade to this. */
  haze: number
  fogNear: number
  fogFar: number
  sun: number
  sunIntensity: number
  /** Which way the sun sits, and how high. */
  sunAzimuth: number
  sunElevation: number
  skyLight: number
  bounceLight: number
  ambient: number
  cloud: number
  cloudShade: number
  /** 0 is a clear sky, 1 is overcast. */
  cloudCover: number
  exposure: number
}

const MIDDAY: Atmosphere = {
  zenith: 0x2a78d2,
  horizon: 0xbfe2f4,
  haze: 0xd4e2e4,
  fogNear: 150,
  fogFar: 640,
  sun: 0xfff2dc,
  sunIntensity: 2.7,
  sunAzimuth: 0.62,
  sunElevation: 0.92,
  skyLight: 0xb9d6ff,
  bounceLight: 0xc7a67c,
  ambient: 2.1,
  cloud: 0xffffff,
  cloudShade: 0xb4c6da,
  cloudCover: 0.42,
  exposure: 0.95,
}

const GOLDEN_HOUR: Atmosphere = {
  zenith: 0x3a6cba,
  horizon: 0xf7cd92,
  haze: 0xecc9a0,
  fogNear: 120,
  fogFar: 540,
  sun: 0xffc47e,
  sunIntensity: 3.1,
  sunAzimuth: 2.2,
  sunElevation: 0.4,
  skyLight: 0xa9c2ee,
  bounceLight: 0xd49c66,
  ambient: 1.8,
  cloud: 0xffe6c4,
  cloudShade: 0xb38f90,
  cloudCover: 0.5,
  exposure: 1,
}

const LAST_LIGHT: Atmosphere = {
  zenith: 0x35407f,
  horizon: 0xf2946c,
  haze: 0xcb8f88,
  fogNear: 100,
  fogFar: 480,
  sun: 0xff9460,
  sunIntensity: 2.8,
  sunAzimuth: -2.3,
  sunElevation: 0.24,
  skyLight: 0x97a4e6,
  bounceLight: 0xb47d6c,
  ambient: 1.9,
  cloud: 0xf6ad90,
  cloudShade: 0x6c5c88,
  cloudCover: 0.56,
  exposure: 1.05,
}

const ROUND_ATMOSPHERES = [MIDDAY, GOLDEN_HOUR, LAST_LIGHT]

/** The day gets later with every round. Round 0 is the title screen. */
export function atmosphereFor(round: number): Atmosphere {
  if (round <= 0) return GOLDEN_HOUR
  return ROUND_ATMOSPHERES[(round - 1) % ROUND_ATMOSPHERES.length]
}

/** Colours with a meaning in the game. The HUD uses the same ones in CSS. */
export const COLOR = {
  slop: 0xa8f03a,
  slopDeep: 0x2f7a1c,
  slopBelly: 0xd8e89a,
  slopEye: 0xffe04a,
  amber: 0xffb238,
  open: 0x4fe3a6,
  danger: 0xff5a48,
  tracer: 0xfff0c4,
  dust: 0xd9c5a5,
  sand: 0xd9c49c,
  concrete: 0xb5aea2,
  rubble: 0x8f887c,
} as const

export const CRATE_COLOR: Record<CrateKind, number> = {
  supply: 0xf2c14e,
  cache: 0xff8a2a,
  ammo: 0x9fb04a,
  medkit: 0x6fe0b0,
  drop: 0xb695ea,
}

/** Sun-bleached paint for buildings. Every wall starts from one of these. */
export const WALL_TINTS = [
  0xf1e9da, 0xe6d6ba, 0xdcc7a6, 0xe8c8ae, 0xd9b59a, 0xc9d3cf, 0xb8cfc8, 0xe9dfc9, 0xcfc8bc,
  0xe2b39a, 0xd7dbe0, 0xc4b9a5,
]

/** Cooler tints for the glass towers downtown. */
export const GLASS_TINTS = [0xdfeaf0, 0xcfe0e6, 0xe9eef0, 0xd6e3dc]
