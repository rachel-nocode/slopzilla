import * as THREE from 'three'
import { CONFIG } from '../sim/config'
import type { Crate, CrateKind, EvacZone } from '../sim/types'
import type { World } from '../sim/world'

/**
 * Placeholder look for the city. Plain boxes and flat colours on purpose:
 * the art direction comes later and only this file needs to change for it.
 */
const BUILDING_COLORS = [0x596072, 0x4d5464, 0x666d80, 0x545b6e]
const RUBBLE_COLOR = 0x2b2e36
const RUBBLE_HEIGHT = 1.2
const COLLAPSE_SECONDS = 0.7

const CRATE_STYLE: Record<CrateKind, { color: number; size: number }> = {
  supply: { color: 0xf5d76e, size: 0.9 },
  cache: { color: 0xff9f1c, size: 1.4 },
  ammo: { color: 0x4da3ff, size: 0.8 },
  medkit: { color: 0xff5a5f, size: 0.8 },
  drop: { color: 0xc77dff, size: 1.1 },
}

const EVAC_CLOSED = 0xffb020
const EVAC_OPEN = 0x00d68a
const BEAM_HEIGHT = 140

interface Collapse {
  mesh: THREE.Mesh
  fullHeight: number
  elapsed: number
}

/** The meshes for one round's city: ground, buildings, crates and evac zones. */
export class City {
  readonly group = new THREE.Group()

