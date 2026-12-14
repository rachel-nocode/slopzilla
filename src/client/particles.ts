import * as THREE from 'three'

const CAPACITY = 700

export interface Puff {
  x: number
  y: number
  z: number
  vx?: number
  vy?: number
  vz?: number
  /** Width in metres when it appears. */
  size: number
  /** Metres wider per second. */
  grow?: number
  color: THREE.ColorRepresentation
  alpha?: number
  seconds: number
  /** Downward pull. Negative makes it float up. */
  gravity?: number
  /** How quickly it loses speed. */
  drag?: number
}

const VERTEX = /* glsl */ `
attribute vec4 aSpot;
attribute vec4 aTint;
varying vec2 vUv;
varying vec4 vTint;
void main() {
  vUv = uv;
  vTint = aTint;
  vec4 view = modelViewMatrix * vec4(aSpot.xyz, 1.0);
  view.xy += position.xy * aSpot.w;
  gl_Position = projectionMatrix * view;
}
`

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying vec4 vTint;
void main() {
  float edge = length(vUv - 0.5) * 2.0;
  float alpha = smoothstep(1.0, 0.2, edge) * vTint.a;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/**
 * Soft round puffs: dust, smoke, sparks and slime. They always face the
 * viewer and are all drawn together, so hundreds cost about the same as one.
 */
export class Particles {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>

  private spots = new Float32Array(CAPACITY * 4)
  private tints = new Float32Array(CAPACITY * 4)
  private spotAttribute = new THREE.InstancedBufferAttribute(this.spots, 4)
  private tintAttribute = new THREE.InstancedBufferAttribute(this.tints, 4)
  /** Per puff: speed (3), grow, gravity, drag, age, seconds, starting alpha. */
  private motion = new Float32Array(CAPACITY * 9)
  private next = 0
  private color = new THREE.Color()

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.index = quad.index
    geometry.setAttribute('position', quad.getAttribute('position'))
    geometry.setAttribute('uv', quad.getAttribute('uv'))
    geometry.setAttribute('aSpot', this.spotAttribute)
    geometry.setAttribute('aTint', this.tintAttribute)
    geometry.instanceCount = CAPACITY

    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
  }

  emit(puff: Puff) {
    const index = this.next
    this.next = (this.next + 1) % CAPACITY

    this.spots.set([puff.x, puff.y, puff.z, puff.size], index * 4)
    this.color.set(puff.color)
    const alpha = puff.alpha ?? 1
    this.tints.set([this.color.r, this.color.g, this.color.b, alpha], index * 4)
    this.motion.set(
      [
        puff.vx ?? 0,
        puff.vy ?? 0,
        puff.vz ?? 0,
        puff.grow ?? 0,
        puff.gravity ?? 0,
        puff.drag ?? 0,
        0,
        puff.seconds,
        alpha,
      ],
      index * 9,
    )
  }

  update(dt: number) {
    const { spots, tints, motion } = this
    for (let index = 0; index < CAPACITY; index += 1) {
      const at = index * 9
      const seconds = motion[at + 7]
      if (seconds === 0) continue

      const age = (motion[at + 6] += dt)
      const spot = index * 4
      if (age >= seconds) {
        motion[at + 7] = 0
        spots[spot + 3] = 0
        tints[spot + 3] = 0
        continue
      }

      const slow = Math.max(0, 1 - motion[at + 5] * dt)
      motion[at] *= slow
      motion[at + 1] = motion[at + 1] * slow - motion[at + 4] * dt
      motion[at + 2] *= slow
      spots[spot] += motion[at] * dt
      spots[spot + 1] += motion[at + 1] * dt
      spots[spot + 2] += motion[at + 2] * dt
      spots[spot + 3] += motion[at + 3] * dt
      // Quick to appear, slow to fade.
      const life = age / seconds
      tints[spot + 3] = motion[at + 8] * Math.min(1, life * 8) * (1 - life) ** 1.5
    }
    this.spotAttribute.needsUpdate = true
    this.tintAttribute.needsUpdate = true
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
