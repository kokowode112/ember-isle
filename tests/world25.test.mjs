// Ember Isle world tests — playability tuning, sanity, waves, torch,
// spoilage, defence wave, tapes, and the first-60-seconds hook.
// Run: node --test tests/world25.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../game/src/world.js';
import { createRandom } from '../game/src/random.js';
import { ALPHA, CRAFT, EMBER, FIRST_EVENT, GEAR, PLAYER, SANITY, WOLF } from '../game/src/config.js';

const DT = 1 / 60;
const SPAWN = { x: 1200, y: 800 };

function fresh(seed = 12345) {
  return createWorld(createRandom(seed));
}
function stepN(w, n, input = {}) {
  for (let i = 0; i < n; i += 1) w.step(DT, input);
}
function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}
function nearestRes(w, kind) {
  let best = null;
  let bestDist = Infinity;
  for (const r of w.state.resources) {
    if (r.hits <= 0) continue;
    if (kind && r.kind !== kind) continue;
    const d = dist(w.state.player.x, w.state.player.y, r.x, r.y);
    if (d < bestDist) { bestDist = d; best = r; }
  }
  return best;
}
function goTo(w, x, y) {
  w.state.player.x = x;
  w.state.player.y = y;
}
function gatherWood(w, target) {
  let guard = 0;
  while (w.state.woodGathered < target && guard < 5000) {
    guard += 1;
    const t = nearestRes(w, 'tree');
    if (!t) break;
    goTo(w, t.x + 40, t.y);
    w.step(DT, { action: true, aimX: t.x, aimY: t.y });
    while (w.state.player.swing > 0) w.step(DT, {});
  }
  return w.state.woodGathered;
}
function addWolf(w, dx = 20, dy = 0) {
  const wolf = { x: w.state.player.x + dx, y: w.state.player.y + dy, health: 60, maxHealth: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0 };
  w.state.wolves.push(wolf);
  return wolf;
}
function setNight(w) {
  w.state.timeOfDay = 0.6;
  w.state.nightSpawned = true;
}
function grant(w, inv) {
  Object.assign(w.state.player.inventory, inv);
}
function buildSignalReady(w) {
  w.state.fragments = 3;
  grant(w, { wood: 10, stone: 5 });
  w.tryBuild('signal');
  assert.equal(w.state.structures.some((s) => s.kind === 'signal'), true);
}

// --- config: softer curve values -------------------------------------------
test('config: softened difficulty numbers', () => {
  assert.equal(WOLF.damage, 8);
  assert.equal(WOLF.attackCooldown, 1.4);
  assert.equal(WOLF.night1Speed, 130);
  assert.equal(WOLF.damageDay2, 9);
  assert.equal(WOLF.attackCooldownDay2, 1.1);
  assert.equal(EMBER.dayDrain, 0.25);
  assert.equal(EMBER.nightDrain, 0.6);
  assert.equal(ALPHA.damage, 12);
  assert.equal(ALPHA.health, 220); // stream A: 180 -> 220 (5 hatchet / 7 bare hits)
  assert.equal(EMBER.feedGain, 20); // stream A: 1 wood fed +30 -> +20 Ember
  assert.deepEqual(FIRST_EVENT, { min: 12, max: 22 }); // stream A: first event 25-40s -> 12-22s
  assert.equal(PLAYER.healthRegenNearFire, 3.0);
  assert.deepEqual(CRAFT.torch, { wood: 3, stone: 2, pelt: 1 });
  assert.equal(GEAR.torchDrainMult, 0.75);
  assert.equal(SANITY.nightDrain, 0.9);
  assert.equal(SANITY.lowThreshold, 40);
  assert.equal(SANITY.veryLowThreshold, 20);
});

// --- tutorial + starter quests ---------------------------------------------
test('tutorial advances 0-3 in a scripted run and mirrors starter quests', () => {
  const w = fresh();
  assert.equal(w.state.tutorialStep, 0);
  assert.match(w.state.tutorialText, /Move/);
  w.step(DT, { dx: 1, dy: 0 });
  assert.equal(w.state.tutorialStep, 1);
  assert.equal(w.state.tutorialText, 'Gather 3 wood'); // mirrors s-wood
  // One gather: step 1 -> 2, first-gather bonus fires.
  const r = nearestRes(w);
  goTo(w, r.x + 40, r.y);
  w.step(DT, { action: true, aimX: r.x, aimY: r.y });
  assert.equal(w.state.tutorialStep, 2);
  assert.equal(w.state.firstGather, true);
  assert.ok(w.state.floats.some((f) => f.text.includes('First chop! +10')));
  // Gather 5 wood: step 2 -> 3, starter s-wood done at 3 wood.
  assert.ok(gatherWood(w, 5) >= 5);
  assert.equal(w.state.tutorialStep, 3);
  assert.equal(w.state.starterQuests.find((q) => q.id === 's-wood').done, true);
  // Build a campfire: step 3 -> 4, starter s-fire done.
  grant(w, { stone: 3 });
  w.tryBuild('campfire');
  assert.equal(w.state.starterQuests.find((q) => q.id === 's-fire').done, true);
  w.step(DT, {});
  assert.equal(w.state.tutorialStep, 4);
  assert.equal(w.state.tutorialText, 'Feed the Ember (Q)');
  // Feed the Ember: step 4 -> 5.
  w.feedEmber();
  w.step(DT, {});
  assert.equal(w.state.tutorialStep, 5);
  // Read a stone: step 5 -> 6 (complete), tape exposed.
  const stone = w.state.stones.find((s) => !s.found);
  goTo(w, stone.x + 40, stone.y);
  w.step(DT, {});
  assert.equal(w.state.fragments, 1);
  assert.equal(w.state.tutorialStep, 6);
  assert.equal(w.state.lastTape.title, "Mara's tape 1/5");
  assert.equal(w.state.lastTape.index, 0);
  assert.equal(w.state.firsts.stone, true);
});

