import { describe, expect, it } from 'vitest'
import wranglerConfig from '../../wrangler.json?raw'
import { DEPLOYED_HOST, LOCAL_PORT } from './host'

const config = JSON.parse(wranglerConfig) as { name: string; dev: { port: number } }

describe('game server address', () => {
  // Renaming the Worker moves the server to a new address.
  // The site has to move with it, or players cannot reach any room.
  it('points at the Worker named in wrangler.json', () => {
    expect(DEPLOYED_HOST.split('.')[0]).toBe(config.name)
    expect(DEPLOYED_HOST.endsWith('.workers.dev')).toBe(true)
  })

  it('uses the port the local game server listens on', () => {
    expect(LOCAL_PORT).toBe(config.dev.port)
  })
})
