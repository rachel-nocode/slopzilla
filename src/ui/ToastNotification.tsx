import { useEffect } from 'react'
import { useIsTouchDevice } from '../hooks/useIsTouchDevice'
import { CONFIG } from '../sim/config'
import { isLivePhase } from '../sim/types'
import { useGameStore } from '../store'
import type { Toast } from '../types'
import { FILL, type Tone } from './hud/tones'

/** How many lines of the feed fit on a phone. */
const TOUCH_LINES = 2

const TONES: Record<Toast['type'], Tone> = {
  info: 'bone',
  warning: 'amber',
  success: 'evac',
  chaos: 'slop',
}

/** A running list of what just happened, in plain lines down the left edge. */
export default function ToastNotification() {
  const isTouch = useIsTouchDevice()
  const toasts = useGameStore((s) => s.toasts)
  const removeToast = useGameStore((s) => s.removeToast)
  const live = useGameStore((s) => s.frame != null && isLivePhase(s.frame.phase))

  useEffect(() => {
    const timers = toasts.map((toast) =>
      setTimeout(() => removeToast(toast.id), CONFIG.ui.TOAST_DURATION_MS),
    )
    return () => timers.forEach(clearTimeout)
  }, [toasts, removeToast])

  if (toasts.length === 0) return null

  // In a round the feed sits top left, under the phone's vitals if there are
  // any. On the full screens it drops to a bottom corner, out of their way.
  const place = !live
    ? 'bottom-5 right-6'
    : isTouch
      ? 'left-[max(0.75rem,env(safe-area-inset-left))] top-[5.5rem] portrait:top-[15.5rem]'
      : 'left-6 top-5'
  // A phone has room for fewer lines, and narrower ones.
  const shown = isTouch ? toasts.slice(-TOUCH_LINES) : toasts

  return (
    <div
      className={`hud pointer-events-none fixed z-[60] flex flex-col gap-1.5 ${
        isTouch ? 'max-w-[14rem]' : 'max-w-[17rem]'
      } ${place}`}
    >
      {shown.map((toast) => (
        <p key={toast.id} className="flex animate-enter items-start gap-2 text-[0.68rem] leading-snug">
          <span className={`mt-0.5 h-3 w-1 shrink-0 ${FILL[TONES[toast.type]]}`} />
          {toast.message}
        </p>
      ))}
    </div>
  )
}
