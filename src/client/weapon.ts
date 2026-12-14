import * as THREE from 'three'
import { COLOR } from './palette'

/** Things the camera carries are drawn on their own layer, over the world. */
export const HELD_LAYER = 1

/**
 * The gun is drawn with a narrower view than the world. A wide view would
 * stretch anything this close to the edge of the screen.
 */
export const HELD_FIELD_OF_VIEW = 50

const REST = new THREE.Vector3(0.18, -0.19, -0.66)
/** On a screen narrower than this the gun moves in, so it stays in view. */
const ROOMY_ASPECT = 1.6
const FORWARD = new THREE.Vector3(0, 0, 1)
const FLASH_SECONDS = 0.055
const BOX = new THREE.BoxGeometry(1, 1, 1)

function ease(value: number, target: number, dt: number, speed: number) {
  return THREE.MathUtils.lerp(value, target, Math.min(1, dt * speed))
}

export interface WeaponMotion {
  /** Metres per second over the ground. */
  speed: number
  sprinting: boolean
  grounded: boolean
  /** How far the view turned this frame, in radians. */
  turned: number
  pitched: number
}

/**
 * The De-Slopper, as seen in the player's hands. It bobs as they walk,
 * lags a little behind a quick turn, and kicks when fired.
 */
export class Weapon {
  readonly group = new THREE.Group()
  /** The tip of the barrel. Shot trails start here. */
  readonly muzzle = new THREE.Object3D()
  /** How far the gun has dipped with the current footstep, in metres. */
  bounce = 0

