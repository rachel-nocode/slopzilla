import { CITIES } from '../data/cities'
import type { City, CitySpecialty } from '../types'
import { createBotBrain, thinkBot } from './bots'
import { CONFIG } from './config'
import {
  aimDirection,
  clamp,
  dist2d,
  rayCylinder,
  wrapAngle,
  yawToward,
  type Point,
  type Vec3,
} from './geometry'
import { copyBody, createBody, stepBody } from './movement'
import { hashString, randInt, shuffle, type Rng } from './rng'
import {
  createSlopzilla,
  landSpit,
  pressSlopzilla,
  raySlopzilla,
  stepSlopzilla,
} from './slopzilla'
import { isTargetable, type Player, type Sim, type Slopzilla } from './state'
import type {
  Crate,
  CrateKind,
  DamageSource,
  EvacZone,
  GameEvent,
  Hazard,
  InputCmd,
  Phase,
  PlayerState,
  ShotHit,
  SlopzillaState,
  Snapshot,
  Tone,
} from './types'
import { isLivePhase } from './types'
import {
  buildingAt,
  generateWorld,
  randomLootPoint,
  rayWorld,
  type Building,
  type World,
} from './world'

const R = CONFIG.room
const T = CONFIG.time
const P = CONFIG.player
const N = CONFIG.net
const W = CONFIG.weapon
const L = CONFIG.loot
const E = CONFIG.evac
const S = CONFIG.slopzilla

/** Jacket colours. None of them green: that one belongs to Slopzilla. */
const PLAYER_COLORS = [
  '#f2553d',
  '#f6a21a',
  '#3fb6a8',
  '#3b8fe0',
  '#f4d73b',
  '#8a6ff0',
  '#e868a2',
  '#f3efe6',
]

const BOT_ID_PREFIX = 'bot-'
const BOT_NAMES = [
  'SlopGPT',
  'WrapperBot',
  'Hallucinator',
  'Token Leech',
  'Benchmark Fake',
  'Vapor Model',
  'Context Poison',
  'Data Bro',
]

/** Some cities change how much loot there is, or what it is worth. */
const CITY_PERKS: Partial<Record<CitySpecialty, { value?: number; crates?: number }>> = {
  'capital-hub': { value: 2 },
  'launch-lab': { value: 1.25 },
  'scale-yard': { crates: 1.4 },
}

type StockedKind = keyof typeof L.COUNTS
const STOCKED_KINDS = Object.keys(L.COUNTS) as StockedKind[]
/** Once Slopzilla arrives, only fighting supplies keep coming. */
const RAMPAGE_REFILL: StockedKind[] = ['ammo', 'medkit']

/** Controls for a player who is doing nothing. */
const IDLE_INPUT: InputCmd = {
  seq: 0,
  dt: 0,
  mx: 0,
  mz: 0,
  yaw: 0,
  pitch: 0,
  sprint: false,
  jump: false,
  fire: false,
}

const round1 = (value: number) => Math.round(value * 10) / 10
const round3 = (value: number) => Math.round(value * 1000) / 1000

