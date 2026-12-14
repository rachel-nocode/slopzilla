import { useEffect } from 'react'
import { CONFIG } from '../sim/config'
import { useGameStore } from '../store'

export default function ToastNotification() {
  const toasts = useGameStore((s) => s.toasts)
  const removeToast = useGameStore((s) => s.removeToast)

  useEffect(() => {
    const timers = toasts.map((toast) =>
      setTimeout(() => removeToast(toast.id), CONFIG.ui.TOAST_DURATION_MS),
    )
    return () => timers.forEach(clearTimeout)
  }, [toasts, removeToast])

  if (toasts.length === 0) return null

  const typeStyles = {
    info: 'border-blue-400/50 bg-blue-900/40',
    warning: 'border-yellow-400/50 bg-yellow-900/40',
    success: 'border-neon-green/50 bg-green-900/40',
    chaos: 'border-neon-magenta/50 bg-purple-900/40',
  }

  return (
    <div className="pointer-events-none fixed left-3 top-3 z-[60] flex max-w-xs flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast-enter rounded-xl border px-3 py-2.5 text-xs leading-snug text-gray-100 backdrop-blur-md ${typeStyles[toast.type]}`}
        >
          {toast.message}
        </div>
      ))}
    </div>
  )
}
