// Ember Isle boot and the one loop: input is read every frame, the world
// advances in fixed 1/60 s steps, and the renderer paints what is there.
// The game moves between four screens: title, play, paused and game over.
//
// ?seed=N fixes the island. ?shot=start|day|night|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { BEST_KEY, FIELD, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_BUILD, EVENT_EAT, EVENT_EMBER, EVENT_EVENT, EVENT_FRAGMENT, EVENT_GATHER, EVENT_HIT, EVENT_OVER, EVENT_QUEST, EVENT_TAME, EVENT_WOLF_DOWN, EVENT_ZONE } from './world.js';
import { ACTION_BUILD_BENCH, ACTION_BUILD_FIRE, ACTION_BUILD_SHELTER, ACTION_BUILD_SIGNAL, ACTION_BUILD_TRAP, ACTION_CONFIRM, ACTION_COOK, ACTION_CRAFT_CLOAK, ACTION_CRAFT_HATCHET, ACTION_CRAFT_TORCH, ACTION_EAT, ACTION_FEED_EMBER, ACTION_MINIMAP, ACTION_MUTE, ACTION_PAUSE, ACTION_TAME, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off: the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let wasNight = false;
  let clickPending = false;

  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    accumulator = 0;
    clickPending = false;
    screen = SCREEN_PLAY;
    wasNight = false;
    audio.unlock();
    audio.resume();
    announce('Playing. Gather wood and stone before nightfall.');
  }

  function pauseGame() {
    screen = SCREEN_PAUSED;
    audio.suspend();
    announce('Paused.');
  }

  function resumeGame() {
    screen = SCREEN_PLAY;
    audio.resume();
    announce('Playing.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    world.state.newBest = world.state.score > best && world.state.score > 0;
    if (world.state.newBest) {
      best = world.state.score;
      saveBest(best);
    }
    if (world.state.rescued) audio.win();
    announce(world.state.rescued
      ? `Rescued! Score ${world.state.score}. Best ${best}.`
      : `Game over. Score ${world.state.score}. Best ${best}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (actions & ACTION_MINIMAP) {
      const shown = renderer.toggleMinimap();
      announce(shown ? 'Map on.' : 'Map off.');
    }
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      pauseGame();
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      resumeGame();
    }
    // Clicks are consumed here, before the PLAY gate: a click on the
    // title / game-over screen starts (or restarts) the game, a click
    // in play becomes a build / attack, and a click while paused is
    // swallowed so it cannot fire as an attack on resume. The old code
    // only read the mouse after the PLAY gate, so click-to-start was
    // dead and a title-screen click stayed latched into the next run.
    if (input.takeMouseAction()) {
      if (screen === SCREEN_TITLE || screen === SCREEN_OVER) startGame();
      else if (screen === SCREEN_PLAY) clickPending = true;
    }
    if (screen !== SCREEN_PLAY) return;
    if (actions & ACTION_EAT) {
      const events = world.eatBerry();
      if (events & EVENT_EAT) audio.eat();
    }
    if (actions & ACTION_BUILD_FIRE) {
      const events = world.tryBuild('campfire');
      if (events & EVENT_BUILD) audio.build();
    }
    if (actions & ACTION_BUILD_SHELTER) {
      const events = world.tryBuild('shelter');
      if (events & EVENT_BUILD) audio.build();
    }
    if (actions & ACTION_BUILD_SIGNAL) {
      const events = world.tryBuild('signal');
      if (events & EVENT_BUILD) audio.build();
    }
    if (actions & ACTION_BUILD_BENCH) {
      const events = world.tryBuild('bench');
      if (events & EVENT_BUILD) audio.build();
    }
    if (actions & ACTION_BUILD_TRAP) {
      const events = world.tryBuild('trap');
      if (events & EVENT_BUILD) audio.build();
    }
    if (actions & ACTION_COOK) {
      if (world.cookMeal() & EVENT_EAT) audio.eat();
    }
    if (actions & ACTION_CRAFT_HATCHET) {
      if (world.craft('hatchet') & EVENT_BUILD) audio.craft();
    }
    if (actions & ACTION_CRAFT_CLOAK) {
      if (world.craft('cloak') & EVENT_BUILD) audio.craft();
    }
    if (actions & ACTION_CRAFT_TORCH) {
      if (world.craft('torch') & EVENT_BUILD) audio.craft();
    }
    if (actions & ACTION_FEED_EMBER) {
      if (world.feedEmber() & EVENT_EMBER) audio.ember();
    }
    if (actions & ACTION_TAME) {
      if (world.tameWolf() & EVENT_TAME) audio.tame();
    }
    if (clickPending) {
      const mouse = input.mouse();
      const logicalX = mouse.x / (canvas.clientWidth / 1280);
      const logicalY = mouse.y / (canvas.clientHeight / 720);
      // Clicking a build button builds; clicking the world attacks/gathers.
      // Six buttons, 134 px apart: campfire, shelter, signal, bench, eat, trap.
      if (logicalY > FIELD.height - 56 && logicalX < 818) {
        if (logicalX < 148) {
          const events = world.tryBuild('campfire');
          if (events & EVENT_BUILD) audio.build();
        } else if (logicalX < 282) {
          const events = world.tryBuild('shelter');
          if (events & EVENT_BUILD) audio.build();
        } else if (logicalX < 416) {
          const events = world.tryBuild('signal');
          if (events & EVENT_BUILD) audio.build();
        } else if (logicalX < 550) {
          const events = world.tryBuild('bench');
          if (events & EVENT_BUILD) audio.build();
        } else if (logicalX < 684) {
          if (world.eatBerry() & EVENT_EAT) audio.eat();
        } else {
          const events = world.tryBuild('trap');
          if (events & EVENT_BUILD) audio.build();
        }
        clickPending = false;
      }
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, { dx: 0, dy: 0 }, false);
      return;
    }
    const direction = input.direction();
    const mouse = input.mouse();
    const scaleX = canvas.clientWidth / 1280;
    const scaleY = canvas.clientHeight / 720;
    // 2.5D aim: the mouse position is a screen point, so it is inverse-
    // projected back to a world ground point before the world uses it.
    const aim = renderer.screenToWorld(world.state, mouse.x / scaleX, mouse.y / scaleY);
    const aimX = aim.x;
    const aimY = aim.y;
    const events = world.step(STEP, {
      dx: direction.dx,
      dy: direction.dy,
      sprint: input.sprint(),
      action: clickPending,
      aimX,
      aimY,
    }, false);
    clickPending = false;
    const night = world.isNight();
    if (night && !wasNight) audio.wolf();
    if (!night && wasNight) audio.dawn();
    wasNight = night;
    if (events & EVENT_GATHER) audio.pickup();
    if (events & EVENT_HIT) audio.hurt();
    if (events & EVENT_WOLF_DOWN) audio.pickup();
    if (events & EVENT_FRAGMENT) audio.chime();
    if (events & EVENT_QUEST) audio.quest();
    if (events & EVENT_EVENT) audio.event();
    if (events & EVENT_ZONE) audio.event();
    if (events & EVENT_OVER) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      pauseGame();
    }
  });

  announce('Ember Isle. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
