// Ember Isle — every tuning number and colour in one place.
// The playfield is a fixed 1280x720 logical view; the renderer scales it to
// the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };
export const WORLD = { width: 2400, height: 1600 };
export const STEP = 1 / 60;

/** One full day (dawn to dawn) in seconds of play. */
export const DAY_LENGTH = 120;
export const NIGHT_START = 0.58; // fraction of the day when night falls
export const NIGHT_END = 0.92;

export const PLAYER = {
  radius: 16,
  speed: 230,
  sprintMultiplier: 1.45,
  maxHealth: 100,
  maxHunger: 100,
  maxStamina: 100,
  hungerDrain: 100 / 260, // per second: ~4.3 minutes to starve
  staminaDrain: 26, // per second while sprinting
  staminaRegen: 16,
  healthRegenNearFire: 3.0,
  starveDamage: 3, // hp per second while hunger is 0
  attackRange: 74,
  attackDamage: 34,
  attackCooldown: 0.42,
  gatherRange: 78,
};

export const WOLF = {
  radius: 15,
  speed: 150,
  nightSpeed: 178,
  // Night 1 is gentler: slower wolves, softer bites, longer pauses between
  // bites. From night 2 on the old, harder numbers return.
  night1Speed: 130,
  maxHealth: 60,
  damage: 8,
  damageDay2: 9,
  attackCooldown: 1.4,
  attackCooldownDay2: 1.1,
  senseRange: 460,
  // Post-opening balance pass (2026-12-01): 150 -> 180. The repel ring
  // is fireKeepAway + 60, so the fire now holds wolves off to 240px
  // instead of 210px: a keeper standing at the fire's edge was still
  // getting nipped, so "stand by your fire" was only half true on
  // night 1. The Grey Alpha still hunts straight through the light.
  fireKeepAway: 180, // wolves will not come closer to a lit campfire than this
};

export const COSTS = {
  campfire: { wood: 5, stone: 3 },
  shelter: { wood: 8, fiber: 4 },
  // The signal fire is the way off the island: tall, hungry, and only
  // lit once you have read enough of the old stones to know its pattern.
  signal: { wood: 10, stone: 5 },
  // Minecraft-style crafting station: a bench is where raw island
  // materials become tools. One bench is enough for the whole island.
  bench: { wood: 6, stone: 4 },
  // Spike trap: springs once when a hostile wolf steps on it (-30).
  trap: { wood: 3, stone: 2 },
};

/** What the Keeper's Bench makes. Both are crafted standing next to a
 *  bench (keys 5 / 6) — a Minecraft-style tier jump: better tools make
 *  every later gather and fight faster, so the first craft is a real
 *  turning point in a run. */
export const CRAFT = {
  hatchet: { wood: 4, stone: 2 },
  cloak: { fiber: 6, stone: 2, pelt: 1 },
  // Tier 2: needs the hatchet first — and a Grey Pelt from the Alpha.
  torch: { wood: 3, stone: 2, pelt: 1 },
};

/** What the crafted gear does. */
export const GEAR = {
  hatchetYield: 1, // +1 to every gather's main yield
  hatchetDamage: 46, // instead of the bare-handed 34
  cloakWolfDamage: 5, // a wolf bite hurts 5 instead of 9
  cloakStaminaDrain: 13, // sprinting costs half as much stamina
  torchDrainMult: 0.75, // Ember Torch: Ember drains 25% slower
};

/** Terraria-style exploration tiers: the island is richer the further you
 *  go from where you woke up — and hungrier. Radii are measured from the
 *  spawn clearing at the island's centre. */
export const ZONES = {
  meadow: 550, // the safe middle: normal yields, normal danger
  wildwood: 950, // the wild ring: +1 to every gather's main yield
  // Beyond the wild ring is the Deep Isle: +2 to every gather's main
  // yield, wolves sense you from much further away, and the Ember
  // drains a little faster in the dark out there.
  deepYield: 2,
  deepSense: 700,
  deepEmberDrain: 0.15,
  // Without an Ember Torch the Deep Isle costs extra Ember per second.
  deepNoTorchEmber: 0.25,
};

