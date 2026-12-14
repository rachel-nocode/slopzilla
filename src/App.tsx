import { useEffect, useState } from 'react'
import { useGameStore } from './store'
import GameCanvas from './ui/GameCanvas'
import Hud from './ui/Hud'
import MobileControls from './ui/mobile/MobileControls'
import NameGate from './ui/NameGate'
import ToastNotification from './ui/ToastNotification'
import { hasSavedPlayerName } from './utils/playerIdentity'

export default function App() {
  const connectionStatus = useGameStore((state) => state.connectionStatus)
  const connectPlayer = useGameStore((state) => state.connectPlayer)
  const [nameReady, setNameReady] = useState(hasSavedPlayerName)

  useEffect(() => {
    if (!nameReady || connectionStatus !== 'idle') return
    connectPlayer()
  }, [connectPlayer, connectionStatus, nameReady])

  useEffect(() => {
    if (connectionStatus !== 'error' || !nameReady) return
    const timeoutId = window.setTimeout(() => {
      connectPlayer()
    }, 1500)
    return () => window.clearTimeout(timeoutId)
  }, [connectPlayer, connectionStatus, nameReady])

  const handleNameComplete = () => {
    setNameReady(true)
  }

  return (
    <div className="game-shell relative h-full w-full overflow-hidden">
      <GameCanvas />
      <Hud />
      <MobileControls />
      <ToastNotification />

      {!nameReady ? <NameGate onComplete={handleNameComplete} /> : null}

      {nameReady && connectionStatus === 'connecting' ? (
        <p className="hud label pointer-events-none absolute inset-x-0 bottom-8 z-50 text-center">
          Finding an open city…
        </p>
      ) : null}
    </div>
  )
}
