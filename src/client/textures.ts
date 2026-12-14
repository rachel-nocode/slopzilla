import * as THREE from 'three'
import { CONFIG } from '../sim/config'
import { createRng, randRange, type Rng } from '../sim/rng'
import type { CrateKind } from '../sim/types'
import type { World } from '../sim/world'

/**
 * Every surface in the game is painted here, in code, at start-up.
 * There are no image files to download.
 */

type Context = CanvasRenderingContext2D
type Painter = (context: Context, width: number, height: number) => void

const ANISOTROPY = 8

function makeCanvas(width: number, height: number, paint: Painter): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context) paint(context, width, height)
  return canvas
}

function toTexture(canvas: HTMLCanvasElement, isColor = true): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.anisotropy = ANISOTROPY
  return texture
}

function tiling(texture: THREE.CanvasTexture, repeatX = 1, repeatY = repeatX) {
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(repeatX, repeatY)
  return texture
}

/** Grey static between two brightness levels (0..255). Tiles without seams. */
function noiseCanvas(size: number, rng: Rng, low: number, high: number): HTMLCanvasElement {
  return makeCanvas(size, size, (context) => {
    const image = context.createImageData(size, size)
    for (let index = 0; index < image.data.length; index += 4) {
      const value = low + rng() * (high - low)
      image.data[index] = value
      image.data[index + 1] = value
      image.data[index + 2] = value
      image.data[index + 3] = 255
    }
    context.putImageData(image, 0, 0)
  })
}

/** Lays grain over everything already painted, to break up flat colour. */
function grain(context: Context, width: number, height: number, rng: Rng, strength = 0.22) {
  const fine = noiseCanvas(128, rng, 255 * (1 - strength), 255)
  const coarse = noiseCanvas(16, rng, 255 * (1 - strength * 0.8), 255)
  context.save()
  context.globalCompositeOperation = 'multiply'
  const pattern = context.createPattern(fine, 'repeat')
  if (pattern) {
    context.fillStyle = pattern
    context.fillRect(0, 0, width, height)
  }
  context.imageSmoothingEnabled = true
  context.drawImage(coarse, 0, 0, width, height)
  context.restore()
}

/** Soft blotches: stains, drifts of sand, patches of wear. */
function blotches(
  context: Context,
  rng: Rng,
  area: { x: number; y: number; width: number; height: number },
  count: number,
  color: string,
  minRadius: number,
  maxRadius: number,
) {
  for (let index = 0; index < count; index += 1) {
    const x = area.x + rng() * area.width
    const y = area.y + rng() * area.height
    const radius = randRange(rng, minRadius, maxRadius)
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, color)
    gradient.addColorStop(1, 'rgba(0,0,0,0)')
    context.fillStyle = gradient
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
}

/**
 * Writing that is almost, but not quite, letters. Every sign in a city
 * that Slopzilla visits reads like this.
 */
function gibberish(
  context: Context,
  rng: Rng,
  x: number,
  y: number,
  size: number,
  letters: number,
  color: string,
) {
  context.save()
  context.strokeStyle = color
  context.lineWidth = Math.max(1, size * 0.16)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (let letter = 0; letter < letters; letter += 1) {
    const left = x + letter * size * 0.78
    const point = () => [left + rng() * size * 0.55, y + rng() * size] as const
    context.beginPath()
    for (let stroke = 0; stroke < 2 + Math.floor(rng() * 3); stroke += 1) {
      const [fromX, fromY] = point()
      const [toX, toY] = point()
      context.moveTo(fromX, fromY)
      if (rng() < 0.45) {
        const [bendX, bendY] = point()
        context.quadraticCurveTo(bendX, bendY, toX, toY)
      } else {
        context.lineTo(toX, toY)
      }
    }
    context.stroke()
  }
  context.restore()
}

// ---------------------------------------------------------------- buildings

export const FACADE_STYLES = ['punched', 'ribbon', 'grid', 'glass'] as const
export type FacadeStyle = (typeof FACADE_STYLES)[number]

/** One facade picture covers this many windows across and floors up. */
export const FACADE_BAYS = 4
export const FACADE_FLOORS = 4

const WALL = '#f2ede3'
const GLASS_TOP = '#40596b'
const GLASS_BOTTOM = '#a3c0cd'

