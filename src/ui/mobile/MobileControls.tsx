import { useEffect, type PointerEvent } from 'react'
import { controls } from '../../client/controls'
import { useIsTouchDevice } from '../../hooks/useIsTouchDevice'
import { isLivePhase } from '../../sim/types'
import { useGameStore } from '../../store'
import { useSteeringStore } from '../../store/steering'
import VirtualJoystick from './VirtualJoystick'

/** Pushing the stick this far out makes the player sprint. */
const SPRINT_PUSH = 0.9

type HeldControl = 'fire' | 'jump'

/** A button that is "on" while a finger rests on it. Dragging that finger also turns the view. */
function HoldButton({
  control,
  label,
  look,
}: {
  control: HeldControl
  label: string
  look: string
}) {
  const release = (event: PointerEvent<HTMLButtonElement>) => {
    controls.touch[control] = false
    controls.endDrag(event)
  }
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        controls.touch[control] = true
        controls.startDrag(event)
      }}
      onPointerMove={controls.moveDrag}
      onPointerUp={release}
      onPointerCancel={release}
      className={`label flex touch-none select-none items-center justify-center rounded-full border-2 bg-ink/35 active:bg-bone/25 ${look}`}
    >
      {label}
    </button>
  )
}

/** Touch controls: a stick to move and buttons to fire and jump. */
export default function MobileControls() {
  const isTouch = useIsTouchDevice()
  const phase = useGameStore((state) => state.frame?.phase)
  const live = phase != null && isLivePhase(phase)

  useEffect(() => {
    const apply = ({ x, y, active }: { x: number; y: number; active: boolean }) => {
      controls.touch.mx = active ? x : 0
      // Up on the screen is forward.
      controls.touch.mz = active ? -y : 0
      controls.touch.sprint = active && Math.hypot(x, y) > SPRINT_PUSH
    }
    const unsubscribe = useSteeringStore.subscribe(apply)
    return () => {
      unsubscribe()
      apply({ x: 0, y: 0, active: false })
    }
  }, [])

  // Nothing stays held when the buttons go away mid-press.
  useEffect(() => {
    if (live) return
    useSteeringStore.getState().reset()
    controls.touch.fire = false
    controls.touch.jump = false
  }, [live])

  if (!isTouch || !live) return null

  return (
    <div className="hud pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto">
        <VirtualJoystick />
      </div>
      <div className="pointer-events-auto flex items-end gap-3">
        <HoldButton control="jump" label="Jump" look="h-16 w-16 border-bone/50 text-bone" />
        <HoldButton control="fire" label="Fire" look="h-24 w-24 border-amber text-amber" />
      </div>
    </div>
  )
}
