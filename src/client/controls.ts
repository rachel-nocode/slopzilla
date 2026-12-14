import { CONFIG } from '../sim/config'
import { clamp, wrapAngle } from '../sim/geometry'
import type { InputCmd } from '../sim/types'

export type ControlState = Omit<InputCmd, 'seq' | 'dt'>

const MOUSE_SENSITIVITY = 0.0022
const TOUCH_SENSITIVITY = 0.006
const KEY_TURN_SPEED = 2.2
const MAX_PITCH = CONFIG.player.MAX_PITCH

const MOVE_KEYS: Record<string, [x: number, z: number]> = {
  KeyW: [0, 1],
  KeyS: [0, -1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
}
const TURN_KEYS: Record<string, [yaw: number, pitch: number]> = {
  ArrowLeft: [1, 0],
  ArrowRight: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
}
const SPRINT_KEYS = new Set(['ShiftLeft', 'ShiftRight'])
const FIRE_KEYS = new Set(['KeyF', 'Enter'])
const HANDLED_KEYS = new Set([
  ...Object.keys(MOVE_KEYS),
  ...Object.keys(TURN_KEYS),
  ...SPRINT_KEYS,
  ...FIRE_KEYS,
  'Space',
])

/** The parts of a pointer event needed to follow a finger. */
type DragPoint = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>

/**
 * The player's controls, from keyboard, mouse and touch.
 * Mouse: click to capture, move to look, hold to fire.
 * Keys: WASD move, Shift sprint, Space jump, arrows look, F fire.
 * Touch: drag to look; the on-screen stick and buttons fill in `touch`.
 */
export class Controls {
  yaw = 0
  pitch = 0
  /** Set by the on-screen touch controls. */
  touch = { mx: 0, mz: 0, fire: false, jump: false, sprint: false }

  private keys = new Set<string>()
  private mouseFire = false
  private drag: { id: number; x: number; y: number } | null = null
  private element: HTMLElement | null = null
  private onLockChange: ((locked: boolean) => void) | null = null

  attach(element: HTMLElement, onLockChange: (locked: boolean) => void) {
    this.element = element
    this.onLockChange = onLockChange
    window.addEventListener('keydown', this.handleKeyDown)
    window.addEventListener('keyup', this.handleKeyUp)
    window.addEventListener('blur', this.release)
    document.addEventListener('pointerlockchange', this.handleLockChange)
    document.addEventListener('mousemove', this.handleMouseMove)
    element.addEventListener('pointerdown', this.handlePointerDown)
    element.addEventListener('pointermove', this.moveDrag)
    window.addEventListener('pointerup', this.handlePointerUp)
    window.addEventListener('pointercancel', this.handlePointerUp)
  }

  detach() {
    window.removeEventListener('keydown', this.handleKeyDown)
    window.removeEventListener('keyup', this.handleKeyUp)
    window.removeEventListener('blur', this.release)
    document.removeEventListener('pointerlockchange', this.handleLockChange)
    document.removeEventListener('mousemove', this.handleMouseMove)
    this.element?.removeEventListener('pointerdown', this.handlePointerDown)
    this.element?.removeEventListener('pointermove', this.moveDrag)
    window.removeEventListener('pointerup', this.handlePointerUp)
    window.removeEventListener('pointercancel', this.handlePointerUp)
    if (this.locked) document.exitPointerLock()
    this.element = null
    this.onLockChange = null
  }

  get locked() {
    return this.element != null && document.pointerLockElement === this.element
  }

  /** Points the view somewhere, for example after a respawn. */
  setLook(yaw: number, pitch: number) {
    this.yaw = wrapAngle(yaw)
    this.pitch = clamp(pitch, -MAX_PITCH, MAX_PITCH)
  }

  /** A finger went down: from now on its movement turns the view. */
  startDrag = (point: DragPoint) => {
    this.drag ??= { id: point.pointerId, x: point.clientX, y: point.clientY }
  }

  moveDrag = (point: DragPoint) => {
    const { drag } = this
    if (drag?.id !== point.pointerId) return
    this.turn(
      (drag.x - point.clientX) * TOUCH_SENSITIVITY,
      (drag.y - point.clientY) * TOUCH_SENSITIVITY,
    )
    drag.x = point.clientX
    drag.y = point.clientY
  }

  endDrag = (point: DragPoint) => {
    if (this.drag?.id === point.pointerId) this.drag = null
  }

  /** Call once per frame so the arrow keys turn smoothly. */
  update(dt: number) {
    for (const [code, [yaw, pitch]] of Object.entries(TURN_KEYS)) {
      if (this.keys.has(code)) this.turn(yaw * KEY_TURN_SPEED * dt, pitch * KEY_TURN_SPEED * dt)
    }
  }

  sample(): ControlState {
    let mx = this.touch.mx
    let mz = this.touch.mz
    for (const [code, [x, z]] of Object.entries(MOVE_KEYS)) {
      if (!this.keys.has(code)) continue
      mx += x
      mz += z
    }
    const has = (codes: Set<string>) => [...codes].some((code) => this.keys.has(code))
    return {
      mx: clamp(mx, -1, 1),
      mz: clamp(mz, -1, 1),
      yaw: this.yaw,
      pitch: this.pitch,
      sprint: this.touch.sprint || has(SPRINT_KEYS),
      jump: this.touch.jump || this.keys.has('Space'),
      fire: this.touch.fire || this.mouseFire || has(FIRE_KEYS),
    }
  }

  private turn(yaw: number, pitch: number) {
    this.setLook(this.yaw + yaw, this.pitch + pitch)
  }

  private release = () => {
    this.keys.clear()
    this.mouseFire = false
    this.drag = null
  }

  private handleKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || !HANDLED_KEYS.has(event.code)) return
    event.preventDefault()
    this.keys.add(event.code)
  }

  private handleKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code)
  }

  private handleLockChange = () => {
    if (!this.locked) this.mouseFire = false
    this.onLockChange?.(this.locked)
  }

  private handleMouseMove = (event: MouseEvent) => {
    if (!this.locked) return
    this.turn(-event.movementX * MOUSE_SENSITIVITY, -event.movementY * MOUSE_SENSITIVITY)
  }

  private handlePointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch') {
      this.element?.setPointerCapture(event.pointerId)
      this.startDrag(event)
      return
    }
    if (event.button !== 0) return
    if (this.locked) {
      this.mouseFire = true
      return
    }
    // The first click captures the mouse; it does not fire.
    // Some browsers return a promise that rejects if the capture is refused,
    // and some phones have no mouse capture at all.
    Promise.resolve(this.element?.requestPointerLock?.()).catch(() => {})
  }

  private handlePointerUp = (event: PointerEvent) => {
    this.endDrag(event)
    if (event.pointerType !== 'touch' && event.button === 0) this.mouseFire = false
  }
}

/** The one set of controls for this browser tab. */
export const controls = new Controls()
