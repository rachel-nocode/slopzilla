import * as THREE from 'three'
import { CONFIG } from '../sim/config'
import { aimDirection, clamp, dist2d, lerp, type Vec3 } from '../sim/geometry'
import { raySlopzilla, slopzillaHead } from '../sim/slopzilla'
import { isLivePhase } from '../sim/types'
import type { GameEvent, InputCmd, PlayerState, ShotHit, SlopzillaState } from '../sim/types'
import { generateWorld, rayWorld, type World } from '../sim/world'
import type { GameFrame } from '../store'
import { lerpAngle, PlayerActor, SlopzillaActor } from './actors'
import { City } from './city'
import type { Controls } from './controls'
import { Effects, type ImpactKind } from './effects'
import { FrameBuffer } from './frames'
import { atmosphereFor, COLOR } from './palette'
import { Particles } from './particles'
import { Predictor, type PredictContext } from './predictor'
import { Sky } from './sky'
import { captureView } from './viewport'
import { HELD_FIELD_OF_VIEW, HELD_LAYER, Weapon } from './weapon'

const P = CONFIG.player
const W = CONFIG.weapon
const S = CONFIG.slopzilla

const FIELD_OF_VIEW = 75
const SPRINT_FIELD_OF_VIEW = 82
/** The circling camera looks through a longer lens. */
const ORBIT_FIELD_OF_VIEW = 50
/** A player who moved further than this between two updates has respawned. */
const TELEPORT_DISTANCE = 12
/** How high the camera floats over a knocked-out player. */
const KNOCKED_OUT_LIFT = 5
/** The circling camera for anyone not in the round. */
const ORBIT = { radius: 124, height: 66, lookHeight: 20, speed: 0.06 }
const SHAKE_RANGE = 80
/** Sharp shadows reach this far: close in on foot, wide from the air. */
const SHADOW_REACH = { onFoot: 75, fromAbove: 160 }

/** The city behind the title screen, with Slopzilla standing in its square. */
const TITLE_SEED = 20260
const TITLE_SLOPZILLA: SlopzillaState = {
  x: 0,
  z: 0,
  yaw: 0.7,
  mode: 'hunting',
  pressure: 0,
  staggers: 0,
  staggerUntil: 0,
  targetId: null,
  enrage: 1,
}

const IMPACTS: Partial<Record<ShotHit, ImpactKind>> = {
  world: 'dust',
  player: 'spark',
  slopzilla: 'slop',
  head: 'slop',
}

export interface GameViewOptions {
  canvas: HTMLCanvasElement
  controls: Controls
  /** The server's clock, in milliseconds. */
  now: () => number
  send: (cmd: InputCmd) => void
  onLockChange: (locked: boolean) => void
}

function toVec([x, y, z]: readonly [number, number, number]): Vec3 {
  return { x, y, z }
}

/**
 * The first-person 3D view. It owns the render loop: it reads the controls,
 * moves the player's own body ahead of the server, and draws everyone else
 * a moment in the past so they move smoothly.
 */
