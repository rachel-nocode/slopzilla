import { describe, expect, it } from 'vitest'
import partykitConfig from '../../partykit.json?raw'
import { DEPLOYED_HOST } from './host'

describe('DEPLOYED_HOST', () => {
  // Renaming the PartyKit project moves the server to a new address.
  // The site has to move with it, or players cannot reach any room.
  it('points at the project named in partykit.json', () => {
    const { name } = JSON.parse(partykitConfig) as { name: string }
    expect(DEPLOYED_HOST.split('.')[0]).toBe(name)
    expect(DEPLOYED_HOST.endsWith('.partykit.dev')).toBe(true)
  })
})
