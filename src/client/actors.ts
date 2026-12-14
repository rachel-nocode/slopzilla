import * as THREE from 'three'
import { CONFIG } from '../sim/config'
import type { SlopzillaState } from '../sim/types'
import { COLOR } from './palette'
import type { Particles } from './particles'
import { labelTexture, slopSkinTexture } from './textures'

const P = CONFIG.player
const S = CONFIG.slopzilla

/** Blends two angles the short way round. */
export function lerpAngle(from: number, to: number, amount: number) {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + delta * amount
}

/** Moves a value toward a target, quicker the further away it is. */
function ease(value: number, target: number, dt: number, speed: number) {
  return THREE.MathUtils.lerp(value, target, Math.min(1, dt * speed))
}

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1)

/** A box-shaped body part, hung on `parent`. */
function block(
  parent: THREE.Object3D,
  material: THREE.Material,
  size: [number, number, number],
  at: [number, number, number],
) {
  const mesh = new THREE.Mesh(UNIT_BOX, material)
  mesh.scale.set(...size)
  mesh.position.set(...at)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

// ------------------------------------------------------------------- players

const TROUSERS = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.9 })
const GEAR = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.6, metalness: 0.3 })
const HELMET = new THREE.MeshStandardMaterial({ color: 0xe9e1d0, roughness: 0.7 })
const VISOR = new THREE.MeshStandardMaterial({ color: 0x1c2a33, roughness: 0.2, metalness: 0.6 })
const PACK = new THREE.MeshStandardMaterial({ color: 0xb99a63, roughness: 0.95 })
const HIP = 0.86
/** Supplies that fill the backpack to its largest size. */
const FULL_PACK = 150

/** Another player: a runner in a coloured jacket, with a pack that fills up. */
export class PlayerActor {
  readonly group = new THREE.Group()

  private jacket: THREE.MeshStandardMaterial
  private torso = new THREE.Group()
  private legs: THREE.Group[] = []
  private pack: THREE.Mesh
  private label = new THREE.Sprite(
    new THREE.SpriteMaterial({ depthWrite: false, transparent: true, fog: false }),
  )
  private labelText = ''
  private stride = 0
  private last = new THREE.Vector3()
  private placed = false
  private color: string

  constructor(color: string) {
    this.color = color
    this.jacket = new THREE.MeshStandardMaterial({ color, roughness: 0.8, transparent: true })

    for (const side of [-1, 1]) {
      const leg = new THREE.Group()
      leg.position.set(side * 0.13, HIP, 0)
      block(leg, TROUSERS, [0.2, HIP, 0.24], [0, -HIP / 2, 0])
      block(leg, GEAR, [0.22, 0.14, 0.34], [0, -HIP + 0.07, -0.05])
      this.legs.push(leg)
      this.group.add(leg)
    }

    // Everything above the hips leans with the player's aim.
    this.torso.position.y = HIP
    block(this.torso, this.jacket, [0.5, 0.6, 0.28], [0, 0.32, 0])
    block(this.torso, HELMET, [0.27, 0.27, 0.29], [0, 0.78, -0.01])
    block(this.torso, VISOR, [0.22, 0.09, 0.04], [0, 0.79, -0.15])
    for (const side of [-1, 1]) {
      const arm = block(this.torso, this.jacket, [0.14, 0.5, 0.16], [side * 0.3, 0.32, -0.16])
      arm.rotation.x = -1.05
    }
    block(this.torso, GEAR, [0.07, 0.1, 0.8], [0.1, 0.3, -0.55])
    block(this.torso, GEAR, [0.05, 0.16, 0.08], [0.1, 0.2, -0.42])
    this.pack = block(this.torso, PACK, [0.4, 0.46, 0.22], [0, 0.34, 0.25])

    this.label.scale.set(2.7, 0.45, 1)
    this.label.position.y = P.HEIGHT + 0.42
    this.group.add(this.torso, this.label)
  }

  /** Puts the player in the world and keeps their legs moving. */
  place(x: number, y: number, z: number, yaw: number, pitch: number, dt: number) {
    const travelled = this.placed ? Math.hypot(x - this.last.x, z - this.last.z) : 0
    this.placed = true
    this.last.set(x, y, z)
    this.group.position.set(x, y, z)
    this.group.rotation.y = yaw
    this.torso.rotation.x = pitch * 0.55

    const speed = dt > 0 ? Math.min(travelled / dt, P.SPRINT_SPEED) : 0
    this.stride += travelled * 2.6
    const swing = Math.sin(this.stride) * 0.75 * Math.min(1, speed / P.WALK_SPEED)
    this.legs[0].rotation.x = swing
    this.legs[1].rotation.x = -swing
    this.torso.position.y = HIP + Math.abs(Math.cos(this.stride)) * 0.04 * Math.min(1, speed / 3)
  }