function glass(context: Context, x: number, y: number, width: number, height: number, rng: Rng) {
  const gradient = context.createLinearGradient(0, y, 0, y + height)
  gradient.addColorStop(0, GLASS_TOP)
  gradient.addColorStop(1, GLASS_BOTTOM)
  context.fillStyle = gradient
  context.fillRect(x, y, width, height)
  const mood = rng()
  if (mood < 0.3) {
    // A blind pulled part of the way down.
    context.fillStyle = 'rgba(226, 217, 198, 0.85)'
    context.fillRect(x, y, width, height * randRange(rng, 0.25, 0.8))
  } else if (mood < 0.36) {
    context.fillStyle = 'rgba(10, 14, 18, 0.55)'
    context.fillRect(x, y, width, height)
  } else if (mood < 0.6) {
    // A streak of reflected sky.
    context.fillStyle = 'rgba(255, 255, 255, 0.14)'
    context.beginPath()
    context.moveTo(x + width * 0.15, y + height)
    context.lineTo(x + width * 0.55, y)
    context.lineTo(x + width * 0.8, y)
    context.lineTo(x + width * 0.4, y + height)
    context.fill()
  }
}

function streak(context: Context, x: number, y: number, width: number, length: number, color: string) {
  const gradient = context.createLinearGradient(0, y, 0, y + length)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  context.fillStyle = gradient
  context.fillRect(x, y, width, length)
}

const FACADE_PAINTERS: Record<
  FacadeStyle,
  (context: Context, x: number, y: number, cell: number, rng: Rng) => void
> = {
  punched(context, x, y, cell, rng) {
    const width = cell * 0.46
    const height = cell * 0.54
    const left = x + (cell - width) / 2
    const top = y + cell * 0.2
    context.fillStyle = '#b9b2a4'
    context.fillRect(left - 3, top - 3, width + 6, height + 6)
    glass(context, left, top, width, height, rng)
    context.fillStyle = 'rgba(40, 44, 48, 0.55)'
    context.fillRect(left + width / 2 - 1, top, 2, height)
    // Sill, with the grime that runs down from it.
    context.fillStyle = '#fbf8f1'
    context.fillRect(left - 6, top + height + 3, width + 12, 4)
    streak(context, left + rng() * width * 0.7, top + height + 7, 5, cell * 0.22, 'rgba(96, 84, 70, 0.28)')
    if (rng() < 0.22) {
      // An air conditioner hanging under the window.
      context.fillStyle = '#d7d2c6'
      context.fillRect(left + width * 0.2, top + height + 7, width * 0.6, cell * 0.12)
      context.fillStyle = 'rgba(40, 44, 48, 0.5)'
      for (let slat = 0; slat < 3; slat += 1) {
        context.fillRect(left + width * 0.25, top + height + 10 + slat * 4, width * 0.5, 1.5)
      }
      streak(context, left + width * 0.45, top + height + 7 + cell * 0.12, 4, cell * 0.2, 'rgba(120, 70, 40, 0.35)')
    }
  },

  ribbon(context, x, y, cell, rng) {
    const top = y + cell * 0.22
    const height = cell * 0.42
    for (let pane = 0; pane < 2; pane += 1) {
      glass(context, x + (pane * cell) / 2, top, cell / 2, height, rng)
    }
    context.fillStyle = 'rgba(245, 240, 230, 0.9)'
    context.fillRect(x, top - 4, cell, 4)
    context.fillRect(x, top + height, cell, 5)
    context.fillStyle = 'rgba(30, 36, 40, 0.6)'
    context.fillRect(x + cell / 2 - 1, top, 2, height)
    context.fillRect(x, top, 2, height)
    streak(context, x + rng() * cell, top + height + 5, 6, cell * 0.25, 'rgba(90, 80, 70, 0.2)')
  },

  grid(context, x, y, cell, rng) {
    const inset = cell * 0.14
    const size = cell - inset * 2
    // A deep concrete frame: lit on the top edge, in shade underneath.
    context.fillStyle = 'rgba(70, 64, 56, 0.35)'
    context.fillRect(x + inset - 5, y + inset - 5, size + 10, size + 10)
    glass(context, x + inset, y + inset, size, size * 0.86, rng)
    context.fillStyle = 'rgba(0, 0, 0, 0.35)'
    context.fillRect(x + inset, y + inset, size, 7)
    context.fillRect(x + inset, y + inset, 5, size * 0.86)
    context.fillStyle = '#d5cfc2'
    context.fillRect(x + inset, y + inset + size * 0.86, size, size * 0.14)
    context.fillStyle = 'rgba(60, 54, 48, 0.25)'
    context.fillRect(x, y, cell, 2)
    context.fillRect(x, y, 2, cell)
  },

  glass(context, x, y, cell, rng) {
    for (let pane = 0; pane < 2; pane += 1) {
      const left = x + (pane * cell) / 2
      glass(context, left, y, cell / 2, cell * 0.82, rng)
      context.fillStyle = `rgba(255, 255, 255, ${randRange(rng, 0, 0.12)})`
      context.fillRect(left, y, cell / 2, cell * 0.82)
    }
    context.fillStyle = '#8f9aa0'
    context.fillRect(x, y + cell * 0.82, cell, cell * 0.18)
    context.fillStyle = 'rgba(240, 244, 246, 0.8)'
    context.fillRect(x, y, 2, cell)
    context.fillRect(x + cell / 2 - 1, y, 2, cell)
    context.fillRect(x, y + cell * 0.82, cell, 2)
  },
}

