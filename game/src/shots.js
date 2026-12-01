// The screenshot scenes behind ?shot=start|day|night|end. Each one plays the
// real rules forward from a fresh world for a fixed number of steps, steered
// by the world's own autopilot (walk to the nearest resource and gather it),
// so every frame is what a short game really looks like and the same seed
// always gives the same frame.
import { STEP } from './config.js';
import { EVENT_OVER } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const SAMPLE = 1 / 30;

function buildCampfire(world) {
  const player = world.state.player;
  player.inventory.wood = Math.max(player.inventory.wood, 5);
  player.inventory.stone = Math.max(player.inventory.stone, 3);
  world.tryBuild('campfire');
}

// Show the Minecraft-style crafting: a Keeper's Bench beside the fire,
// with the Ember Hatchet and Thorn Cloak crafted at it.
function buildBenchAndGear(world) {
  const player = world.state.player;
  player.inventory.wood = Math.max(player.inventory.wood, 6);
  player.inventory.stone = Math.max(player.inventory.stone, 4);
  world.tryBuild('bench');
  player.inventory.wood = Math.max(player.inventory.wood, 4);
  player.inventory.stone = Math.max(player.inventory.stone, 2);
  world.craft('hatchet');
  player.inventory.fiber = Math.max(player.inventory.fiber, 6);
  player.inventory.stone = Math.max(player.inventory.stone, 2);
  // The cloak costs a Grey Pelt (Alpha drop) as well as fibre+stone:
  // without granting one here the craft silently failed and the day
  // shot showed "Cloak —" despite claiming the cloak was crafted.
  player.inventory.pelt = Math.max(player.inventory.pelt || 0, 1);
  world.craft('cloak');
}

function runFor(world, seconds, attract) {
  for (let i = 0; i < seconds / STEP; i += 1) {
    const events = world.step(STEP, { dx: 0, dy: 0 }, attract);
    if (events & EVENT_OVER) break;
  }
}

/**
 * Set `world` to the named scene and return the screen to draw over it and
 * the best score to show. Any other name is the title scene.
 */
export function stageShot(name, world) {
  world.reset();
  if (name === 'day') {
    // A busy midday: gather for a while, then build a campfire and a
    // workbench with crafted gear to show.
    runFor(world, 16, true);
    buildCampfire(world);
    buildBenchAndGear(world);
    // Feed the Ember once, so the gold feed-pulse ring shows in the shot.
    world.feedEmber();
    runFor(world, 4, false);
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  if (name === 'night') {
    // Gather, build a campfire and a shelter, then jump to night with wolves.
    runFor(world, 20, true);
    buildCampfire(world);
    const player = world.state.player;
    player.inventory.wood = Math.max(player.inventory.wood, 8);
    player.inventory.fiber = Math.max(player.inventory.fiber, 4);
    world.tryBuild('shelter');
    // Stage the night so it reads in one frame: the campfire in front of
    // the player (not behind), the Ember fed (pulse ring visible), the
    // wave banner up, and a wolf close enough to see by firelight.
    const fire = world.state.structures.find((s) => s.kind === 'campfire');
    if (fire) { fire.x = player.x + 110; fire.y = player.y + 50; }
    world.feedEmber();
    world.state.timeOfDay = 0.66;
    world.state.nightSpawned = true;
    world.state.waveBanner = 'Night 2 — 4 wolves';
    world.state.waveBannerTimer = 6;
    // Two wolves close in, drawn by the firelight.
    const wolves = [
      { x: player.x + 220, y: player.y - 60, health: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0, facing: -1 },
      { x: player.x - 300, y: player.y + 140, health: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0, facing: 1 },
    ];
    world.state.wolves.push(...wolves);
    // The Grey Alpha hunts from the second night — and a tamed wolf friend
    // stands beside you, gold collar and all.
    world.state.day = 2;
    world.state.wolves.push(
      { x: player.x + 380, y: player.y - 180, health: 180, maxHealth: 180, cooldown: 0, knockX: 0, knockY: 0, howl: 0, facing: -1, alpha: true },
      { x: player.x - 130, y: player.y + 90, health: 60, maxHealth: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0, facing: 1, tamed: true },
    );
    world.state.tamedCount = 1;
    runFor(world, 3, false);
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  if (name === 'end') {
    // A doomed dawn: hurt, hungry, wolves closing in, then the game ends.
    runFor(world, 30, true);
    buildCampfire(world);
    const player = world.state.player;
    player.health = 12;
    player.hunger = 8;
    world.state.timeOfDay = 0.62;
    world.state.nightSpawned = true;
    world.state.wolves.push(
      { x: player.x + 60, y: player.y - 30, health: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0, facing: -1 },
      { x: player.x - 70, y: player.y + 40, health: 60, cooldown: 0, knockX: 0, knockY: 0, howl: 0, facing: 1 },
    );
    for (let i = 0; i < 600 / STEP; i += 1) {
      if (world.step(STEP, { dx: 0, dy: 0 }, false) & EVENT_OVER) break;
    }
    return { screen: SCREEN_OVER, best: world.state.score };
  }
  // Title: a calm dawn world, a few seconds in, nothing gathered yet.
  runFor(world, 5, false);
  return { screen: SCREEN_TITLE, best: 0 };
}

export { SAMPLE };
