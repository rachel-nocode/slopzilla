import * as THREE from 'three'
import { CONFIG } from '../sim/config'
import { createRng, pick, randRange, type Rng } from '../sim/rng'
import type { Crate, CrateKind, EvacZone } from '../sim/types'
import type { World } from '../sim/world'
import { COLOR, CRATE_COLOR, GLASS_TINTS, WALL_TINTS } from './palette'
import type { Particles } from './particles'
import {
  crateTexture,
  evacTexture,
  FACADE_BAYS,
  FACADE_FLOORS,
  FACADE_STYLES,
  facadeTexture,
  fadeTexture,
  gritTexture,
  GROUND_MARGIN,
  groundTexture,
  hazardTexture,
  rubbleTexture,
  sandTexture,
  shopfrontTexture,
} from './textures'

/** Heights and widths the facade pictures are drawn for, in metres. */
const FLOOR = 3.4
const BAY = 3.2
const SHOP_HEIGHT = 3.6
const ROOF_SLAB = 0.5
const COLLAPSE_SECONDS = 1.1
/** Loose slabs lying in each ruin, and stumps of wall still standing. */
const SLABS_PER_BUILDING = 7
const STUMPS_PER_BUILDING = 6
const CHUNKS_PER_BUILDING = SLABS_PER_BUILDING + STUMPS_PER_BUILDING
const GLASS_STYLE = FACADE_STYLES.indexOf('glass')
const HIDDEN = 1e-4
const RUBBLE_GREY = new THREE.Color(COLOR.rubble)

const CRATE_LIMIT = 256
const CRATE_KINDS: CrateKind[] = ['supply', 'cache', 'ammo', 'medkit', 'drop']
const CRATE_SIZE: Record<CrateKind, [number, number, number]> = {
  supply: [0.85, 0.75, 0.85],
  cache: [1.3, 0.9, 0.95],
  ammo: [0.8, 0.5, 0.5],
  medkit: [0.65, 0.5, 0.45],
  drop: [0.9, 0.6, 0.7],
}

const OUTSKIRTS = 64
const BEAM_HEIGHT = 170
const SMOKE_PER_SECOND = 9
const SMOKE_FROM = 3.2

// ------------------------------------------------- shared paint and shapes

/** Repeats a material's picture a whole number of times across each wall. */
function tileByInstance(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aTile;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = uv * (abs(normal.y) > 0.5
            ? aTile.xy
            : vec2(abs(normal.x) > 0.5 ? aTile.y : aTile.x, aTile.z));
        #endif`,
      )
  }
  return material
}

function buildKit() {
  const grit = gritTexture(3, 1)
  const fade = fadeTexture()
  return {
    box: new THREE.BoxGeometry(1, 1, 1),
    pole: new THREE.CylinderGeometry(0.09, 0.12, 1, 8),
    gem: new THREE.OctahedronGeometry(0.2),
    tube: new THREE.CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0),
    flat: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    fade,
    walls: FACADE_STYLES.map((style, index) =>
      tileByInstance(
        new THREE.MeshStandardMaterial({
          map: facadeTexture(style, 100 + index),
          roughness: style === 'glass' ? 0.35 : 0.9,
          metalness: style === 'glass' ? 0.25 : 0,
        }),
      ),
    ),
    shops: tileByInstance(
      new THREE.MeshStandardMaterial({ map: shopfrontTexture(31), roughness: 0.8 }),
    ),
    rubbleGround: tileByInstance(
      new THREE.MeshStandardMaterial({ map: rubbleTexture(8), roughness: 1 }),
    ),
    rubbleChunk: new THREE.MeshStandardMaterial({ map: rubbleTexture(9), roughness: 1 }),
    concrete: new THREE.MeshStandardMaterial({ bumpMap: grit, bumpScale: 0.6, roughness: 0.95 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x4d5d5e, roughness: 0.6, metalness: 0.4 }),
    barrier: new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.9 }),
    sand: new THREE.MeshStandardMaterial({
      map: sandTexture(260),
      bumpMap: gritTexture(4, 700),
      bumpScale: 1.2,
      roughness: 1,
    }),
    crates: Object.fromEntries(
      CRATE_KINDS.map((kind) => [
        kind,
        new THREE.MeshStandardMaterial({ map: crateTexture(kind), roughness: 0.75 }),
      ]),
    ) as Record<CrateKind, THREE.MeshStandardMaterial>,
    gemPaint: new THREE.MeshBasicMaterial({ toneMapped: false }),
  }
}

