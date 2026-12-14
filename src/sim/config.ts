/**
 * Every tuning number for the game lives here.
 * Distances are metres, speeds are metres per second, times are milliseconds
 * unless the name says otherwise.
 */
export const CONFIG = {
  room: {
    MIN_PLAYERS: 2,
    MAX_PLAYERS: 8,
    FILL_BOTS: 3,
    TOUR_ROUNDS: 3,
    /** With no humans connected, a running tour is dropped after this long. */
    EMPTY_RESET_MS: 8_000,
  },

  time: {
    TICK_MS: 50,
    LOBBY_AUTO_START_MS: 10_000,
    BRIEFING_MS: 5_000,
    SCAVENGE_MS: 60_000,
    RAMPAGE_MS: 90_000,
    RESULTS_MS: 8_000,
    TOUR_END_MS: 15_000,
    /** Once every human has escaped, the rampage wraps up this fast. */
    ALL_ESCAPED_WRAP_MS: 4_000,
  },

  world: {
    /** City blocks per side. Streets run between and around them. */
    BLOCKS: 5,
    /** Distance from one street centre to the next. */
    PITCH: 36,
    STREET: 10,
    ALLEY: 3,
    PLAZA_CHANCE: 0.12,
    MIN_HEIGHT: 8,
    MAX_HEIGHT: 46,
    TOWER_HEIGHT: 70,
  },

  player: {
    RADIUS: 0.45,
    HEIGHT: 1.8,
    EYE_HEIGHT: 1.6,
    WALK_SPEED: 6.5,
    SPRINT_SPEED: 10,
    /** Seconds of sprint in a full stamina bar. */
    SPRINT_SECONDS: 5,
    STAMINA_REGEN_SECONDS: 6,
    /** After running dry, stamina must refill this far before sprinting again. */
    WINDED_RECOVER: 0.25,
    JUMP_SPEED: 6.5,
    GRAVITY: 20,
    KNOCKBACK_DAMPING: 4,
    /** Speed multiplier while covered in slop. */
    SLIME_SLOW: 0.5,
    MAX_HP: 100,
    MAX_PITCH: 1.5,
    RESPAWN_MS: 4_000,
    /** Spawn protection. Firing ends it early. */
    SHIELD_MS: 2_500,
  },

  net: {
    /** How often a client samples and sends its controls. */
    INPUT_HZ: 30,
    MAX_INPUT_DT: 0.1,
    /** Seconds of movement a client may be ahead of the server clock. */
    START_BUDGET: 0.1,
    MAX_BUDGET: 0.3,
    /** Unspent budget above this means the client went quiet. */
    IDLE_BUDGET: 0.2,
    INTERP_DELAY_MS: 100,
  },

  weapon: {
    COOLDOWN_MS: 180,
    RANGE: 220,
    START_AMMO: 24,
    MAX_AMMO: 96,
    RESPAWN_AMMO: 12,
    /** Below this, ammo slowly refills so nobody is ever fully disarmed. */
    TRICKLE_BELOW: 6,
    TRICKLE_MS: 1_500,
    DAMAGE_PLAYER: 22,
    DAMAGE_SLOPZILLA: 10,
    /** Extra hit radius on players, to forgive network delay. */
    HIT_PAD: 0.15,
  },

  loot: {
    PICKUP_RADIUS: 1.8,
    SUPPLY_VALUE: 10,
    CACHE_VALUE: 40,
    AMMO_CRATE: 16,
    MEDKIT_HEAL: 45,
    /** Crates on the map at the start of a round. */
    COUNTS: { supply: 60, cache: 6, ammo: 12, medkit: 8 },
    RESPAWN_INTERVAL_MS: 1_500,
    /** Chance that a flattened building spills loot. */
    RUBBLE_LOOT_CHANCE: 0.4,
    RUBBLE_CACHE_CHANCE: 0.25,
    DROP_MERGE_RADIUS: 2.5,
  },

  pvp: {
    /** Share of carried supplies knocked loose by each hit from a player. */
    HIT_DROP_FRACTION: 0.1,
  },

  evac: {
    ZONES: 2,
    RADIUS: 7,
    /** Evac opens this long after Slopzilla arrives. */
    DELAY_MS: 15_000,
    /** Time to stand in the zone, unhurt, to escape. */
    EXTRACT_MS: 3_000,
    ESCAPE_BONUS: 25,
  },

  slopzilla: {
    BODY_RADIUS: 7,
    BODY_HEIGHT: 32,
    HEAD_RADIUS: 4.5,
    HEAD_HEIGHT: 36,
    HEAD_FORWARD: 5,
    HEAD_MULT: 2,
    SPAWN_DISTANCE: 125,
    SPEED: 6.5,
    TURN_RATE: 0.9,
    /** Extra speed (as a fraction) gained by the end of the rampage. */
    ENRAGE_BONUS: 0.6,
    RETARGET_MS: 3_000,
    AGGRO_DECAY_PER_S: 0.1,
    /** What draws his attention, besides damage dealt to him. */
    THREAT_PER_CARRY: 0.5,
    THREAT_NEAR: 80,

    /** Damage needed for the first stagger with a single player. */
    STAGGER_BASE: 260,
    STAGGER_PER_EXTRA_PLAYER: 0.45,
    STAGGER_GROWTH: 1.4,
    STAGGER_MS: 5_000,
    STAGGERED_DAMAGE_MULT: 1.5,
    /** Share of the stagger bar that drains each second without hits. */
    PRESSURE_DECAY_PER_S: 0.03,
    /** Slowdown at a full stagger bar. */
    MAX_SLOW: 0.55,

    STOMP_TRIGGER: 11,
    STOMP_RADIUS: 14,
    STOMP_COOLDOWN_MS: 2_400,
    STOMP_MAX_DAMAGE: 70,
    STOMP_MIN_DAMAGE: 20,
    STOMP_KNOCKBACK: 12,
    STOMP_LIFT: 5,
    /** Jumping over the shockwave cuts the damage to this share. */
    STOMP_AIRBORNE_MULT: 0.4,
    AIRBORNE_HEIGHT: 0.8,

    SPIT_COOLDOWN_MS: 5_000,
    SPIT_MIN_RANGE: 16,
    SPIT_MAX_RANGE: 120,
    SPIT_FLIGHT_MS: 1_500,
    SPIT_RADIUS: 6.5,
    SPIT_DAMAGE: 30,
    SPIT_SLOW_SECONDS: 3,
    SPIT_SCATTER: 2,
    /** Chance a spit goes at the player he is already chasing. */
    SPIT_HUNTED_CHANCE: 0.6,

    /** Points banked per point of damage dealt. */
    POINTS_PER_DAMAGE: 0.1,
    STAGGER_BONUS: 30,
  },

  bots: {
    THINK_MS: 250,
    AIM_ERROR: 0.05,
    FIGHT_RANGE: 90,
    FLEE_RANGE: 28,
    /** Bots head for evac once they carry this much. */
    EXTRACT_CARRY: 40,
    /** ...or when this little time is left. */
    EXTRACT_TIME_LEFT_MS: 30_000,
    PVP_RANGE: 30,
    PVP_MIN_CARRY: 30,
    RETALIATE_MS: 4_000,
    STUCK_MS: 1_500,
  },

  ui: {
    MAX_TOASTS: 4,
    TOAST_DURATION_MS: 4_200,
  },
} as const