  private box = new THREE.BoxGeometry(1, 1, 1)
  private disc = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true)
  private buildingMaterials = BUILDING_COLORS.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
  )
  private rubbleMaterial = new THREE.MeshStandardMaterial({ color: RUBBLE_COLOR, roughness: 1 })
  private crateMaterials = new Map<CrateKind, THREE.MeshStandardMaterial>()
  private ownedMaterials: THREE.Material[] = []

  private buildings = new Map<number, THREE.Mesh>()
  private destroyed = new Set<number>()
  private collapsing: Collapse[] = []
  private crates = new Map<number, THREE.Mesh>()
  private evac = new Map<number, { group: THREE.Group; material: THREE.MeshBasicMaterial }>()

  constructor(world: World) {
    this.buildGround(world)

    for (const building of world.buildings) {
      const mesh = new THREE.Mesh(
        this.box,
        this.buildingMaterials[building.id % this.buildingMaterials.length],
      )
      mesh.scale.set(
        building.maxX - building.minX,
        building.height,
        building.maxZ - building.minZ,
      )
      mesh.position.set(
        (building.minX + building.maxX) / 2,
        building.height / 2,
        (building.minZ + building.maxZ) / 2,
      )
      this.buildings.set(building.id, mesh)
      this.group.add(mesh)
    }
  }

  private own<M extends THREE.Material>(material: M): M {
    this.ownedMaterials.push(material)
    return material
  }

  private buildGround(world: World) {
    const size = world.half * 2
    const road = new THREE.Mesh(
      this.box,
      this.own(new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 1 })),
    )
    road.scale.set(size + 600, 1, size + 600)
    road.position.y = -0.5
    this.group.add(road)

    // Pavement slabs mark the blocks between the streets.
    const pavement = this.own(new THREE.MeshStandardMaterial({ color: 0x343842, roughness: 1 }))
    const inset = CONFIG.world.STREET / 2
    for (let column = 0; column < world.streets.length - 1; column += 1) {
      for (let row = 0; row < world.streets.length - 1; row += 1) {
        const minX = world.streets[column] + inset
        const maxX = world.streets[column + 1] - inset
        const minZ = world.streets[row] + inset
        const maxZ = world.streets[row + 1] - inset
        const slab = new THREE.Mesh(this.box, pavement)
        slab.scale.set(maxX - minX, 0.04, maxZ - minZ)
        slab.position.set((minX + maxX) / 2, 0.02, (minZ + maxZ) / 2)
        this.group.add(slab)
      }
    }

    // A see-through fence shows where the city ends.
    const fence = this.own(
      new THREE.MeshBasicMaterial({
        color: 0xff4757,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    )
    for (const [x, z, width, depth] of [
      [0, -world.half, size, 0.2],
      [0, world.half, size, 0.2],
      [-world.half, 0, 0.2, size],
      [world.half, 0, 0.2, size],
    ]) {
      const wall = new THREE.Mesh(this.box, fence)
      wall.scale.set(width, 8, depth)
      wall.position.set(x, 4, z)
      this.group.add(wall)
    }
  }

  setDestroyed(ids: readonly number[]) {
    for (const id of ids) {
      if (this.destroyed.has(id)) continue
      this.destroyed.add(id)
      const mesh = this.buildings.get(id)
      if (!mesh) continue
      mesh.material = this.rubbleMaterial
      this.collapsing.push({ mesh, fullHeight: mesh.scale.y, elapsed: 0 })
    }
  }

  setCrates(crates: readonly Crate[]) {
    const seen = new Set<number>()
    for (const crate of crates) {
      seen.add(crate.id)
      if (this.crates.has(crate.id)) continue

      const style = CRATE_STYLE[crate.kind]
      let material = this.crateMaterials.get(crate.kind)
      if (!material) {
        material = this.own(
          new THREE.MeshStandardMaterial({
            color: style.color,
            emissive: style.color,
            emissiveIntensity: 0.35,
          }),
        )
        this.crateMaterials.set(crate.kind, material)
      }
      const mesh = new THREE.Mesh(this.box, material)
      mesh.scale.setScalar(style.size)
      mesh.position.set(crate.x, 0.8, crate.z)
      this.crates.set(crate.id, mesh)
      this.group.add(mesh)
    }
    for (const [id, mesh] of this.crates) {
      if (seen.has(id)) continue
      this.group.remove(mesh)
      this.crates.delete(id)
    }
  }

  setEvac(zones: readonly EvacZone[], now: number) {
    for (const zone of zones) {
      let entry = this.evac.get(zone.id)
      if (!entry) {
        const material = this.own(
          new THREE.MeshBasicMaterial({
            color: EVAC_CLOSED,
            transparent: true,
            opacity: 0.3,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        )
        const group = new THREE.Group()
        const ring = new THREE.Mesh(this.disc, material)
        ring.scale.set(zone.radius, 3, zone.radius)
        ring.position.y = 1.5
        // A tall beam so the zone can be found from across the city.
        const beam = new THREE.Mesh(this.disc, material)
        beam.scale.set(0.8, BEAM_HEIGHT, 0.8)
        beam.position.y = BEAM_HEIGHT / 2
        group.add(ring, beam)
        group.position.set(zone.x, 0, zone.z)
        entry = { group, material }
        this.evac.set(zone.id, entry)
        this.group.add(group)
      }
      entry.material.color.setHex(now >= zone.opensAt ? EVAC_OPEN : EVAC_CLOSED)
    }
    for (const [id, entry] of this.evac) {
      if (zones.some((zone) => zone.id === id)) continue
      this.group.remove(entry.group)
      this.evac.delete(id)
    }
  }

  update(dt: number, time: number) {
    for (const mesh of this.crates.values()) {
      mesh.rotation.y = time * 1.5
      mesh.position.y = 0.8 + Math.sin(time * 2 + mesh.position.x) * 0.12
    }

    for (const collapse of this.collapsing) {
      collapse.elapsed += dt
      const progress = Math.min(1, collapse.elapsed / COLLAPSE_SECONDS)
      const height = THREE.MathUtils.lerp(collapse.fullHeight, RUBBLE_HEIGHT, progress * progress)
      collapse.mesh.scale.y = height
      collapse.mesh.position.y = height / 2
    }
    this.collapsing = this.collapsing.filter(
      (collapse) => collapse.elapsed < COLLAPSE_SECONDS,
    )

    const pulse = 0.25 + Math.sin(time * 4) * 0.08
    for (const entry of this.evac.values()) {
      entry.material.opacity = pulse
    }
  }

  dispose() {
    this.box.dispose()
    this.disc.dispose()
    this.rubbleMaterial.dispose()
    for (const material of [...this.buildingMaterials, ...this.ownedMaterials]) {
      material.dispose()
    }
  }
}