test('starter quests: s-night completes at the first dawn, 8 quests untouched', () => {
  const w = fresh();
  assert.deepEqual(w.state.starterQuests.map((q) => q.id), ['s-wood', 's-fire', 's-night']);
  assert.equal(w.state.quests.length, 8);
  w.state.timeOfDay = 0.99;
  stepN(w, 120);
  assert.equal(w.state.day, 2);
  assert.equal(w.state.starterQuests.find((q) => q.id === 's-night').done, true);
});

// --- Last Stand + bite grace -------------------------------------------------
test('Last Stand triggers once and saves the player; second lethal hit ends the game', () => {
  const w = fresh();
  setNight(w);
  w.state.player.health = 5;
  const wolf = addWolf(w, 20, 0);
  w.step(DT, {});
  assert.equal(w.state.lastStandUsed, true);
  assert.equal(w.state.player.health, 20);
  assert.equal(w.state.over, false);
  assert.match(w.state.message, /Last Stand/);
  assert.ok(dist(wolf.x, wolf.y, w.state.player.x, w.state.player.y) > 200);
  // Second lethal hit ends the game.
  w.state.player.health = 5;
  wolf.x = w.state.player.x + 20;
  wolf.y = w.state.player.y;
  wolf.cooldown = 0;
  w.state.lastBiteAt = -99;
  w.step(DT, {});
  assert.equal(w.state.over, true);
  assert.equal(w.state.player.health, 0);
});

test('night-1 wolf damage is 8, cooldown >= 1.4s, grace blocks a second wolf', () => {
  const w = fresh();
  setNight(w);
  addWolf(w, 20, 0);
  addWolf(w, -20, 0);
  w.step(DT, {});
  // Two adjacent wolves, one step: grace means only one bite lands.
  assert.equal(w.state.player.health, 92);
  // No second bite within 1s (cooldown 1.4).
  stepN(w, 60);
  assert.equal(w.state.player.health, 92);
});

test('night-2 wolf damage returns to 9 and cooldown to ~1.1s', () => {
  const w = fresh();
  w.state.day = 2;
  setNight(w);
  addWolf(w, 20, 0);
  w.step(DT, {});
  assert.equal(w.state.player.health, 91);
  stepN(w, 72); // 1.2s > 1.1s cooldown: a second bite lands
  assert.equal(w.state.player.health, 82);
});

// --- Ember drain --------------------------------------------------------------
test('Ember drain rates: day 0.25/s, night 0.6/s, torch x0.75', () => {
  const w = fresh();
  w.state.timeOfDay = 0.1;
  w.state.ember = 80;
  for (let i = 0; i < 30; i += 1) w.step(1, {});
  assert.ok(Math.abs(w.state.ember - 72.5) < 0.6, `day ember ${w.state.ember}`);
  setNight(w);
  w.state.ember = 80;
  for (let i = 0; i < 10; i += 1) w.step(1, {});
  assert.ok(Math.abs(w.state.ember - 74) < 0.6, `night ember ${w.state.ember}`);
  const w2 = fresh();
  w2.state.timeOfDay = 0.1;
  w2.state.ember = 80;
  w2.state.gear.torch = true;
  for (let i = 0; i < 10; i += 1) w2.step(1, {});
  assert.ok(Math.abs(w2.state.ember - 78.125) < 0.6, `torch ember ${w2.state.ember}`);
});

// --- nearest stone / signal hint / low health ----------------------------------
test('nearestStone updates and signalHint sets after 3 fragments', () => {
  const w = fresh();
  w.step(DT, {});
  assert.ok(w.state.nearestStone);
  assert.ok(w.state.nearestStone.dist > 0);
  const expect = Math.min(...w.state.stones.filter((s) => !s.found)
    .map((s) => dist(w.state.player.x, w.state.player.y, s.x, s.y)));
  assert.ok(Math.abs(w.state.nearestStone.dist - expect) < 0.001);
  w.state.fragments = 3;
  w.step(DT, {});
  assert.equal(w.state.signalHint, true);
  buildSignalReady(w);
  w.step(DT, {});
  assert.equal(w.state.signalHint, false);
});