  setLabel(text: string) {
    if (text === this.labelText) return
    this.labelText = text
    this.label.material.map?.dispose()
    this.label.material.map = labelTexture(text, this.color)
    this.label.material.needsUpdate = true
  }

  /** The pack swells as it fills, so a rich target is easy to spot. */
  setCarrying(carrying: number) {
    const full = Math.min(1, carrying / FULL_PACK)
    this.pack.scale.set(0.4 + full * 0.16, 0.46 + full * 0.3, 0.22 + full * 0.3)
    this.pack.position.set(0, 0.34 + full * 0.12, 0.25 + full * 0.15)
  }

  /** Faded while spawn protection is on. */
  setShielded(shielded: boolean) {
    this.jacket.opacity = shielded ? 0.4 : 1
  }

  dispose() {
    this.jacket.dispose()
    this.label.material.map?.dispose()
    this.label.material.dispose()
  }
}

// ----------------------------------------------------------------- Slopzilla

const NECK: [number, number, number] = [0, S.BODY_HEIGHT - 2, -1.5]
const FINGERS = 7
const TAIL_SEGMENTS = 7
const STEP_LENGTH = 11
const PLATES = 9

const SPHERE = new THREE.SphereGeometry(1, 20, 14)
const SPIKE = new THREE.ConeGeometry(1, 1, 5)
const LIMB = new THREE.CylinderGeometry(0.82, 1, 1, 12)

