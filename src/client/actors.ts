import * as THREE from 'three'
import { CONFIG } from '../sim/config'
import type { SlopzillaState } from '../sim/types'

const P = CONFIG.player
const S = CONFIG.slopzilla

/** Blends two angles the short way round. */
export function lerpAngle(from: number, to: number, amount: number) {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + delta * amount
}

function makeLabel(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const context = canvas.getContext('2d')
  if (context) {
    context.font = '600 30px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineWidth = 6
    context.strokeStyle = 'rgba(0, 0, 0, 0.85)'
    context.strokeText(text, 128, 32, 244)
    context.fillStyle = '#ffffff'
    context.fillText(text, 128, 32, 244)
  }
  return new THREE.CanvasTexture(canvas)
}

/** Another player: a coloured capsule with a name tag. Placeholder art. */
export class PlayerActor {
  readonly group = new THREE.Group()
  private material: THREE.MeshStandardMaterial
  private geometries: THREE.BufferGeometry[]
  private labelMaterial = new THREE.SpriteMaterial({ depthWrite: false, transparent: true })
  private labelText = ''

  constructor(color: string) {
    this.material = new THREE.MeshStandardMaterial({ color, roughness: 0.6, transparent: true })
    const torso = new THREE.CapsuleGeometry(P.RADIUS, P.HEIGHT - P.RADIUS * 2 - 0.4, 4, 12)
    const head = new THREE.SphereGeometry(0.24, 16, 12)
    const gun = new THREE.BoxGeometry(0.1, 0.1, 0.7)
    this.geometries = [torso, head, gun]

    const torsoMesh = new THREE.Mesh(torso, this.material)
    torsoMesh.position.y = (P.HEIGHT - 0.4) / 2
    const headMesh = new THREE.Mesh(head, this.material)
    headMesh.position.y = P.EYE_HEIGHT
    const gunMesh = new THREE.Mesh(gun, this.material)
    gunMesh.position.set(0.3, 1.2, -0.45)

    const label = new THREE.Sprite(this.labelMaterial)
    label.scale.set(3.2, 0.8, 1)
    label.position.y = P.HEIGHT + 0.6

    this.group.add(torsoMesh, headMesh, gunMesh, label)
  }

  setLabel(text: string) {
    if (text === this.labelText) return
    this.labelText = text
    this.labelMaterial.map?.dispose()
    this.labelMaterial.map = makeLabel(text)
    this.labelMaterial.needsUpdate = true
  }

  /** Faded while spawn protection is on. */
  setShielded(shielded: boolean) {
    this.material.opacity = shielded ? 0.45 : 1
  }

  dispose() {
    this.material.dispose()
    this.labelMaterial.map?.dispose()
    this.labelMaterial.dispose()
    for (const geometry of this.geometries) geometry.dispose()
  }
}

/**
 * Slopzilla: a stand-in built from simple shapes, sized to match the
 * hit areas the server uses (body cylinder plus head sphere).
 */
export class SlopzillaActor {
  readonly group = new THREE.Group()
  private skin = new THREE.MeshStandardMaterial({ color: 0x6bbf3a, roughness: 0.8 })
  private eyes = new THREE.MeshBasicMaterial({ color: 0xfff275 })
  private geometries: THREE.BufferGeometry[] = []
  private lean = 0

  constructor() {
    const add = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
    ) => {
      this.geometries.push(geometry)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, z)
      this.group.add(mesh)
      return mesh
    }

    // Facing -Z, like a player at yaw 0.
    add(
      new THREE.CylinderGeometry(S.BODY_RADIUS * 0.7, S.BODY_RADIUS, S.BODY_HEIGHT, 20),
      this.skin,
      0,
      S.BODY_HEIGHT / 2,
      0,
    )
    add(new THREE.SphereGeometry(S.HEAD_RADIUS, 20, 16), this.skin, 0, S.HEAD_HEIGHT, -S.HEAD_FORWARD)
    const tail = add(new THREE.ConeGeometry(4, 22, 12), this.skin, 0, 5, 14)
    tail.rotation.x = Math.PI / 2 - 0.25
    for (const side of [-1, 1]) {
      add(new THREE.SphereGeometry(0.8, 10, 8), this.eyes, side * 1.8, S.HEAD_HEIGHT + 1.2, -S.HEAD_FORWARD - 3.8)
      const arm = add(new THREE.CylinderGeometry(1.1, 1.4, 9, 8), this.skin, side * 6.5, 22, -3)
      arm.rotation.x = -0.9
    }
  }

  update(state: SlopzillaState, x: number, z: number, yaw: number, time: number, dt: number) {
    const down = state.mode === 'staggered'
    // Knocked down he slumps backwards; walking he sways a little.
    this.lean = THREE.MathUtils.lerp(this.lean, down ? 0.5 : 0, Math.min(1, dt * 4))
    const sway = down ? 0 : Math.sin(time * 3) * 0.04
    this.group.position.set(x, down ? 0 : Math.abs(Math.sin(time * 3)) * 0.6, z)
    this.group.rotation.set(this.lean, yaw, sway, 'YXZ')

    // The skin heats up as the stagger bar fills.
    this.skin.emissive.setRGB(state.pressure * 0.9, down ? 0.25 : 0, 0)
  }

  dispose() {
    this.skin.dispose()
    this.eyes.dispose()
    for (const geometry of this.geometries) geometry.dispose()
  }
}