/** The upper floors of a building, in one of four styles. */
export function facadeTexture(style: FacadeStyle, seed: number): THREE.CanvasTexture {
  const rng = createRng(seed)
  const cell = 128
  const canvas = makeCanvas(cell * FACADE_BAYS, cell * FACADE_FLOORS, (context, width, height) => {
    context.fillStyle = WALL
    context.fillRect(0, 0, width, height)
    blotches(context, rng, { x: 0, y: 0, width, height }, 14, 'rgba(120, 104, 84, 0.12)', 30, 120)
    for (let floor = 0; floor < FACADE_FLOORS; floor += 1) {
      for (let bay = 0; bay < FACADE_BAYS; bay += 1) {
        FACADE_PAINTERS[style](context, bay * cell, floor * cell, cell, rng)
      }
      context.fillStyle = 'rgba(70, 62, 52, 0.16)'
      context.fillRect(0, floor * cell, width, 2)
    }
    grain(context, width, height, rng, 0.16)
  })
  return tiling(toTexture(canvas))
}

const AWNINGS = ['#c9543c', '#2f8f8a', '#e2a63a', '#3d6ea8', '#d9d2c2']

/** The street-level floor: shop windows, doors, awnings and unreadable signs. */
export function shopfrontTexture(seed: number): THREE.CanvasTexture {
  const rng = createRng(seed)
  const cell = 128
  const canvas = makeCanvas(cell * FACADE_BAYS, cell, (context, width, height) => {
    context.fillStyle = '#d8d1c3'
    context.fillRect(0, 0, width, height)
    for (let bay = 0; bay < FACADE_BAYS; bay += 1) {
      const left = bay * cell
      const isDoor = bay === 1
      // Sign band along the top.
      context.fillStyle = bay % 2 === 0 ? '#efe7d6' : '#3b4046'
      context.fillRect(left + 4, 6, cell - 8, 26)
      gibberish(context, rng, left + 14, 11, 16, 6, bay % 2 === 0 ? '#3b4046' : '#f0e6cf')
      // Glass, or a roller shutter pulled down.
      const top = 44
      if (rng() < 0.3 && !isDoor) {
        context.fillStyle = '#9a968c'
        context.fillRect(left + 8, top, cell - 16, height - top - 6)
        context.fillStyle = 'rgba(40, 40, 40, 0.3)'
        for (let slat = top; slat < height - 6; slat += 6) context.fillRect(left + 8, slat, cell - 16, 2)
      } else {
        const inset = isDoor ? 34 : 8
        const gradient = context.createLinearGradient(0, top, 0, height)
        gradient.addColorStop(0, '#1f2a31')
        gradient.addColorStop(1, '#4d626d')
        context.fillStyle = gradient
        context.fillRect(left + inset, top, cell - inset * 2, height - top - (isDoor ? 0 : 10))
        context.fillStyle = 'rgba(255, 255, 255, 0.1)'
        context.fillRect(left + inset, top, (cell - inset * 2) * 0.35, height - top - 10)
      }
      // A striped awning over most shops.
      if (!isDoor && rng() < 0.75) {
        const color = AWNINGS[Math.floor(rng() * AWNINGS.length)]
        for (let stripe = 0; stripe < 8; stripe += 1) {
          context.fillStyle = stripe % 2 === 0 ? color : '#efe9dc'
          context.fillRect(left + 4 + (stripe * (cell - 8)) / 8, 34, (cell - 8) / 8 + 1, 16)
        }
        context.fillStyle = 'rgba(0, 0, 0, 0.25)'
        context.fillRect(left + 4, 50, cell - 8, 5)
      }
    }
    streak(context, 0, 0, width, 10, 'rgba(60, 50, 40, 0.3)')
    context.fillStyle = 'rgba(70, 60, 50, 0.3)'
    context.fillRect(0, height - 6, width, 6)
    grain(context, width, height, rng, 0.18)
  })
  return tiling(toTexture(canvas))
}

