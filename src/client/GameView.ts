import * as THREE from 'three'
import { CONFIG } from '../sim/config'
import { aimDirection, clamp, dist2d, lerp, type Vec3 } from '../sim/geometry'
import { raySlopzilla, slopzillaHead } from '../sim/slopzilla'
import type { GameEvent, InputCmd, PlayerState } from '../sim/types'
import { generateWorld, rayWorld, type World } from '../sim/world'
import type { GameFrame } from '../store'
import { lerpAngle, PlayerActor, SlopzillaActor } from './actors'
import { City } from './city'
import type { Controls } from './controls'
import { Effects } from './effects'
import { FrameBuffer } from './frames'
import { Predictor, type PredictContext } from './predictor'

const P = CONFIG.player
const W = CONFIG.weapon
const S = CONFIG.slopzilla

// Placeholder look. The real art direction replaces these.
const SKY = 0x8fa3b8
const OWN_TRACER = 0xfff3b0
const STOMP_COLOR = 0xff9f1c
const SLOP_COLOR = 0x9be564

const FIELD_OF_VIEW = 75
const GUN_REST = new THREE.Vector3(0.2, -0.17, -0.5)
const GUN_KICK = 0.08
/** A player who moved further than this between two updates has respawned. */
const TELEPORT_DISTANCE = 12
/** How high the camera floats over a knocked-out player. */
const KNOCKED_OUT_LIFT = 5
/** The circling camera for anyone not in the round. */
const ORBIT = { radius: 80, height: 60, lookHeight: 12, speed: 0.12 }
const SHAKE_RANGE = 80
const ORIGIN = new THREE.Vector3()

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
  private camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 900)
  private gun: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>
  private effects = new Effects()
  private frames = new FrameBuffer()
  private predictor = new Predictor()
  private actors = new Map<string, PlayerActor>()
  private slopzilla: SlopzillaActor | null = null

  private selfId = ''
  private world: World | null = null
  private city: City | null = null
  private destroyed = new Set<number>()
  private rev = -1

  private raf = 0
  private lastTime = performance.now()
  private clock = 0
  private width = 0
  private height = 0
  private nextFireAt = 0
  private kick = 0
  private shake = 0
  private lift = 0

  constructor(options: GameViewOptions) {
    this.options = options
    this.renderer = new THREE.WebGLRenderer({ canvas: options.canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

    this.scene.background = new THREE.Color(SKY)
    this.scene.fog = new THREE.Fog(SKY, 80, 420)
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(60, 120, 40)
    this.scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x3a3f4a, 1.4), sun)

    // Yaw first, then pitch: the same order the game logic aims with.
    this.camera.rotation.order = 'YXZ'
    this.gun = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.06, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x22252b }),
    )
    this.gun.position.copy(GUN_REST)
    this.camera.add(this.gun)
    this.scene.add(this.camera, this.effects.group)

    options.controls.attach(options.canvas, options.onLockChange)
    this.raf = requestAnimationFrame(this.tick)
  }

  /** Feeds in a snapshot from the server. */
  pushFrame(frame: GameFrame, selfId: string) {
    this.selfId = selfId
    this.frames.push(frame)
    this.syncWorld(frame)

    const self = this.selfIn(frame)
    if (self && this.world) this.predictor.reconcile(self, this.context(frame, self, this.world))
    for (const event of frame.events) this.playEvent(event, frame, self)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.options.controls.detach()
    this.clearCity()
    for (const actor of this.actors.values()) actor.dispose()
    this.actors.clear()
    this.slopzilla?.dispose()
    this.effects.dispose()
    this.gun.geometry.dispose()
    this.gun.material.dispose()
    this.renderer.dispose()
  }

  // ------------------------------------------------------------ snapshots

  private selfIn(frame: GameFrame): PlayerState | null {
    return frame.players.find((player) => player.id === this.selfId) ?? null
  }

  private isDestroyed = (buildingId: number) => this.destroyed.has(buildingId)

  private context(frame: GameFrame, self: PlayerState, world: World): PredictContext {
    return {
      world,
      isDestroyed: this.isDestroyed,
      canMove: self.alive && !self.escaped,
      frozen: frame.phase !== 'scavenge' && frame.phase !== 'rampage',
    }
  }

  /** Rebuilds the city for a new round and keeps crates and rubble current. */
  private syncWorld(frame: GameFrame) {
    if (frame.seed !== (this.world?.seed ?? 0)) {
      this.clearCity()
      if (frame.seed !== 0) {
        this.world = generateWorld(frame.seed)
        this.city = new City(this.world)
        this.scene.add(this.city.group)
      }
    }
    if (!this.city) return

    if (frame.rev !== this.rev) {
      this.rev = frame.rev
      this.destroyed = new Set(frame.destroyed)
      this.city.setDestroyed(frame.destroyed)
      this.city.setCrates(frame.crates)
    }
    this.city.setEvac(frame.evac, frame.t)
  }

  private clearCity() {
    if (this.city) {
      this.scene.remove(this.city.group)
      this.city.dispose()
    }
    this.city = null
    this.world = null
    this.destroyed.clear()
    this.rev = -1
  }

  private playEvent(event: GameEvent, frame: GameFrame, self: PlayerState | null) {
    switch (event.type) {
      case 'shot': {
        // The player's own shots are drawn the moment the trigger is pulled.
        if (event.by === this.selfId) return
        const shooter = frame.players.find((player) => player.id === event.by)
        this.effects.tracer(toVec(event.from), toVec(event.to), shooter?.color ?? 0xffffff)
        return
      }
      case 'stomp': {
        this.effects.ring(event.x, event.z, S.STOMP_RADIUS, STOMP_COLOR)
        const { x, z } = this.camera.position
        const nearness = 1 - dist2d(x, z, event.x, event.z) / SHAKE_RANGE
        this.shake = Math.max(this.shake, clamp(nearness, 0, 1))
        return
      }
      case 'splash':
        this.effects.ring(event.x, event.z, event.radius, SLOP_COLOR)
        return
      case 'respawn':
        if (event.id !== this.selfId || !self) return
        this.options.controls.setLook(self.yaw, self.pitch)
        this.predictor.snap()
        return
      default:
        return
    }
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
    if (latest && self && this.world) this.drive(dt, latest, self, this.world)

    this.drawOthers(dt)
    const mouth = latest?.slopzilla ? slopzillaHead(latest.slopzilla) : null
    this.effects.setHazards(latest?.hazards ?? [], mouth, now())
    this.placeCamera(dt, self)

    this.city?.update(dt, this.clock)
    this.effects.update(dt, this.clock)
    this.renderer.render(this.scene, this.camera)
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
  }

  /** Samples the controls, moves the player locally and tells the server. */
  private drive(dt: number, frame: GameFrame, self: PlayerState, world: World) {
    const { controls, send } = this.options
    const context = this.context(frame, self, world)
    const canFire = context.canMove && !context.frozen

    for (const cmd of this.predictor.advance(dt, () => controls.sample(), context)) {
      send(cmd)
      if (cmd.fire && canFire) this.fire(cmd, frame, self, world)
    }
  }

  /** Instant feedback for a shot. The server decides what it really hit. */
  private fire(cmd: InputCmd, frame: GameFrame, self: PlayerState, world: World) {
    const now = performance.now()
    if (now < this.nextFireAt || self.ammo <= 0) return
    this.nextFireAt = now + W.COOLDOWN_MS
    this.kick = 1

    const at = this.predictor.position()
    const eye: Vec3 = { x: at.x, y: at.y + P.EYE_HEIGHT, z: at.z }
    const direction = aimDirection(cmd.yaw, cmd.pitch)
    const monster =
      frame.phase === 'rampage' && frame.slopzilla
        ? raySlopzilla(eye, direction, frame.slopzilla)
        : null
    const reach = Math.min(
      rayWorld(world, eye, direction, this.isDestroyed, W.RANGE) ?? W.RANGE,
      monster?.distance ?? W.RANGE,
    )

    this.effects.tracer(
      this.gun.getWorldPosition(new THREE.Vector3()),
      {
        x: eye.x + direction.x * reach,
        y: eye.y + direction.y * reach,
        z: eye.z + direction.z * reach,
      },
      OWN_TRACER,
    )
  }

  /** Draws the other players and Slopzilla, a moment behind the server. */
  private drawOthers(dt: number) {
    const now = this.options.now()
    const pair = this.world ? this.frames.around(now - CONFIG.net.INTERP_DELAY_MS) : null
    const seen = new Set<string>()

    for (const player of pair?.to.players ?? []) {
      if (!pair || player.id === this.selfId || !player.alive || player.escaped) continue
      seen.add(player.id)
      const before = pair.from.players.find((other) => other.id === player.id)
      this.drawPlayer(player, before, pair.blend, now)
    }

    for (const [id, actor] of this.actors) {
      if (seen.has(id)) continue
      this.scene.remove(actor.group)
      actor.dispose()
      this.actors.delete(id)
    }

    const monster = pair?.to.slopzilla
    if (pair && monster) {
      if (!this.slopzilla) {
        this.slopzilla = new SlopzillaActor()
        this.scene.add(this.slopzilla.group)
      }
      const start = pair.from.slopzilla ?? monster
      this.slopzilla.update(
        monster,
        lerp(start.x, monster.x, pair.blend),
        lerp(start.z, monster.z, pair.blend),
        lerpAngle(start.yaw, monster.yaw, pair.blend),
        this.clock,
        dt,
      )
    } else if (this.slopzilla) {
      this.scene.remove(this.slopzilla.group)
      this.slopzilla.dispose()
      this.slopzilla = null
    }
  }

  /** Places one other player between where they were and where they are now. */
  private drawPlayer(
    player: PlayerState,
    before: PlayerState | undefined,
    blend: number,
    now: number,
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
    actor.group.position.set(
      lerp(start.x, player.x, blend),
      lerp(start.y, player.y, blend),
      lerp(start.z, player.z, blend),
    )
    actor.group.rotation.y = lerpAngle(start.yaw, player.yaw, blend)
    actor.setLabel(player.carrying > 0 ? `${player.name} · ${player.carrying}` : player.name)
    actor.setShielded(now < player.shieldUntil)
  }

  private placeCamera(dt: number, self: PlayerState | null) {
    const { controls } = this.options
    const knockedOut = self != null && !self.alive && self.respawnAt != null
    const playing = self != null && this.world != null && self.alive && !self.escaped

    if (playing || (knockedOut && this.world)) {
      const at = this.predictor.position()
      this.lift = lerp(this.lift, knockedOut ? KNOCKED_OUT_LIFT : 0, Math.min(1, dt * 3))
      this.camera.position.set(at.x, at.y + P.EYE_HEIGHT + this.lift, at.z)
      this.camera.rotation.set(controls.pitch, controls.yaw, 0)
    } else {
      // Not in the round: circle above whatever is most worth watching.
      const focus = this.slopzilla?.group.position ?? ORIGIN
      const angle = this.clock * ORBIT.speed
      this.camera.position.set(
        focus.x + Math.cos(angle) * ORBIT.radius,
        ORBIT.height,
        focus.z + Math.sin(angle) * ORBIT.radius,
      )
      this.camera.lookAt(focus.x, ORBIT.lookHeight, focus.z)
    }

    this.shake = Math.max(0, this.shake - dt * 2)
    this.camera.position.x += (Math.random() - 0.5) * this.shake
    this.camera.position.y += (Math.random() - 0.5) * this.shake

    this.kick = Math.max(0, this.kick - dt * 10)
    this.gun.visible = playing
    this.gun.position.z = GUN_REST.z + this.kick * GUN_KICK
  }
}
