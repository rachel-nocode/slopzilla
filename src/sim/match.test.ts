import { describe, expect, it } from 'vitest'
import { CONFIG } from './config'
import { dist2d } from './geometry'
import { slopzillaHead } from './slopzilla'
import { Harness, TICK } from './test-helpers'
import type { Crate } from './types'

const { room: R, time: T, player: P, weapon: W, loot: L, evac: E, slopzilla: S } = CONFIG

/** A human in a live round, with the bots parked out of the way. */
function setup(phase: 'scavenge' | 'rampage' = 'scavenge') {
  const game = new Harness()
  const me = game.join('me', 'Rachel')
  game.until(phase)
  game.events = []
  return { game, me, match: game.match }
}

function crateOfKind(crates: ReadonlyMap<number, Crate>, kind: Crate['kind']) {
  const crate = [...crates.values()].find((candidate) => candidate.kind === kind)
  if (!crate) throw new Error(`no ${kind} crate on the map`)
  return crate
}

describe('lobby and phases', () => {
  it('fills the room with bots and starts on a countdown', () => {
    const game = new Harness()
    game.join('me')
    game.tick()
    expect(game.match.players).toHaveLength(1 + R.FILL_BOTS)
    expect(game.match.phase).toBe('lobby')
    expect(game.match.lobbyCountdownAt).not.toBeNull()

    game.run(T.LOBBY_AUTO_START_MS + TICK)
    expect(game.match.phase).toBe('briefing')
    expect(game.match.tourCities).toHaveLength(R.TOUR_ROUNDS)
  })

  it('drops bots as humans fill the room, and never passes the cap', () => {
    const game = new Harness()
    for (let index = 0; index < R.MAX_PLAYERS; index += 1) game.join(`human-${index}`)
    game.tick()
    expect(game.match.players).toHaveLength(R.MAX_PLAYERS)
    expect(game.match.players.some((player) => player.isBot)).toBe(false)
    expect(game.match.meta().hasSpace).toBe(false)
  })

  it('holds players still during the briefing', () => {
    const game = new Harness()
    const me = game.join('me')
    game.until('briefing')
    const start = { x: me.x, z: me.z }
    game.run(1000, () => game.send(me, { mz: 1, fire: true }))
    expect(me.x).toBe(start.x)
    expect(me.z).toBe(start.z)
    expect(me.ammo).toBe(W.START_AMMO)
  })

  it('plays a whole tour and returns to the lobby', () => {
    const game = new Harness()
    const me = game.join('me')
    const seen = new Set<string>()
    const problems = new Set<string>()

    game.until(
      'tour-end',
      () => {
        seen.add(`${game.match.phase}:${game.match.round}`)
        for (const player of game.match.targets()) {
          for (const problem of game.positionProblems(player)) {
            problems.add(`${player.name}: ${problem}`)
          }
        }
      },
      600_000,
    )

    for (let round = 1; round <= R.TOUR_ROUNDS; round += 1) {
      for (const phase of ['briefing', 'scavenge', 'rampage', 'results']) {
        expect(seen).toContain(`${phase}:${round}`)
      }
    }
    expect([...problems]).toEqual([])
    expect(game.match.winnerId).not.toBeNull()

    // Bots should manage the full loop on their own: loot, fight, escape.
    const bots = game.match.players.filter((player) => player.isBot)
    expect(Math.max(...bots.map((bot) => bot.banked))).toBeGreaterThan(100)
    expect(game.eventsOf('escape').length).toBeGreaterThan(0)
    expect(game.eventsOf('pickup').length).toBeGreaterThan(20)
    expect(game.eventsOf('crush').length).toBeGreaterThan(0)
    expect(game.eventsOf('shot').some((shot) => shot.hit === 'head' || shot.hit === 'slopzilla')).toBe(true)

    game.run(T.TOUR_END_MS + TICK)
    expect(game.match.phase).toBe('lobby')
    expect(me.banked).toBe(0)
  })

  it('abandons a tour once every human has left', () => {
    const { game, match } = setup()
    match.leave('me')
    game.run(R.EMPTY_RESET_MS + TICK * 2)
    expect(match.phase).toBe('lobby')
    expect(match.players).toHaveLength(0)
  })

  it('places a player who joins mid-round, and keeps a returning player’s score', () => {
    const { game, me, match } = setup()
    const late = game.join('late')
    expect(late.alive).toBe(true)
    expect(game.positionProblems(late)).toEqual([])

    me.banked = 77
    match.leave('me')
    game.run(500)
    expect(game.join('me')).toBe(me)
    expect(me.banked).toBe(77)
  })
})