test('lowHealth exposes health < 30', () => {
  const w = fresh();
  w.state.player.health = 25;
  w.step(DT, {});
  assert.equal(w.state.lowHealth, true);
  w.state.player.health = 50;
  w.step(DT, {});
  assert.equal(w.state.lowHealth, false);
});

// --- sanity ----------------------------------------------------------------------
test('sanity drains at night and restores by fire; berry and stone restore', () => {
  const w = fresh();
  setNight(w);
  w.state.sanity = 100;
  for (let i = 0; i < 10; i += 1) w.step(1, {});
  assert.ok(Math.abs(w.state.sanity - 91) < 1, `night sanity ${w.state.sanity}`);
  const w2 = fresh();
  w2.state.sanity = 50;
  grant(w2, { wood: 5, stone: 3 });
  w2.tryBuild('campfire');
  w2.state.timeOfDay = 0.1;
  for (let i = 0; i < 10; i += 1) w2.step(1, {});
  assert.ok(Math.abs(w2.state.sanity - 65) < 1, `fire sanity ${w2.state.sanity}`);
  const w3 = fresh();
  w3.state.sanity = 50;
  grant(w3, { berry: 1 });
  w3.eatBerry();
  assert.equal(w3.state.sanity, 56);
});

test('low sanity: wolf damage bonus, sanityLow flag, whisper float', () => {
  const w = fresh();
  setNight(w);
  w.state.sanity = 30;
  addWolf(w, 20, 0);
  w.step(DT, {});
  assert.equal(w.state.player.health, 90); // 8 + 2
  const w2 = fresh();
  setNight(w2);
  w2.state.sanity = 10;
  addWolf(w2, 20, 0);
  w2.step(DT, {});
  assert.equal(w2.state.player.health, 89); // 8 + 3
  assert.equal(w2.state.sanityLow, true);
  assert.ok(w2.state.floats.some((f) => f.text.includes('The dark whispers')));
});

test('sanity 0 stops health regen near fire', () => {
  const w = fresh();
  grant(w, { wood: 5, stone: 3 });
  w.tryBuild('campfire');
  w.state.player.health = 50;
  w.state.sanity = 0;
  w.step(1, {});
  assert.equal(w.state.player.health, 50);
  const w2 = fresh();
  grant(w2, { wood: 5, stone: 3 });
  w2.tryBuild('campfire');
  w2.state.player.health = 50;
  w2.state.sanity = 100;
  w2.step(1, {});
  assert.equal(w2.state.player.health, 53);
});

// --- waves -------------------------------------------------------------------------
test('wave counts by day follow the formula 2+(day-1)+floor((day-1)/2): 2, 3+Alpha, 5+Alpha, 6+Alpha', () => {
  // NOTE: the brief's table said day 3: 4, day 4: 5, but the brief's own
  // formula 2+(day-1)+floor((day-1)/2) gives 5 and 6. The formula wins.
  const expected = { 1: 2, 2: 3, 3: 5, 4: 6 };
  for (const day of [1, 2, 3, 4]) {
    const w = fresh(1000 + day);
    w.state.day = day;
    w.state.timeOfDay = 0.57;
    w.state.nightSpawned = false;
    w.step(1, {});
    w.step(1, {});
    assert.equal(w.state.wave, day);
    assert.equal(w.state.wolves.filter((x) => !x.alpha).length, expected[day], `day ${day} pack`);
    assert.equal(w.state.wolves.filter((x) => x.alpha).length, day >= 2 ? 1 : 0, `day ${day} alpha`);
    assert.match(w.state.message, new RegExp(`pack of ${expected[day]}`));
  }
});

// --- torch -----------------------------------------------------------------------------
test('torch requires hatchet, costs 3 wood + 2 stone, no new quest', () => {
  const w = fresh();
  assert.equal(w.craft('torch'), 0);
  assert.equal(w.state.gear.torch, false);
  grant(w, { wood: 6, stone: 4 });
  w.tryBuild('bench');
  grant(w, { wood: 4, stone: 2 });
  w.craft('hatchet');
  assert.equal(w.state.gear.hatchet, true);
  assert.equal(w.state.firsts.craft, true);
  // Torch is pelt-gated: without a pelt the craft fails and names it.
  grant(w, { wood: 3, stone: 2 });
  assert.equal(w.craft('torch'), 0);
  assert.equal(w.state.gear.torch, false);
  assert.match(w.state.message, /pelt/);
  grant(w, { pelt: 1 });
  const before = w.state.player.inventory.wood;
  w.craft('torch');
  assert.equal(w.state.gear.torch, true);
  assert.equal(w.state.player.inventory.wood, before - 3);
  assert.equal(w.state.player.inventory.stone, 0);
  assert.equal(w.state.quests.length, 8);
  assert.ok(w.state.floats.some((f) => f.text.includes('Torch')));
});

