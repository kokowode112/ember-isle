// Ember Isle world: the island, its resources, its wolves, and every rule
// that moves them. The simulation advances in fixed 1/60 s steps and uses
// only its seeded random source, so the same seed always plays the same way.
import { ALPHA, COSTS, CRAFT, DAY_LENGTH, EMBER, EVENT_INTERVAL, FIRST_EVENT, GEAR, MEMORY_STONES, NIGHT_END, NIGHT_START, PLAYER, QUEST_SCORE, SANITY, SIGNAL_FRAGMENTS_NEEDED, STEP, STREAK_WINDOW, TAME, WOLF, WORLD, YIELD, ZONES } from './config.js';
import { createRandom, randomInt, randomPick } from './random.js';

export const EVENT_NONE = 0;
export const EVENT_GATHER = 1;
export const EVENT_HIT = 2;
export const EVENT_BUILD = 4;
export const EVENT_EAT = 8;
export const EVENT_OVER = 16;
export const EVENT_WOLF_DOWN = 32;
export const EVENT_FRAGMENT = 64;
export const EVENT_EMBER = 128;
export const EVENT_TAME = 256;
export const EVENT_EVENT = 512;
export const EVENT_QUEST = 1024;
export const EVENT_ZONE = 2048;

// What the old stones say, in the order they are found. Together they are
// the story of Mara, the keeper before you — and the way off the island.
const FRAGMENTS = [
  '“I was the keeper of this light before you. It is alive. Feed it, and it will remember the way home.” — Mara',
  '“The wolves were my dogs once. They are only hungry. A berry offered in kindness is worth more than a swung stick.” — Mara',
  '“Three stones read, and the signal pattern is yours: wood high, stone low, flame to the stars.” — Mara',
  '“I built the signal on the last night and the ships came at dawn. I left my lantern for whoever wakes next.” — Mara',
  '“If you read this, you are the next keeper. Light the signal. Tell them Mara kept the Ember burning.” — Mara',
];

// First-60-seconds tutorial. Text mirrors the starter quests (wood /
// fire / survive the night) so the two guides never contradict each other.
const TUTORIAL_TEXTS = [
  'Move with WASD / arrow keys',
  'Gather 3 wood',
  'Gather 5 wood',
  'Build a campfire (key 1)',
  'Feed the Ember (Q)',
  'Survive the first night',
  'Tutorial complete — light the signal and go home!',
];

const RESOURCE_SPACING = 90;
const LAKE = { x: 1850, y: 1150, rx: 260, ry: 150 };

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function inLake(x, y) {
  const dx = (x - LAKE.x) / LAKE.rx;
  const dy = (y - LAKE.y) / LAKE.ry;
  return dx * dx + dy * dy < 1;
}

function clampToWorld(x, y) {
  return {
    x: Math.min(WORLD.width - 40, Math.max(40, x)),
    y: Math.min(WORLD.height - 40, Math.max(40, y)),
  };
}