describe('supplies', () => {
  it('stocks the city for the round', () => {
    const { match } = setup()
    const total = Object.values(L.COUNTS).reduce((sum, count) => sum + count, 0)
    expect(match.crates.size).toBeGreaterThan(total * 0.9)
  })

  it('picks up supplies by walking over them', () => {
    const { game, me, match } = setup()
    const supply = crateOfKind(match.crates, 'supply')
    game.teleport(me, supply.x, supply.z)
    game.tick()
    expect(me.carrying).toBeGreaterThanOrEqual(supply.value)
    expect(match.crates.has(supply.id)).toBe(false)
    expect(game.eventsOf('pickup')[0]).toMatchObject({ by: 'me', kind: 'supply' })
  })

  it('leaves ammo and medkits on the ground when they are not needed', () => {
    const { game, me, match } = setup()
    const medkit = crateOfKind(match.crates, 'medkit')
    game.teleport(me, medkit.x, medkit.z)
    game.tick()
    expect(match.crates.has(medkit.id)).toBe(true)

    me.hp = 30
    game.tick()
    expect(me.hp).toBe(30 + L.MEDKIT_HEAL)
    expect(match.crates.has(medkit.id)).toBe(false)

    const ammo = crateOfKind(match.crates, 'ammo')
    me.ammo = 2
    game.teleport(me, ammo.x, ammo.z)
    game.tick()
    expect(me.ammo).toBeGreaterThanOrEqual(2 + L.AMMO_CRATE)
  })

  it('never leaves a player fully out of ammo', () => {
    const { game, me } = setup()
    me.ammo = 0
    game.teleport(me, 0, 0)
    game.run(W.TRICKLE_MS * 3)
    expect(me.ammo).toBeGreaterThan(0)
    expect(me.ammo).toBeLessThanOrEqual(W.TRICKLE_BELOW)
  })

  it('only resends the crate list when it changes', () => {
    const { game, me, match } = setup()
    // Stand in the open plaza so nothing gets picked up by accident.
    for (const player of match.players) game.teleport(player, 0, 0)
    for (const crate of [...match.crates.values()]) {
      if (dist2d(crate.x, crate.z, 0, 0) < 5) match.crates.delete(crate.id)
    }
    match.tick((game.now += TICK))
    match.flush(game.now)
    match.tick((game.now += TICK))
    expect(match.flush(game.now).crates).toBeUndefined()
    expect(match.fullSnapshot(game.now).crates).toHaveLength(match.crates.size)

    const supply = crateOfKind(match.crates, 'supply')
    game.teleport(me, supply.x, supply.z)
    match.tick((game.now += TICK))
    expect(match.flush(game.now).crates).toHaveLength(match.crates.size)
  })
})

