import { useEffect, useRef } from 'react'
import { controls } from '../client/controls'
import { GameView } from '../client/GameView'
import { sendInput, serverNow, subscribeFrames, useGameStore, type GameFrame } from '../store'

/** The 3D view of the city. It runs outside of React once mounted. */
export default function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let view: GameView
    try {
      view = new GameView({
        canvas,
        controls,
        now: serverNow,
        send: sendInput,
        onLockChange: (locked) => useGameStore.getState().setPointerLocked(locked),
      })
    } catch {
      useGameStore.setState({ error: 'This browser could not start 3D graphics.' })
      return
    }

    const push = (frame: GameFrame) => view.pushFrame(frame, useGameStore.getState().playerId)
    const current = useGameStore.getState().frame
    if (current) push(current)
    const unsubscribe = subscribeFrames(push)

    return () => {
      unsubscribe()
      view.dispose()
    }
  }, [])

  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" />
}