// --- spoilage ----------------------------------------------------------------------------
test('berries spoil: one gone after the spoil timer, timer resets when empty', () => {
  const w = fresh();
  grant(w, { berry: 2 });
  w.state.nextSpoilAt = w.state.elapsed + 0.05;
  stepN(w, 60);
  assert.equal(w.state.player.inventory.berry, 1);
  assert.ok(w.state.floats.some((f) => f.text.includes('spoiled')));
  grant(w, { berry: -1 }); // empty the stock (1 -> 0)
  w.step(DT, {});
  assert.equal(w.state.nextSpoilAt, 0);
});

// --- defence wave ----------------------------------------------------------------------------
test('defence wave: no instant rescue; rescue only after clearing it', () => {
  const w = fresh();
  buildSignalReady(w);
  setNight(w);
  w.step(DT, {});
  assert.equal(w.state.defence, true);
  assert.equal(w.state.defenceWolves, 3);
  assert.equal(w.state.rescued, false);
  assert.equal(w.state.over, false);
  assert.match(w.state.message, /defend the signal/);
  // Clear the wave: rescue fires.
  for (const wolf of w.state.wolves.filter((x) => x.defence)) wolf.health = 0;
  w.step(DT, {});
  assert.equal(w.state.rescued, true);
  assert.equal(w.state.over, true);
});

test('defence wave on day 2 includes the Alpha; dawn rescue if the pack endures', () => {
  const w = fresh();
  w.state.day = 2;
  buildSignalReady(w);
  setNight(w);
  w.step(DT, {});
  assert.equal(w.state.defenceWolves, 4);
  assert.equal(w.state.wolves.filter((x) => x.alpha && x.defence).length, 1);
  // Survive to dawn with wolves still alive: rescued at dawn.
  w.state.timeOfDay = 0.99;
  stepN(w, 120);
  assert.equal(w.state.rescued, true);
  assert.equal(w.state.over, true);
});

// --- existing rules still hold ---------------------------------------------------------------
test('existing rules: campfire cost, signal needs 3 fragments, tame costs 2 berries, alpha day>=2', () => {
  const w = fresh();
  grant(w, { wood: 5, stone: 3 });
  w.tryBuild('campfire');
  assert.equal(w.state.player.inventory.wood, 0);
  assert.equal(w.state.player.inventory.stone, 0);
  assert.equal(w.state.structures.filter((s) => s.kind === 'campfire').length, 1);
  assert.ok(w.state.floats.some((f) => f.text.includes('Built!')));

  const w2 = fresh();
  grant(w2, { wood: 10, stone: 5 });
  w2.tryBuild('signal');
  assert.equal(w2.state.structures.some((s) => s.kind === 'signal'), false);

  const w3 = fresh();
  addWolf(w3, 30, 0);
  grant(w3, { berry: 2 });
  w3.tameWolf();
  assert.equal(w3.state.player.inventory.berry, 0);
  assert.equal(w3.state.wolves[0].tamed, true);
  assert.equal(w3.state.firsts.tamed, true);
});

// --- firsts / feedback ----------------------------------------------------------------------------
test('firsts fire once: berry, craft, zone', () => {
  const w = fresh();
  const bush = nearestRes(w, 'bush');
  goTo(w, bush.x + 40, bush.y);
  w.step(DT, { action: true, aimX: bush.x, aimY: bush.y });
  w.step(DT, { action: true, aimX: bush.x, aimY: bush.y });
  assert.equal(w.state.firsts.berry, true);
  assert.ok(w.state.floats.some((f) => f.text.includes('First berry!')));
  goTo(w, SPAWN.x + 700, SPAWN.y); // Wildwood ring
  w.step(DT, {});
  assert.equal(w.state.zone, 'Wildwood');
  assert.equal(w.state.firsts['zone-wildwood'], true);
});

test('early sprint is half-price on day 1, full price later', () => {
  const w = fresh();
  w.state.player.stamina = 100;
  w.step(1, { dx: 1, sprint: true });
  assert.equal(w.state.player.stamina, 87);
  const w2 = fresh();
  w2.state.day = 2;
  w2.state.player.stamina = 100;
  w2.step(1, { dx: 1, sprint: true });
  assert.equal(w2.state.player.stamina, 74);
});

test('near-spawn guarantees: resources and a stone close to spawn', () => {
  const w = fresh();
  const near = (kind, maxD) => w.state.resources.filter((r) => r.kind === kind && dist(r.x, r.y, SPAWN.x, SPAWN.y) < maxD).length;
  assert.ok(near('tree', 260) >= 2, `trees near spawn: ${near('tree', 260)}`);
  assert.ok(near('rock', 260) >= 1);
  assert.ok(near('bush', 260) >= 1);
  assert.ok(w.state.resources.filter((r) => dist(r.x, r.y, SPAWN.x, SPAWN.y) < 300).length >= 4);
  assert.ok(w.state.stones.some((s) => dist(s.x, s.y, SPAWN.x, SPAWN.y) < 350));
});