export class GameView {
  private options: GameViewOptions
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 1600)
  private sky: Sky
  private particles = new Particles()
  private effects = new Effects(this.particles)
  private weapon = new Weapon()
  private frames = new FrameBuffer()
  private predictor = new Predictor()
  private actors = new Map<string, PlayerActor>()
  private slopzilla: SlopzillaActor | null = null

  private selfId = ''
  private selfColor = ''
  private world!: World
  private city!: City
  private groundResolution: number
  private destroyed = new Set<number>()
  private rev = -1
  private round = -1

  private raf = 0
  private lastTime = performance.now()
  private clock = 0
  private width = 0
  private height = 0
  private nextFireAt = 0
  private shake = 0
  private lift = 0
  private fieldOfView = FIELD_OF_VIEW
  private speed = 0
  private lastSpot = new THREE.Vector3()
  private lastYaw = 0
  private lastPitch = 0
  private focus = new THREE.Vector3()
  private muzzle = new THREE.Vector3()

  constructor(options: GameViewOptions) {
    this.options = options
    const coarse = window.matchMedia('(pointer: coarse)').matches
    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, coarse ? 1.5 : 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = true
    // Shadows are drawn once a frame, by hand, because the scene is drawn twice.
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.autoClear = false
    this.groundResolution = Math.min(
      this.renderer.capabilities.maxTextureSize,
      coarse ? 2048 : 4096,
    )

    this.sky = new Sky(coarse ? 1024 : 2048)
    for (const light of this.sky.lights) light.layers.enable(HELD_LAYER)
    this.scene.fog = this.sky.fog

    // Yaw first, then pitch: the same order the game logic aims with.
    this.camera.rotation.order = 'YXZ'
    this.camera.add(this.weapon.group)
    this.scene.add(this.sky.group, this.camera, this.effects.group, this.particles.mesh)

    this.buildCity(TITLE_SEED)
    this.setRound(0)

    options.controls.attach(options.canvas, options.onLockChange)
    this.raf = requestAnimationFrame(this.tick)
  }

  /** Feeds in a snapshot from the server. */
  pushFrame(frame: GameFrame, selfId: string) {
    this.selfId = selfId
    this.frames.push(frame)
    this.syncWorld(frame)

    const self = this.selfIn(frame)
    if (self) {
      this.predictor.reconcile(self, this.context(frame, self))
      if (self.color !== this.selfColor) {
        this.selfColor = self.color
        this.weapon.setColor(self.color)
      }
    }
    for (const event of frame.events) this.playEvent(event, frame, self)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.options.controls.detach()
    this.city.dispose()
    for (const actor of this.actors.values()) actor.dispose()
    this.actors.clear()
    this.slopzilla?.dispose()
    this.effects.dispose()
    this.particles.dispose()
    this.weapon.dispose()
    this.sky.dispose()
    this.renderer.dispose()
  }

  // ------------------------------------------------------------ snapshots

  private selfIn(frame: GameFrame): PlayerState | null {
    return frame.players.find((player) => player.id === this.selfId) ?? null
  }

  private isDestroyed = (buildingId: number) => this.destroyed.has(buildingId)

  private context(frame: GameFrame, self: PlayerState): PredictContext {
    return {
      world: this.world,
      isDestroyed: this.isDestroyed,
      canMove: self.alive && !self.escaped,
      frozen: frame.phase !== 'scavenge' && frame.phase !== 'rampage',
    }
  }

  private buildCity(seed: number) {
    if (this.city) {
      this.scene.remove(this.city.group)
      this.city.dispose()
    }
    this.world = generateWorld(seed)
    this.city = new City(this.world, this.particles, this.groundResolution)
    this.scene.add(this.city.group)
    this.destroyed.clear()
    this.rev = -1
  }

  /** The light changes with the round: midday, golden hour, last light. */
  private setRound(round: number) {
    if (round === this.round) return
    this.round = round
    this.sky.apply(atmosphereFor(round), this.renderer)
  }

  /** Rebuilds the city for a new round and keeps crates and rubble current. */
  private syncWorld(frame: GameFrame) {
    const inCity = frame.seed !== 0
    const seed = inCity ? frame.seed : TITLE_SEED
    if (seed !== this.world.seed) this.buildCity(seed)
    this.setRound(inCity ? frame.round : 0)

    if (frame.rev !== this.rev) {
      const destroyed = inCity ? frame.destroyed : []
      this.destroyed = new Set(destroyed)
      // Rubble that was already there when this view first saw the city just appears.
      this.city.setDestroyed(destroyed, this.rev === -1)
      this.city.setCrates(inCity ? frame.crates : [])
      this.rev = frame.rev
    }
    this.city.setEvac(frame.evac, frame.t)
  }

  private playEvent(event: GameEvent, frame: GameFrame, self: PlayerState | null) {
    switch (event.type) {
      case 'shot': {
        // The player's own shots are drawn the moment the trigger is pulled.
        if (event.by === this.selfId) return
        const shooter = frame.players.find((player) => player.id === event.by)
        const to = toVec(event.to)
        this.effects.tracer(toVec(event.from), to, shooter?.color ?? COLOR.tracer)
        const impact = IMPACTS[event.hit]
        if (impact) this.effects.impact(to, impact)
        return
      }
      case 'stomp':
        this.effects.shockwave(event.x, event.z, S.STOMP_RADIUS)
        this.slopzilla?.stomp()
        this.rumble(event.x, event.z, 1)
        return
      case 'splash':
        this.effects.splat(event.x, event.z, event.radius)
        return
      case 'crush': {
        const building = this.world.buildings[event.building]
        if (building) this.rumble(building.minX, building.minZ, 0.5)
        return
      }
      case 'knockout': {
        const victim = frame.players.find((player) => player.id === event.id)
        if (victim) this.effects.impact({ x: victim.x, y: victim.y + 1, z: victim.z }, 'spark')
        return
      }
      case 'respawn':
        if (event.id !== this.selfId || !self) return
        this.options.controls.setLook(self.yaw, self.pitch)
        this.predictor.snap()
        return
      default:
        return
    }
  }

  /** Shakes the camera, harder the closer the cause. */
  private rumble(x: number, z: number, strength: number) {
    const { position } = this.camera
    const nearness = 1 - dist2d(position.x, position.z, x, z) / SHAKE_RANGE
    this.shake = Math.max(this.shake, clamp(nearness, 0, 1) * strength)
  }

  // ---------------------------------------------------------- render loop

  private tick = (timeMs: number) => {
    this.raf = requestAnimationFrame(this.tick)
    const dt = clamp((timeMs - this.lastTime) / 1000, 0, 0.1)
    this.lastTime = timeMs
    this.clock += dt
    this.resize()

    const { controls, now } = this.options
    controls.update(dt)

    const latest = this.frames.latest
    const self = latest ? this.selfIn(latest) : null
    if (latest && self) this.drive(dt, latest, self)

    this.drawOthers(dt)
    const mouth = latest?.slopzilla ? slopzillaHead(latest.slopzilla) : null
    if (this.effects.setHazards(latest?.hazards ?? [], mouth, now())) this.slopzilla?.spit()
    const armed = latest != null && isLivePhase(latest.phase)
    const playing = this.placeCamera(dt, self, armed || latest?.phase === 'briefing', armed)

    this.city.update(dt, this.clock)
    this.effects.update(dt, this.clock)
    this.particles.update(dt)
    this.sky.update(
      this.camera.position,
      playing ? this.camera.position : this.focus,
      playing ? SHADOW_REACH.onFoot : SHADOW_REACH.fromAbove,
      this.clock,
    )
    this.render()
  }

  /** Draws the world, then whatever the player holds on top of it. */
  private render() {
    this.renderer.clear()
    this.camera.layers.set(0)
    this.renderer.shadowMap.needsUpdate = true
    this.renderer.render(this.scene, this.camera)
    captureView(this.camera)
    if (!this.weapon.group.visible) return
    // A fresh depth buffer keeps the gun from poking into walls, and a
    // narrower view keeps it from stretching at the edge of the screen.
    this.renderer.clearDepth()
    this.camera.layers.set(HELD_LAYER)
    this.project(HELD_FIELD_OF_VIEW)
    this.renderer.render(this.scene, this.camera)
    this.project(this.fieldOfView)
  }

  private project(fieldOfView: number) {
    this.camera.fov = fieldOfView
    this.camera.updateProjectionMatrix()
  }

  private resize() {
    const { clientWidth, clientHeight } = this.renderer.domElement
    if (clientWidth === 0 || clientHeight === 0) return
    if (clientWidth === this.width && clientHeight === this.height) return
    this.width = clientWidth
    this.height = clientHeight
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.camera.aspect = clientWidth / clientHeight
    this.camera.updateProjectionMatrix()
    this.weapon.setAspect(this.camera.aspect)
  }

  /** Samples the controls, moves the player locally and tells the server. */
  private drive(dt: number, frame: GameFrame, self: PlayerState) {
    const { controls, send } = this.options
    const context = this.context(frame, self)
    const canFire = context.canMove && !context.frozen

    for (const cmd of this.predictor.advance(dt, () => controls.sample(), context)) {
      send(cmd)
      if (cmd.fire && canFire) this.fire(cmd, frame, self)
    }
  }

  /** Instant feedback for a shot. The server decides what it really hit. */
  private fire(cmd: InputCmd, frame: GameFrame, self: PlayerState) {
    const now = performance.now()
    if (now < this.nextFireAt || self.ammo <= 0) return
    this.nextFireAt = now + W.COOLDOWN_MS
    this.weapon.fire()

    const at = this.predictor.position()
    const eye: Vec3 = { x: at.x, y: at.y + P.EYE_HEIGHT, z: at.z }
    const direction = aimDirection(cmd.yaw, cmd.pitch)
    const monster =
      frame.phase === 'rampage' && frame.slopzilla
        ? raySlopzilla(eye, direction, frame.slopzilla)
        : null
    const wall = rayWorld(this.world, eye, direction, this.isDestroyed, W.RANGE)
    const reach = Math.min(wall ?? W.RANGE, monster?.distance ?? W.RANGE)
    const end: Vec3 = {
      x: eye.x + direction.x * reach,
      y: eye.y + direction.y * reach,
      z: eye.z + direction.z * reach,
    }

    this.effects.tracer(this.weapon.muzzleIn(this.camera, this.muzzle), end, COLOR.tracer)
    if (monster && monster.distance <= reach) this.effects.impact(end, 'slop')
    else if (wall != null) this.effects.impact(end, 'dust')
  }

  /** Draws the other players and Slopzilla, a moment behind the server. */
  private drawOthers(dt: number) {
    const now = this.options.now()
    const pair = this.frames.around(now - CONFIG.net.INTERP_DELAY_MS)
    const seen = new Set<string>()

    for (const player of pair?.to.players ?? []) {
      if (!pair || player.id === this.selfId || !player.alive || player.escaped) continue
      if (pair.to.seed === 0) continue
      seen.add(player.id)
      const before = pair.from.players.find((other) => other.id === player.id)
      this.drawPlayer(player, before, pair.blend, now, dt)
    }

    for (const [id, actor] of this.actors) {
      if (seen.has(id)) continue
      this.scene.remove(actor.group)
      actor.dispose()
      this.actors.delete(id)
    }

    const onTitle = this.world.seed === TITLE_SEED
    const monster = pair?.to.slopzilla ?? (onTitle ? TITLE_SLOPZILLA : null)
    if (!monster) {
      if (this.slopzilla) {
        this.scene.remove(this.slopzilla.group)
        this.slopzilla.dispose()
        this.slopzilla = null
      }
      return
    }

    if (!this.slopzilla) {
      this.slopzilla = new SlopzillaActor(this.particles)
      this.scene.add(this.slopzilla.group)
    }
    const start = pair?.from.slopzilla ?? monster
    const blend = pair?.blend ?? 1
    this.slopzilla.update(
      monster,
      lerp(start.x, monster.x, blend),
      lerp(start.z, monster.z, blend),
      lerpAngle(start.yaw, monster.yaw, blend),
      this.clock,
      dt,
    )
  }

  /** Places one other player between where they were and where they are now. */
  private drawPlayer(
    player: PlayerState,
    before: PlayerState | undefined,
    blend: number,
    now: number,
    dt: number,
  ) {
    let actor = this.actors.get(player.id)
    if (!actor) {
      actor = new PlayerActor(player.color)
      this.actors.set(player.id, actor)
      this.scene.add(actor.group)
    }

    const glides =
      before?.alive && dist2d(before.x, before.z, player.x, player.z) < TELEPORT_DISTANCE
    const start = glides ? before : player
    actor.place(
      lerp(start.x, player.x, blend),
      lerp(start.y, player.y, blend),
      lerp(start.z, player.z, blend),
      lerpAngle(start.yaw, player.yaw, blend),
      lerp(start.pitch, player.pitch, blend),
      dt,
    )
    actor.setLabel(player.carrying > 0 ? `${player.name}  ${player.carrying}` : player.name)
    actor.setCarrying(player.carrying)
    actor.setShielded(now < player.shieldUntil)
  }

  /**
   * Puts the camera where it belongs. True while the player is on foot.
   * Outside `onFootPhase` everyone watches from above; the gun only shows
   * while `armed`.
   */
  private placeCamera(
    dt: number,
    self: PlayerState | null,
    onFootPhase: boolean,
    armed: boolean,
  ): boolean {
    const { controls } = this.options
    const inRound = onFootPhase && self != null && this.world.seed !== TITLE_SEED
    const knockedOut = inRound && !self.alive && self.respawnAt != null
    const playing = inRound && self.alive && !self.escaped
    let sprinting = false

    if (playing || knockedOut) {
      const at = this.predictor.position()
      const travelled = dist2d(at.x, at.z, this.lastSpot.x, this.lastSpot.z)
      this.lastSpot.set(at.x, at.y, at.z)
      if (dt > 0) this.speed = lerp(this.speed, Math.min(travelled / dt, P.SPRINT_SPEED), 0.2)
      sprinting = playing && self.grounded && this.speed > P.WALK_SPEED + 1

      this.lift = lerp(this.lift, knockedOut ? KNOCKED_OUT_LIFT : 0, Math.min(1, dt * 3))
      this.camera.position.set(
        at.x,
        at.y + P.EYE_HEIGHT + this.lift - this.weapon.bounce * 3.5,
        at.z,
      )
      this.camera.rotation.set(controls.pitch, controls.yaw, 0)
    } else {
      // Not in the round: circle above whatever is most worth watching.
      if (this.slopzilla) this.focus.copy(this.slopzilla.group.position)
      else this.focus.set(0, 0, 0)
      const angle = this.clock * ORBIT.speed
      this.camera.position.set(
        this.focus.x + Math.cos(angle) * ORBIT.radius,
        ORBIT.height,
        this.focus.z + Math.sin(angle) * ORBIT.radius,
      )
      this.camera.lookAt(this.focus.x, ORBIT.lookHeight, this.focus.z)
    }

    this.shake = Math.max(0, this.shake - dt * 2)
    this.camera.position.x += (Math.random() - 0.5) * this.shake
    this.camera.position.y += (Math.random() - 0.5) * this.shake

    // Sprinting opens the view up a little.
    const onFoot = playing || knockedOut
    const fieldOfView = !onFoot
      ? ORBIT_FIELD_OF_VIEW
      : sprinting
        ? SPRINT_FIELD_OF_VIEW
        : FIELD_OF_VIEW
    if (Math.abs(fieldOfView - this.fieldOfView) > 0.05) {
      this.fieldOfView = lerp(this.fieldOfView, fieldOfView, Math.min(1, dt * 6))
      this.project(this.fieldOfView)
    }

    this.weapon.group.visible = playing && armed
    this.weapon.update(dt, {
      speed: this.speed,
      sprinting,
      grounded: self?.grounded ?? true,
      turned: Math.atan2(
        Math.sin(controls.yaw - this.lastYaw),
        Math.cos(controls.yaw - this.lastYaw),
      ),
      pitched: controls.pitch - this.lastPitch,
    })
    this.lastYaw = controls.yaw
    this.lastPitch = controls.pitch
    return playing
  }
}
