import { useState, type FormEvent } from 'react'
import { loadPlayerName, savePlayerName } from '../utils/playerIdentity'
import { Enter, Wordmark } from './hud/parts'

type NameGateProps = {
  onComplete: (name: string) => void
}

/** The title screen. It asks for a name, with the city turning behind it. */
export default function NameGate({ onComplete }: NameGateProps) {
  const [name, setName] = useState(() => loadPlayerName())
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim().slice(0, 20)
    if (trimmed.length < 2) {
      setError('Use at least 2 letters.')
      return
    }
    savePlayerName(trimmed)
    onComplete(trimmed)
  }

  return (
    <div className="hud scrim-left fixed inset-0 z-[100] flex flex-col justify-center px-6 pb-[env(safe-area-inset-bottom)] sm:px-14">
      <form className="max-w-md" onSubmit={handleSubmit}>
        <Enter>
          <p className="label text-amber">Evacuation notice</p>
        </Enter>
        <Enter step={1} className="mt-3">
          <Wordmark />
          <div className="tape mt-3 w-40" />
        </Enter>
        <Enter step={2} className="mt-5">
          <p className="text-sm leading-relaxed text-bone/90">
            Grab supplies. Slow him down. Get out.
          </p>
        </Enter>

        <Enter step={3} className="mt-9">
          <label htmlFor="runner-name" className="label text-dust">
            Your name
          </label>
          <div className="mt-2.5 flex gap-2">
            <input
              id="runner-name"
              autoFocus
              autoComplete="off"
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                setError(null)
              }}
              maxLength={20}
              placeholder="Token Bandit"
              className="figure h-12 min-w-0 flex-1 border-b-2 border-bone/50 bg-ink/55 px-3 text-2xl text-bone outline-none placeholder:text-bone/30 focus:border-amber"
            />
            <button
              type="submit"
              className="figure h-12 bg-amber px-6 text-xl text-ink [text-shadow:none] transition-transform active:scale-95"
            >
              Drop in
            </button>
          </div>
          <p className={`label mt-3 leading-relaxed ${error ? 'text-danger' : 'text-dust'}`}>
            {error ?? 'Other players see it over your head.'}
          </p>
        </Enter>
      </form>
    </div>
  )
}