/** Fine grit, used as a bump on the ground and on concrete. */
export function gritTexture(seed: number, repeat: number): THREE.CanvasTexture {
  const rng = createRng(seed)
  const canvas = makeCanvas(256, 256, (context, width, height) => {
    context.drawImage(noiseCanvas(256, rng, 90, 200), 0, 0)
    context.globalAlpha = 0.5
    context.drawImage(noiseCanvas(32, rng, 60, 220), 0, 0, width, height)
    context.globalAlpha = 1
  })
  return tiling(toTexture(canvas, false), repeat)
}

/** Broken concrete, for what is left of a flattened building. */
export function rubbleTexture(seed: number): THREE.CanvasTexture {
  const rng = createRng(seed)
  const canvas = makeCanvas(256, 256, (context, width, height) => {
    context.fillStyle = '#b9b1a3'
    context.fillRect(0, 0, width, height)
    for (let chunk = 0; chunk < 220; chunk += 1) {
      const shade = Math.floor(randRange(rng, 110, 215))
      context.fillStyle = `rgb(${shade}, ${shade - 6}, ${shade - 16})`
      context.save()
      context.translate(rng() * width, rng() * height)
      context.rotate(rng() * Math.PI)
      const size = randRange(rng, 4, 26)
      context.fillRect(-size / 2, -size / 2, size, size * randRange(rng, 0.4, 1))
      context.restore()
    }
    grain(context, width, height, rng, 0.3)
  })
  return tiling(toTexture(canvas))
}

// -------------------------------------------------------------------- ground

const ASPHALT = '#77736c'
const PAVEMENT = '#bdb5a7'
const LOT = '#a9a295'
const PAINT = 'rgba(240, 232, 208, 0.78)'
const SAND = '#d9c49c'

/** Width of the pavement on each side of a street, in metres. */
const KERB = 1.7
/** How far past the city edge the painted ground reaches. */
export const GROUND_MARGIN = 24

/** A wandering crack, `length` metres long. */
function crack(context: Context, rng: Rng, x: number, y: number, length: number) {
  const step = 0.45
  context.beginPath()
  context.moveTo(x, y)
  let angle = rng() * Math.PI * 2
  for (let travelled = 0; travelled < length; travelled += step) {
    angle += randRange(rng, -0.7, 0.7)
    x += Math.cos(angle) * step
    y += Math.sin(angle) * step
    context.lineTo(x, y)
  }
  context.stroke()
}

/**
 * One big picture of the whole city floor: streets, markings, pavements,
 * plazas and the sand that blows in from outside.
 */