// --- first-60-seconds autopilot metrics ---------------------------------------------------------
test('autopilot metrics: first gather <= 10s, first event in 12-22s, starter completes', () => {
  const w = fresh(777);
  let firstGatherAt = null;
  let firstStarterAt = null;
  let firstEventAt = null;
  for (let i = 0; i < 3600; i += 1) {
    w.step(DT, {}, true);
    const e = w.state.elapsed;
    if (firstGatherAt === null && w.state.gathered > 0) firstGatherAt = e;
    if (firstStarterAt === null && w.state.starterQuests.some((q) => q.done)) firstStarterAt = e;
    if (firstEventAt === null && w.state.eventsSeen > 0) firstEventAt = e;
  }
  console.log(`METRICS seed=777 firstGather=${firstGatherAt?.toFixed(2)}s firstStarter=${firstStarterAt?.toFixed(2)}s firstEvent=${firstEventAt?.toFixed(2)}s woodGathered=${w.state.woodGathered} gathered=${w.state.gathered} eventsSeen=${w.state.eventsSeen}`);
  assert.ok(firstGatherAt !== null && firstGatherAt <= 10, `first gather at ${firstGatherAt}s`);
  assert.ok(firstEventAt !== null && firstEventAt >= FIRST_EVENT.min && firstEventAt <= FIRST_EVENT.max,
    `first event at ${firstEventAt}s, expected ${FIRST_EVENT.min}-${FIRST_EVENT.max}s`);
  assert.ok(firstStarterAt !== null, 'a starter quest completed within 60s');
  assert.ok(w.state.woodGathered >= 3, `wood gathered ${w.state.woodGathered}`);
  // Campfire built after granting inventory.
  grant(w, { wood: 5, stone: 3 });
  w.tryBuild('campfire');
  w.step(DT, {});
  assert.equal(w.state.structures.some((s) => s.kind === 'campfire'), true);
  assert.equal(w.state.starterQuests.find((q) => q.id === 's-fire').done, true);
  console.log(`METRICS campfireBuilt=true s-fire done, score=${w.state.score}`);
});

// --- final layer: banner, pelt gate, Deep Isle gate, watchers, traps, cooking, summaries, director ---

test('waveBanner set with correct count including Alpha', () => {
  const w = fresh();
  w.state.day = 2;
  w.state.timeOfDay = 0.57;
  w.state.nightSpawned = false;
  w.step(1, {});
  w.step(1, {});
  assert.equal(w.state.waveBanner, 'Night 2 — 4 wolves'); // 3 pack + Alpha
  assert.ok(w.state.waveBannerTimer > 0 && w.state.waveBannerTimer <= 6);
  const w1 = fresh();
  w1.state.timeOfDay = 0.57;
  w1.state.nightSpawned = false;
  w1.step(1, {});
  w1.step(1, {});
  assert.equal(w1.state.waveBanner, 'Night 1 — 2 wolves');
});

test('Alpha kill grants a Grey Pelt; cloak is gated on it', () => {
  const w = fresh();
  assert.equal(w.state.player.inventory.pelt, 0);
  const alpha = { x: w.state.player.x + 20, y: w.state.player.y, health: ALPHA.health, maxHealth: ALPHA.health, cooldown: 0, knockX: 0, knockY: 0, howl: 0, alpha: true };
  w.state.wolves.push(alpha);
  w.state.player.aimX = alpha.x;
  w.state.player.aimY = alpha.y;
  for (let i = 0; i < 8 && alpha.health > 0; i += 1) {
    w.state.player.swing = 0;
    w.attack();
  }
  assert.equal(w.state.alphaBeaten, 1);
  assert.equal(w.state.pelt, 1);
  assert.equal(w.state.player.inventory.pelt, 1);
  assert.ok(w.state.floats.some((f) => f.text.includes('Grey Pelt +1')));
  // Cloak without a pelt fails and names it; with one it succeeds.
  const w2 = fresh();
  grant(w2, { wood: 6, stone: 4 });
  w2.tryBuild('bench');
  grant(w2, { fiber: 6, stone: 2 });
  assert.equal(w2.craft('cloak'), 0);
  assert.equal(w2.state.gear.cloak, false);
  assert.match(w2.state.message, /pelt/);
  grant(w2, { pelt: 1 });
  w2.craft('cloak');
  assert.equal(w2.state.gear.cloak, true);
  assert.equal(w2.state.player.inventory.pelt, 0);
});

test('Deep Isle without torch drains Ember and sanity faster; warning fires once', () => {
  const mk = (torch) => {
    const w = fresh();
    w.state.timeOfDay = 0.1;
    w.state.ember = 80;
    w.state.sanity = 100;
    w.state.gear.torch = torch;
    goTo(w, 2250, 800); // 1050px from spawn: Deep Isle
    w.step(DT, {});
    assert.equal(w.state.zone, 'Deep Isle');
    return w;
  };
  const bare = mk(false);
  assert.match(bare.state.message, /Too dark here/);
  assert.equal(bare.state.deepWarned, true);
  for (let i = 0; i < 10; i += 1) bare.step(1, {});
  assert.ok(Math.abs(bare.state.ember - 73.5) < 0.8, `bare ember ${bare.state.ember}`);
  assert.ok(Math.abs(bare.state.sanity - 95) < 1, `bare sanity ${bare.state.sanity}`);
  const geared = mk(true);
  for (let i = 0; i < 10; i += 1) geared.step(1, {});
  assert.ok(geared.state.ember > bare.state.ember, `torch ember ${geared.state.ember} vs bare ${bare.state.ember}`);
  assert.equal(geared.state.sanity, 100);
  goTo(bare, SPAWN.x, SPAWN.y);
  bare.step(DT, {});
  assert.equal(bare.state.zone, 'Meadow');
  goTo(bare, 2250, 800);
  bare.step(DT, {});
  assert.doesNotMatch(bare.state.message, /Too dark here/);
});

