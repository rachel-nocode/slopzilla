import * as THREE from 'three'
import type { Vec3 } from '../sim/geometry'
import type { Hazard } from '../sim/types'
import { COLOR } from './palette'
import type { Particles } from './particles'

const TRACER_SECONDS = 0.11
const TRACER_POOL = 28
const GLOB_ARC_HEIGHT = 30
const SPLAT_SECONDS = 4

export type ImpactKind = 'dust' | 'slop' | 'spark'

interface Tracer {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  from: THREE.Vector3
  to: THREE.Vector3
  life: number
}

/** A flat shape on the ground that changes over its short life. */
interface Mark {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  radius: number
  life: number
  seconds: number
  grows: boolean
}

interface Glob {
  warning: THREE.Group
  ball: THREE.Mesh
  from: THREE.Vector3
  hazard: Hazard
}

function spread(amount: number) {
  return (Math.random() - 0.5) * 2 * amount
}

/** Short-lived visuals: shot trails, impacts, shockwaves and flying slop. */
export class Effects {
  readonly group = new THREE.Group()

  private particles: Particles
  // Thin at the gun, wider at the far end, so it looks even from behind it.
  private streak = new THREE.CylinderGeometry(1, 0.1, 1, 5, 1).rotateX(Math.PI / 2)
  private ring = new THREE.RingGeometry(0.8, 1, 56).rotateX(-Math.PI / 2)
  private disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2)
  private sphere = new THREE.SphereGeometry(1, 14, 10)
  private warningPaint = this.flatPaint(COLOR.danger)
  private slopPaint = new THREE.MeshStandardMaterial({
    color: COLOR.slop,
    roughness: 0.2,
    emissive: COLOR.slop,
    emissiveIntensity: 0.4,
  })
  private tracers: Tracer[] = []
  private nextTracer = 0
  private marks: Mark[] = []
  private globs = new Map<number, Glob>()
  private tail = new THREE.Vector3()

  constructor(particles: Particles) {
    this.particles = particles
    for (let index = 0; index < TRACER_POOL; index += 1) {
      const mesh = new THREE.Mesh(this.streak, this.flatPaint(COLOR.tracer))
      mesh.visible = false
      mesh.frustumCulled = false
      this.tracers.push({ mesh, from: new THREE.Vector3(), to: new THREE.Vector3(), life: 0 })
      this.group.add(mesh)
    }
  }

  private flatPaint(color: THREE.ColorRepresentation) {
    return new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    })
  }

  /** A quick streak from the muzzle to wherever the shot landed. */
  tracer(from: Vec3, to: Vec3, color: THREE.ColorRepresentation) {
    const tracer = this.tracers[this.nextTracer]
    this.nextTracer = (this.nextTracer + 1) % TRACER_POOL
    tracer.from.set(from.x, from.y, from.z)
    tracer.to.set(to.x, to.y, to.z)
    tracer.life = TRACER_SECONDS
    tracer.mesh.material.color.set(color).lerp(new THREE.Color(0xffffff), 0.55)
    tracer.mesh.visible = true
  }

  /** What a shot kicks up where it lands. */
  impact(at: Vec3, kind: ImpactKind) {
    const big = kind === 'slop'
    for (let puff = 0; puff < (big ? 8 : 5); puff += 1) {
      this.particles.emit({
        x: at.x,
        y: at.y,
        z: at.z,
        vx: spread(big ? 6 : 1.6),
        vy: big ? 2 + Math.random() * 5 : Math.random() * 1.8,
        vz: spread(big ? 6 : 1.6),
        size: big ? 0.9 + Math.random() : kind === 'spark' ? 0.18 : 0.3 + Math.random() * 0.3,
        grow: kind === 'dust' ? 1.3 : 0,
        color: big ? COLOR.slop : kind === 'spark' ? 0xfff3c4 : COLOR.dust,
        alpha: 0.85,
        seconds: big ? 1 : 0.35 + Math.random() * 0.4,
        gravity: big ? 16 : 0,
        drag: big ? 0 : 3,
      })
    }
  }

  private mark(
    shape: THREE.BufferGeometry,
    color: THREE.ColorRepresentation,
    x: number,
    z: number,
    radius: number,
    seconds: number,
    grows: boolean,
  ) {
    const mesh = new THREE.Mesh(shape, this.flatPaint(color))
    mesh.position.set(x, 0.12 + this.marks.length * 0.004, z)
    mesh.scale.setScalar(grows ? 0.01 : radius)
    this.marks.push({ mesh, radius, life: seconds, seconds, grows })
    this.group.add(mesh)
  }

  /** A stomp: a ring racing outward, with a wall of dust behind it. */
  shockwave(x: number, z: number, radius: number) {
    this.mark(this.ring, COLOR.amber, x, z, radius, 0.6, true)
    for (let puff = 0; puff < 26; puff += 1) {
      const angle = (puff / 26) * Math.PI * 2
      const speed = radius * (0.9 + Math.random() * 0.6)
      this.particles.emit({
        x: x + Math.cos(angle) * 3,
        y: 0.8,
        z: z + Math.sin(angle) * 3,
        vx: Math.cos(angle) * speed,
        vy: 1 + Math.random() * 3,
        vz: Math.sin(angle) * speed,
        size: 3,
        grow: 4.5,
        color: COLOR.dust,
        alpha: 0.5,
        seconds: 1.3 + Math.random() * 0.8,
        drag: 1.6,
      })
    }
  }

  /** Slop landing: a puddle that lingers, and a spray of droplets. */
  splat(x: number, z: number, radius: number) {
    this.mark(this.disc, COLOR.slop, x, z, radius, SPLAT_SECONDS, false)
    this.mark(this.ring, 0xe9ffb0, x, z, radius, 0.45, true)
    for (let drop = 0; drop < 22; drop += 1) {
      this.particles.emit({
        x: x + spread(radius * 0.5),
        y: 0.5,
        z: z + spread(radius * 0.5),
        vx: spread(9),
        vy: 5 + Math.random() * 9,
        vz: spread(9),
        size: 0.6 + Math.random() * 0.9,
        color: COLOR.slop,
        seconds: 1.4,
        gravity: 20,
      })
    }
  }

  /**
   * Shows a warning circle and a flying glob for each slop spit in the air.
   * True when a new one has just been launched.
   */
  setHazards(hazards: readonly Hazard[], mouth: Vec3 | null, now: number): boolean {
    let launched = false
    for (const hazard of hazards) {
      if (this.globs.has(hazard.id)) continue
      launched = true
      const warning = new THREE.Group()
      warning.add(new THREE.Mesh(this.ring, this.warningPaint), new THREE.Mesh(this.disc, this.warningPaint))
      warning.children[1].scale.setScalar(0.8)
      warning.scale.setScalar(hazard.radius)
      warning.position.set(hazard.x, 0.16, hazard.z)
      const ball = new THREE.Mesh(this.sphere, this.slopPaint)
      ball.castShadow = true
      const from = mouth
        ? new THREE.Vector3(mouth.x, mouth.y, mouth.z)
        : new THREE.Vector3(hazard.x, GLOB_ARC_HEIGHT, hazard.z)
      this.globs.set(hazard.id, { warning, ball, from, hazard })
      this.group.add(warning, ball)
    }

    for (const [id, glob] of this.globs) {
      const { hazard, ball } = glob
      if (!hazards.some((live) => live.id === id)) {
        this.group.remove(glob.warning, ball)
        this.globs.delete(id)
        continue
      }
      const flight = hazard.landsAt - hazard.firedAt
      const progress = THREE.MathUtils.clamp((now - hazard.firedAt) / flight, 0, 1)
      ball.position.set(
        THREE.MathUtils.lerp(glob.from.x, hazard.x, progress),
        THREE.MathUtils.lerp(glob.from.y, 0, progress) +
          Math.sin(progress * Math.PI) * GLOB_ARC_HEIGHT,
        THREE.MathUtils.lerp(glob.from.z, hazard.z, progress),
      )
      // It wobbles in the air and leaves a trail.
      const wobble = Math.sin(now * 0.03 + id) * 0.25
      ball.scale.set(1.9 + wobble, 1.9 - wobble, 1.9 + wobble)
      this.particles.emit({
        x: ball.position.x + spread(0.8),
        y: ball.position.y + spread(0.8),
        z: ball.position.z + spread(0.8),
        size: 1.6,
        grow: -1.4,
        color: COLOR.slop,
        alpha: 0.7,
        seconds: 0.7,
        gravity: 4,
      })
    }
    return launched
  }

  update(dt: number, time: number) {
    for (const tracer of this.tracers) {
      if (tracer.life <= 0) continue
      tracer.life -= dt
      if (tracer.life <= 0) {
        tracer.mesh.visible = false
        continue
      }
      // The lit part of the trail chases the bullet toward the target.
      const left = tracer.life / TRACER_SECONDS
      this.tail.lerpVectors(tracer.from, tracer.to, (1 - left) * 0.85)
      const length = this.tail.distanceTo(tracer.to)
      tracer.mesh.position.lerpVectors(this.tail, tracer.to, 0.5)
      tracer.mesh.lookAt(tracer.to)
      tracer.mesh.scale.set(0.05, 0.05, Math.max(0.01, length))
      tracer.mesh.material.opacity = Math.min(1, left * 1.6)
    }

    for (const mark of this.marks) {
      mark.life -= dt
      const progress = 1 - Math.max(0, mark.life / mark.seconds)
      if (mark.grows) mark.mesh.scale.setScalar(Math.max(0.01, mark.radius * progress))
      mark.mesh.material.opacity = (mark.grows ? 1 : 0.7) * (1 - progress ** 2)
      if (mark.life > 0) continue
      this.group.remove(mark.mesh)
      mark.mesh.material.dispose()
    }
    this.marks = this.marks.filter((mark) => mark.life > 0)

    this.warningPaint.opacity = 0.32 + Math.sin(time * 14) * 0.2
  }

  dispose() {
    for (const shape of [this.streak, this.ring, this.disc, this.sphere]) shape.dispose()
    this.warningPaint.dispose()
    this.slopPaint.dispose()
    for (const tracer of this.tracers) tracer.mesh.material.dispose()
    for (const mark of this.marks) mark.mesh.material.dispose()
  }
}