/** Terraria-style event night: from the second night on, the Grey Alpha
 *  hunts with the pack — one big wolf, and beating it is worth a lot. */
export const ALPHA = {
  // 220 HP: five hatchet swings (46) or seven bare-handed ones (34) —
  // a real fight even with a tamed wolf helping, not a two-hit kill.
  health: 220,
  damage: 12,
  speed: 195,
  radius: 19,
  score: 50,
  ember: 20,
};

/** The living Ember in your lantern: it dims as it starves, and its light
 *  is what lets you read the old stones. Feed it wood (Q) to keep it bright.
 *  Drains slowly by day, twice as fast at night. */
export const EMBER = {
  max: 100,
  start: 80,
  dayDrain: 0.25,
  nightDrain: 0.6,
  feedWood: 1,
  // One wood buys 20 Ember: feeding stays a real, recurring cost across
  // a night instead of a single chop covering the whole dark.
  feedGain: 20,
  readThreshold: 50, // ember needed to read a memory stone's runes
};

/** Don't Starve-style sanity: the dark wears on you. 0 never kills
 *  directly, but at 0 health regen stops and the dark's effects are worst. */
export const SANITY = {
  max: 100,
  start: 100,
  nightDrain: 0.9, // per second at night
  lowEmberThreshold: 30,
  lowEmberExtra: 0.6, // per second extra while Ember < 30
  wolfNearRange: 150,
  wolfNearDrain: 0.4, // per second extra while a wolf is close
  fireRestore: 1.5, // per second near a lit campfire
  berryRestore: 6, // eating a berry
  stoneRestore: 15, // reading a memory stone
  lowThreshold: 40, // below this: wolves sense +120px, +2 damage
  veryLowThreshold: 20, // below this: sanityLow flag, +3 damage total
  senseBonus: 120,
  damageBonusLow: 2,
  damageBonusVeryLow: 3,
  whisperInterval: 15, // seconds between "The dark whispers…" floats
  // Deep Isle without a torch wears on the mind, too.
  deepNoTorchDrain: 0.5,
};

/** Befriending a wolf costs berries, not blood. */
export const TAME = { berry: 2 };

/** How many memory stones must be read before the signal pattern is known. */
export const SIGNAL_FRAGMENTS_NEEDED = 3;
export const MEMORY_STONES = 5;

/** Playability: a finished goal earns this many points. */
export const QUEST_SCORE = 10;
/** Gather again within this many seconds to keep a streak going. */
export const STREAK_WINDOW = 10;
/** Random island events: the first one lands fast (12–22 s after the
 *  player starts moving) so the opening teaches and rewards quickly;
 *  later ones keep the 40–65 s gap. */
export const FIRST_EVENT = { min: 12, max: 22 };
export const EVENT_INTERVAL = { min: 40, max: 65 };

export const YIELD = {
  tree: { wood: 2, hits: 3 },
  rock: { stone: 2, hits: 3 },
  bush: { berry: 2, fiber: 1, hits: 2 },
};

export const PALETTE = {
  grassA: '#5d8a4a',
  grassB: '#527d41',
  grassC: '#6b9a52',
  dirt: '#8a6b48',
  sand: '#c9b078',
  water: '#3f7fa8',
  waterDeep: '#2f6a90',
  treeTrunk: '#6b4a2f',
  treeLeaf: '#2f6b2f',
  treeLeafLight: '#3f8a3a',
  rock: '#8d8d94',
  rockDark: '#6e6e75',
  berry: '#c94f6d',
  playerCloak: '#d97b2e',
  playerSkin: '#e8b98a',
  wolf: '#7a7f8c',
  wolfDark: '#565b66',
  fire: '#ff9a2e',
  fireCore: '#ffd23f',
  hudPanel: 'rgba(20, 26, 18, 0.78)',
  hudText: '#f2ead8',
  hudMuted: '#b8ac93',
  danger: '#e5534b',
  stamina: '#7ec850',
  hunger: '#e8a13c',
  health: '#e5534b',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'ember-isle.best';