export function groundTexture(world: World, resolution: number): THREE.CanvasTexture {
  const rng = createRng(world.seed ^ 0x51ab)
  const extent = world.half + GROUND_MARGIN
  const scale = resolution / (extent * 2)
  const street = CONFIG.world.STREET
  const road = street - KERB * 2
  const [first, last] = [world.streets[0], world.streets[world.streets.length - 1]]

  const canvas = makeCanvas(resolution, resolution, (context) => {
    // Work in metres from here on, with the city centre in the middle.
    context.scale(scale, scale)
    context.translate(extent, extent)
    const everything = { x: -extent, y: -extent, width: extent * 2, height: extent * 2 }

    context.fillStyle = SAND
    context.fillRect(everything.x, everything.y, everything.width, everything.height)
    context.fillStyle = PAVEMENT
    context.fillRect(-world.half, -world.half, world.half * 2, world.half * 2)

    // Lots, with the joints between paving slabs.
    context.fillStyle = LOT
    for (let column = 0; column < world.streets.length - 1; column += 1) {
      for (let row = 0; row < world.streets.length - 1; row += 1) {
        const x = world.streets[column] + street / 2
        const z = world.streets[row] + street / 2
        const size = world.streets[column + 1] - world.streets[column] - street
        context.fillRect(x, z, size, size)
      }
    }
    for (const plaza of world.plazas) {
      const width = plaza.maxX - plaza.minX
      const depth = plaza.maxZ - plaza.minZ
      const tile = 2
      for (let x = 0; x < width; x += tile) {
        for (let z = 0; z < depth; z += tile) {
          context.fillStyle = (x / tile + z / tile) % 2 === 0 ? '#c9bfae' : '#b3a998'
          context.fillRect(plaza.minX + x, plaza.minZ + z, tile, tile)
        }
      }
      const centerX = plaza.minX + width / 2
      const centerZ = plaza.minZ + depth / 2
      context.strokeStyle = 'rgba(190, 96, 62, 0.75)'
      context.lineWidth = 0.6
      for (const radius of [5, 8.5]) {
        context.beginPath()
        context.arc(centerX, centerZ, radius, 0, Math.PI * 2)
        context.stroke()
      }
    }

    // Asphalt, then the paint on it.
    context.fillStyle = ASPHALT
    for (const line of world.streets) {
      context.fillRect(line - road / 2, first - street / 2, road, last - first + street)
      context.fillRect(first - street / 2, line - road / 2, last - first + street, road)
    }
    blotches(context, rng, everything, 260, 'rgba(48, 44, 40, 0.16)', 1.5, 7)
    blotches(context, rng, everything, 160, 'rgba(210, 196, 168, 0.14)', 2, 9)

    context.fillStyle = PAINT
    const dash = 2.4
    const clear = street / 2 + 4.2
    for (const line of world.streets) {
      for (let index = 0; index < world.streets.length - 1; index += 1) {
        const from = world.streets[index] + clear
        const to = world.streets[index + 1] - clear
        for (let at = from; at < to; at += dash * 2) {
          if (rng() < 0.12) continue
          context.fillRect(line - 0.09, at, 0.18, dash)
          context.fillRect(at, line - 0.09, dash, 0.18)
        }
      }
    }
    // Zebra crossings on every side of every junction.
    for (const x of world.streets) {
      for (const z of world.streets) {
        for (const side of [-1, 1]) {
          const offset = side * (street / 2 + 2)
          for (let bar = -road / 2 + 0.4; bar < road / 2 - 0.4; bar += 1) {
            if (rng() < 0.1) continue
            context.fillRect(x + bar, z + offset - 1.1, 0.5, 2.2)
            context.fillRect(x + offset - 1.1, z + bar, 2.2, 0.5)
          }
        }
      }
    }

    // Kerb lines, cracks, and sand creeping in over the edge of town.
    context.strokeStyle = 'rgba(70, 64, 56, 0.4)'
    context.lineWidth = 0.12
    for (const line of world.streets) {
      for (const side of [-1, 1]) {
        const edge = line + (side * road) / 2
        context.strokeRect(edge, first - street / 2, 0, last - first + street)
        context.strokeRect(first - street / 2, edge, last - first + street, 0)
      }
    }
    context.strokeStyle = 'rgba(40, 36, 32, 0.4)'
    context.lineWidth = 0.07
    for (let index = 0; index < 420; index += 1) {
      crack(
        context,
        rng,
        randRange(rng, -world.half, world.half),
        randRange(rng, -world.half, world.half),
        randRange(rng, 3, 14),
      )
    }
    for (let index = 0; index < 180; index += 1) {
      const along = randRange(rng, -extent, extent)
      const depth = world.half + randRange(rng, -9, 6)
      const side = rng() < 0.5 ? -1 : 1
      const [x, y] = rng() < 0.5 ? [along, side * depth] : [side * depth, along]
      blotches(context, rng, { x, y, width: 0, height: 0 }, 1, 'rgba(217, 196, 156, 0.85)', 4, 11)
    }

    context.setTransform(1, 0, 0, 1, 0, 0)
    grain(context, resolution, resolution, rng, 0.14)
  })
  return toTexture(canvas)
}