describe('shooting Slopzilla', () => {
  /** Puts Slopzilla on a street and the player further down it with a clear shot. */
  function standoff() {
    const round = setup('rampage')
    const { game, me, match } = round
    const slopzilla = match.slopzilla!
    const street = match.world.streets[3]
    game.parkBots()
    slopzilla.x = street
    slopzilla.z = 0
    slopzilla.yaw = Math.PI
    slopzilla.targetId = 'me'
    slopzilla.nextSpitAt = Infinity
    game.teleport(me, street, 60)
    me.ammo = W.MAX_AMMO
    return { ...round, slopzilla }
  }

  it('walks in when the scavenge timer ends, and evac opens later', () => {
    const { game, match } = setup('rampage')
    expect(match.slopzilla).not.toBeNull()
    expect(match.evac).toHaveLength(E.ZONES)
    expect(match.evac[0].opensAt).toBe(match.rampageStartedAt + E.DELAY_MS)
    expect(game.match.phaseEndsAt).toBe(match.rampageStartedAt + T.RAMPAGE_MS)
  })

  it('pays a bounty and fills the stagger bar', () => {
    const { game, me, slopzilla } = standoff()
    const body = { x: slopzilla.x, y: S.BODY_HEIGHT / 2, z: slopzilla.z }
    game.send(me, { ...game.aimAt(me, body), fire: true })

    expect(me.ammo).toBe(W.MAX_AMMO - 1)
    expect(me.damage).toBe(W.DAMAGE_SLOPZILLA)
    expect(me.banked).toBe(W.DAMAGE_SLOPZILLA * S.POINTS_PER_DAMAGE)
    expect(slopzilla.pressure).toBeCloseTo(W.DAMAGE_SLOPZILLA / slopzilla.threshold)
    expect(game.match.flush(game.now).events).toContainEqual(
      expect.objectContaining({ type: 'shot', by: 'me', hit: 'slopzilla' }),
    )
  })

  it('does more for a headshot', () => {
    const { game, me, slopzilla } = standoff()
    game.send(me, { ...game.aimAt(me, slopzillaHead(slopzilla)), fire: true })
    expect(me.damage).toBe(W.DAMAGE_SLOPZILLA * S.HEAD_MULT)
  })

  it('respects the fire rate', () => {
    const { game, me, slopzilla } = standoff()
    const aim = game.aimAt(me, slopzillaHead(slopzilla))
    game.run(1000, () => game.send(me, { ...aim, fire: true }))
    const shots = W.MAX_AMMO - me.ammo
    expect(shots).toBeGreaterThanOrEqual(4)
    expect(shots).toBeLessThanOrEqual(Math.ceil(1000 / W.COOLDOWN_MS) + 1)
  })

  it('is blocked by buildings', () => {
    const { game, me, match, slopzilla } = standoff()
    const building = match.world.buildings[0]
    slopzilla.x = 0
    slopzilla.z = 0
    // Stand with a tall building between the player and the plaza.
    const wall = { x: building.minX - 2, y: 1, z: (building.minZ + building.maxZ) / 2 }
    game.teleport(me, wall.x, wall.z)
    game.send(me, { yaw: -Math.PI / 2, pitch: 0, fire: true })
    expect(me.damage).toBe(0)
    expect(game.match.flush(game.now).events).toContainEqual(
      expect.objectContaining({ type: 'shot', hit: 'world' }),
    )
  })

  it('slows him down as the bar fills', () => {
    const { game, slopzilla } = standoff()
    const stride = () => {
      const before = { x: slopzilla.x, z: slopzilla.z }
      game.tick()
      return dist2d(before.x, before.z, slopzilla.x, slopzilla.z)
    }
    slopzilla.nextStompAt = Infinity
    const fresh = stride()
    slopzilla.pressure = 0.99
    const pressed = stride()
    expect(fresh).toBeGreaterThan(0.2)
    expect(pressed / fresh).toBeLessThan(1 - S.MAX_SLOW + 0.05)
  })

  it('knocks him down at a full bar, then he gets back up tougher', () => {
    const { game, me, slopzilla } = standoff()
    const firstThreshold = slopzilla.threshold
    const aim = () => ({ ...game.aimAt(me, slopzillaHead(slopzilla)), fire: true })

    game.until('results', () => {
      if (slopzilla.mode === 'hunting') game.send(me, aim())
      else game.match.phaseEndsAt = game.now
    })
    expect(slopzilla.staggers).toBe(1)
    expect(game.eventsOf('stagger')).toEqual([{ type: 'stagger', by: 'me' }])
    expect(slopzilla.threshold).toBeCloseTo(firstThreshold * S.STAGGER_GROWTH)
    expect(me.banked).toBeGreaterThanOrEqual(S.STAGGER_BONUS)
  })

  it('stays down for the stagger time and cannot attack', () => {
    const { game, me, slopzilla } = standoff()
    game.teleport(me, slopzilla.x, slopzilla.z + 5)
    slopzilla.mode = 'staggered'
    slopzilla.staggerUntil = game.now + S.STAGGER_MS
    const spot = { x: slopzilla.x, z: slopzilla.z }

    game.run(S.STAGGER_MS - TICK * 2)
    expect(slopzilla).toMatchObject(spot)
    expect(me.hp).toBe(P.MAX_HP)

    game.run(TICK * 4)
    expect(slopzilla.mode).toBe('hunting')
    expect(slopzilla.pressure).toBe(0)
  })
})