export function createWorld(random) {
  const state = {
    random,
    elapsed: 0,
    day: 1,
    timeOfDay: 0.08, // just after dawn
    player: null,
    resources: [],
    structures: [],
    wolves: [],
    particles: [],
    floats: [],
    rain: [],
    score: 0,
    gathered: 0,
    built: 0,
    wolvesBeaten: 0,
    message: '',
    messageTimer: 0,
    nightSpawned: false,
    over: false,
    // --- the creative core: a living Ember, the old stones, and a way home ---
    ember: EMBER.start,
    emberWarned: false,
    stones: [],
    fragments: 0,
    rescued: false,
    // --- playability: short-term goals, streaks, island events, juice ---
    quests: [],
    // --- Minecraft / Terraria systems: bench crafting, island zones, alpha ---
    gear: { hatchet: false, cloak: false, torch: false },
    zone: 'Meadow',
    alphaBeaten: 0,
    woodGathered: 0,
    streak: 0,
    lastGatherAt: -99,
    tamedCount: 0,
    eventsSeen: 0,
    shake: 0,
    started: false,
    nextEventAt: 0,
    newBest: false,
    // --- tutorial / onboarding ---
    tutorialStep: 0,
    tutorialText: TUTORIAL_TEXTS[0],
    // --- softer deaths ---
    lastStandUsed: false,
    lastBiteAt: -99,
    nearestStone: null,
    signalHint: false,
    lowHealth: false,
    // --- sanity (Don't Starve) ---
    sanity: SANITY.start,
    sanityLow: false,
    lastWhisperAt: -99,
    // --- waves / defence ---
    wave: 0,
    defence: false,
    defenceDone: false,
    defenceWolves: 0,
    lastTape: null,
    // --- first-60-seconds hook ---
    firstGather: false,
    starterQuests: [],
    firsts: {},
    nextSpoilAt: 0,
    waveBanner: '',
    waveBannerTimer: 0,
    watchSpawned: false,
    deepWarned: false,
    pelt: 0,
    dawnSummary: '',
    dawnSummaryTimer: 0,
    runStory: '',
    dustAt: -99,
  };

  function scatter(kind, count, minX, maxX, minY, maxY) {
    const placed = [];
    let guard = 0;
    while (placed.length < count && guard < count * 40) {
      guard += 1;
      const x = minX + random() * (maxX - minX);
      const y = minY + random() * (maxY - minY);
      if (inLake(x, y)) continue;
      if (placed.some((p) => distance(p.x, p.y, x, y) < RESOURCE_SPACING)) continue;
      if (distance(x, y, WORLD.width / 2, WORLD.height / 2) < 120) continue;
      const hits = YIELD[kind] ? YIELD[kind].hits : 1; // menhirs are not gatherable
      placed.push({ kind, x, y, hits, maxHits: hits, sway: random() * Math.PI * 2 });
    }
    return placed;
  }

  function reset() {
    state.elapsed = 0;
    state.day = 1;
    state.timeOfDay = 0.08;
    state.player = {
      x: WORLD.width / 2,
      y: WORLD.height / 2,
      health: PLAYER.maxHealth,
      hunger: PLAYER.maxHunger,
      stamina: PLAYER.maxStamina,
      facing: 1,
      swing: 0,
      swingAngle: 0,
      hurt: 0,
      moving: false,
      sprinting: false,
      // Inventory lives on the player from the start, inside reset()
      // itself — the old post-hoc assignment after reset() left any
      // direct reset() caller (or a draw between the two lines) reading
      // player.inventory undefined (render.js drawHud reads it unguarded).
      inventory: { wood: 0, stone: 0, berry: 0, fiber: 0, pelt: 0 },
    };
    state.resources = [
      ...scatter('tree', 22, 80, WORLD.width - 80, 80, WORLD.height - 80),
      ...scatter('rock', 14, 80, WORLD.width - 80, 80, WORLD.height - 80),
      ...scatter('bush', 15, 80, WORLD.width - 80, 80, WORLD.height - 80),
    ];
    // First-60-seconds hook: denser ground near spawn + guaranteed
    // resources close by, so the first pickup lands within seconds.
    const spawnX = WORLD.width / 2;
    const spawnY = WORLD.height / 2;
    const placeNear = (kind, minD, maxD) => {
      for (let tries = 0; tries < 24; tries += 1) {
        const angle = random() * Math.PI * 2;
        const dist = minD + random() * (maxD - minD);
        const x = spawnX + Math.cos(angle) * dist;
        const y = spawnY + Math.sin(angle) * dist;
        if (inLake(x, y)) continue;
        if (state.resources.some((r) => distance(r.x, r.y, x, y) < RESOURCE_SPACING)) continue;
        const hits = YIELD[kind].hits;
        state.resources.push({ kind, x, y, hits, maxHits: hits, sway: random() * Math.PI * 2 });
        return true;
      }
      return false;
    };
    // 6 extra near-spawn resources (2 of each kind, 130-400px out).
    placeNear('tree', 130, 400); placeNear('tree', 130, 400);
    placeNear('rock', 130, 400); placeNear('rock', 130, 400);
    placeNear('bush', 130, 400); placeNear('bush', 130, 400);
    // Guarantee 2 trees, 1 rock, 1 bush within 150-260px of spawn.
    for (const [kind, want] of [['tree', 2], ['rock', 1], ['bush', 1]]) {
      let have = state.resources.filter((r) => r.kind === kind && distance(r.x, r.y, spawnX, spawnY) < 260).length;
      while (have < want) {
        if (!placeNear(kind, 150, 260)) break;
        have += 1;
      }
    }
    state.structures = [];
    state.wolves = [];
    state.particles = [];
    state.floats = [];
    state.rain = [];
    for (let i = 0; i < 40; i += 1) {
      state.rain.push({ x: random() * WORLD.width, y: random() * WORLD.height, speed: 500 + random() * 200 });
    }
    state.score = 0;
    state.gathered = 0;
    state.built = 0;
    state.wolvesBeaten = 0;
    state.message = 'Gather wood and stone before nightfall. Your lantern Ember is alive — feed it wood (Q).';
    state.messageTimer = 6;
    state.nightSpawned = false;
    state.over = false;
    state.ember = EMBER.start;
    state.emberWarned = false;
    state.fragments = 0;
    state.rescued = false;
    // Short-term goals: the first thing a new player sees after the title.
    // Each finished goal pays +10 and points at the next step, so a short
    // session always has a clear "what now".
    state.quests = [
      { id: 'wood', label: 'Gather 5 wood', done: false },
      { id: 'fire', label: 'Build a campfire', done: false },
      { id: 'bench', label: 'Build a workbench (3)', done: false },
      { id: 'hatchet', label: 'Craft an Ember tool (5)', done: false },
      { id: 'ember', label: 'Feed the Ember (Q)', done: false },
      { id: 'stone', label: 'Read a memory stone', done: false },
      { id: 'signal', label: 'Build the signal fire', done: false },
      { id: 'alpha', label: 'Drive off the Grey Alpha', done: false },
    ];
    state.gear = { hatchet: false, cloak: false, torch: false };
    state.zone = 'Meadow';
    state.alphaBeaten = 0;
    state.woodGathered = 0;
    state.streak = 0;
    state.lastGatherAt = -99;
    state.tamedCount = 0;
    state.eventsSeen = 0;
    state.shake = 0;
    state.started = false;
    state.nextEventAt = 0;
    state.newBest = false;
    state.tutorialStep = 0;
    state.tutorialText = TUTORIAL_TEXTS[0];
    state.lastStandUsed = false;
    state.lastBiteAt = -99;
    state.nearestStone = null;
    state.signalHint = false;
    state.lowHealth = false;
    state.sanity = SANITY.start;
    state.sanityLow = false;
    state.lastWhisperAt = -99;
    state.wave = 0;
    state.defence = false;
    state.defenceDone = false;
    state.defenceWolves = 0;
    state.lastTape = null;
    state.firstGather = false;
    state.starterQuests = [
      { id: 's-wood', label: 'Gather 3 wood', done: false },
      { id: 's-fire', label: 'Build a campfire (1)', done: false },
      { id: 's-night', label: 'Survive the first night', done: false },
    ];
    state.firsts = {};
    state.nextSpoilAt = 0;
    state.waveBanner = '';
    state.waveBannerTimer = 0;
    state.watchSpawned = false;
    state.deepWarned = false;
    state.pelt = 0;
    state.dawnSummary = '';
    state.dawnSummaryTimer = 0;
    state.runStory = '';
    state.dustAt = -99;
    // Five old standing stones, scattered like the resources, each holding
    // one fragment of Mara's story. Their order is the order you find them.
    state.stones = scatter('menhir', MEMORY_STONES, 120, WORLD.width - 120, 120, WORLD.height - 120)
      .map((s) => ({ ...s, found: false, hinted: false }));
    // Guarantee one memory stone within ~350px of spawn: the story starts now.
    if (!state.stones.some((st) => distance(st.x, st.y, spawnX, spawnY) < 350)) {
      const stone = state.stones.reduce((a, b) => (distance(a.x, a.y, spawnX, spawnY) < distance(b.x, b.y, spawnX, spawnY) ? a : b));
      const angle = random() * Math.PI * 2;
      const dist = 250 + random() * 100;
      stone.x = spawnX + Math.cos(angle) * dist;
      stone.y = spawnY + Math.sin(angle) * dist;
    }
  }

  /** Mark one goal done: +10, a float, and a message naming the next step. */
  function markQuest(id) {
    const quest = state.quests.find((q) => q.id === id);
    if (!quest || quest.done) return EVENT_NONE;
    quest.done = true;
    state.score += QUEST_SCORE;
    addFloat(state.player.x, state.player.y - 52, `Goal done! +${QUEST_SCORE}`, '#7fe3ff');
    const next = state.quests.find((q) => !q.done);
    state.message = next ? `Goal done! Next: ${next.label}.` : 'All goals done — light the signal and go home!';
    state.messageTimer = 4;
    return EVENT_QUEST;
  }

  /** First-60-seconds tutorial: advances automatically as the player
   *  does each step. Text mirrors the starter quests (wood / fire / night). */
  function setTutorialStep(n) {
    state.tutorialStep = n;
    state.tutorialText = TUTORIAL_TEXTS[n] || TUTORIAL_TEXTS[TUTORIAL_TEXTS.length - 1];
  }
  function updateTutorial() {
    for (;;) {
      const s = state.tutorialStep;
      if (s === 0 && state.player.moving) setTutorialStep(1);
      else if (s === 1 && state.gathered > 0) setTutorialStep(2);
      else if (s === 2 && state.woodGathered >= 5) setTutorialStep(3);
      else if (s === 3 && state.structures.some((st) => st.kind === 'campfire')) setTutorialStep(4);
      else if (s === 4 && state.quests.find((q) => q.id === 'ember').done) setTutorialStep(5);
      else if (s === 5 && (state.fragments >= 1 || state.day >= 2)) setTutorialStep(6);
      else break;
      if (state.tutorialStep === s) break;
    }
  }
  /** Starter quests: the 3-step chain every new run sees first. */
  function markStarter(id) {
    const quest = state.starterQuests.find((q) => q.id === id);
    if (!quest || quest.done) return EVENT_NONE;
    quest.done = true;
    state.score += QUEST_SCORE;
    addFloat(state.player.x, state.player.y - 52, `Starter done! +${QUEST_SCORE}`, '#7fe3ff');
    const next = state.starterQuests.find((q) => !q.done);
    state.message = next ? `Starter done! Next: ${next.label}.` : 'Starter quests done — keep going, keeper!';
    state.messageTimer = 4;
    return EVENT_QUEST;
  }
  /** First-time discoveries: once per run, +10 and a float. */
  function awardFirst(key, text) {
    if (state.firsts[key]) return;
    state.firsts[key] = true;
    state.score += 10;
    addFloat(state.player.x, state.player.y - 52, `${text} +10`, '#7fe3ff');
  }
  /** One-per-run save: instead of dying, the Ember flares. */
  function triggerLastStand() {
    state.lastStandUsed = true;
    state.player.health = 20;
    for (const wolf of state.wolves) {
      if (wolf.health <= 0) continue;
      const d = distance(wolf.x, wolf.y, state.player.x, state.player.y) || 1;
      const nx = (wolf.x - state.player.x) / d;
      const ny = (wolf.y - state.player.y) / d;
      const placed = clampToWorld(wolf.x + nx * 260, wolf.y + ny * 260);
      wolf.x = placed.x;
      wolf.y = placed.y;
    }
    state.message = 'Last Stand! The Ember flares and the wolves recoil — get to your fire!';
    state.messageTimer = 5;
    state.shake = 0.5;
    addFloat(state.player.x, state.player.y - 52, 'Last Stand!', '#ffd23f');
  }
  /** Run summary, set whenever the game ends. */
  function setRunStory() {
    state.runStory = `Survived ${state.day - 1} night(s), befriended ${state.tamedCount} wolves, read ${state.fragments} stones, built ${state.built} structures.`;
  }

  /** Final defence wave: 3 wolves, plus the Grey Alpha from day 2 on. */
  function spawnDefenceWave() {
    for (let i = 0; i < 3; i += 1) {
      const angle = random() * Math.PI * 2;
      const dist = 420 + random() * 140;
      const placed = clampToWorld(state.player.x + Math.cos(angle) * dist, state.player.y + Math.sin(angle) * dist);
      state.wolves.push({ x: placed.x, y: placed.y, health: WOLF.maxHealth, maxHealth: WOLF.maxHealth, cooldown: 0, knockX: 0, knockY: 0, howl: 0, defence: true });
    }
    if (state.day >= 2) {
      const angle = random() * Math.PI * 2;
      const placed = clampToWorld(state.player.x + Math.cos(angle) * 560, state.player.y + Math.sin(angle) * 560);
      state.wolves.push({ x: placed.x, y: placed.y, health: ALPHA.health, maxHealth: ALPHA.health, cooldown: 0, knockX: 0, knockY: 0, howl: 0, alpha: true, defence: true });
    }
    state.defenceWolves = state.wolves.filter((w) => w.defence && w.health > 0).length;
    state.message = 'They come for your light — defend the signal!';
    state.messageTimer = 5;
  }
  /** Nearest unread memory stone, for the renderer's compass. */
  function updateNearestStone() {
    let best = null;
    let bestDist = Infinity;
    for (const stone of state.stones) {
      if (stone.found) continue;
      const d = distance(state.player.x, state.player.y, stone.x, stone.y);
      if (d < bestDist) { bestDist = d; best = stone; }
    }
    state.nearestStone = best ? { x: best.x, y: best.y, dist: bestDist } : null;
  }

  /** Terraria-style tiers: how far you are from where you woke up decides
   *  how rich — and how dangerous — the island is around you. */
  function zoneOf(x, y) {
    const d = distance(x, y, WORLD.width / 2, WORLD.height / 2);
    if (d <= ZONES.meadow) return 'Meadow';
    if (d <= ZONES.wildwood) return 'Wildwood';
    return 'Deep Isle';
  }

  /** The Grey Alpha is worth more than a normal wolf: beating it is a
   *  run-defining moment, so it pays score and feeds the Ember. */
  function alphaReward(wolf) {
    state.alphaBeaten += 1;
    state.score += ALPHA.score;
    state.ember = Math.min(EMBER.max, state.ember + ALPHA.ember);
    state.emberWarned = false;
    state.pelt = (state.pelt || 0) + 1;
    state.player.inventory.pelt = (state.player.inventory.pelt || 0) + 1;
    addFloat(wolf.x, wolf.y - 44, `Grey Alpha falls! +${ALPHA.score}`, '#ffd23f');
    addFloat(wolf.x, wolf.y - 66, 'Grey Pelt +1', '#d8d8de');
    state.message = 'The Grey Alpha falls — the Ember burns brighter (+20).';
    state.messageTimer = 5;
    return markQuest('alpha');
  }

  function isNight() {
    return state.timeOfDay >= NIGHT_START && state.timeOfDay < NIGHT_END;
  }

  function dayProgress() {
    return state.timeOfDay;
  }

  function addFloat(x, y, text, color) {
    state.floats.push({ x, y, text, color: color || '#f2ead8', life: 1.2 });
  }

  function addParticles(x, y, color, count) {
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2;
      const speed = 40 + random() * 90;
      state.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        life: 0.5 + random() * 0.4,
        color,
      });
    }
  }

  function nearestResource(maxRange) {
    let best = null;
    let bestDist = maxRange;
    for (const resource of state.resources) {
      if (resource.hits <= 0) continue;
      const d = distance(state.player.x, state.player.y, resource.x, resource.y);
      if (d < bestDist) {
        bestDist = d;
        best = resource;
      }
    }
    return best;
  }

  function nearestWolf(maxRange, onlyUntamed = false) {
    let best = null;
    let bestDist = maxRange;
    for (const wolf of state.wolves) {
      if (wolf.health <= 0) continue;
      if (onlyUntamed && wolf.tamed) continue;
      const d = distance(state.player.x, state.player.y, wolf.x, wolf.y);
      if (d < bestDist) {
        bestDist = d;
        best = wolf;
      }
    }
    return best;
  }

  function gather(resource) {
    const yields = YIELD[resource.kind];
    resource.hits -= 1;
    state.gathered += 1;
    // First pickup pops: bonus score, a bigger float, a flag for the renderer.
    if (!state.firstGather) {
      state.firstGather = true;
      state.score += 10;
      addFloat(resource.x, resource.y - 74, 'First chop! +10', '#ffd23f');
    }
    if (resource.kind === 'bush') awardFirst('berry', 'First berry!');
    // Gathering streak: keep gathering within the window and every third
    // gather in a row pays a small bonus — it rewards staying busy.
    state.streak = state.elapsed - state.lastGatherAt <= STREAK_WINDOW ? state.streak + 1 : 1;
    state.lastGatherAt = state.elapsed;
    if (state.streak > 0 && state.streak % 3 === 0) {
      state.score += 5;
      addFloat(resource.x, resource.y - 52, `Streak x${state.streak}! +5`, '#ffd23f');
    }
    const player = state.player;
    // Zone bonus + tool bonus stack on the main yield: deeper ground and a
    // better tool both pay off, so pushing outwards is a real decision.
    const zoneBonus = state.zone === 'Wildwood' ? 1 : state.zone === 'Deep Isle' ? ZONES.deepYield : 0;
    const toolBonus = state.gear.hatchet ? GEAR.hatchetYield : 0;
    const bonus = zoneBonus + toolBonus;
    if (resource.kind === 'tree') {
      player.inventory.wood += yields.wood + bonus;
      state.woodGathered += yields.wood + bonus;
      addFloat(resource.x, resource.y - 30, `+${yields.wood + bonus} wood`, '#c9e39a');
      addParticles(resource.x, resource.y, '#8a6b48', 8);
    } else if (resource.kind === 'rock') {
      player.inventory.stone += yields.stone + bonus;
      addFloat(resource.x, resource.y - 30, `+${yields.stone + bonus} stone`, '#d8d8de');
      addParticles(resource.x, resource.y, '#8d8d94', 8);
    } else {
      player.inventory.berry += yields.berry + bonus;
      player.inventory.fiber += yields.fiber;
      addFloat(resource.x, resource.y - 30, `+${yields.berry + bonus} berry  +${yields.fiber} fibre`, '#e8a13c');
      addParticles(resource.x, resource.y, '#c94f6d', 8);
    }
    if (resource.hits <= 0) {
      resource.respawnIn = 60;
      addFloat(resource.x, resource.y - 52, resource.kind === 'tree' ? 'Tree felled!' : resource.kind === 'rock' ? 'Rock mined!' : 'Bush picked clean!', '#f2ead8');
    }
    return EVENT_GATHER;
  }

  function attack() {
    const player = state.player;
    if (player.swing > 0) return EVENT_NONE;
    player.swing = PLAYER.attackCooldown;
    player.swingAngle = Math.atan2(player.aimY - player.y, player.aimX - player.x);
    const wolf = nearestWolf(PLAYER.attackRange + WOLF.radius);
    if (wolf) {
      const damage = state.gear.hatchet ? GEAR.hatchetDamage : PLAYER.attackDamage;
      wolf.health -= damage;
      wolf.knockX = Math.cos(player.swingAngle) * 220;
      wolf.knockY = Math.sin(player.swingAngle) * 220;
      addParticles(wolf.x, wolf.y, '#e5534b', 10);
      addFloat(wolf.x, wolf.y - 24, `-${damage}`, '#ff8a7a');
      if (wolf.health <= 0) {
        state.wolvesBeaten += 1;
        state.score += 25;
        addFloat(wolf.x, wolf.y - 44, 'Wolf driven off! +25', '#ffd23f');
        return EVENT_WOLF_DOWN | (wolf.alpha ? alphaReward(wolf) : EVENT_NONE);
      }
      return EVENT_HIT;
    }
    const resource = nearestResource(PLAYER.gatherRange);
    if (resource) return gather(resource);
    return EVENT_NONE;
  }

  function tryBuild(kind) {
    const player = state.player;
    if (kind === 'trap' && state.structures.filter((s) => s.kind === 'trap').length >= 3) {
      state.message = 'Too many traps — one must spring first.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    if (kind === 'bench') {
      if (state.structures.some((s) => s.kind === 'bench')) {
        state.message = 'Your workbench already stands — craft beside it with 5 or 6.';
        state.messageTimer = 3;
        return EVENT_NONE;
      }
    }
    if (kind === 'signal') {
      if (state.structures.some((s) => s.kind === 'signal')) {
        state.message = 'Your signal fire already stands — it will be seen when night falls.';
        state.messageTimer = 3;
        return EVENT_NONE;
      }
      if (state.fragments < SIGNAL_FRAGMENTS_NEEDED) {
        state.message = `You don't know the signal pattern yet — read the old stones (${state.fragments}/${SIGNAL_FRAGMENTS_NEEDED}).`;
        state.messageTimer = 4;
        return EVENT_NONE;
      }
    }
    const cost = COSTS[kind];
    for (const key of Object.keys(cost)) {
      if (player.inventory[key] < cost[key]) {
        state.message = `Need ${cost[key]} ${key} to build a ${kind} (have ${player.inventory[key]}).`;
        state.messageTimer = 3;
        return EVENT_NONE;
      }
    }
    for (const key of Object.keys(cost)) player.inventory[key] -= cost[key];
    const angle = random() * Math.PI * 2;
    const x = kind === 'trap' ? player.x : player.x + Math.cos(angle) * 70;
    const y = kind === 'trap' ? player.y : player.y + Math.sin(angle) * 70;
    const placed = clampToWorld(x, y);
    state.structures.push({ kind, x: placed.x, y: placed.y, lit: kind === 'campfire', builtAt: state.elapsed });
    state.built += 1;
    state.score += 15;
    state.message = kind === 'campfire' ? 'Campfire built! Its light and warmth keep wolves away.'
      : kind === 'signal' ? 'Signal fire built! When night falls, its flame will be seen from the sea.'
      : kind === 'bench' ? 'Workbench built! Stand beside it and craft with 5 (hatchet), 6 (cloak, needs a Grey Pelt) or 7 (torch).'
      : kind === 'trap' ? 'Spike trap set! Wolves that step on it will regret it.'
      : 'Shelter built! Rest here to recover health.';
    state.messageTimer = 4;
    addParticles(placed.x, placed.y, '#ffd23f', 14);
    addFloat(placed.x, placed.y - 40, 'Built! +15', '#ffd23f');
    return EVENT_BUILD | (kind === 'campfire' ? (markQuest('fire') | markStarter('s-fire')) : kind === 'signal' ? markQuest('signal') : kind === 'bench' ? markQuest('bench') : EVENT_NONE);
  }

  /** Minecraft-style crafting: stand next to your workbench and turn raw
   *  materials into gear. A hatchet gathers faster and hits harder; a
   *  thorn cloak makes wolf bites and sprinting cost less. */
  function craft(kind) {
    const player = state.player;
    if (!CRAFT[kind]) return EVENT_NONE;
    const bench = state.structures.find((s) => s.kind === 'bench');
    if (!bench) {
      state.message = 'You need a workbench first — build one with 3.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    if (distance(player.x, player.y, bench.x, bench.y) > 140) {
      state.message = 'Stand beside your workbench to craft.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    if (state.gear[kind]) {
      state.message = kind === 'hatchet' ? 'You already carry the Ember Hatchet.' : kind === 'torch' ? 'Your Ember Torch already burns.' : 'You already wear the Thorn Cloak.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    // Tier 2: the torch needs the hatchet's flame first.
    if (kind === 'torch' && !state.gear.hatchet) {
      state.message = 'Craft the Ember Hatchet first — the torch needs its flame.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    const cost = CRAFT[kind];
    for (const key of Object.keys(cost)) {
      if (player.inventory[key] < cost[key]) {
        state.message = `Need ${cost[key]} ${key} to craft a ${kind === 'hatchet' ? 'Ember Hatchet' : kind === 'torch' ? 'Ember Torch' : 'Thorn Cloak'} (have ${player.inventory[key]}).`;
        state.messageTimer = 3;
        return EVENT_NONE;
      }
    }
    for (const key of Object.keys(cost)) player.inventory[key] -= cost[key];
    // Keep the run-level pelt counter in step with the inventory: the
    // Alpha grants both, so a craft that spends a pelt must spend both,
    // or state.pelt would still claim 1 after the cloak ate the only pelt.
    if (cost.pelt) state.pelt = Math.max(0, (state.pelt || 0) - cost.pelt);
    state.gear[kind] = true;
    state.score += 15;
    addParticles(player.x, player.y, '#ffd23f', 14);
    addFloat(player.x, player.y - 34, kind === 'hatchet' ? 'Ember Hatchet crafted!' : kind === 'torch' ? 'Ember Torch crafted!' : 'Thorn Cloak crafted!', '#ffd23f');
    awardFirst('craft', 'First craft!');
    state.message = kind === 'hatchet'
      ? 'Ember Hatchet crafted! Every gather pays +1, and your swings hit harder.'
      : kind === 'torch'
        ? 'Ember Torch crafted! Your Ember drains 25% slower and burns brighter.'
        : 'Thorn Cloak crafted! Wolf bites hurt less, and sprinting costs half the stamina.';
    state.messageTimer = 5;
    return EVENT_BUILD | (kind === 'hatchet' ? markQuest('hatchet') : EVENT_NONE);
  }

  /** Feed the living Ember a piece of wood. Bright Ember = more light, and
   *  the only way to read the old stones. */
  function feedEmber() {
    const player = state.player;
    if (player.inventory.wood < EMBER.feedWood) {
      state.message = 'No wood to feed the Ember. Chop a tree first.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    if (state.ember >= EMBER.max) {
      state.message = 'The Ember is already burning bright.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    player.inventory.wood -= EMBER.feedWood;
    state.ember = Math.min(EMBER.max, state.ember + EMBER.feedGain);
    state.emberWarned = false;
    state.score += 5;
    addFloat(player.x, player.y - 34, 'Ember fed! +light', '#ffd23f');
    addParticles(player.x, player.y, '#ffd23f', 10);
    state.message = 'The Ember flares warm in your lantern. It remembers the way home.';
    state.messageTimer = 3;
    return EVENT_EMBER | markQuest('ember');
  }

  /** Offer berries to the nearest wolf. A fed wolf becomes a friend for the
   *  night: it follows you and fights the other wolves. */
  function tameWolf() {
    const player = state.player;
    // Skip already-tamed wolves: the nearest wolf in range may already
    // walk with you while a hostile one is also in range.
    const wolf = nearestWolf(110, true);
    if (!wolf) {
      state.message = 'No wolf close enough to befriend. Wait for night.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    if (wolf.tamed) {
      state.message = 'That wolf already walks with you.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    if (player.inventory.berry < TAME.berry) {
      state.message = `A wolf trusts a gift, not a stick — you need ${TAME.berry} berries.`;
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    player.inventory.berry -= TAME.berry;
    wolf.tamed = true;
    wolf.health = Math.max(wolf.health, WOLF.maxHealth);
    state.tamedCount += 1;
    state.score += 15;
    awardFirst('tamed', 'First wolf friend!');
    addFloat(wolf.x, wolf.y - 30, 'Friend for the night! +15', '#ffd23f');
    addParticles(wolf.x, wolf.y, '#ffd23f', 12);
    state.message = 'The wolf eats from your hand, then stays at your side. It will fight for you tonight.';
    state.messageTimer = 5;
    return EVENT_TAME;
  }

  function eatBerry() {
    const player = state.player;
    if (player.inventory.berry <= 0) {
      state.message = 'No berries. Pick them from berry bushes.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    player.inventory.berry -= 1;
    player.hunger = Math.min(PLAYER.maxHunger, player.hunger + 34);
    player.health = Math.min(PLAYER.maxHealth, player.health + 6);
    state.sanity = Math.min(SANITY.max, state.sanity + SANITY.berryRestore);
    addFloat(player.x, player.y - 34, '+34 hunger', '#e8a13c');
    addParticles(player.x, player.y, '#c94f6d', 6);
    return EVENT_EAT;
  }

  /** Cook a real meal: 2 berries by a campfire now clearly beat eating
   *  them raw (2 raw = +68 hunger / +12 hp / +12 sanity; cooked = +80 /
   *  +12 / +12, plus +5 score) — before, cooking was strictly worse
   *  than eating the same berries raw, so nobody had a reason to cook. */
  function cookMeal() {
    const player = state.player;
    const nearFire = state.structures.some((s) => s.kind === 'campfire' && distance(player.x, player.y, s.x, s.y) < 170);
    if (!nearFire) {
      state.message = 'You need a lit campfire nearby to cook.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    if (player.inventory.berry < 2) {
      state.message = 'Cooking needs 2 berries.';
      state.messageTimer = 3;
      return EVENT_NONE;
    }
    player.inventory.berry -= 2;
    player.hunger = Math.min(PLAYER.maxHunger, player.hunger + 80);
    player.health = Math.min(PLAYER.maxHealth, player.health + 12);
    state.sanity = Math.min(SANITY.max, state.sanity + 12);
    state.score += 5;
    addFloat(player.x, player.y - 34, 'Cooked meal! +80 hunger', '#e8a13c');
    addParticles(player.x, player.y, '#ffd23f', 8);
    state.message = 'A warm meal by the fire. Better than raw berries.';
    state.messageTimer = 4;
    return EVENT_EAT;
  }

  function spawnWolves() {
    // Escalating waves: day 1: 2, day 2: 3+Alpha, day 3: 4+Alpha, day 4: 5+Alpha.
    const count = 2 + (state.day - 1) + Math.floor((state.day - 1) / 2);
    state.wave = state.day;
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2;
      const dist = 520 + random() * 220;
      const x = state.player.x + Math.cos(angle) * dist;
      const y = state.player.y + Math.sin(angle) * dist;
      const placed = clampToWorld(x, y);
      state.wolves.push({
        x: placed.x, y: placed.y, health: WOLF.maxHealth, maxHealth: WOLF.maxHealth, cooldown: 0,
        knockX: 0, knockY: 0, howl: 1.2 + random(),
      });
    }
    // Terraria-style event night: from the second night on, the Grey Alpha
    // hunts with the pack — one big wolf, and a run-defining fight.
    if (state.day >= 2) {
      const angle = random() * Math.PI * 2;
      const placed = clampToWorld(
        state.player.x + Math.cos(angle) * 560,
        state.player.y + Math.sin(angle) * 560,
      );
      state.wolves.push({
        x: placed.x, y: placed.y, health: ALPHA.health, maxHealth: ALPHA.health, cooldown: 0,
        knockX: 0, knockY: 0, howl: 0, alpha: true,
      });
    }
    state.message = `Night ${state.day} — a pack of ${count} hunts${state.day >= 2 ? ', and the Grey Alpha with them' : ''}! Stay near your fire!`;
    state.messageTimer = 5;
    const totalSpawned = count + (state.day >= 2 ? 1 : 0);
    state.waveBanner = `Night ${state.day} — ${totalSpawned} wolves`;
    state.waveBannerTimer = 6;
  }

  function step(dt, input, attract) {
    // input: {dx, dy, sprint, action, eat, build, aimX, aimY} — all optional.
    if (state.over) return EVENT_OVER;
    const player = state.player;
    state.elapsed += dt;
    const prevTime = state.timeOfDay;
    state.timeOfDay += dt / DAY_LENGTH;
    if (state.timeOfDay >= 1) {
      state.timeOfDay -= 1;
      state.day += 1;
      state.score += 50;
      state.nightSpawned = false;
      state.watchSpawned = false;
      // A befriended wolf stays only for one night; at dawn it slips away.
      for (const wolf of state.wolves) {
        if (wolf.tamed) {
          wolf.tamed = false;
          wolf.health = 0; // it leaves the island's edge, not by your hand
        }
      }
      state.message = `Day ${state.day} — you survived the night! +50`;
      state.messageTimer = 5;
      player.hunger = Math.min(PLAYER.maxHunger, player.hunger + 12);
      const nextQuest = state.quests.find((q) => !q.done);
      state.dawnSummary = `Night ${state.day - 1} survived — wolves befriended ${state.tamedCount} · stones read ${state.fragments}/5 · next: ${nextQuest ? nextQuest.label : 'light the signal'}`;
      state.dawnSummaryTimer = 8;
      if (state.day === 2) markStarter('s-night');
      // Dawn rescue: survive the night with a lit signal and the ships come.
      if (state.structures.some((s) => s.kind === 'signal') && state.fragments >= SIGNAL_FRAGMENTS_NEEDED) {
        state.rescued = true;
        state.over = true;
        state.score += 100;
        setRunStory();
        state.message = 'A ship turns toward your flame at dawn. You are going home.';
        state.messageTimer = 5;
      }
    }
    const night = isNight();
    if (night && !state.nightSpawned) {
      state.nightSpawned = true;
      spawnWolves();
    }
    if (prevTime < NIGHT_START && state.timeOfDay >= NIGHT_START && !state.nightSpawned) {
      state.message = 'Night falls. Wolves are hunting — stay near your fire!';
      state.messageTimer = 5;
    }
    // Dusk: eyes in the treeline. Watching wolves stand still for 10 s,
    // then hunt — the player sees them coming before night falls.
    if (prevTime < NIGHT_START - 0.05 && state.timeOfDay >= NIGHT_START - 0.05 && !state.watchSpawned) {
      state.watchSpawned = true;
      const watchCount = 1 + Math.floor(random() * 2);
      for (let i = 0; i < watchCount; i += 1) {
        const angle = random() * Math.PI * 2;
        const placed = clampToWorld(player.x + Math.cos(angle) * 420, player.y + Math.sin(angle) * 420);
        state.wolves.push({ x: placed.x, y: placed.y, health: WOLF.maxHealth, maxHealth: WOLF.maxHealth, cooldown: 0, knockX: 0, knockY: 0, howl: 0, watching: true, watchUntil: state.elapsed + 10 });
      }
      state.message = 'Eyes in the treeline — something is watching…';
      state.messageTimer = 5;
    }

    // --- movement ---
    const magnitude = Math.hypot(input.dx || 0, input.dy || 0);
    let events = EVENT_NONE;
    player.moving = magnitude > 0.1;
    if (player.moving) {
      const nx = (input.dx || 0) / (magnitude || 1);
      const ny = (input.dy || 0) / (magnitude || 1);
      player.sprinting = Boolean(input.sprint) && player.stamina > 1 && magnitude > 0.1;
      const speed = PLAYER.speed * (player.sprinting ? PLAYER.sprintMultiplier : 1);
      const next = clampToWorld(player.x + nx * speed * dt, player.y + ny * speed * dt);
      if (!inLake(next.x, next.y)) {
        player.x = next.x;
        player.y = next.y;
      }
      player.facing = nx !== 0 ? Math.sign(nx) : player.facing;
      // A Thorn Cloak makes sprinting cost half as much stamina. Early on
      // (day 1, first 60 s) sprinting is half-price too, so the opening
      // never feels sluggish.
      const earlySprint = state.day === 1 && state.elapsed < 60;
      const staminaDrain = state.gear.cloak ? GEAR.cloakStaminaDrain : PLAYER.staminaDrain * (earlySprint ? 0.5 : 1);
      if (player.sprinting) player.stamina = Math.max(0, player.stamina - staminaDrain * dt);
    } else {
      player.sprinting = false;
    }
    if (!player.sprinting) player.stamina = Math.min(PLAYER.maxStamina, player.stamina + PLAYER.staminaRegen * dt);

    // Footstep dust: a small puff at the feet while moving — purely
    // visual, seeded like every other particle, no rule behind it.
    if (player.moving && state.elapsed - state.dustAt > 0.22) {
      state.dustAt = state.elapsed;
      state.particles.push({
        x: player.x, y: player.y + 12,
        vx: (random() - 0.5) * 24, vy: -14 - random() * 18,
        life: 0.35 + random() * 0.15, color: '#d8c9a0',
      });
    }

    // --- aim, actions ---
    player.aimX = input.aimX ?? player.x + player.facing * 60;
    player.aimY = input.aimY ?? player.y;
    if (player.swing > 0) player.swing -= dt;
    if (input.action) events |= attack();
    if (input.eat) events |= eatBerry();
    if (input.build) events |= tryBuild(input.build);
    if (attract) {
      // Screenshot autopilot only: walk to the nearest resource and gather it.
      const resource = nearestResource(400);
      if (resource) {
        const d = distance(player.x, player.y, resource.x, resource.y);
        if (d > PLAYER.gatherRange - 10) {
          const nx = (resource.x - player.x) / d;
          const ny = (resource.y - player.y) / d;
          const next = clampToWorld(player.x + nx * PLAYER.speed * dt, player.y + ny * PLAYER.speed * dt);
          if (!inLake(next.x, next.y)) {
            player.x = next.x;
            player.y = next.y;
          }
          player.moving = true;
        } else if (player.swing <= 0) {
          player.aimX = resource.x;
          player.aimY = resource.y;
          events |= attack();
        }
      }
    }

    // --- needs ---
    player.hunger = Math.max(0, player.hunger - PLAYER.hungerDrain * dt);
    if (player.hunger <= 0) {
      player.health -= PLAYER.starveDamage * dt;
      if (Math.floor(state.elapsed * 2) !== Math.floor((state.elapsed - dt) * 2)) {
        addFloat(player.x, player.y - 34, 'Starving!', '#ff8a7a');
      }
    }
    const nearFire = state.structures.some((s) => s.kind === 'campfire' && distance(player.x, player.y, s.x, s.y) < 170);
    const inShelter = state.structures.some((s) => s.kind === 'shelter' && distance(player.x, player.y, s.x, s.y) < 120);
    if ((nearFire || inShelter) && player.health < PLAYER.maxHealth && player.hunger > 0 && state.sanity > 0) {
      player.health = Math.min(PLAYER.maxHealth, player.health + PLAYER.healthRegenNearFire * dt * (inShelter ? 1.6 : 1));
    }
    if (player.hurt > 0) player.hurt -= dt;

    // --- crossing into a new zone is worth noticing: richer ground, hungrier dark ---
    const zone = zoneOf(player.x, player.y);
    if (zone !== state.zone) {
      state.zone = zone;
      if (zone === 'Wildwood') awardFirst('zone-wildwood', 'First steps into the Wildwood!');
      else if (zone === 'Deep Isle') awardFirst('zone-deep', 'First steps into the Deep Isle!');
      state.message = zone === 'Wildwood'
        ? 'You enter the Wildwood — gathers pay +1 here, and the dark feels closer.'
        : zone === 'Deep Isle'
          ? 'You enter the Deep Isle — gathers pay +2, wolves sense you from far away, and your Ember drains faster.'
          : 'Back in the Meadow — the safe middle of the island.';
      state.messageTimer = 5;
      if (zone === 'Deep Isle' && !state.gear.torch && !state.deepWarned) {
        state.deepWarned = true;
        state.message = 'Too dark here — craft the Ember Torch (7) to go deeper.';
        state.messageTimer = 5;
      }
      events |= EVENT_ZONE;
    }

    // --- the Ember dims, and the old stones can only be read by its light ---
    // In the Deep Isle the dark is hungrier and the Ember drains faster.
    const emberDrain = ((night ? EMBER.nightDrain : EMBER.dayDrain)
      + (state.zone === 'Deep Isle' ? ZONES.deepEmberDrain : 0)
      + (state.zone === 'Deep Isle' && !state.gear.torch ? ZONES.deepNoTorchEmber : 0))
      * (state.gear.torch ? GEAR.torchDrainMult : 1);
    state.ember = Math.max(0, state.ember - emberDrain * dt);
    if (state.ember <= 15 && !state.emberWarned) {
      state.emberWarned = true;
      state.message = 'Your Ember is fading! Feed it wood (Q) or the dark will close in.';
      state.messageTimer = 4;
    }
    // --- sanity: the dark wears on you; fire, food and stories restore it ---
    {
      const wolfNear = state.wolves.some((w) => w.health > 0 && distance(w.x, w.y, player.x, player.y) < SANITY.wolfNearRange);
      let sanityDelta = 0;
      if (night) sanityDelta -= SANITY.nightDrain * dt;
      if (state.ember < SANITY.lowEmberThreshold) sanityDelta -= SANITY.lowEmberExtra * dt;
      if (wolfNear) sanityDelta -= SANITY.wolfNearDrain * dt;
      if (state.zone === 'Deep Isle' && !state.gear.torch) sanityDelta -= SANITY.deepNoTorchDrain * dt;
      if (nearFire) sanityDelta += SANITY.fireRestore * dt;
      state.sanity = Math.min(SANITY.max, Math.max(0, state.sanity + sanityDelta));
      state.sanityLow = state.sanity < SANITY.veryLowThreshold;
      if (state.sanity < SANITY.veryLowThreshold && state.elapsed - state.lastWhisperAt >= SANITY.whisperInterval) {
        state.lastWhisperAt = state.elapsed;
        addFloat(player.x, player.y - 52, 'The dark whispers…', '#b8ac93');
      }
    }
    for (const stone of state.stones) {
      if (stone.found) continue;
      if (distance(player.x, player.y, stone.x, stone.y) > 75) continue;
      if (state.ember < EMBER.readThreshold) {
        if (!stone.hinted) {
          stone.hinted = true;
          state.message = 'Runes glow faintly on this old stone — too dim to read. Feed your Ember (Q) first.';
          state.messageTimer = 4;
        }
        continue;
      }
      stone.found = true;
      state.fragments += 1;
      state.score += 20;
      state.sanity = Math.min(SANITY.max, state.sanity + SANITY.stoneRestore);
      state.lastTape = { index: state.fragments - 1, title: `Mara's tape ${state.fragments}/${MEMORY_STONES}`, text: FRAGMENTS[state.fragments - 1] };
      awardFirst('stone', 'First stone read!');
      addParticles(stone.x, stone.y - 20, '#7fe3ff', 16);
      addFloat(stone.x, stone.y - 60, `Memory ${state.fragments}/${MEMORY_STONES}  +20`, '#7fe3ff');
      state.message = FRAGMENTS[state.fragments - 1];
      state.messageTimer = 7;
      events |= EVENT_FRAGMENT | markQuest('stone');
      if (state.fragments === SIGNAL_FRAGMENTS_NEEDED) {
        state.message += ' — You know the signal pattern now! Build the signal fire (4).';
      }
    }
    // --- rescue hooks: nearest unread stone + signal hint, updated every step ---
    updateNearestStone();
    state.signalHint = state.fragments >= SIGNAL_FRAGMENTS_NEEDED
      && !state.structures.some((s) => s.kind === 'signal');
    // --- berries spoil: a stocked berry starts a 90 s clock, then one
    //     spoils every 30 s until the stock is gone ---
    if (player.inventory.berry > 0) {
      if (!state.nextSpoilAt) state.nextSpoilAt = state.elapsed + 90;
      else if (state.elapsed >= state.nextSpoilAt) {
        player.inventory.berry -= 1;
        addFloat(player.x, player.y - 34, 'A berry spoiled…', '#b8ac93');
        state.nextSpoilAt = state.elapsed + 30;
      }
    } else {
      state.nextSpoilAt = 0;
    }

    // --- goals: the wood goal is checked every step; the rest are marked
    //     at the moment they happen (build / feed / read / signal) ---
    if (!state.quests.find((q) => q.id === 'wood').done && state.woodGathered >= 5) {
      events |= markQuest('wood');
    }
    if (!state.starterQuests.find((q) => q.id === 's-wood').done && state.woodGathered >= 3) {
      events |= markStarter('s-wood');
    }

    // --- random island events: one surprise per minute-ish, once the player
    //     has actually started playing. Seeded, so a seed replays the same.
    if (!state.started) {
      if (player.moving || state.gathered > 0) {
        state.started = true;
        // First event comes fast (12–22 s) so the opening teaches and
        // rewards quickly; later ones keep the 40–65 s gap.
        state.nextEventAt = state.elapsed + FIRST_EVENT.min + random() * (FIRST_EVENT.max - FIRST_EVENT.min);
      }
    } else if (state.elapsed >= state.nextEventAt) {
      state.nextEventAt = state.elapsed + EVENT_INTERVAL.min + random() * (EVENT_INTERVAL.max - EVENT_INTERVAL.min);
      state.eventsSeen += 1;
      // RimWorld-style director: a wealthy run draws nastier events.
      const wealth = state.score + Object.values(player.inventory).reduce((a, b) => a + b, 0);
      const eventPool = wealth >= 150
        ? ['bloom', 'driftwood', 'flare', 'howl', 'emberstorm', 'pack']
        : ['bloom', 'driftwood', 'flare', 'howl'];
      const kind = randomPick(random, eventPool);
      if (kind === 'bloom') {
        for (const resource of state.resources) {
          if (resource.kind === 'bush') {
            resource.hits = resource.maxHits;
            resource.respawnIn = undefined;
          }
        }
        state.message = 'Berry bushes burst into bloom — pick them now!';
      } else if (kind === 'driftwood') {
        player.inventory.wood += 3;
        addFloat(player.x, player.y - 52, '+3 driftwood', '#c9e39a');
        state.message = 'Driftwood washes ashore — +3 wood.';
      } else if (kind === 'flare') {
        state.ember = Math.min(EMBER.max, state.ember + 20);
        state.emberWarned = false;
        addParticles(player.x, player.y, '#ffd23f', 12);
        state.message = 'A warm wind flares your Ember (+20).';
      } else if (kind === 'howl') {
        const angle = random() * Math.PI * 2;
        const howlDist = state.day === 1 ? 500 : 420;
        const placed = clampToWorld(player.x + Math.cos(angle) * howlDist, player.y + Math.sin(angle) * howlDist);
        state.wolves.push({ x: placed.x, y: placed.y, health: WOLF.maxHealth, cooldown: 0, knockX: 0, knockY: 0, howl: 0 });
        state.message = 'A lone wolf answers a distant howl…';
      } else if (kind === 'emberstorm') {
        state.ember = Math.max(0, state.ember - 15);
        addFloat(player.x, player.y - 52, 'An ember storm gutters your light!', '#ff8a7a');
        state.message = 'An ember storm gutters your light! (-15 Ember)';
      } else { // 'pack'
        for (let i = 0; i < 2; i += 1) {
          const angle = random() * Math.PI * 2;
          const placed = clampToWorld(player.x + Math.cos(angle) * 420, player.y + Math.sin(angle) * 420);
          state.wolves.push({ x: placed.x, y: placed.y, health: WOLF.maxHealth, maxHealth: WOLF.maxHealth, cooldown: 0, knockX: 0, knockY: 0, howl: 0 });
        }
        state.message = 'A whole pack answers the howl…';
      }
      state.messageTimer = 5;
      events |= EVENT_EVENT;
    }

    // --- resources regrow ---
    for (const resource of state.resources) {
      if (resource.hits <= 0 && resource.respawnIn !== undefined) {
        resource.respawnIn -= dt;
        if (resource.respawnIn <= 0) {
          resource.hits = resource.maxHits;
          resource.respawnIn = undefined;
        }
      }
    }

    // --- wolves: the tamed ones fight beside you, the rest hunt you ---
    for (const wolf of state.wolves) {
      if (wolf.health <= 0) continue;
      if (wolf.howl > 0) wolf.howl -= dt;
      if (wolf.cooldown > 0) wolf.cooldown -= dt;
      if (wolf.tamed) {
        // Follow the player; attack the nearest hostile wolf.
        const prey = state.wolves.find((w) => !w.tamed && w.health > 0
          && distance(wolf.x, wolf.y, w.x, w.y) < 260);
        let moveX = 0;
        let moveY = 0;
        if (prey) {
          const d = distance(wolf.x, wolf.y, prey.x, prey.y);
          moveX = (prey.x - wolf.x) / (d || 1);
          moveY = (prey.y - wolf.y) / (d || 1);
          if (d < 44 && wolf.cooldown <= 0) {
            wolf.cooldown = 0.8;
            prey.health -= 18;
            addParticles(prey.x, prey.y, '#e5534b', 6);
            addFloat(prey.x, prey.y - 24, '-18', '#ff8a7a');
            if (prey.health <= 0) {
              state.wolvesBeaten += 1;
              state.score += 25;
              addFloat(prey.x, prey.y - 44, 'Your wolf friend drove one off! +25', '#ffd23f');
              events |= EVENT_WOLF_DOWN | (prey.alpha ? alphaReward(prey) : EVENT_NONE);
            }
          }
        } else {
          const d = distance(wolf.x, wolf.y, player.x, player.y);
          if (d > 110) {
            moveX = (player.x - wolf.x) / (d || 1);
            moveY = (player.y - wolf.y) / (d || 1);
          }
        }
        wolf.x += (moveX * WOLF.nightSpeed + wolf.knockX) * dt;
        wolf.y += (moveY * WOLF.nightSpeed + wolf.knockY) * dt;
        wolf.knockX *= 0.86;
        wolf.knockY *= 0.86;
        const placed = clampToWorld(wolf.x, wolf.y);
        wolf.x = placed.x;
        wolf.y = placed.y;
        wolf.facing = moveX !== 0 ? Math.sign(moveX) : wolf.facing || 1;
        continue;
      }
      // Watching wolves stand still in the treeline until their watch ends.
      if (wolf.watching) {
        if (state.elapsed >= wolf.watchUntil) wolf.watching = false;
        else continue;
      }
      const d = distance(wolf.x, wolf.y, player.x, player.y);
      // In the Deep Isle wolves smell you from much further away.
      // In the Deep Isle wolves smell you from much further away; low
      // sanity makes them sense you further still.
      const sense = (state.zone === 'Deep Isle' ? ZONES.deepSense : WOLF.senseRange)
        + (state.sanity < SANITY.lowThreshold ? SANITY.senseBonus : 0);
      const speed = wolf.alpha ? ALPHA.speed : (night ? (state.day === 1 ? WOLF.night1Speed : WOLF.nightSpeed) : WOLF.speed);
      let moveX = 0;
      let moveY = 0;
      if (d < sense && wolf.howl <= 0) {
        // A lit campfire turns ordinary wolves: they will not close
        // with it, so a keeper who stands by the fire is safe from the
        // pack on night 1 — the "stay near your fire" advice is now
        // actually true. The Grey Alpha is bold and hunts straight
        // through the light, so from night 2 on the fire alone is not
        // enough and the player has to fight.
        const fire = state.structures.find((s) => s.kind === 'campfire' && distance(wolf.x, wolf.y, s.x, s.y) < WOLF.fireKeepAway + 60);
        if (fire && !wolf.alpha) {
          const away = Math.atan2(wolf.y - fire.y, wolf.x - fire.x);
          moveX = Math.cos(away);
          moveY = Math.sin(away);
        } else {
          moveX = (player.x - wolf.x) / (d || 1);
          moveY = (player.y - wolf.y) / (d || 1);
        }
      } else {
        // Stalk: out of sense range a wolf drifts toward the player at
        // half speed with a sine wobble, so it always eventually hunts.
        // The old wander did `cos(sin(...)*0.5)` for moveX, which is
        // always ~+0.9 east: a wolf spawned east of the player drifted
        // east forever (520px -> 1164px in 30s) and never hunted, and a
        // defence-wave wolf east of the signal never attacked it.
        const base = Math.atan2(player.y - wolf.y, player.x - wolf.x);
        const wobble = Math.sin(state.elapsed * 0.9 + wolf.x * 0.01) * 0.6;
        moveX = Math.cos(base + wobble) * 0.55;
        moveY = Math.sin(base + wobble) * 0.55;
      }
      wolf.x += (moveX * speed + wolf.knockX) * dt;
      wolf.y += (moveY * speed + wolf.knockY) * dt;
      wolf.knockX *= 0.86;
      wolf.knockY *= 0.86;
      const placed = clampToWorld(wolf.x, wolf.y);
      wolf.x = placed.x;
      wolf.y = placed.y;
      wolf.facing = moveX !== 0 ? Math.sign(moveX) : wolf.facing || 1;
      // Spike traps spring when a hostile wolf steps on one — once only.
      const trapIdx = state.structures.findIndex((s) => s.kind === 'trap' && distance(wolf.x, wolf.y, s.x, s.y) < 30);
      if (trapIdx >= 0) {
        const trap = state.structures[trapIdx];
        state.structures.splice(trapIdx, 1);
        wolf.health -= 30;
        state.score += 5;
        addParticles(trap.x, trap.y, '#e5534b', 10);
        addFloat(trap.x, trap.y - 30, 'Spike trap! -30', '#ff8a7a');
        if (wolf.health <= 0) {
          state.wolvesBeaten += 1;
          state.score += 25;
          addFloat(wolf.x, wolf.y - 44, 'Wolf driven off! +25', '#ffd23f');
          events |= EVENT_WOLF_DOWN | (wolf.alpha ? alphaReward(wolf) : EVENT_NONE);
        }
      }
      const biteRange = PLAYER.radius + (wolf.alpha ? ALPHA.radius : WOLF.radius) + 6;
      if (d < biteRange && wolf.cooldown <= 0) {
        if (state.elapsed - state.lastBiteAt < 0.8) {
          // Grace-blocked: this wolf spent its lunge too, so the pack
          // cannot land a second bite the moment the grace expires.
          wolf.cooldown = state.day >= 2 ? WOLF.attackCooldownDay2 : WOLF.attackCooldown;
        } else {
        wolf.cooldown = state.day >= 2 ? WOLF.attackCooldownDay2 : WOLF.attackCooldown;
        state.lastBiteAt = state.elapsed;
        // The Alpha hits hardest; a Thorn Cloak blunts an ordinary bite.
        // Night 1 bites are softer (8); from night 2 the old 9 returns.
        // Low sanity makes every uncloaked bite hurt more.
        let bite = wolf.alpha ? ALPHA.damage : state.gear.cloak ? GEAR.cloakWolfDamage : (state.day >= 2 ? WOLF.damageDay2 : WOLF.damage);
        if (wolf.alpha || !state.gear.cloak) {
          bite += state.sanity < SANITY.veryLowThreshold ? SANITY.damageBonusVeryLow : state.sanity < SANITY.lowThreshold ? SANITY.damageBonusLow : 0;
        }
        player.health -= bite;
        player.hurt = 0.5;
        state.shake = 0.35;
        addFloat(player.x, player.y - 34, `-${bite}`, '#ff8a7a');
        addParticles(player.x, player.y, '#e5534b', 8);
        events |= EVENT_HIT;
        }
      }
    }
    state.wolves = state.wolves.filter((wolf) => wolf.health > 0 || wolf.health > -100);
    state.wolves = state.wolves.filter((wolf) => wolf.health > 0);

    // --- final defence: a lit signal at night draws a last pack. Rescue
    //     only when the pack is driven off — or at dawn, if you endure. ---
    if (!state.over && night && state.fragments >= SIGNAL_FRAGMENTS_NEEDED
      && state.structures.some((s) => s.kind === 'signal') && !state.defenceDone) {
      if (!state.defence) {
        state.defence = true;
        spawnDefenceWave();
      } else {
        state.defenceWolves = state.wolves.filter((w) => w.defence && w.health > 0).length;
        if (state.defenceWolves === 0 && player.health > 0) {
          state.defenceDone = true;
          state.rescued = true;
          state.over = true;
          state.score += 100;
          setRunStory();
          state.message = 'The pack is driven off — a ship turns toward your flame. You are going home.';
          state.messageTimer = 5;
          return events | EVENT_OVER;
        }
      }
    } else if (state.defence) {
      state.defenceWolves = state.wolves.filter((w) => w.defence && w.health > 0).length;
    }

    // --- particles, floats, message, shake ---
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
    for (const particle of state.particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 60 * dt;
      particle.life -= dt;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    for (const float of state.floats) {
      float.y -= 26 * dt;
      float.life -= dt;
    }
    state.floats = state.floats.filter((f) => f.life > 0);
    if (state.messageTimer > 0) state.messageTimer -= dt;
    if (state.waveBannerTimer > 0) state.waveBannerTimer = Math.max(0, state.waveBannerTimer - dt);
    if (state.dawnSummaryTimer > 0) state.dawnSummaryTimer = Math.max(0, state.dawnSummaryTimer - dt);
    for (const drop of state.rain) {
      drop.y += drop.speed * dt;
      drop.x += 60 * dt;
      if (drop.y > WORLD.height) {
        drop.y = -20;
        drop.x = random() * WORLD.width;
      }
    }

    state.lowHealth = player.health < 30;
    updateTutorial();
    state.score = Math.max(state.score, state.day * 10 + state.gathered * 2 + state.built * 15 + state.wolvesBeaten * 25);
    if (state.rescued) return events | EVENT_OVER;
    if (player.health <= 0) {
      if (!state.lastStandUsed) {
        triggerLastStand();
      } else {
        player.health = 0;
        state.over = true;
        setRunStory();
        return events | EVENT_OVER;
      }
    }
    return events;
  }

  reset();
  // Inventory lives on the player object so a reset starts it empty.
  state.player.inventory = { wood: 0, stone: 0, berry: 0, fiber: 0, pelt: 0 };

  return {
    state,
    reset: () => {
      reset();
      state.player.inventory = { wood: 0, stone: 0, berry: 0, fiber: 0, pelt: 0 };
    },
    step,
    isNight,
    dayProgress,
    nearestResource,
    nearestWolf,
    tryBuild,
    craft,
    eatBerry,
    attack,
    feedEmber,
    tameWolf,
    cookMeal,
    lake: LAKE,
  };
}

export { STEP };