/** Open sand, for everything beyond the edge of town. */
export function sandTexture(repeat: number): THREE.CanvasTexture {
  const rng = createRng(77)
  const canvas = makeCanvas(256, 256, (context, width, height) => {
    context.fillStyle = SAND
    context.fillRect(0, 0, width, height)
    grain(context, width, height, rng, 0.08)
  })
  return tiling(toTexture(canvas), repeat)
}

/** Solid at the bottom, clear at the top. Used for beams of light. */
export function fadeTexture(): THREE.CanvasTexture {
  const canvas = makeCanvas(4, 128, (context, width, height) => {
    const gradient = context.createLinearGradient(0, height, 0, 0)
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, width, height)
  })
  return toTexture(canvas)
}

/** Yellow and black warning stripes for the barriers at the edge of town. */
export function hazardTexture(): THREE.CanvasTexture {
  const canvas = makeCanvas(128, 64, (context, width, height) => {
    context.fillStyle = '#c9c2b4'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#e9b23a'
    context.fillRect(0, 12, width, 26)
    context.fillStyle = '#2a2a2a'
    for (let stripe = -2; stripe < 8; stripe += 1) {
      context.beginPath()
      context.moveTo(stripe * 32, 38)
      context.lineTo(stripe * 32 + 16, 38)
      context.lineTo(stripe * 32 + 42, 12)
      context.lineTo(stripe * 32 + 26, 12)
      context.fill()
    }
    grain(context, width, height, createRng(5), 0.25)
  })
  return tiling(toTexture(canvas))
}

// ------------------------------------------------------------------ pickups

const CRATE_PAINTERS: Record<CrateKind, (context: Context, size: number, rng: Rng) => void> = {
  supply(context, size, rng) {
    context.fillStyle = '#c79d55'
    context.fillRect(0, 0, size, size)
    context.fillStyle = 'rgba(80, 52, 22, 0.35)'
    for (let plank = 1; plank < 5; plank += 1) context.fillRect(0, (plank * size) / 5, size, 2)
    context.fillStyle = '#a57c3c'
    const frame = size * 0.12
    context.fillRect(0, 0, size, frame)
    context.fillRect(0, size - frame, size, frame)
    context.fillRect(0, 0, frame, size)
    context.fillRect(size - frame, 0, frame, size)
    gibberish(context, rng, size * 0.25, size * 0.38, size * 0.2, 3, 'rgba(50, 32, 14, 0.8)')
  },
  cache(context, size) {
    context.fillStyle = '#e88a22'
    context.fillRect(0, 0, size, size)
    context.fillStyle = '#23211f'
    context.fillRect(0, size * 0.4, size, size * 0.2)
    context.fillStyle = '#f6c443'
    for (let stripe = -1; stripe < 6; stripe += 1) {
      context.beginPath()
      context.moveTo(stripe * 28, size * 0.6)
      context.lineTo(stripe * 28 + 14, size * 0.6)
      context.lineTo(stripe * 28 + 28, size * 0.4)
      context.lineTo(stripe * 28 + 14, size * 0.4)
      context.fill()
    }
    context.strokeStyle = 'rgba(0, 0, 0, 0.45)'
    context.lineWidth = 6
    context.strokeRect(3, 3, size - 6, size - 6)
  },
  ammo(context, size, rng) {
    context.fillStyle = '#6f7d3c'
    context.fillRect(0, 0, size, size)
    context.fillStyle = '#e6c84a'
    context.fillRect(0, size * 0.16, size, size * 0.09)
    context.strokeStyle = 'rgba(20, 26, 10, 0.5)'
    context.lineWidth = 5
    context.strokeRect(3, 3, size - 6, size - 6)
    gibberish(context, rng, size * 0.2, size * 0.5, size * 0.2, 4, 'rgba(232, 226, 190, 0.85)')
  },
  medkit(context, size) {
    context.fillStyle = '#f3f0e8'
    context.fillRect(0, 0, size, size)
    context.fillStyle = '#2fae7c'
    context.fillRect(size * 0.4, size * 0.2, size * 0.2, size * 0.6)
    context.fillRect(size * 0.2, size * 0.4, size * 0.6, size * 0.2)
    context.strokeStyle = 'rgba(60, 70, 66, 0.4)'
    context.lineWidth = 5
    context.strokeRect(3, 3, size - 6, size - 6)
  },
  drop(context, size) {
    context.fillStyle = '#9c82c8'
    context.fillRect(0, 0, size, size)
    context.fillStyle = '#3a304e'
    context.fillRect(size * 0.28, 0, size * 0.1, size)
    context.fillRect(size * 0.62, 0, size * 0.1, size)
    context.fillRect(0, size * 0.44, size, size * 0.1)
    context.fillStyle = '#d9cdb0'
    context.fillRect(size * 0.42, size * 0.4, size * 0.16, size * 0.18)
  },
}

