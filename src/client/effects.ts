import * as THREE from 'three'
import type { Vec3 } from '../sim/geometry'
import type { Hazard } from '../sim/types'

const TRACER_SECONDS = 0.12
const GLOB_ARC_HEIGHT = 30

interface Tracer {
  line: THREE.Line
  material: THREE.LineBasicMaterial
  life: number
}

interface Ring {
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial
  radius: number
  life: number
  seconds: number
}

interface Glob {
  warning: THREE.Mesh
  ball: THREE.Mesh
  from: THREE.Vector3
  hazard: Hazard
}

/** Short-lived visuals: shot trails, shockwaves and incoming slop. */
export class Effects {
  readonly group = new THREE.Group()

  private circle = new THREE.RingGeometry(0.86, 1, 48)
  private sphere = new THREE.SphereGeometry(1, 12, 10)
  private warningMaterial = new THREE.MeshBasicMaterial({
    color: 0xff4757,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  private slopMaterial = new THREE.MeshBasicMaterial({ color: 0x9be564 })
  private tracers: Tracer[] = []
  private rings: Ring[] = []
  private globs = new Map<number, Glob>()

  /** A quick line from the muzzle to wherever the shot landed. */
  tracer(from: Vec3, to: Vec3, color: THREE.ColorRepresentation) {
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
    ])
    const material = new THREE.LineBasicMaterial({ color, transparent: true })
    const line = new THREE.Line(geometry, material)
    this.tracers.push({ line, material, life: TRACER_SECONDS })
    this.group.add(line)
  }

  /** A circle on the ground that grows to `radius` and fades. */
  ring(x: number, z: number, radius: number, color: THREE.ColorRepresentation, seconds = 0.6) {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const mesh = new THREE.Mesh(this.circle, material)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(x, 0.15, z)
    this.rings.push({ mesh, material, radius, life: seconds, seconds })
    this.group.add(mesh)
  }

  /** Shows a warning circle and a flying glob for each slop spit in the air. */
  setHazards(hazards: readonly Hazard[], mouth: Vec3 | null, now: number) {
    for (const hazard of hazards) {
      if (this.globs.has(hazard.id)) continue
      const warning = new THREE.Mesh(this.circle, this.warningMaterial)
      warning.rotation.x = -Math.PI / 2
      warning.scale.setScalar(hazard.radius)
      warning.position.set(hazard.x, 0.2, hazard.z)
      const ball = new THREE.Mesh(this.sphere, this.slopMaterial)
      ball.scale.setScalar(1.6)
      const from = mouth
        ? new THREE.Vector3(mouth.x, mouth.y, mouth.z)
        : new THREE.Vector3(hazard.x, GLOB_ARC_HEIGHT, hazard.z)
      this.globs.set(hazard.id, { warning, ball, from, hazard })
      this.group.add(warning, ball)
    }

    for (const [id, glob] of this.globs) {
      const { hazard } = glob
      if (!hazards.some((live) => live.id === id)) {
        this.group.remove(glob.warning, glob.ball)
        this.globs.delete(id)
        continue
      }
      const flight = hazard.landsAt - hazard.firedAt
      const progress = THREE.MathUtils.clamp((now - hazard.firedAt) / flight, 0, 1)
      glob.ball.position.set(
        THREE.MathUtils.lerp(glob.from.x, hazard.x, progress),
        THREE.MathUtils.lerp(glob.from.y, 0, progress) +
          Math.sin(progress * Math.PI) * GLOB_ARC_HEIGHT,
        THREE.MathUtils.lerp(glob.from.z, hazard.z, progress),
      )
    }
  }

  update(dt: number, time: number) {
    for (const tracer of this.tracers) {
      tracer.life -= dt
      tracer.material.opacity = Math.max(0, tracer.life / TRACER_SECONDS)
      if (tracer.life > 0) continue
      this.group.remove(tracer.line)
      tracer.line.geometry.dispose()
      tracer.material.dispose()
    }
    this.tracers = this.tracers.filter((tracer) => tracer.life > 0)

    for (const ring of this.rings) {
      ring.life -= dt
      const progress = 1 - Math.max(0, ring.life / ring.seconds)
      ring.mesh.scale.setScalar(Math.max(0.01, ring.radius * progress))
      ring.material.opacity = 1 - progress
      if (ring.life > 0) continue
      this.group.remove(ring.mesh)
      ring.material.dispose()
    }
    this.rings = this.rings.filter((ring) => ring.life > 0)

    this.warningMaterial.opacity = 0.5 + Math.sin(time * 14) * 0.3
  }

  dispose() {
    this.circle.dispose()
    this.sphere.dispose()
    this.warningMaterial.dispose()
    this.slopMaterial.dispose()
    for (const tracer of this.tracers) {
      tracer.line.geometry.dispose()
      tracer.material.dispose()
    }
    for (const ring of this.rings) ring.material.dispose()
  }
}
