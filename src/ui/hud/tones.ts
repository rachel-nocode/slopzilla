/** The handful of colours the HUD speaks in. Each one means something. */
export type Tone = 'bone' | 'amber' | 'slop' | 'evac' | 'danger' | 'breath'

export const FILL: Record<Tone, string> = {
  bone: 'bg-bone',
  amber: 'bg-amber',
  slop: 'bg-slop',
  evac: 'bg-evac',
  danger: 'bg-danger',
  breath: 'bg-breath',
}

export const TEXT: Record<Tone, string> = {
  bone: 'text-bone',
  amber: 'text-amber',
  slop: 'text-slop',
  evac: 'text-evac',
  danger: 'text-danger',
  breath: 'text-breath',
}