function round(
  parent: THREE.Object3D,
  material: THREE.Material,
  radius: number,
  stretch: [number, number, number],
  at: [number, number, number],
) {
  const mesh = new THREE.Mesh(SPHERE, material)
  mesh.scale.set(radius * stretch[0], radius * stretch[1], radius * stretch[2])
  mesh.position.set(...at)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function spike(
  parent: THREE.Object3D,
  material: THREE.Material,
  width: number,
  length: number,
  at: [number, number, number],
  tilt: [number, number, number] = [0, 0, 0],
) {
  const mesh = new THREE.Mesh(SPIKE, material)
  mesh.scale.set(width, length, width)
  mesh.position.set(...at)
  mesh.rotation.set(...tilt)
  mesh.castShadow = true
  parent.add(mesh)
  return mesh
}

/**
 * Slopzilla. Built to match the hit areas the server uses: a body 7 m
 * across and 32 m tall, and a head out in front on top. He is made of slop,
 * so he has one eye and several fingers too many.
 */
export class SlopzillaActor {
  readonly group = new THREE.Group()

  private skin = new THREE.MeshStandardMaterial({
    map: slopSkinTexture(),
    roughness: 0.3,
    emissive: 0xff5a1f,
    emissiveIntensity: 0,
  })
  private belly = new THREE.MeshStandardMaterial({ color: COLOR.slopBelly, roughness: 0.45 })
  private plates = new THREE.MeshStandardMaterial({
    color: COLOR.slopDeep,
    roughness: 0.5,
    emissive: COLOR.amber,
    emissiveIntensity: 0,
  })
  private bone = new THREE.MeshStandardMaterial({ color: 0xf0e7d0, roughness: 0.5 })
  private mouth = new THREE.MeshStandardMaterial({ color: 0x4d1238, roughness: 0.6 })
  private eye = new THREE.MeshBasicMaterial({ color: COLOR.slopEye, toneMapped: false })
  private pupil = new THREE.MeshBasicMaterial({ color: 0x10140a })
  private torsoShape: THREE.LatheGeometry

  private body = new THREE.Group()
  private head = new THREE.Group()
  private jaw = new THREE.Group()
  private legs: THREE.Group[] = []
  private arms: THREE.Group[] = []
  private tail: THREE.Group[] = []
  private eyes: THREE.Mesh[] = []

  private particles: Particles
  private lean = 0
  private stride = 0
  private last = new THREE.Vector2()
  private placed = false
  private stompAmount = 0
  private spitAmount = 0
  private dripDue = 0
  private dripSpot = new THREE.Vector3()

  constructor(particles: Particles) {
    this.particles = particles
    const { skin, belly, plates, bone } = this

    // Legs stay planted while the rest of him sways. He faces -Z.
    for (const side of [-1, 1]) {
      const leg = new THREE.Group()
      leg.position.set(side * 4.3, 12, 0.5)
      const thigh = new THREE.Mesh(LIMB, skin)
      thigh.scale.set(3.9, 12, 3.9)
      thigh.position.y = -6
      thigh.castShadow = true
      leg.add(thigh)
      round(leg, skin, 4.4, [1, 0.42, 1.35], [0, -10.6, -1.6])
      for (const toe of [-1, 0, 1]) {
        spike(leg, bone, 0.8, 2.6, [toe * 2.2, -11.4, -7.2], [-Math.PI / 2, 0, 0])
      }
      this.legs.push(leg)
      this.group.add(leg)
    }

    // A pear-shaped body, widest at the hips.
    this.torsoShape = new THREE.LatheGeometry(
      [
        [0.1, 7],
        [6.4, 8.5],
        [7.6, 13],
        [7.4, 19],
        [6.3, 25],
        [5, 29.5],
        [4, 32.5],
        [0.1, 33.5],
      ].map(([radius, height]) => new THREE.Vector2(radius, height)),
      24,
    )
    const torso = new THREE.Mesh(this.torsoShape, skin)
    torso.castShadow = true
    torso.receiveShadow = true
    this.body.add(torso)
    round(this.body, belly, 5.6, [1, 1.55, 0.62], [0, 17.5, -4.1])

    // Plates down his back. They glow as the stagger bar fills.
    for (let plate = 0; plate < PLATES; plate += 1) {
      const along = plate / (PLATES - 1)
      const size = 1.2 + Math.sin(along * Math.PI) * 2.4
      spike(
        this.body,
        plates,
        size * 0.55,
        size * 2,
        [0, 31 - along * 20, 4 + Math.sin(along * Math.PI) * 3.4],
        [0.9 - along * 0.5, 0, 0],
      )
    }

    for (const side of [-1, 1]) {
      const arm = new THREE.Group()
      arm.position.set(side * 6.2, 24.5, -1)
      const upper = new THREE.Mesh(LIMB, skin)
      upper.scale.set(1.9, 8, 1.9)
      upper.position.y = -4
      upper.castShadow = true
      arm.add(upper)
      round(arm, skin, 2, [1, 1, 1], [0, -8.4, 0])
      for (let finger = 0; finger < FINGERS; finger += 1) {
        const fan = (finger / (FINGERS - 1) - 0.5) * 2.2
        spike(
          arm,
          bone,
          0.42,
          3 + (finger % 3) * 0.7,
          [Math.sin(fan) * 1.9, -9.6 - Math.cos(fan) * 1.6, 0],
          [0, 0, Math.PI - fan * 0.8],
        )
      }
      arm.rotation.set(-0.95, 0, side * 0.18)
      this.arms.push(arm)
      this.body.add(arm)
    }

    this.buildHead()
    this.buildTail()
    this.group.add(this.body)
  }

  private buildHead() {
    const { skin, bone, head, jaw } = this
    head.position.set(...NECK)
    this.body.add(head)
    // Measured from the neck, so the skull lands on the server's head sphere.
    const skullY = S.HEAD_HEIGHT - NECK[1]
    const skullZ = -S.HEAD_FORWARD - NECK[2]

    round(head, skin, 3.4, [1, 1.3, 1], [0, 1.4, -1])
    round(head, skin, S.HEAD_RADIUS, [1, 0.88, 1.12], [0, skullY, skullZ])
    round(head, skin, 3.3, [1.05, 0.62, 1.35], [0, skullY - 0.7, skullZ - 4])
    for (const side of [-1, 1]) {
      spike(head, bone, 0.9, 3.4, [side * 2.6, skullY + 3.6, skullZ + 1.6], [-0.5, 0, side * -0.45])
      const brow = block(head, skin, [2.6, 0.7, 1.6], [side * 2.1, skullY + 2.3, skullZ - 3])
      brow.rotation.z = side * -0.4
    }
    for (let tooth = 0; tooth < 7; tooth += 1) {
      spike(
        head,
        bone,
        0.34,
        1.3,
        [(tooth - 3) * 0.95, skullY - 2.5, skullZ - 7.2 + Math.abs(tooth - 3) * 0.5],
        [Math.PI, 0, 0],
      )
    }

    // Two eyes where they belong, and a third that is not quite right.
    const eyeSpots: [number, number, number, number][] = [
      [-2.4, skullY + 1.5, skullZ - 3.5, 1],
      [2.4, skullY + 1.5, skullZ - 3.5, 1],
      [0.9, skullY + 3.3, skullZ - 2.3, 0.55],
    ]
    for (const [x, y, z, size] of eyeSpots) {
      const eye = round(head, this.eye, size, [1, 1, 1], [x, y, z])
      eye.castShadow = false
      const slit = new THREE.Mesh(UNIT_BOX, this.pupil)
      slit.scale.set(0.16, 1.5, 0.3)
      slit.position.z = -0.9
      eye.add(slit)
      this.eyes.push(eye)
    }

    jaw.position.set(0, skullY - 2.2, skullZ + 0.5)
    round(jaw, skin, 3.1, [1, 0.4, 1.3], [0, -0.3, -4])
    round(jaw, this.mouth, 2.6, [1, 0.2, 1.2], [0, 0.3, -4])
    for (let tooth = 0; tooth < 6; tooth += 1) {
      spike(jaw, bone, 0.3, 1.1, [(tooth - 2.5) * 0.95, 0.8, -7 + Math.abs(tooth - 2.5) * 0.45])
    }
    head.add(jaw)
  }

  /** A chain of joints, each one hung on the last, so a sway runs down it. */
  private buildTail() {
    let parent: THREE.Object3D = this.body
    for (let index = 0; index < TAIL_SEGMENTS; index += 1) {
      const joint = new THREE.Group()
      const taper = 1 - index / TAIL_SEGMENTS
      joint.position.set(0, index === 0 ? 10 : -0.6, index === 0 ? 5 : 4.6)
      round(joint, this.skin, 1.2 + taper * 4, [1, 0.9, 1.5], [0, 0, 2])
      if (index % 2 === 0) spike(joint, this.plates, 0.5 + taper, 1.6 + taper * 2.4, [0, 2.6 * taper + 1.2, 2])
      parent.add(joint)
      parent = joint
      this.tail.push(joint)
    }
  }

  /** A foot coming down: he drops, then springs back. */
  stomp() {
    this.stompAmount = 1
  }

  /** Throws his jaw open, as he does when he spits. */
  spit() {
    this.spitAmount = 1
  }

  update(state: SlopzillaState, x: number, z: number, yaw: number, time: number, dt: number) {
    const down = state.mode === 'staggered'
    const travelled = this.placed ? Math.hypot(x - this.last.x, z - this.last.y) : 0
    this.placed = true
    this.last.set(x, z)
    this.stride += (travelled / STEP_LENGTH) * Math.PI

    this.stompAmount = Math.max(0, this.stompAmount - dt * 2.2)
    this.spitAmount = Math.max(0, this.spitAmount - dt * 1.4)
    this.lean = ease(this.lean, down ? 0.42 : 0, dt, 3)

    const step = Math.sin(this.stride)
    const breath = Math.sin(time * 1.3)
    this.group.position.set(x, 0, z)
    this.group.rotation.y = yaw
    this.legs[0].rotation.x = step * 0.4
    this.legs[1].rotation.x = -step * 0.4

    const squat = this.stompAmount ** 2 * 2.4
    this.body.position.y = Math.abs(Math.cos(this.stride)) * 0.7 - squat - this.lean * 2
    this.body.rotation.set(this.lean - squat * 0.03, 0, step * 0.045)
    this.body.scale.y = 1 + breath * 0.008

    // Arms droop when he is down, and swing against his legs when he walks.
    this.arms.forEach((arm, index) => {
      const side = index === 0 ? -1 : 1
      arm.rotation.x = ease(arm.rotation.x, down ? 0.1 : -0.95 + step * side * 0.2, dt, 4)
    })
    this.tail.forEach((joint, index) => {
      joint.rotation.y = Math.sin(time * 1.5 - index * 0.7) * (down ? 0.03 : 0.13)
      joint.rotation.x = index === 0 ? 0.42 : 0.07
    })

    const gape = down ? 0.5 : Math.max(this.spitAmount * 0.75, 0.06 + breath * 0.04)
    this.jaw.rotation.x = ease(this.jaw.rotation.x, gape, dt, 12)
    this.head.rotation.set(
      down ? 0.5 : -this.spitAmount * 0.25,
      down ? 0 : Math.sin(time * 0.45) * 0.2,
      0,
    )
    for (const eye of this.eyes) eye.scale.y = ease(eye.scale.y, eye.scale.x * (down ? 0.2 : 1), dt, 6)

    // He heats up as the stagger bar fills, and flickers once he is down.
    const heat = down ? 0.55 + Math.sin(time * 18) * 0.25 : state.pressure
    this.skin.emissiveIntensity = heat * 0.07
    this.plates.emissiveIntensity = 0.15 + heat * 2.4

    this.drip(dt)
  }

  /** Slop runs off his chin the whole time. */
  private drip(dt: number) {
    this.dripDue -= dt
    if (this.dripDue > 0) return
    this.dripDue = 0.12
    this.jaw.getWorldPosition(this.dripSpot)
    this.particles.emit({
      x: this.dripSpot.x + (Math.random() - 0.5) * 4,
      y: this.dripSpot.y - 1,
      z: this.dripSpot.z + (Math.random() - 0.5) * 4,
      vy: -2,
      size: 0.7 + Math.random() * 0.7,
      color: COLOR.slop,
      alpha: 0.95,
      seconds: 2.4,
      gravity: 22,
    })
  }

  dispose() {
    this.torsoShape.dispose()
    this.skin.map?.dispose()
    for (const material of [this.skin, this.belly, this.plates, this.bone, this.mouth, this.eye, this.pupil]) {
      material.dispose()
    }
  }
}