export function crateTexture(kind: CrateKind): THREE.CanvasTexture {
  const size = 128
  const rng = createRng(kind.length * 977)
  const canvas = makeCanvas(size, size, (context) => {
    CRATE_PAINTERS[kind](context, size, rng)
    grain(context, size, size, rng, 0.22)
  })
  return toTexture(canvas)
}

/** The mark painted on the ground at an escape point. */
export function evacTexture(letter: string): THREE.CanvasTexture {
  const size = 512
  const canvas = makeCanvas(size, size, (context) => {
    const middle = size / 2
    context.strokeStyle = '#ffffff'
    context.lineWidth = 14
    context.setLineDash([46, 22])
    context.beginPath()
    context.arc(middle, middle, middle - 16, 0, Math.PI * 2)
    context.stroke()
    context.setLineDash([])
    context.lineWidth = 5
    context.beginPath()
    context.arc(middle, middle, middle - 52, 0, Math.PI * 2)
    context.stroke()
    context.fillStyle = '#ffffff'
    context.font = '800 250px "Big Shoulders Display Variable", "Arial Narrow", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(letter, middle, middle + 14)
  })
  return toTexture(canvas)
}

// ---------------------------------------------------------------- characters

/** Slopzilla's hide: slick green, blotchy, and covered in almost-writing. */
export function slopSkinTexture(): THREE.CanvasTexture {
  const rng = createRng(4242)
  const size = 512
  const canvas = makeCanvas(size, size, (context) => {
    const gradient = context.createLinearGradient(0, 0, 0, size)
    gradient.addColorStop(0, '#9be23a')
    gradient.addColorStop(1, '#4f9a26')
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
    const everything = { x: 0, y: 0, width: size, height: size }
    blotches(context, rng, everything, 70, 'rgba(30, 92, 24, 0.5)', 14, 60)
    blotches(context, rng, everything, 50, 'rgba(214, 255, 120, 0.4)', 8, 34)
    for (let line = 0; line < 22; line += 1) {
      gibberish(context, rng, rng() * size, rng() * size, randRange(rng, 14, 34), 5, 'rgba(22, 70, 20, 0.5)')
    }
    for (let wart = 0; wart < 160; wart += 1) {
      const x = rng() * size
      const y = rng() * size
      const radius = randRange(rng, 2, 7)
      context.fillStyle = 'rgba(24, 74, 20, 0.55)'
      context.beginPath()
      context.arc(x, y, radius, 0, Math.PI * 2)
      context.fill()
      context.fillStyle = 'rgba(226, 255, 170, 0.7)'
      context.beginPath()
      context.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.35, 0, Math.PI * 2)
      context.fill()
    }
    grain(context, size, size, rng, 0.2)
  })
  return tiling(toTexture(canvas), 3, 2)
}

/** A name tag that floats over another player's head. */
export function labelTexture(text: string, color: string): THREE.CanvasTexture {
  const canvas = makeCanvas(384, 64, (context, width, height) => {
    context.font = '700 34px "Big Shoulders Display Variable", "Arial Narrow", sans-serif'
    context.textBaseline = 'middle'
    const textWidth = Math.min(width - 40, context.measureText(text).width)
    const left = (width - textWidth - 22) / 2
    context.shadowColor = 'rgba(0, 0, 0, 0.75)'
    context.shadowBlur = 6
    context.fillStyle = color
    context.fillRect(left, height / 2 - 12, 6, 24)
    context.fillStyle = '#f6f2e8'
    context.fillText(text.toUpperCase(), left + 16, height / 2 + 2, width - 40)
  })
  return toTexture(canvas)
}