function cleanName(name: string) {
  return name.trim().slice(0, 32)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Checks controls from a client and clamps them into legal ranges. */
export function sanitizeInput(raw: Partial<InputCmd>): InputCmd | null {
  const { seq, dt, mx, mz, yaw, pitch } = raw
  if (
    !isFiniteNumber(seq) ||
    !isFiniteNumber(dt) ||
    !isFiniteNumber(mx) ||
    !isFiniteNumber(mz) ||
    !isFiniteNumber(yaw) ||
    !isFiniteNumber(pitch)
  ) {
    return null
  }
  return {
    seq: Math.floor(seq),
    dt: clamp(dt, 0, N.MAX_INPUT_DT),
    mx: clamp(mx, -1, 1),
    mz: clamp(mz, -1, 1),
    yaw: wrapAngle(yaw),
    pitch: clamp(pitch, -P.MAX_PITCH, P.MAX_PITCH),
    sprint: raw.sprint === true,
    jump: raw.jump === true,
    fire: raw.fire === true,
  }
}

function wirePlayer(player: Player): PlayerState {
  return {
    id: player.id,
    name: player.name,
    color: player.color,
    isBot: player.isBot,
    connected: player.connected,
    x: round3(player.x),
    y: round3(player.y),
    z: round3(player.z),
    vy: round3(player.vy),
    kx: round3(player.kx),
    kz: round3(player.kz),
    stamina: round3(player.stamina),
    winded: player.winded,
    slowT: round3(player.slowT),
    grounded: player.grounded,
    yaw: round3(player.yaw),
    pitch: round3(player.pitch),
    ack: player.ack,
    hp: player.hp,
    ammo: player.ammo,
    alive: player.alive,
    respawnAt: player.respawnAt,
    shieldUntil: player.shieldUntil,
    escaped: player.escaped,
    extract: round3(player.extract),
    carrying: player.carrying,
    banked: player.banked,
    roundBanked: player.roundBanked,
    damage: Math.round(player.damage),
    knockouts: player.knockouts,
  }
}

function wireSlopzilla(slopzilla: Slopzilla): SlopzillaState {
  return {
    x: round3(slopzilla.x),
    z: round3(slopzilla.z),
    yaw: round3(slopzilla.yaw),
    mode: slopzilla.mode,
    pressure: round3(slopzilla.pressure),
    staggers: slopzilla.staggers,
    staggerUntil: slopzilla.staggerUntil,
    targetId: slopzilla.targetId,
    enrage: round3(slopzilla.enrage),
  }
}

/**
 * The whole game, with no networking in it.
 * Feed it players, their controls and the clock; read back snapshots.
 */
export class Match implements Sim {
  world: World = generateWorld(0)
  phase: Phase = 'lobby'
  phaseEndsAt: number | null = null
  lobbyCountdownAt: number | null = null
  rampageStartedAt = 0
  round = 0
  tourCities: string[] = []
  cityId: string | null = null
  winnerId: string | null = null
  crates = new Map<number, Crate>()
  hazards: Hazard[] = []
  evac: EvacZone[] = []
  slopzilla: Slopzilla | null = null
  readonly rng: Rng

  private playersById = new Map<string, Player>()
  private destroyed = new Set<number>()
  private events: GameEvent[] = []
  private rev = 0
  private sentRev = -1
  private nextId = 1
  private tickCount = 0
  private lastTickAt: number
  private emptySince: number | null = null
  private nextLootAt = 0
  private evacAnnounced = false
  private tourNonce = 0
  private valueMult = 1
  private crateMult = 1

  constructor(now: number, rng: Rng = Math.random) {
    this.lastTickAt = now
    this.rng = rng
  }

  // ---------------------------------------------------------------- players

  get players(): Player[] {
    return [...this.playersById.values()]
  }

  getPlayer(id: string): Player | undefined {
    return this.playersById.get(id)
  }

  get humanCount(): number {
    return this.players.filter((player) => !player.isBot && player.connected).length
  }

  /** Room details for the matchmaker. */
  meta() {
    const humanCount = this.humanCount
    const hasSpace = humanCount < R.MAX_PLAYERS
    return {
      humanCount,
      phase: this.phase,
      maxPlayers: R.MAX_PLAYERS,
      hasSpace,
      acceptingPlayers: hasSpace && this.phase !== 'tour-end',
    }
  }

  join(id: string, name: string): Player {
    let player = this.playersById.get(id)
    if (player) {
      player.connected = true
      player.name = cleanName(name) || player.name
    } else {
      player = this.createPlayer(id, name, false)
      this.playersById.set(id, player)
    }
    // A fresh connection starts counting its commands from scratch.
    player.ack = 0
    player.budget = N.START_BUDGET

    const midRound =
      this.phase === 'briefing' || this.phase === 'scavenge' || this.phase === 'rampage'
    if (midRound && !player.alive && player.respawnAt == null && !player.escaped) {
      this.placeForRound(player, this.safeSpawn())
    }
    if (this.phase === 'lobby') this.ensureBots()
    return player
  }

  leave(id: string) {
    const player = this.playersById.get(id)
    if (!player || player.isBot) return
    player.connected = false
    if (this.phase === 'lobby') {
      this.playersById.delete(id)
      this.ensureBots()
    }
  }

  rename(id: string, name: string) {
    const player = this.playersById.get(id)
    if (player && !player.isBot) player.name = cleanName(name) || player.name
  }

  /** Applies one slice of a human player's controls. */
  input(id: string, raw: Partial<InputCmd>, now: number) {
    const player = this.playersById.get(id)
    if (!player || player.isBot || !player.connected) return
    const cmd = sanitizeInput(raw)
    if (!cmd || cmd.seq <= player.ack) return

    player.ack = cmd.seq
    player.yaw = cmd.yaw
    player.pitch = cmd.pitch
    const dt = Math.min(cmd.dt, player.budget)
    player.budget -= dt
    this.applyInput(player, cmd, dt, now)
  }

  private createPlayer(id: string, name: string, isBot: boolean): Player {
    return {
      ...createBody(),
      id,
      name: cleanName(name) || 'Runner',
      color: PLAYER_COLORS[this.playersById.size % PLAYER_COLORS.length],
      isBot,
      connected: true,
      yaw: 0,
      pitch: 0,
      ack: 0,
      hp: P.MAX_HP,
      ammo: W.START_AMMO,
      alive: false,
      respawnAt: null,
      shieldUntil: 0,
      escaped: false,
      extract: 0,
      carrying: 0,
      banked: 0,
      roundBanked: 0,
      damage: 0,
      knockouts: 0,
      budget: N.START_BUDGET,
      nextFireAt: 0,
      nextTrickleAt: 0,
      lastHurtAt: 0,
      lastAttackerId: null,
      aggro: 0,
      bountyRemainder: 0,
      brain: isBot ? createBotBrain(this.rng) : null,
    }
  }

  private isActive(player: Player) {
    return player.isBot || player.connected
  }

  private activePlayers() {
    return this.players.filter((player) => this.isActive(player))
  }

  /** Keeps the room at a playable size by adding or removing bots. */
  private ensureBots() {
    const bots = this.players.filter((player) => player.isBot)
    const humans = this.humanCount
    const wanted =
      humans === 0
        ? 0
        : clamp(humans + R.FILL_BOTS, R.MIN_PLAYERS, R.MAX_PLAYERS) - humans

    for (let index = bots.length; index < wanted; index += 1) {
      const id = `${BOT_ID_PREFIX}${index}-${this.nextId++}`
      this.playersById.set(
        id,
        this.createPlayer(id, BOT_NAMES[index % BOT_NAMES.length], true),
      )
    }
    for (const bot of bots.slice(wanted)) {
      this.playersById.delete(bot.id)
    }
  }

  // ------------------------------------------------------------------ clock

  /** Advances the game to `now`. Call it on a steady timer. */
  tick(now: number) {
    const dt = clamp((now - this.lastTickAt) / 1000, 0, 0.25)
    this.lastTickAt = now
    this.tickCount += 1

    if (this.phase === 'lobby') {
      this.tickLobby(now)
      return
    }

    this.tickBodies(now, dt)
    if (isLivePhase(this.phase)) this.tickLive(now, dt)

    if (this.phaseEndsAt != null && now >= this.phaseEndsAt) {
      this.advancePhase(now)
    }
    this.dropEmptyTour(now)
  }

  private tickLobby(now: number) {
    this.ensureBots()
    if (this.humanCount === 0) {
      this.lobbyCountdownAt = null
      return
    }
    if (this.lobbyCountdownAt == null) {
      if (this.activePlayers().length < R.MIN_PLAYERS) return
      this.lobbyCountdownAt = now + T.LOBBY_AUTO_START_MS
      this.announce(
        `Tour starts in ${T.LOBBY_AUTO_START_MS / 1000}s. Bots fill the empty seats.`,
        'info',
      )
      return
    }
    if (now >= this.lobbyCountdownAt) this.startTour(now)
  }

  /** Moves everyone: bots think, quiet humans drift to a stop. */
  private tickBodies(now: number, dt: number) {
    const live = isLivePhase(this.phase)
    for (const player of this.playersById.values()) {
      if (player.brain) {
        const cmd = live
          ? thinkBot(this, player, player.brain, now)
          : { ...IDLE_INPUT, yaw: player.yaw }
        player.yaw = cmd.yaw
        player.pitch = cmd.pitch
        this.applyInput(player, cmd, dt, now)
        continue
      }
      if (!player.connected) continue

      player.budget = Math.min(player.budget + dt, N.MAX_BUDGET)
      if (player.budget > N.IDLE_BUDGET) {
        // No commands lately: let gravity and knockback play out anyway.
        const idle = player.budget - N.START_BUDGET
        player.budget -= idle
        this.applyInput(player, { ...IDLE_INPUT, yaw: player.yaw }, idle, now)
      }
    }
  }

  private tickLive(now: number, dt: number) {
    for (const player of this.playersById.values()) {
      this.updatePlayer(player, now, dt)
    }

    if (this.phase === 'rampage' && this.slopzilla) {
      stepSlopzilla(this, this.slopzilla, now, dt)
      this.landHazards(now)
      this.announceEvac(now)
      this.wrapUpIfAllEscaped(now)
    }
    this.refillLoot(now)
  }

  /** A tour with nobody watching is thrown away. */
  private dropEmptyTour(now: number) {
    if (this.humanCount > 0) {
      this.emptySince = null
      return
    }
    this.emptySince ??= now
    if (now - this.emptySince >= R.EMPTY_RESET_MS) this.resetToLobby()
  }

  // ----------------------------------------------------------------- phases

  private advancePhase(now: number) {
    switch (this.phase) {
      case 'briefing':
        this.startScavenge(now)
        break
      case 'scavenge':
        this.startRampage(now)
        break
      case 'rampage':
        this.startResults(now)
        break
      case 'results':
        if (this.round >= R.TOUR_ROUNDS) this.finishTour(now)
        else this.startBriefing(this.round + 1, now)
        break
      case 'tour-end':
        this.resetToLobby()
        break
      default:
        break
    }
  }

  private startTour(now: number) {
    this.tourCities = shuffle(this.rng, CITIES)
      .slice(0, R.TOUR_ROUNDS)
      .map((city) => city.id)
    this.tourNonce = randInt(this.rng, 1, 1_000_000)
    this.winnerId = null
    this.lobbyCountdownAt = null
    for (const player of this.playersById.values()) {
      player.banked = 0
      player.knockouts = 0
      player.bountyRemainder = 0
    }
    this.startBriefing(1, now)
  }

  private activeCity(): City {
    return CITIES.find((city) => city.id === this.cityId) ?? CITIES[0]
  }

  private startBriefing(round: number, now: number) {
    this.phase = 'briefing'
    this.round = round
    this.cityId = this.tourCities[round - 1] ?? CITIES[0].id
    this.phaseEndsAt = now + T.BRIEFING_MS

    const city = this.activeCity()
    const perk = CITY_PERKS[city.specialty]
    this.valueMult = perk?.value ?? 1
    this.crateMult = perk?.crates ?? 1

    // Zero would look like "no city" to clients, so never use it as a seed.
    const seed = hashString(`${city.id}:${this.tourNonce}:${round}`) || 1
    this.world = generateWorld(seed)
    this.destroyed.clear()
    this.crates.clear()
    this.hazards = []
    this.evac = []
    this.slopzilla = null
    this.evacAnnounced = false
    this.rev += 1

    for (const kind of STOCKED_KINDS) {
      for (let index = 0; index < this.stockTarget(kind); index += 1) {
        this.spawnCrate(kind)
      }
    }

    const spawns = shuffle(this.rng, this.world.intersections)
    let seat = 0
    for (const player of this.playersById.values()) {
      player.alive = false
      player.respawnAt = null
      player.escaped = false
      if (!this.isActive(player)) continue
      this.placeForRound(player, spawns[seat % spawns.length])
      seat += 1
    }

    this.announce(
      `Round ${round}/${R.TOUR_ROUNDS}: ${city.name}. Grab supplies before Slopzilla arrives.`,
      'info',
    )
  }

  private startScavenge(now: number) {
    this.phase = 'scavenge'
    this.phaseEndsAt = now + T.SCAVENGE_MS
    this.nextLootAt = now + L.RESPAWN_INTERVAL_MS
    this.announce('Go! Loot everything you can carry.', 'info')
  }

  private startRampage(now: number) {
    this.phase = 'rampage'
    this.rampageStartedAt = now
    this.phaseEndsAt = now + T.RAMPAGE_MS
    this.slopzilla = createSlopzilla(this.rng, this.targets().length, now)
    this.evac = shuffle(this.rng, this.world.evacSpots)
      .slice(0, E.ZONES)
      .map((spot) => ({
        id: this.nextId++,
        label: spot.label,
        x: spot.x,
        z: spot.z,
        radius: E.RADIUS,
        opensAt: now + E.DELAY_MS,
      }))
    this.announce(
      `🦖 SLOPZILLA IS HERE. Shoot him to slow him down. Evac opens in ${E.DELAY_MS / 1000}s.`,
      'chaos',
    )
  }

  private startResults(now: number) {
    this.phase = 'results'
    this.phaseEndsAt = now + T.RESULTS_MS
    this.hazards = []

    let leftBehind = 0
    for (const player of this.playersById.values()) {
      if (player.escaped || player.carrying === 0) continue
      player.carrying = 0
      leftBehind += 1
    }
    if (leftBehind > 0) {
      this.announce('The city is gone. Anyone left behind lost their haul.', 'warning')
    }

    const leader = this.leader()
    if (leader) {
      this.announce(`${leader.name} leads with ${leader.banked} points.`, 'success')
    }
  }

  private finishTour(now: number) {
    this.phase = 'tour-end'
    this.phaseEndsAt = now + T.TOUR_END_MS
    const winner = this.leader()
    this.winnerId = winner?.id ?? null
    if (winner) {
      this.announce(`${winner.name} wins the tour with ${winner.banked} points!`, 'success')
    }
  }

  private resetToLobby() {
    this.phase = 'lobby'
    this.phaseEndsAt = null
    this.lobbyCountdownAt = null
    this.emptySince = null
    this.round = 0
    this.tourCities = []
    this.cityId = null
    this.winnerId = null
    this.crates.clear()
    this.destroyed.clear()
    this.hazards = []
    this.evac = []
    this.slopzilla = null
    this.rev += 1

    for (const player of this.players) {
      if (!this.isActive(player)) {
        this.playersById.delete(player.id)
        continue
      }
      player.alive = false
      player.respawnAt = null
      player.escaped = false
      player.carrying = 0
      player.banked = 0
      player.roundBanked = 0
      player.damage = 0
      player.knockouts = 0
    }
    this.ensureBots()
  }

  private leader(): Player | undefined {
    return this.activePlayers().sort((left, right) => right.banked - left.banked)[0]
  }

  // --------------------------------------------------------------- movement

  private applyInput(player: Player, cmd: InputCmd, dt: number, now: number) {
    if (!player.alive || player.escaped || dt <= 0) return
    const live = isLivePhase(this.phase)
    stepBody(player, cmd, dt, this.world, this.isDestroyed, !live)
    if (live && cmd.fire) this.tryFire(player, now)
  }

  /** Puts a player into the current round, fresh and unhurt. */
  private placeForRound(player: Player, spot: Point) {
    this.placeAt(player, spot)
    player.hp = P.MAX_HP
    player.ammo = W.START_AMMO
    player.shieldUntil = 0
    player.carrying = 0
    player.roundBanked = 0
    player.damage = 0
  }

  private placeAt(player: Player, spot: Point) {
    copyBody(createBody(spot.x, spot.z), player)
    player.yaw = yawToward(spot.x, spot.z, 0, 0)
    player.pitch = 0
    player.alive = true
    player.respawnAt = null
    player.escaped = false
    player.extract = 0
    player.aggro = 0
    player.lastAttackerId = null
    player.nextFireAt = 0
    this.emit({ type: 'respawn', id: player.id })
  }

  /** A crossing far from Slopzilla and from other players. */
  private safeSpawn(): Point {
    const others = this.targets()
    let best = this.world.intersections[0]
    let bestScore = -Infinity
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const spot =
        this.world.intersections[randInt(this.rng, 0, this.world.intersections.length)]
      let score = this.slopzilla
        ? dist2d(spot.x, spot.z, this.slopzilla.x, this.slopzilla.z) / 2
        : Infinity
      for (const other of others) {
        score = Math.min(score, dist2d(spot.x, spot.z, other.x, other.z))
      }
      if (score > bestScore) {
        bestScore = score
        best = spot
      }
    }
    return best
  }

  // ----------------------------------------------------------------- combat

  private tryFire(player: Player, now: number) {
    if (now < player.nextFireAt || player.ammo <= 0) return
    player.nextFireAt = now + W.COOLDOWN_MS
    player.ammo -= 1
    player.shieldUntil = 0

    const origin: Vec3 = { x: player.x, y: player.y + P.EYE_HEIGHT, z: player.z }
    const direction = aimDirection(player.yaw, player.pitch)
    const blockedAt = rayWorld(this.world, origin, direction, this.isDestroyed, W.RANGE)
    let distance: number = blockedAt ?? W.RANGE
    let hit: ShotHit = blockedAt == null ? 'none' : 'world'
    let victim: Player | null = null

    for (const other of this.targets()) {
      if (other === player) continue
      const at = rayCylinder(
        origin,
        direction,
        other.x,
        other.z,
        P.RADIUS + W.HIT_PAD,
        other.y,
        other.y + P.HEIGHT,
      )
      if (at != null && at < distance) {
        distance = at
        hit = 'player'
        victim = other
      }
    }
    if (this.phase === 'rampage' && this.slopzilla) {
      const at = raySlopzilla(origin, direction, this.slopzilla)
      if (at && at.distance < distance) {
        distance = at.distance
        hit = at.head ? 'head' : 'slopzilla'
        victim = null
      }
    }

    this.emit({
      type: 'shot',
      by: player.id,
      from: [round1(origin.x), round1(origin.y), round1(origin.z)],
      to: [
        round1(origin.x + direction.x * distance),
        round1(origin.y + direction.y * distance),
        round1(origin.z + direction.z * distance),
      ],
      hit,
      targetId: victim?.id,
    })

    if (victim) this.hurtPlayer(victim, W.DAMAGE_PLAYER, player.id, now)
    else if (hit === 'head' || hit === 'slopzilla') {
      this.damageSlopzilla(player, hit === 'head', now)
    }
  }

  private damageSlopzilla(by: Player, head: boolean, now: number) {
    const slopzilla = this.slopzilla
    if (!slopzilla) return
    const damage =
      W.DAMAGE_SLOPZILLA *
      (head ? S.HEAD_MULT : 1) *
      (slopzilla.mode === 'staggered' ? S.STAGGERED_DAMAGE_MULT : 1)

    by.damage += damage
    by.aggro += damage
    this.payBounty(by, damage * S.POINTS_PER_DAMAGE)

    if (pressSlopzilla(slopzilla, damage, now)) {
      this.payBounty(by, S.STAGGER_BONUS)
      this.emit({ type: 'stagger', by: by.id })
      this.announce(`${by.name} knocked Slopzilla down!`, 'success')
    }
  }

  /** Bounty for fighting is banked straight away. It cannot be stolen. */
  private payBounty(player: Player, points: number) {
    player.bountyRemainder += points
    const whole = Math.floor(player.bountyRemainder)
    if (whole <= 0) return
    player.bountyRemainder -= whole
    player.banked += whole
    player.roundBanked += whole
  }

  hurtPlayer(player: Player, amount: number, source: DamageSource, now: number) {
    if (!isTargetable(player) || now < player.shieldUntil) return
    player.hp -= amount
    player.lastHurtAt = now
    player.extract = 0

    if (source !== 'slopzilla') {
      player.lastAttackerId = source
      const knocked = Math.ceil(player.carrying * CONFIG.pvp.HIT_DROP_FRACTION)
      player.carrying -= knocked
      this.dropLoot(player.x, player.z, knocked)
    }
    if (player.hp <= 0) this.knockOut(player, source, now)
  }

  private knockOut(player: Player, source: DamageSource, now: number) {
    const dropped = player.carrying
    player.hp = 0
    player.alive = false
    player.carrying = 0
    player.respawnAt = now + P.RESPAWN_MS
    this.dropLoot(player.x, player.z, dropped)

    const attacker = source === 'slopzilla' ? undefined : this.playersById.get(source)
    if (attacker) attacker.knockouts += 1
    this.emit({ type: 'knockout', id: player.id, by: source, dropped })
  }

  /** Spilled supplies land as a crate anyone can grab. Nearby spills merge. */
  private dropLoot(x: number, z: number, value: number) {
    if (value <= 0) return
    this.rev += 1
    for (const crate of this.crates.values()) {
      if (crate.kind !== 'drop') continue
      if (dist2d(crate.x, crate.z, x, z) > L.DROP_MERGE_RADIUS) continue
      crate.value += value
      return
    }
    this.addCrate('drop', { x, z }, value)
  }

  // ---------------------------------------------------- per-player upkeep

  private updatePlayer(player: Player, now: number, dt: number) {
    if (!this.isActive(player)) return
    if (!player.alive) {
      if (player.respawnAt != null && now >= player.respawnAt) this.respawn(player, now)
      return
    }
    if (player.escaped) return

    if (player.ammo < W.TRICKLE_BELOW && now >= player.nextTrickleAt) {
      player.ammo += 1
      player.nextTrickleAt = now + W.TRICKLE_MS
    }

    if (player.y < 1.5) {
      for (const crate of this.crates.values()) {
        if (dist2d(player.x, player.z, crate.x, crate.z) <= L.PICKUP_RADIUS) {
          this.collect(player, crate)
        }
      }
    }

    if (this.phase === 'rampage') this.updateExtraction(player, now, dt)
  }

  private respawn(player: Player, now: number) {
    this.placeAt(player, this.safeSpawn())
    player.hp = P.MAX_HP
    player.ammo = Math.max(player.ammo, W.RESPAWN_AMMO)
    player.shieldUntil = now + P.SHIELD_MS
  }

  private collect(player: Player, crate: Crate) {
    if (crate.kind === 'ammo') {
      if (player.ammo >= W.MAX_AMMO) return
      player.ammo = Math.min(W.MAX_AMMO, player.ammo + L.AMMO_CRATE)
    } else if (crate.kind === 'medkit') {
      if (player.hp >= P.MAX_HP) return
      player.hp = Math.min(P.MAX_HP, player.hp + L.MEDKIT_HEAL)
    } else {
      player.carrying += crate.value
    }
    this.crates.delete(crate.id)
    this.rev += 1
    this.emit({ type: 'pickup', by: player.id, kind: crate.kind, value: crate.value })
  }

  private updateExtraction(player: Player, now: number, dt: number) {
    const inOpenZone = this.evac.some(
      (zone) =>
        now >= zone.opensAt &&
        dist2d(player.x, player.z, zone.x, zone.z) <= zone.radius,
    )
    if (!inOpenZone) {
      player.extract = 0
      return
    }
    player.extract += (dt * 1000) / E.EXTRACT_MS
    if (player.extract < 1) return

    const amount = player.carrying + E.ESCAPE_BONUS
    player.escaped = true
    player.extract = 1
    player.carrying = 0
    player.banked += amount
    player.roundBanked += amount
    this.emit({ type: 'escape', id: player.id, amount })
  }

  private announceEvac(now: number) {
    if (this.evacAnnounced || this.evac.some((zone) => now < zone.opensAt)) return
    this.evacAnnounced = true
    const names = this.evac.map((zone) => zone.label).join(' and ')
    this.announce(`Evac is open at ${names}. Stand in the zone to escape.`, 'success')
  }

  /** No reason to keep the clock running once every human is out. */
  private wrapUpIfAllEscaped(now: number) {
    const humans = this.players.filter((player) => !player.isBot && player.connected)
    if (humans.length === 0 || humans.some((player) => !player.escaped)) return
    this.phaseEndsAt = Math.min(this.phaseEndsAt ?? Infinity, now + T.ALL_ESCAPED_WRAP_MS)
  }

  // ------------------------------------------------------------------- loot

  private refillLoot(now: number) {
    if (now < this.nextLootAt) return
    this.nextLootAt = now + L.RESPAWN_INTERVAL_MS

    const counts = new Map<CrateKind, number>()
    for (const crate of this.crates.values()) {
      counts.set(crate.kind, (counts.get(crate.kind) ?? 0) + 1)
    }
    const kinds = this.phase === 'rampage' ? RAMPAGE_REFILL : STOCKED_KINDS
    for (const kind of kinds) {
      if ((counts.get(kind) ?? 0) < this.stockTarget(kind)) this.spawnCrate(kind)
    }
  }

  /** How many crates of a kind the city should hold. */
  private stockTarget(kind: StockedKind) {
    return Math.round(L.COUNTS[kind] * this.crateMult)
  }

  private spawnCrate(kind: CrateKind) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const point = randomLootPoint(this.world, this.rng)
      if (buildingAt(this.world, point.x, point.z, this.isDestroyed, 1)) continue
      this.addCrate(kind, point, this.crateValue(kind))
      return
    }
  }

  private crateValue(kind: CrateKind) {
    if (kind === 'supply') return Math.round(L.SUPPLY_VALUE * this.valueMult)
    if (kind === 'cache') return Math.round(L.CACHE_VALUE * this.valueMult)
    return 0
  }

  private addCrate(kind: CrateKind, point: Point, value: number) {
    const id = this.nextId++
    this.crates.set(id, {
      id,
      kind,
      x: round1(point.x),
      z: round1(point.z),
      value,
    })
    this.rev += 1
  }

  private landHazards(now: number) {
    const landed = this.hazards.filter((hazard) => now >= hazard.landsAt)
    if (landed.length === 0) return
    this.hazards = this.hazards.filter((hazard) => now < hazard.landsAt)
    for (const hazard of landed) {
      landSpit(this, hazard, now)
    }
  }

  // -------------------------------------- what Slopzilla and bots may touch

  isDestroyed = (buildingId: number) => this.destroyed.has(buildingId)

  targets(): Player[] {
    return this.players.filter(isTargetable)
  }

  destroyBuilding(building: Building) {
    this.destroyed.add(building.id)
    this.rev += 1
    this.emit({ type: 'crush', building: building.id })

    if (this.rng() >= L.RUBBLE_LOOT_CHANCE) return
    const kind: CrateKind = this.rng() < L.RUBBLE_CACHE_CHANCE ? 'cache' : 'supply'
    this.addCrate(
      kind,
      {
        x: (building.minX + building.maxX) / 2,
        z: (building.minZ + building.maxZ) / 2,
      },
      this.crateValue(kind),
    )
  }

  addHazard(x: number, z: number, now: number) {
    const edge = this.world.half
    this.hazards.push({
      id: this.nextId++,
      x: round1(clamp(x, -edge, edge)),
      z: round1(clamp(z, -edge, edge)),
      radius: S.SPIT_RADIUS,
      firedAt: now,
      landsAt: now + S.SPIT_FLIGHT_MS,
    })
  }

  emit(event: GameEvent) {
    this.events.push(event)
  }

  private announce(text: string, tone: Tone) {
    this.emit({ type: 'announce', text, tone })
  }

  // -------------------------------------------------------------- snapshots

  /** The next snapshot to broadcast. Clears the pending events. */
  flush(now: number): Snapshot {
    const includeStatic = this.rev !== this.sentRev
    this.sentRev = this.rev
    const events = this.events
    this.events = []
    return this.build(now, includeStatic, events)
  }

  /** Everything a newly connected client needs. */
  fullSnapshot(now: number): Snapshot {
    return this.build(now, true, [])
  }

  private build(now: number, includeStatic: boolean, events: GameEvent[]): Snapshot {
    const inCity = this.phase !== 'lobby'
    return {
      t: now,
      tick: this.tickCount,
      phase: this.phase,
      phaseEndsAt: this.phaseEndsAt,
      lobbyCountdownAt: this.lobbyCountdownAt,
      round: this.round,
      totalRounds: R.TOUR_ROUNDS,
      tourCities: this.tourCities,
      cityId: this.cityId,
      seed: inCity ? this.world.seed : 0,
      players: this.players
        .sort((left, right) => right.banked - left.banked)
        .map(wirePlayer),
      rev: this.rev,
      crates: includeStatic ? [...this.crates.values()] : undefined,
      destroyed: includeStatic ? [...this.destroyed] : undefined,
      slopzilla: this.slopzilla ? wireSlopzilla(this.slopzilla) : null,
      hazards: this.hazards,
      evac: this.evac,
      events,
      winnerId: this.winnerId,
      humanCount: this.humanCount,
    }
  }
}
