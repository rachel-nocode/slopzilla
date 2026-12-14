import * as THREE from 'three'
import { createRng, randRange } from '../sim/rng'
import type { Atmosphere } from './palette'

const DOME_RADIUS = 1200
const SUN_DISTANCE = 320
const MESAS = 26
const UP = new THREE.Vector3(0, 1, 0)

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform vec3 uSun;
uniform vec3 uSunDirection;
uniform vec3 uCloud;
uniform vec3 uCloudShade;
uniform float uCover;
uniform float uTime;
varying vec3 vDirection;

float hash(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 point) {
  vec2 cell = floor(point);
  vec2 local = fract(point);
  vec2 ease = local * local * (3.0 - 2.0 * local);
  return mix(
    mix(hash(cell), hash(cell + vec2(1.0, 0.0)), ease.x),
    mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), ease.x),
    ease.y
  );
}

float layers(vec2 point) {
  float total = 0.0;
  float strength = 0.5;
  for (int octave = 0; octave < 5; octave++) {
    total += noise(point) * strength;
    point = point * 2.03 + 17.0;
    strength *= 0.5;
  }
  return total;
}

void main() {
  vec3 direction = normalize(vDirection);
  float up = max(direction.y, 0.0);
  float towardSun = max(dot(direction, uSunDirection), 0.0);

  vec3 sky = mix(uHorizon, uZenith, pow(up, 0.55));
  sky = mix(sky, uHaze, pow(1.0 - up, 9.0));
  sky += uSun * (pow(towardSun, 6.0) * 0.16 + pow(towardSun, 70.0) * 0.45);
  sky += uSun * smoothstep(0.9992, 0.9997, towardSun) * 4.0;

  if (direction.y > 0.015) {
    // Clouds sit on a flat sheet overhead and drift slowly.
    vec2 sheet = direction.xz / (direction.y + 0.2);
    vec2 drift = vec2(uTime * 0.006, uTime * 0.0025);
    float shape = layers(sheet * 1.3 + drift) + 0.3 * layers(sheet * 4.2 - drift * 2.0);
    float sunward = layers(sheet * 1.3 + drift + uSunDirection.xz * 0.2);
    float threshold = mix(0.92, 0.42, uCover);
    float density = smoothstep(threshold, threshold + 0.26, shape);
    density *= smoothstep(0.015, 0.2, direction.y);
    float shade = clamp((shape - sunward) * 2.2 + 0.45, 0.0, 1.0);
    vec3 cloud = mix(uCloud, uCloudShade, shade * 0.85) + uSun * pow(towardSun, 8.0) * 0.2;
    sky = mix(sky, cloud, density * 0.93);
  }

  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** The sky, the sunlight and the far-off desert. */
export class Sky {
  readonly group = new THREE.Group()
  readonly fog = new THREE.Fog(0xffffff, 100, 500)

  private sun = new THREE.DirectionalLight()
  private ambient = new THREE.HemisphereLight()
  /** Everything that lights the scene, for views drawn on other layers. */
  readonly lights: THREE.Light[] = [this.sun, this.ambient]
  private shadowMap: number
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private mesas: THREE.InstancedMesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>
  /** Points from the ground toward the sun. */
  private direction = new THREE.Vector3(0, 1, 0)
  private right = new THREE.Vector3()
  private rise = new THREE.Vector3()

  /** `shadowMap` is the width of the shadow picture, in pixels. */
  constructor(shadowMap: number) {
    this.shadowMap = shadowMap
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(DOME_RADIUS, 32, 20),
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uZenith: { value: new THREE.Color() },
          uHorizon: { value: new THREE.Color() },
          uHaze: { value: new THREE.Color() },
          uSun: { value: new THREE.Color() },
          uSunDirection: { value: this.direction },
          uCloud: { value: new THREE.Color() },
          uCloudShade: { value: new THREE.Color() },
          uCover: { value: 0.5 },
          uTime: { value: 0 },
        },
      }),
    )
    this.dome.renderOrder = -1000
    this.dome.frustumCulled = false

    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(shadowMap, shadowMap)
    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = SUN_DISTANCE * 2.2
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.12

    this.mesas = this.buildMesas()
    this.group.add(this.dome, this.sun, this.sun.target, this.ambient, this.mesas)
  }

  /** Flat-topped rock, a long way off, to give the desert an edge. */
  private buildMesas() {
    const rng = createRng(90210)
    const mesas = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.72, 1, 1, 7),
      new THREE.MeshStandardMaterial({ color: 0xcfa27c, roughness: 1, flatShading: true }),
      MESAS,
    )
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    for (let index = 0; index < MESAS; index += 1) {
      const angle = (index / MESAS) * Math.PI * 2 + randRange(rng, -0.1, 0.1)
      const distance = randRange(rng, 560, 1050)
      const height = randRange(rng, 30, 110)
      matrix.compose(
        new THREE.Vector3(Math.cos(angle) * distance, height / 2 - 2, Math.sin(angle) * distance),
        turn.setFromAxisAngle(UP, rng() * Math.PI),
        new THREE.Vector3(randRange(rng, 60, 170), height, randRange(rng, 50, 130)),
      )
      mesas.setMatrixAt(index, matrix)
    }
    return mesas
  }

  /** Switches to a time of day. */
  apply(atmosphere: Atmosphere, renderer: THREE.WebGLRenderer) {
    const { uniforms } = this.dome.material
    uniforms.uZenith.value.set(atmosphere.zenith)
    uniforms.uHorizon.value.set(atmosphere.horizon)
    uniforms.uHaze.value.set(atmosphere.haze)
    uniforms.uSun.value.set(atmosphere.sun)
    uniforms.uCloud.value.set(atmosphere.cloud)
    uniforms.uCloudShade.value.set(atmosphere.cloudShade)
    uniforms.uCover.value = atmosphere.cloudCover

    const flat = Math.cos(atmosphere.sunElevation)
    this.direction.set(
      Math.sin(atmosphere.sunAzimuth) * flat,
      Math.sin(atmosphere.sunElevation),
      Math.cos(atmosphere.sunAzimuth) * flat,
    )
    this.right.crossVectors(UP, this.direction).normalize()
    this.rise.crossVectors(this.direction, this.right)

    this.sun.color.set(atmosphere.sun)
    this.sun.intensity = atmosphere.sunIntensity
    this.ambient.color.set(atmosphere.skyLight)
    this.ambient.groundColor.set(atmosphere.bounceLight)
    this.ambient.intensity = atmosphere.ambient
    this.fog.color.set(atmosphere.haze)
    this.fog.near = atmosphere.fogNear
    this.fog.far = atmosphere.fogFar
    renderer.toneMappingExposure = atmosphere.exposure
  }

  /**
   * Keeps the sky centred on the viewer, and the sharp shadows on the
   * `reach` metres around `focus`.
   */
  update(viewer: THREE.Vector3, focus: THREE.Vector3, reach: number, time: number) {
    this.dome.position.copy(viewer)
    this.dome.material.uniforms.uTime.value = time

    const { shadow } = this.sun
    if (shadow.camera.right !== reach) {
      shadow.camera.left = -reach
      shadow.camera.right = reach
      shadow.camera.top = reach
      shadow.camera.bottom = -reach
      shadow.camera.updateProjectionMatrix()
    }
    // Moving in whole shadow pixels stops the shadow edges from crawling.
    const pixel = (reach * 2) / this.shadowMap
    const snap = (value: number) => Math.round(value / pixel) * pixel
    this.sun.target.position
      .set(0, 0, 0)
      .addScaledVector(this.right, snap(focus.dot(this.right)))
      .addScaledVector(this.rise, snap(focus.dot(this.rise)))
      .addScaledVector(this.direction, focus.dot(this.direction))
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.direction, SUN_DISTANCE)
    this.sun.target.updateMatrixWorld()
  }

  dispose() {
    this.dome.geometry.dispose()
    this.dome.material.dispose()
    this.mesas.geometry.dispose()
    this.mesas.material.dispose()
    this.mesas.dispose()
    this.sun.shadow.map?.dispose()
  }
}