describe('Slopzilla attacks', () => {
  function faceOff() {
    const round = setup('rampage')
    const { game, me, match } = round
    const slopzilla = match.slopzilla!
    game.parkBots()
    slopzilla.x = 0
    slopzilla.z = 0
    slopzilla.nextSpitAt = Infinity
    slopzilla.nextStompAt = Infinity
    game.teleport(me, 0, 6)
    return { ...round, slopzilla }
  }

  it('stomps players who get close, and throws them back', () => {
    const { game, me, slopzilla } = faceOff()
    slopzilla.nextStompAt = 0
    game.tick()
    expect(me.hp).toBeLessThan(P.MAX_HP - S.STOMP_MIN_DAMAGE)
    expect(me.kz).toBeGreaterThan(0)
    expect(me.grounded).toBe(false)
    expect(game.eventsOf('stomp')).toHaveLength(1)
  })

  it('hurts less if you jump the shockwave', () => {
    const grounded = faceOff()
    grounded.slopzilla.nextStompAt = 0
    grounded.game.tick()

    const airborne = faceOff()
    airborne.me.y = 2
    airborne.me.grounded = false
    airborne.slopzilla.nextStompAt = 0
    airborne.game.tick()

    expect(P.MAX_HP - airborne.me.hp).toBeLessThan((P.MAX_HP - grounded.me.hp) * 0.6)
  })

  it('knocks out a player it stomps twice, spilling their supplies', () => {
    const { game, me, match, slopzilla } = faceOff()
    me.carrying = 80
    for (let stomps = 0; stomps < 2; stomps += 1) {
      game.teleport(me, 0, 3)
      slopzilla.nextStompAt = 0
      game.tick()
    }

    expect(me.alive).toBe(false)
    expect(me.carrying).toBe(0)
    expect(game.eventsOf('knockout')).toEqual([
      { type: 'knockout', id: 'me', by: 'slopzilla', dropped: 80 },
    ])
    expect(crateOfKind(match.crates, 'drop').value).toBe(80)
  })

  it('spits slop that lands after a warning, hurting and slowing', () => {
    const { game, me, match } = faceOff()
    game.teleport(me, 60, 60)
    match.addHazard(me.x, me.z, game.now)
    expect(match.hazards).toHaveLength(1)

    game.run(S.SPIT_FLIGHT_MS - TICK * 2)
    expect(me.hp).toBe(P.MAX_HP)

    game.run(TICK * 3)
    expect(me.hp).toBe(P.MAX_HP - S.SPIT_DAMAGE)
    expect(me.slowT).toBeGreaterThan(0)
    expect(match.hazards).toHaveLength(0)
    expect(game.eventsOf('splash')).toHaveLength(1)
  })

  it('misses with slop if you move out of the circle', () => {
    const { game, me, match } = faceOff()
    game.teleport(me, 60, 60)
    match.addHazard(me.x, me.z, game.now)
    game.teleport(me, 60 + S.SPIT_RADIUS + 1, 60)
    game.run(S.SPIT_FLIGHT_MS + TICK)
    expect(me.hp).toBe(P.MAX_HP)
  })

  it('flattens the buildings he walks through', () => {
    const { game, match, slopzilla } = faceOff()
    const building = match.world.buildings[0]
    slopzilla.x = (building.minX + building.maxX) / 2
    slopzilla.z = (building.minZ + building.maxZ) / 2
    game.tick()
    expect(match.isDestroyed(building.id)).toBe(true)
    expect(game.eventsOf('crush')).toContainEqual({ type: 'crush', building: building.id })
    expect(match.fullSnapshot(game.now).destroyed).toContain(building.id)
  })

  it('goes for whoever hurts him most', () => {
    const { game, me, match, slopzilla } = faceOff()
    const bot = match.players.find((player) => player.isBot)!
    bot.alive = true
    game.teleport(bot, 10, 60)
    game.teleport(me, -60, -60)
    slopzilla.nextRetargetAt = 0
    game.tick()
    expect(slopzilla.targetId).toBe(bot.id)

    me.aggro = 500
    slopzilla.nextRetargetAt = 0
    game.tick()
    expect(slopzilla.targetId).toBe('me')
  })
})