test('watching wolves stand still for 10s at dusk, then hunt', () => {
  const w = fresh();
  w.state.timeOfDay = 0.52;
  w.step(1, {});
  w.step(1, {});
  assert.equal(w.state.watchSpawned, true);
  const watchers = w.state.wolves.filter((x) => x.watching);
  assert.ok(watchers.length >= 1 && watchers.length <= 2, `watchers ${watchers.length}`);
  assert.match(w.state.message, /watching/);
  const w0 = watchers[0];
  const d0 = dist(w0.x, w0.y, w.state.player.x, w.state.player.y);
  assert.ok(d0 > 380 && d0 < 460, `watch dist ${d0}`);
  const x0 = w0.x;
  const y0 = w0.y;
  stepN(w, 300); // 5s: still watching
  assert.equal(w0.x, x0);
  assert.equal(w0.y, y0);
  assert.equal(w0.watching, true);
  stepN(w, 600); // +10s: watch expired, they hunt
  assert.equal(w0.watching, false);
  assert.ok(dist(w0.x, w0.y, w.state.player.x, w.state.player.y) < d0, 'watcher closed in');
  // watchSpawned resets at dawn.
  w.state.timeOfDay = 0.99;
  stepN(w, 120);
  assert.equal(w.state.watchSpawned, false);
});

test('spike trap springs once for 30 damage; max 3 standing', () => {
  const w = fresh();
  grant(w, { wood: 3, stone: 2 });
  w.tryBuild('trap');
  assert.equal(w.state.structures.filter((s) => s.kind === 'trap').length, 1);
  const wolf = addWolf(w, 20, 0);
  w.step(DT, {});
  assert.equal(wolf.health, 30);
  assert.equal(w.state.structures.filter((s) => s.kind === 'trap').length, 0);
  assert.ok(w.state.floats.some((f) => f.text.includes('Spike trap! -30')));
  w.step(DT, {});
  assert.equal(wolf.health, 30); // no trap left, no more trap damage
  const w2 = fresh();
  for (let i = 0; i < 4; i += 1) {
    grant(w2, { wood: 3, stone: 2 });
    w2.tryBuild('trap');
  }
  assert.equal(w2.state.structures.filter((s) => s.kind === 'trap').length, 3);
  assert.match(w2.state.message, /Too many traps/);
});

test('cookMeal needs fire + 2 berries and beats raw eating', () => {
  const w = fresh();
  grant(w, { berry: 2 });
  assert.equal(w.cookMeal(), 0); // no fire
  assert.match(w.state.message, /campfire/);
  grant(w, { wood: 5, stone: 3 });
  w.tryBuild('campfire');
  grant(w, { berry: -2 }); // spend the 2 berries, then check the berries gate
  assert.equal(w.cookMeal(), 0);
  assert.match(w.state.message, /2 berries/);
  grant(w, { berry: 2 });
  w.state.player.hunger = 40;
  w.state.player.health = 50;
  w.state.sanity = 50;
  const scoreBefore = w.state.score;
  assert.notEqual(w.cookMeal(), 0);
  assert.equal(w.state.player.inventory.berry, 0);
  assert.equal(w.state.player.hunger, 100); // +80, capped
  assert.equal(w.state.player.health, 62); // +12
  assert.equal(w.state.sanity, 62); // +12
  assert.equal(w.state.score, scoreBefore + 5); // cooked meal pays +5
  assert.ok(w.state.floats.some((f) => f.text.includes('Cooked meal! +80 hunger')));
  const w2 = fresh();
  grant(w2, { berry: 1 });
  w2.state.player.hunger = 40;
  w2.eatBerry();
  assert.equal(w2.state.player.hunger, 74); // raw: only +34
  // Cooked beats 2 raw berries on hunger (+80 vs +68), same hp/sanity:
  // 2 raw = +68 hunger / +12 hp / +12 sanity; cooked = +80 / +12 / +12.
  const w3 = fresh();
  grant(w3, { wood: 5, stone: 3 });
  w3.tryBuild('campfire');
  grant(w3, { berry: 2 });
  w3.state.player.hunger = 10;
  w3.cookMeal();
  assert.equal(w3.state.player.hunger, 90);
  const w4 = fresh();
  grant(w4, { berry: 2 });
  w4.state.player.hunger = 10;
  w4.eatBerry();
  w4.eatBerry();
  assert.equal(w4.state.player.hunger, 78); // 2 raw: +68, still below cooked
});