let sharedKit: ReturnType<typeof buildKit> | null = null
/** Paint and shapes that every city reuses. Built once, on first use. */
function kit() {
  return (sharedKit ??= buildKit())
}

const scratch = new THREE.Matrix4()
const scratchScale = new THREE.Vector3()

function setBox(
  mesh: THREE.InstancedMesh,
  index: number,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
) {
  scratch.makeScale(width, height, depth).setPosition(x, y, z)
  mesh.setMatrixAt(index, scratch)
  mesh.instanceMatrix.needsUpdate = true
}

function hide(mesh: THREE.InstancedMesh, index: number) {
  setBox(mesh, index, 0, -10, 0, HIDDEN, HIDDEN, HIDDEN)
}

function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  count: number,
  shadows = true,
) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count))
  mesh.count = count
  // The pieces are spread over the whole city, so there is nothing to skip.
  mesh.frustumCulled = false
  mesh.castShadow = shadows
  mesh.receiveShadow = shadows
  return mesh
}

/** A box-shaped instanced mesh whose picture repeats per piece. */
function tiled(material: THREE.Material, tiles: number[][]) {
  const geometry = kit().box.clone()
  geometry.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(tiles.flat()), 3))
  return instanced(geometry, material, tiles.length)
}

// ------------------------------------------------------------------ the city

interface Structure {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  height: number
  style: number
  tint: THREE.Color
  /** Position in its style's wall mesh. */
  slot: number
  roofProps: { x: number; z: number; width: number; height: number; depth: number; index: number }[]
}

interface Collapse {
  id: number
  elapsed: number
}

interface Beacon {
  group: THREE.Group
  materials: THREE.MeshBasicMaterial[]
  texture: THREE.Texture
  x: number
  z: number
  color: THREE.Color
  smokeDue: number
}

function bays(metres: number) {
  return Math.max(1, Math.round(metres / BAY)) / FACADE_BAYS
}

/** Everything that stands in one round's city, and the ground under it. */
export class City {
  readonly group = new THREE.Group()

  private world: World
  private particles: Particles
  /** The real buildings first, in id order, then the scenery outside town. */
  private structures: Structure[] = []
  private walls: THREE.InstancedMesh[] = []
  private shops!: THREE.InstancedMesh
  private roofs!: THREE.InstancedMesh
  private roofProps!: THREE.InstancedMesh
  private rubbleGround!: THREE.InstancedMesh
  private rubbleChunks!: THREE.InstancedMesh
  private chunkMatrices: THREE.Matrix4[] = []

  private destroyed = new Set<number>()
  private collapsing: Collapse[] = []

  private crateMeshes = new Map<CrateKind, THREE.InstancedMesh>()
  private gems: THREE.InstancedMesh
  private crates: readonly Crate[] = []
  private beacons = new Map<number, Beacon>()

  private ownGeometries: THREE.BufferGeometry[] = []
  private ownMaterials: THREE.Material[] = []
  private ownTextures: THREE.Texture[] = []

  constructor(world: World, particles: Particles, groundResolution: number) {
    this.world = world
    this.particles = particles
    const rng = createRng(world.seed ^ 0x7f4a)

    this.buildGround(groundResolution)
    this.planStructures(rng)
    this.buildStructures(rng)
    this.buildStreetFurniture()

    for (const kind of CRATE_KINDS) {
      const mesh = instanced(kit().box, kit().crates[kind], CRATE_LIMIT)
      mesh.count = 0
      this.crateMeshes.set(kind, mesh)
      this.group.add(mesh)
    }
    this.gems = instanced(kit().gem, kit().gemPaint, CRATE_LIMIT, false)
    this.gems.count = 0
    this.group.add(this.gems)
  }