  private paint = new THREE.MeshStandardMaterial({ color: 0xd8caa8, roughness: 0.7 })
  private metal = new THREE.MeshStandardMaterial({ color: 0x4a4f58, roughness: 0.5, metalness: 0.25 })
  private accent = new THREE.MeshStandardMaterial({ color: COLOR.amber, roughness: 0.6 })
  private tank = new THREE.MeshStandardMaterial({
    color: COLOR.slop,
    roughness: 0.25,
    emissive: COLOR.slop,
    emissiveIntensity: 0.35,
  })
  private glove = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.9 })
  private sleeve = new THREE.MeshStandardMaterial({ color: 0xf2553d, roughness: 0.85 })
  private flashPaint = new THREE.MeshBasicMaterial({
    color: 0xffe2a0,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  })
  private flashShape = new THREE.CircleGeometry(1, 5)
  private flash = new THREE.Group()
  private light = new THREE.PointLight(0xffd28a, 0, 16, 1.6)

  private kick = 0
  private flashLeft = 0
  private stride = 0
  private lower = 0
  private lagX = 0
  private lagY = 0
  private restX = REST.x

  constructor() {
    const part = (
      material: THREE.Material,
      size: [number, number, number],
      at: [number, number, number],
      tilt = 0,
    ) => {
      const mesh = new THREE.Mesh(BOX, material)
      mesh.scale.set(...size)
      mesh.position.set(...at)
      mesh.rotation.x = tilt
      mesh.receiveShadow = true
      this.group.add(mesh)
    }

    /** A forearm, as a bar from the wrist to the elbow. */
    const arm = (wrist: [number, number, number], elbow: [number, number, number]) => {
      const from = new THREE.Vector3(...wrist)
      const along = new THREE.Vector3(...elbow).sub(from)
      const mesh = new THREE.Mesh(BOX, this.sleeve)
      mesh.scale.set(0.062, 0.062, along.length())
      mesh.position.copy(from).addScaledVector(along, 0.5)
      mesh.quaternion.setFromUnitVectors(FORWARD, along.normalize())
      mesh.receiveShadow = true
      this.group.add(mesh)
    }

    // Receiver, stock and the rail along the top.
    part(this.metal, [0.05, 0.075, 0.3], [0, 0, 0])
    part(this.paint, [0.044, 0.06, 0.2], [0, -0.012, 0.25])
    part(this.metal, [0.046, 0.085, 0.03], [0, -0.014, 0.36])
    part(this.metal, [0.02, 0.012, 0.36], [0, 0.043, -0.1])
    part(this.metal, [0.034, 0.03, 0.02], [0, 0.058, 0.1])
    part(this.metal, [0.008, 0.034, 0.008], [0, 0.058, -0.37])
    // Handguard with cooling slots, then the barrel.
    part(this.paint, [0.056, 0.06, 0.26], [0, -0.004, -0.27])
    for (const slot of [-0.2, -0.27, -0.34]) part(this.metal, [0.058, 0.012, 0.04], [0, 0.004, slot])
    part(this.metal, [0.022, 0.022, 0.2], [0, 0.006, -0.48])
    part(this.metal, [0.036, 0.036, 0.06], [0, 0.006, -0.59])
    part(this.accent, [0.052, 0.022, 0.03], [0, 0.036, 0.02])
    part(this.metal, [0.04, 0.1, 0.045], [0, -0.08, 0.08], -0.3)
    // A tank of captured slop where the magazine would be.
    part(this.tank, [0.046, 0.11, 0.06], [0, -0.085, -0.06], 0.1)
    part(this.metal, [0.05, 0.016, 0.066], [0, -0.035, -0.055], 0.1)
    // Gloves, and forearms in the colour of the player's jacket.
    part(this.glove, [0.06, 0.075, 0.065], [0.004, -0.085, 0.085], -0.3)
    arm([0.012, -0.11, 0.11], [0.11, -0.3, 0.4])
    part(this.glove, [0.066, 0.045, 0.09], [-0.004, -0.045, -0.25])
    arm([-0.012, -0.07, -0.235], [-0.15, -0.32, 0.02])

    this.muzzle.position.set(0, 0.006, -0.63)
    for (const turn of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(this.flashShape, this.flashPaint)
      blade.scale.set(0.16, 0.16, 1)
      blade.rotation.y = turn
      this.flash.add(blade)
    }
    const burst = new THREE.Mesh(this.flashShape, this.flashPaint)
    burst.scale.set(0.11, 0.11, 1)
    this.flash.add(burst)
    this.flash.visible = false
    this.muzzle.add(this.flash, this.light)

    this.group.add(this.muzzle)
    this.group.position.copy(REST)
    this.group.traverse((object) => object.layers.set(HELD_LAYER))
    // The flash lights the street as well as the gun.
    this.light.layers.enable(0)
  }

  /**
   * Where the barrel tip appears to be in the world's wider view. Shot
   * trails start here, so they leave the gun the player sees.
   */
  muzzleIn(camera: THREE.PerspectiveCamera, target: THREE.Vector3) {
    const halfAngle = (degrees: number) => Math.tan(THREE.MathUtils.degToRad(degrees / 2))
    const widen = halfAngle(camera.fov) / halfAngle(HELD_FIELD_OF_VIEW)
    camera.worldToLocal(this.muzzle.getWorldPosition(target))
    target.x *= widen
    target.y *= widen
    return camera.localToWorld(target)
  }

  /** Call when the view changes shape. `aspect` is width over height. */
  setAspect(aspect: number) {
    this.restX = REST.x * Math.min(1, aspect / ROOMY_ASPECT)
  }

  /** The sleeves match the player's jacket. */
  setColor(color: string) {
    this.sleeve.color.set(color)
  }

  fire() {
    this.kick = 1
    this.flashLeft = FLASH_SECONDS
    this.flash.rotation.z = Math.random() * Math.PI
  }

  update(dt: number, motion: WeaponMotion) {
    const pace = motion.grounded ? Math.min(1, motion.speed / 6.5) : 0
    this.stride += dt * (motion.sprinting ? 13 : 9.5) * pace
    this.kick = Math.max(0, this.kick - dt * 9)
    this.lower = ease(this.lower, motion.sprinting ? 1 : 0, dt, 8)
    this.lagX = ease(this.lagX, THREE.MathUtils.clamp(motion.turned * 2.2, -0.08, 0.08), dt, 10)
    this.lagY = ease(this.lagY, THREE.MathUtils.clamp(motion.pitched * 2.2, -0.06, 0.06), dt, 10)

    const sway = Math.sin(this.stride) * 0.009 * pace
    this.bounce = Math.abs(Math.cos(this.stride)) * 0.008 * pace
    this.group.position.set(
      this.restX + sway + this.lagX * 0.3 + this.lower * 0.04,
      REST.y - this.bounce - this.lagY * 0.3 - this.lower * 0.07,
      REST.z + this.kick * 0.06,
    )
    this.group.rotation.set(
      this.kick * 0.07 - this.lagY - this.lower * 0.32,
      0.07 + this.lagX + this.lower * 0.5,
      sway * 2 + this.lower * 0.2,
    )

    this.flashLeft -= dt
    this.flash.visible = this.flashLeft > 0
    this.light.intensity = this.flashLeft > 0 ? 9 : 0
  }

  dispose() {
    this.flashShape.dispose()
    for (const material of [
      this.paint,
      this.metal,
      this.accent,
      this.tank,
      this.glove,
      this.sleeve,
      this.flashPaint,
    ]) {
      material.dispose()
    }
  }
}