test('dawnSummary set at rollover; runStory set at game over', () => {
  const w = fresh();
  w.state.timeOfDay = 0.99;
  stepN(w, 120);
  assert.equal(w.state.day, 2);
  assert.match(w.state.dawnSummary, /Night 1 survived/);
  assert.match(w.state.dawnSummary, /stones read 0\/5/);
  assert.match(w.state.dawnSummary, /next: Gather 5 wood/);
  assert.ok(w.state.dawnSummaryTimer > 0 && w.state.dawnSummaryTimer <= 8);
  const w2 = fresh();
  w2.state.lastStandUsed = true;
  w2.state.player.health = 5;
  setNight(w2);
  addWolf(w2, 20, 0);
  w2.step(DT, {});
  assert.equal(w2.state.over, true);
  assert.match(w2.state.runStory, /Survived 0 night\(s\)/);
  assert.match(w2.state.runStory, /befriended 0 wolves/);
  assert.match(w2.state.runStory, /read 0 stones/);
});

test('wealth-aware director: poor runs never roll emberstorm/pack, rich runs can', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const w = fresh(seed);
    w.state.started = true;
    w.state.nextEventAt = 0;
    w.step(DT, {});
    assert.equal(w.state.eventsSeen, 1);
    assert.doesNotMatch(w.state.message, /ember storm|whole pack/);
  }
  let nasty = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const w = fresh(seed);
    w.state.score = 200; // wealth >= 150
    w.state.started = true;
    w.state.nextEventAt = 0;
    const emberBefore = w.state.ember;
    const wolvesBefore = w.state.wolves.length;
    w.step(DT, {});
    assert.equal(w.state.eventsSeen, 1);
    if (/ember storm/.test(w.state.message)) {
      nasty += 1;
      assert.ok(Math.abs(w.state.ember - (emberBefore - 15)) < 0.1, `emberstorm ember ${w.state.ember}`);
    }
    if (/whole pack/.test(w.state.message)) {
      nasty += 1;
      assert.equal(w.state.wolves.length, wolvesBefore + 2);
    }
  }
  console.log(`WEALTH rich runs rolled ${nasty} nasty events in 40 seeds`);
  assert.ok(nasty >= 1, `rich runs rolled ${nasty} nasty events`);
});

// --- tree/logic fixes (2026-12-01): east-wandering wolves, pelt sync, day shot ---
test('out-of-sense wolf east of the player stalks in instead of drifting east forever', () => {
  const w = fresh();
  w.state.timeOfDay = 0.1;
  const wolf = { x: w.state.player.x + 520, y: w.state.player.y, health: 60, maxHealth: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0 };
  w.state.wolves.push(wolf);
  stepN(w, 60 * 30);
  assert.ok(dist(wolf.x, wolf.y, w.state.player.x, w.state.player.y) < 520,
    `east wolf dist after 30s: ${dist(wolf.x, wolf.y, w.state.player.x, w.state.player.y).toFixed(0)} (was 520)`);
});

test('defence wolf spawned east of the signal closes in within 20s', () => {
  const w = fresh();
  buildSignalReady(w);
  w.state.wolves.push({ x: w.state.player.x + 520, y: w.state.player.y, health: 60, maxHealth: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0, defence: true });
  w.state.timeOfDay = 0.6;
  w.state.nightSpawned = true;
  w.state.defence = true;
  stepN(w, 60 * 20);
  const wolf = w.state.wolves.find((x) => x.defence);
  assert.ok(dist(wolf.x, wolf.y, w.state.player.x, w.state.player.y) < 300,
    `defence east wolf dist after 20s: ${dist(wolf.x, wolf.y, w.state.player.x, w.state.player.y).toFixed(0)}`);
});

test('crafting a pelt item spends the run pelt counter too, not just inventory', () => {
  const w = fresh();
  grant(w, { wood: 6, stone: 4 });
  w.tryBuild('bench');
  grant(w, { fiber: 6, stone: 2, pelt: 1 });
  // Simulate the Alpha grant, which sets both counters.
  w.state.pelt = 1;
  w.craft('cloak');
  assert.equal(w.state.gear.cloak, true);
  assert.equal(w.state.player.inventory.pelt, 0);
  assert.equal(w.state.pelt, 0);
});

test('day shot stages the bench gear it claims: hatchet and cloak both crafted', async () => {
  const { stageShot } = await import('../game/src/shots.js');
  const w = fresh(1);
  stageShot('day', w);
  assert.equal(w.state.gear.hatchet, true);
  assert.equal(w.state.gear.cloak, true);
  assert.ok(w.state.structures.some((s) => s.kind === 'bench'));
  assert.ok(w.state.structures.some((s) => s.kind === 'campfire'));
});