describe('player versus player', () => {
  /** Two humans facing each other down a street. */
  function duel() {
    const game = new Harness()
    const me = game.join('me')
    const rival = game.join('rival')
    game.until('scavenge')
    game.parkBots()
    const street = game.match.world.streets[1]
    game.teleport(me, street, 0)
    game.teleport(rival, street, 12)
    game.match.crates.clear()
    game.events = []
    const shoot = () =>
      game.send(me, { ...game.aimAt(me, { x: rival.x, y: 1, z: rival.z }), fire: true })
    return { game, me, rival, match: game.match, shoot }
  }

  it('hurts the other player and knocks some supplies loose', () => {
    const { game, rival, match, shoot } = duel()
    rival.carrying = 100
    shoot()
    expect(rival.hp).toBe(P.MAX_HP - W.DAMAGE_PLAYER)
    expect(rival.carrying).toBe(90)
    expect(crateOfKind(match.crates, 'drop')).toMatchObject({ value: 10 })
    expect(game.match.flush(game.now).events).toContainEqual(
      expect.objectContaining({ type: 'shot', hit: 'player', targetId: 'rival' }),
    )
  })

  it('knocks a player out, spills everything, and lets anyone grab it', () => {
    const { game, me, rival, match, shoot } = duel()
    rival.carrying = 100
    game.run(1500, shoot)

    expect(rival.alive).toBe(false)
    expect(rival.carrying).toBe(0)
    expect(me.knockouts).toBe(1)
    expect(game.eventsOf('knockout')[0]).toMatchObject({ id: 'rival', by: 'me' })
    expect(crateOfKind(match.crates, 'drop').value).toBe(100)

    game.teleport(me, rival.x, rival.z)
    game.tick()
    expect(me.carrying).toBe(100)
  })

  it('respawns the loser with a short shield', () => {
    const { game, me, rival, shoot } = duel()
    game.run(1500, shoot)
    expect(rival.alive).toBe(false)

    game.run(P.RESPAWN_MS)
    expect(rival.alive).toBe(true)
    expect(rival.hp).toBe(P.MAX_HP)
    expect(game.positionProblems(rival)).toEqual([])

    game.teleport(rival, me.x, me.z + 12)
    me.nextFireAt = 0
    shoot()
    expect(rival.hp).toBe(P.MAX_HP)

    game.run(P.SHIELD_MS)
    me.nextFireAt = 0
    shoot()
    expect(rival.hp).toBe(P.MAX_HP - W.DAMAGE_PLAYER)
  })
})

