import { useEffect } from 'react'

/**
 * Runs `callback` before every repaint. Pass a callback that never changes
 * (from useCallback), or the loop restarts each render.
 */
export function useAnimationFrame(callback: () => void) {
  useEffect(() => {
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      callback()
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [callback])
}