// --- stream A balance changes (2026-12-01): feed gain, fire-turn, respawn ---
test('feedEmber gives +20 Ember per wood, capped at max, and spends the wood', () => {
  const w = fresh();
  w.state.ember = 50;
  grant(w, { wood: 1 });
  assert.notEqual(w.feedEmber(), 0);
  assert.equal(w.state.ember, 70);
  assert.equal(w.state.player.inventory.wood, 0);
  // Near-full: capped, and the wood is not spent.
  w.state.ember = 95;
  grant(w, { wood: 1 });
  w.feedEmber();
  assert.equal(w.state.ember, 100);
  assert.equal(w.state.player.inventory.wood, 0); // 95 + 20 caps at 100, wood spent
  w.state.ember = 100;
  grant(w, { wood: 1 });
  assert.equal(w.feedEmber(), 0);
  assert.equal(w.state.player.inventory.wood, 1); // full Ember: refused, wood kept
  // No wood: refused.
  const w2 = fresh();
  w2.state.ember = 50;
  assert.equal(w2.feedEmber(), 0);
  assert.match(w2.state.message, /No wood/);
});

test('campfire turns ordinary wolves within 240px; the Grey Alpha hunts through fire', () => {
  const mkFire = () => {
    const w = fresh();
    grant(w, { wood: 5, stone: 3 });
    w.tryBuild('campfire');
    const fire = w.state.structures.find((s) => s.kind === 'campfire');
    goTo(w, fire.x, fire.y); // keeper stands by the fire
    return { w, fire };
  };
  const { w, fire } = mkFire();
  const wolf = { x: fire.x + 150, y: fire.y, health: 60, maxHealth: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0 };
  w.state.wolves.push(wolf);
  const d0 = dist(wolf.x, wolf.y, fire.x, fire.y);
  stepN(w, 60); // 1s: an ordinary wolf flees the fire, not the player
  assert.ok(dist(wolf.x, wolf.y, fire.x, fire.y) > d0 + 50,
    `ordinary wolf dist to fire ${dist(wolf.x, wolf.y, fire.x, fire.y).toFixed(0)} (was ${d0})`);
  assert.equal(w.state.player.health, 100); // no bite: the fire kept it off
  // Post-opening balance pass: the ring is fireKeepAway + 60 = 240px, so
  // a wolf 230px out is turned too (it was inside the old 210px ring's
  // blind spot at the fire's edge).
  assert.equal(WOLF.fireKeepAway + 60, 240);
  const { w: w3, fire: fire3 } = mkFire();
  const far = { x: fire3.x + 230, y: fire3.y, health: 60, maxHealth: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0 };
  w3.state.wolves.push(far);
  const f0 = dist(far.x, far.y, fire3.x, fire3.y);
  // 1s, tracking the closest it ever gets: the wolf is held at the ring
  // (it is pushed out to ~240px and hovers there, never closing in).
  let minDist = f0;
  for (let i = 0; i < 60; i += 1) {
    w3.step(DT, {});
    minDist = Math.min(minDist, dist(far.x, far.y, fire3.x, fire3.y));
  }
  assert.ok(minDist >= f0 - 5, `230px wolf closest to fire ${minDist.toFixed(0)} (was ${f0})`);
  assert.ok(dist(far.x, far.y, fire3.x, fire3.y) >= f0 - 5,
    `230px wolf dist to fire ${dist(far.x, far.y, fire3.x, fire3.y).toFixed(0)} (was ${f0})`);
  assert.equal(w3.state.player.health, 100); // held at the ring: no bite
  const { w: w2, fire: fire2 } = mkFire();
  const alpha = { x: fire2.x + 150, y: fire2.y, health: ALPHA.health, maxHealth: ALPHA.health, cooldown: 0, knockX: 0, knockY: 0, howl: 0, alpha: true };
  w2.state.wolves.push(alpha);
  const pd0 = dist(alpha.x, alpha.y, w2.state.player.x, w2.state.player.y);
  stepN(w2, 60); // 1s: the Alpha closes in through the firelight
  assert.ok(dist(alpha.x, alpha.y, w2.state.player.x, w2.state.player.y) < pd0 - 50,
    `alpha dist to player ${dist(alpha.x, alpha.y, w2.state.player.x, w2.state.player.y).toFixed(0)} (was ${pd0})`);
});

test('a cleared resource regrows 60s after being depleted', () => {
  const w = fresh();
  const tree = nearestRes(w, 'tree');
  tree.hits = 1; // one gather depletes it
  goTo(w, tree.x + 40, tree.y);
  w.step(DT, { action: true, aimX: tree.x, aimY: tree.y });
  assert.equal(tree.hits, 0);
  assert.ok(Math.abs(tree.respawnIn - 60) < 0.1, `respawnIn ${tree.respawnIn}`); // set to 60, ticked once by the same step
  // Pin daytime and silence events so nothing else touches the tree.
  w.state.nextEventAt = 1e9;
  for (let i = 0; i < 59; i += 1) {
    w.step(1, {});
    w.state.timeOfDay = 0.1;
  }
  assert.equal(tree.hits, 0); // still down at 59s
  for (let i = 0; i < 2; i += 1) {
    w.step(1, {});
    w.state.timeOfDay = 0.1;
  }
  assert.equal(tree.hits, tree.maxHits); // back at 60s+
});