describe('escaping', () => {
  function atEvac() {
    const round = setup('rampage')
    const { game, me, match } = round
    game.parkBots()
    match.slopzilla!.nextSpitAt = Infinity
    match.slopzilla!.x = 500
    const zone = match.evac[0]
    game.teleport(me, zone.x, zone.z)
    me.carrying = 60
    return { ...round, zone }
  }

  it('does nothing until evac opens', () => {
    const { game, me } = atEvac()
    game.run(E.DELAY_MS - TICK * 4)
    expect(me.extract).toBe(0)
    expect(me.escaped).toBe(false)
  })

  it('banks carried supplies plus a bonus after standing in the zone', () => {
    const { game, me } = atEvac()
    game.run(E.DELAY_MS)
    game.run(E.EXTRACT_MS / 2)
    expect(me.extract).toBeGreaterThan(0.3)
    expect(me.escaped).toBe(false)

    game.run(E.EXTRACT_MS / 2 + TICK * 2)
    expect(me.escaped).toBe(true)
    expect(me.banked).toBe(60 + E.ESCAPE_BONUS)
    expect(me.carrying).toBe(0)
    expect(game.eventsOf('escape')).toEqual([
      { type: 'escape', id: 'me', amount: 60 + E.ESCAPE_BONUS },
    ])
  })

  it('restarts the countdown when hurt or when stepping out', () => {
    const { game, me, match, zone } = atEvac()
    game.run(E.DELAY_MS + E.EXTRACT_MS / 2)
    match.hurtPlayer(me, 5, 'slopzilla', game.now)
    expect(me.extract).toBe(0)

    game.run(E.EXTRACT_MS / 2)
    game.teleport(me, zone.x + zone.radius + 3, zone.z)
    game.tick()
    expect(me.extract).toBe(0)
    expect(me.escaped).toBe(false)
  })

  it('ends the round early once every human is out', () => {
    const { game, match } = atEvac()
    game.run(E.DELAY_MS + E.EXTRACT_MS + TICK * 2)
    expect(match.phaseEndsAt).toBeLessThanOrEqual(game.now + T.ALL_ESCAPED_WRAP_MS)
    game.run(T.ALL_ESCAPED_WRAP_MS + TICK)
    expect(match.phase).toBe('results')
  })

  it('takes the haul from anyone left behind', () => {
    const { game, me, match } = atEvac()
    game.teleport(me, 0, 0)
    me.banked = 15
    match.phaseEndsAt = game.now + 1000
    game.until('results')
    expect(me.escaped).toBe(false)
    expect(me.carrying).toBe(0)
    expect(me.banked).toBe(15)
  })
})

describe('network rules', () => {
  it('ignores repeated and malformed commands', () => {
    const { game, me, match } = setup()
    game.teleport(me, match.world.streets[2], 0)
    game.send(me, { mz: 1 })
    const afterFirst = me.z
    match.input('me', { seq: game.seq, dt: 0.05, mx: 0, mz: 1, yaw: 0, pitch: 0 }, game.now)
    match.input('me', { seq: game.seq + 1, dt: Number.NaN, mx: 0, mz: 1, yaw: 0, pitch: 0 }, game.now)
    expect(me.z).toBe(afterFirst)
    expect(me.ack).toBe(game.seq)
  })

  it('will not let a client move faster than real time', () => {
    const { game, me, match } = setup()
    game.teleport(me, match.world.streets[2], 80)
    const start = me.z
    for (let burst = 0; burst < 200; burst += 1) {
      game.send(me, { mz: 1, sprint: true, dt: 0.1 })
    }
    game.tick()
    expect(start - me.z).toBeLessThanOrEqual(CONFIG.net.MAX_BUDGET * P.SPRINT_SPEED + 0.01)
  })

  it('keeps honest movement at full speed', () => {
    const { game, me, match } = setup()
    game.teleport(me, match.world.streets[2], 80)
    const start = me.z
    game.run(2000, () => game.send(me, { mz: 1, yaw: 0 }))
    expect(start - me.z).toBeGreaterThan(P.WALK_SPEED * 2 * 0.9)
  })

  it('still lets a silent player fall and slide', () => {
    const { game, me, match } = setup()
    game.teleport(me, match.world.streets[2], 0)
    me.y = 3
    me.grounded = false
    game.run(2000)
    expect(me.y).toBe(0)
    expect(me.grounded).toBe(true)
  })

  it('plays out the same way from the same seed', () => {
    const play = () => {
      const game = new Harness(31)
      game.join('me')
      game.until('rampage')
      game.run(20_000)
      return game.match.fullSnapshot(game.now)
    }
    expect(play()).toEqual(play())
  })
})