  // ------------------------------------------------------------- building

  private buildGround(resolution: number) {
    const extent = this.world.half + GROUND_MARGIN
    const texture = groundTexture(this.world, resolution)
    const grit = gritTexture(6, (extent * 2) / 3)
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      bumpMap: grit,
      bumpScale: 0.9,
      roughness: 0.96,
    })
    const plane = new THREE.PlaneGeometry(extent * 2, extent * 2).rotateX(-Math.PI / 2)
    const ground = new THREE.Mesh(plane, material)
    ground.receiveShadow = true

    // Open desert, a step below, runs out to the horizon.
    const desertPlane = new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2)
    const desert = new THREE.Mesh(desertPlane, kit().sand)
    desert.position.y = -0.3
    desert.receiveShadow = true

    this.ownTextures.push(texture, grit)
    this.ownMaterials.push(material)
    this.ownGeometries.push(plane, desertPlane)
    this.group.add(ground, desert)
  }

  private planStructures(rng: Rng) {
    const add = (box: Omit<Structure, 'style' | 'tint' | 'slot' | 'roofProps'>, style: number) => {
      const tints = style === GLASS_STYLE ? GLASS_TINTS : WALL_TINTS
      this.structures.push({
        ...box,
        style,
        tint: new THREE.Color(pick(rng, tints)).multiplyScalar(randRange(rng, 0.88, 1)),
        slot: this.structures.filter((other) => other.style === style).length,
        roofProps: [],
      })
    }

    for (const building of this.world.buildings) {
      const tower = building.height > CONFIG.world.MAX_HEIGHT
      add(building, tower ? GLASS_STYLE : Math.floor(rng() * GLASS_STYLE))
    }

    // Low sheds and depots scattered over the sand outside the barriers.
    const { half } = this.world
    while (this.structures.length < this.world.buildings.length + OUTSKIRTS) {
      const x = randRange(rng, -half - 170, half + 170)
      const z = randRange(rng, -half - 170, half + 170)
      if (Math.max(Math.abs(x), Math.abs(z)) < half + 22) continue
      const width = randRange(rng, 8, 24)
      const depth = randRange(rng, 8, 24)
      add(
        {
          minX: x - width / 2,
          maxX: x + width / 2,
          minZ: z - depth / 2,
          maxZ: z + depth / 2,
          height: rng() < 0.15 ? randRange(rng, 16, 30) : randRange(rng, 4, 12),
        },
        Math.floor(rng() * GLASS_STYLE),
      )
    }
  }

  private buildStructures(rng: Rng) {
    const shared = kit()
    const realCount = this.world.buildings.length

    this.walls = FACADE_STYLES.map((_, style) =>
      tiled(
        shared.walls[style],
        this.structures
          .filter((structure) => structure.style === style)
          .map((structure) => [
            bays(structure.maxX - structure.minX),
            bays(structure.maxZ - structure.minZ),
            Math.max(1, Math.round(structure.height / FLOOR)) / FACADE_FLOORS,
          ]),
      ),
    )
    this.shops = tiled(
      shared.shops,
      this.structures.map((structure) => [
        bays(structure.maxX - structure.minX),
        bays(structure.maxZ - structure.minZ),
        1,
      ]),
    )
    this.roofs = instanced(shared.box, shared.concrete, this.structures.length)
    this.rubbleGround = tiled(
      shared.rubbleGround,
      this.world.buildings.map((building) => [
        (building.maxX - building.minX) / 7,
        (building.maxZ - building.minZ) / 7,
        0.15,
      ]),
    )
    this.rubbleChunks = instanced(shared.box, shared.rubbleChunk, realCount * CHUNKS_PER_BUILDING)

    // Water tanks, lift housings and air handlers on the roofs.
    let propCount = 0
    for (const structure of this.structures) {
      const width = structure.maxX - structure.minX
      const depth = structure.maxZ - structure.minZ
      for (let prop = 0; prop < 1 + Math.floor(rng() * 3); prop += 1) {
        const propWidth = randRange(rng, 1.5, Math.min(6, width * 0.4))
        const propDepth = randRange(rng, 1.5, Math.min(6, depth * 0.4))
        structure.roofProps.push({
          x: randRange(rng, structure.minX + propWidth, structure.maxX - propWidth),
          z: randRange(rng, structure.minZ + propDepth, structure.maxZ - propDepth),
          width: propWidth,
          height: randRange(rng, 1, 3.2),
          depth: propDepth,
          index: propCount,
        })
        propCount += 1
      }
    }
    this.roofProps = instanced(shared.box, shared.concrete, propCount)

    const roofTint = new THREE.Color()
    const turn = new THREE.Quaternion()
    const tilt = new THREE.Euler()
    this.structures.forEach((structure, index) => {
      this.walls[structure.style].setColorAt(structure.slot, structure.tint)
      this.shops.setColorAt(index, roofTint.copy(structure.tint).lerp(new THREE.Color(0xffffff), 0.5))
      this.roofs.setColorAt(index, roofTint.copy(structure.tint).multiplyScalar(0.72))
      for (const prop of structure.roofProps) {
        this.roofProps.setColorAt(prop.index, roofTint.setScalar(randRange(rng, 0.55, 0.85)))
      }
      this.stand(index, structure.height)
      if (index >= realCount) return

      // What will be left once Slopzilla walks through it. Hidden for now.
      hide(this.rubbleGround, index)
      const width = structure.maxX - structure.minX
      const depth = structure.maxZ - structure.minZ
      for (let chunk = 0; chunk < CHUNKS_PER_BUILDING; chunk += 1) {
        const size = new THREE.Vector3()
        const spot = new THREE.Vector3()
        if (chunk < SLABS_PER_BUILDING) {
          size.set(
            randRange(rng, 1.5, Math.min(7, width * 0.45)),
            randRange(rng, 0.3, 0.8),
            randRange(rng, 1.5, Math.min(7, depth * 0.45)),
          )
          spot.set(
            randRange(rng, structure.minX + size.x / 2, structure.maxX - size.x / 2),
            randRange(rng, 0.3, 0.7),
            randRange(rng, structure.minZ + size.z / 2, structure.maxZ - size.z / 2),
          )
          tilt.set(randRange(rng, -0.22, 0.22), rng() * Math.PI, randRange(rng, -0.22, 0.22))
        } else {
          // A stump of wall along one edge, low enough to see over.
          const alongX = rng() < 0.5
          const length = randRange(rng, 2, (alongX ? width : depth) * 0.45)
          size.set(alongX ? length : 0.45, randRange(rng, 0.5, 1.25), alongX ? 0.45 : length)
          const edge = rng() < 0.5 ? 0.3 : -0.3
          spot.set(
            alongX
              ? randRange(rng, structure.minX + length / 2, structure.maxX - length / 2)
              : (edge > 0 ? structure.minX : structure.maxX) + edge,
            size.y / 2,
            alongX
              ? (edge > 0 ? structure.minZ : structure.maxZ) + edge
              : randRange(rng, structure.minZ + length / 2, structure.maxZ - length / 2),
          )
          tilt.set(0, 0, randRange(rng, -0.06, 0.06))
        }
        this.chunkMatrices.push(new THREE.Matrix4().compose(spot, turn.setFromEuler(tilt), size))
        const chunkIndex = index * CHUNKS_PER_BUILDING + chunk
        this.rubbleChunks.setColorAt(
          chunkIndex,
          roofTint.copy(structure.tint).lerp(RUBBLE_GREY, 0.55).multiplyScalar(randRange(rng, 0.7, 1)),
        )
        hide(this.rubbleChunks, chunkIndex)
      }
    })

    this.group.add(
      ...this.walls,
      this.shops,
      this.roofs,
      this.roofProps,
      this.rubbleGround,
      this.rubbleChunks,
    )
  }

  /** Sets how tall a structure stands right now. Zero takes it away. */
  private stand(index: number, height: number) {
    const structure = this.structures[index]
    const wall = this.walls[structure.style]
    const width = structure.maxX - structure.minX
    const depth = structure.maxZ - structure.minZ
    const x = (structure.minX + structure.maxX) / 2
    const z = (structure.minZ + structure.maxZ) / 2

    if (height <= 0) {
      hide(wall, structure.slot)
      hide(this.shops, index)
      hide(this.roofs, index)
      for (const prop of structure.roofProps) hide(this.roofProps, prop.index)
      return
    }

    const shop = Math.min(SHOP_HEIGHT, height)
    setBox(wall, structure.slot, x, height / 2, z, width, height, depth)
    setBox(this.shops, index, x, shop / 2, z, width + 0.24, shop, depth + 0.24)
    setBox(this.roofs, index, x, height + ROOF_SLAB / 2 - 0.1, z, width + 0.5, ROOF_SLAB, depth + 0.5)
    for (const prop of structure.roofProps) {
      const y = height + ROOF_SLAB - 0.1 + prop.height / 2
      setBox(this.roofProps, prop.index, prop.x, y, prop.z, prop.width, prop.height, prop.depth)
    }
  }

  private showRubble(id: number, amount: number) {
    const building = this.world.buildings[id]
    const width = building.maxX - building.minX
    const depth = building.maxZ - building.minZ
    setBox(
      this.rubbleGround,
      id,
      (building.minX + building.maxX) / 2,
      0.09 * amount,
      (building.minZ + building.maxZ) / 2,
      width,
      0.18 * amount,
      depth,
    )
    for (let chunk = 0; chunk < CHUNKS_PER_BUILDING; chunk += 1) {
      const index = id * CHUNKS_PER_BUILDING + chunk
      scratch.copy(this.chunkMatrices[index]).scale(scratchScale.set(1, Math.max(HIDDEN, amount), 1))
      this.rubbleChunks.setMatrixAt(index, scratch)
    }
    this.rubbleChunks.instanceMatrix.needsUpdate = true
  }

  /** Street lamps on every corner and barriers around the edge of town. */
  private buildStreetFurniture() {
    const shared = kit()
    const { half, intersections } = this.world
    const corner = CONFIG.world.STREET / 2 - 0.7
    const lampHeight = 7

    const poles = instanced(shared.pole, shared.metal, intersections.length * 4)
    const heads = instanced(shared.box, shared.metal, intersections.length * 4)
    let lamp = 0
    for (const { x, z } of intersections) {
      for (const [sideX, sideZ] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const poleX = x + sideX * corner
        const poleZ = z + sideZ * corner
        setBox(poles, lamp, poleX, lampHeight / 2, poleZ, 1, lampHeight, 1)
        // The lamp arm reaches out over the road.
        setBox(heads, lamp, poleX - sideX * 0.8, lampHeight, poleZ, 1.9, 0.14, 0.3)
        lamp += 1
      }
    }

    const spacing = 3
    const perSide = Math.ceil((half * 2) / spacing)
    const barriers = instanced(shared.box, shared.barrier, perSide * 4)
    const line = half + 0.6
    for (let step = 0; step < perSide; step += 1) {
      const along = -half + spacing / 2 + step * spacing
      setBox(barriers, step * 4, along, 0.48, -line, 2.7, 0.96, 0.55)
      setBox(barriers, step * 4 + 1, along, 0.48, line, 2.7, 0.96, 0.55)
      scratch.makeRotationY(Math.PI / 2).scale(scratchScale.set(2.7, 0.96, 0.55))
      barriers.setMatrixAt(step * 4 + 2, scratch.setPosition(-line, 0.48, along))
      barriers.setMatrixAt(step * 4 + 3, scratch.setPosition(line, 0.48, along))
    }
    this.group.add(poles, heads, barriers)
  }

  // --------------------------------------------------------------- updates

  /** Flattens buildings. `instant` skips the collapse, for a late arrival. */
  setDestroyed(ids: readonly number[], instant = false) {
    for (const id of ids) {
      if (this.destroyed.has(id) || !this.world.buildings[id]) continue
      this.destroyed.add(id)
      if (instant) {
        this.stand(id, 0)
        this.showRubble(id, 1)
      } else {
        this.collapsing.push({ id, elapsed: 0 })
        this.dust(id, 14)
      }
    }
  }

  private dust(id: number, puffs: number) {
    const building = this.world.buildings[id]
    for (let puff = 0; puff < puffs; puff += 1) {
      const x = randRange(Math.random, building.minX, building.maxX)
      const z = randRange(Math.random, building.minZ, building.maxZ)
      this.particles.emit({
        x,
        y: randRange(Math.random, 1, 5),
        z,
        vx: (x - (building.minX + building.maxX) / 2) * 0.5,
        vy: randRange(Math.random, 1, 5),
        vz: (z - (building.minZ + building.maxZ) / 2) * 0.5,
        size: randRange(Math.random, 5, 9),
        grow: 5,
        color: COLOR.dust,
        alpha: 0.6,
        seconds: randRange(Math.random, 2.4, 4.2),
        drag: 0.8,
      })
    }
  }

  setCrates(crates: readonly Crate[]) {
    this.crates = crates
    const counts = new Map<CrateKind, number>()
    for (const crate of crates) {
      const mesh = this.crateMeshes.get(crate.kind)
      const index = counts.get(crate.kind) ?? 0
      if (!mesh || index >= CRATE_LIMIT) continue
      counts.set(crate.kind, index + 1)
      const [width, height, depth] = CRATE_SIZE[crate.kind]
      scratch.makeRotationY(crate.id * 2.4).scale(scratchScale.set(width, height, depth))
      mesh.setMatrixAt(index, scratch.setPosition(crate.x, height / 2, crate.z))
    }
    for (const [kind, mesh] of this.crateMeshes) {
      mesh.count = counts.get(kind) ?? 0
      mesh.instanceMatrix.needsUpdate = true
    }

    const tint = new THREE.Color()
    this.gems.count = Math.min(crates.length, CRATE_LIMIT)
    for (let index = 0; index < this.gems.count; index += 1) {
      this.gems.setColorAt(index, tint.set(CRATE_COLOR[crates[index].kind]))
    }
    if (this.gems.instanceColor) this.gems.instanceColor.needsUpdate = true
  }

  setEvac(zones: readonly EvacZone[], now: number) {
    for (const zone of zones) {
      const beacon = this.beacons.get(zone.id) ?? this.buildBeacon(zone)
      beacon.color.set(now >= zone.opensAt ? COLOR.open : COLOR.amber)
      for (const material of beacon.materials) material.color.copy(beacon.color)
    }
    for (const [id, beacon] of this.beacons) {
      if (zones.some((zone) => zone.id === id)) continue
      this.group.remove(beacon.group)
      this.disposeBeacon(beacon)
      this.beacons.delete(id)
    }
  }

  /** A painted ring, a low wall of light and a tall beam to find it by. */
  private buildBeacon(zone: EvacZone): Beacon {
    const shared = kit()
    const texture = evacTexture(zone.label.charAt(0))
    const paint = (options: THREE.MeshBasicMaterialParameters) =>
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        ...options,
      })
    const materials = [
      paint({ map: texture, opacity: 0.9 }),
      paint({ map: shared.fade }),
      // Seen from outside only, so standing in the beam does not tint the view.
      paint({ map: shared.fade, fog: false, side: THREE.FrontSide }),
    ]

    const mark = new THREE.Mesh(shared.flat, materials[0])
    mark.scale.setScalar(zone.radius)
    mark.position.y = 0.06
    const wall = new THREE.Mesh(shared.tube, materials[1])
    wall.scale.set(zone.radius, 2.6, zone.radius)
    const beam = new THREE.Mesh(shared.tube, materials[2])
    beam.scale.set(1.3, BEAM_HEIGHT, 1.3)

    const group = new THREE.Group()
    group.position.set(zone.x, 0, zone.z)
    group.add(mark, wall, beam)
    this.group.add(group)

    const beacon: Beacon = {
      group,
      materials,
      texture,
      x: zone.x,
      z: zone.z,
      color: new THREE.Color(),
      smokeDue: 0,
    }
    this.beacons.set(zone.id, beacon)
    return beacon
  }

  private disposeBeacon(beacon: Beacon) {
    beacon.texture.dispose()
    for (const material of beacon.materials) material.dispose()
  }

  update(dt: number, time: number) {
    for (const collapse of this.collapsing) {
      collapse.elapsed += dt
      const progress = Math.min(1, collapse.elapsed / COLLAPSE_SECONDS)
      const full = this.world.buildings[collapse.id].height
      // Slow to start, then it all comes down at once.
      this.stand(collapse.id, progress < 1 ? full * (1 - progress * progress) : 0)
      this.showRubble(collapse.id, progress)
      if (Math.random() < dt * 14) this.dust(collapse.id, 1)
    }
    this.collapsing = this.collapsing.filter((collapse) => collapse.elapsed < COLLAPSE_SECONDS)

    // A small gem turns over every crate so it can be spotted from a way off.
    for (let index = 0; index < this.gems.count; index += 1) {
      const crate = this.crates[index]
      const size = crate.kind === 'cache' ? 1.7 : 1
      const lift = CRATE_SIZE[crate.kind][1] + 0.65 + Math.sin(time * 2.4 + crate.id) * 0.1
      scratch.makeRotationY(time * 1.8 + crate.id).scale(scratchScale.set(size, size * 1.5, size))
      this.gems.setMatrixAt(index, scratch.setPosition(crate.x, lift, crate.z))
    }
    this.gems.instanceMatrix.needsUpdate = true

    const pulse = 0.82 + Math.sin(time * 3.2) * 0.18
    for (const beacon of this.beacons.values()) {
      beacon.materials[1].opacity = 0.42 * pulse
      beacon.materials[2].opacity = 0.34 * pulse
      beacon.smokeDue -= dt
      if (beacon.smokeDue > 0) continue
      beacon.smokeDue = 1 / SMOKE_PER_SECOND
      this.particles.emit({
        x: beacon.x + randRange(Math.random, -0.6, 0.6),
        // Starts above head height, so it never fogs the view of someone inside.
        y: SMOKE_FROM,
        z: beacon.z + randRange(Math.random, -0.6, 0.6),
        vx: randRange(Math.random, 0.4, 1.4),
        vy: randRange(Math.random, 5, 7.5),
        vz: randRange(Math.random, -0.5, 0.5),
        size: 1.4,
        grow: 1.7,
        color: beacon.color,
        alpha: 0.55,
        seconds: 5.5,
        drag: 0.25,
      })
    }
  }

  dispose() {
    for (const mesh of [
      ...this.walls,
      this.shops,
      this.rubbleGround,
    ]) {
      // These carry their own copy of the box, with per-piece tiling.
      mesh.geometry.dispose()
    }
    this.group.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose()
    })
    for (const beacon of this.beacons.values()) this.disposeBeacon(beacon)
    for (const geometry of this.ownGeometries) geometry.dispose()
    for (const material of this.ownMaterials) material.dispose()
    for (const texture of this.ownTextures) texture.dispose()
  }
}
