// Keyboard and pointer input. Held keys give a movement direction; one-shot
// presses (start, pause, eat, build) are queued as bit flags and taken once
// by the loop, so a press between two frames is never lost or counted twice.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_EAT = 4;
export const ACTION_BUILD_FIRE = 8;
export const ACTION_BUILD_SHELTER = 16;
export const ACTION_MUTE = 32;
export const ACTION_TAME = 64; // F — offer berries to the nearest wolf
export const ACTION_FEED_EMBER = 128; // Q — feed wood to your lantern's Ember
export const ACTION_BUILD_SIGNAL = 256; // 4 — build the signal fire
export const ACTION_BUILD_BENCH = 512; // 3 — build the Keeper's Bench
export const ACTION_CRAFT_HATCHET = 1024; // 5 — craft the Ember Hatchet at the bench
export const ACTION_CRAFT_CLOAK = 2048; // 6 — craft the Thorn Cloak at the bench
export const ACTION_CRAFT_TORCH = 4096; // 7 — craft the Ember Torch at the bench (needs the Hatchet)
export const ACTION_BUILD_TRAP = 8192; // 8 — build a spike trap (3 wood, 2 stone)
export const ACTION_COOK = 16384; // C — cook a meal at a campfire (2 berries)
export const ACTION_MINIMAP = 32768; // M — toggle the minimap (mute moved to N)

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);

export function createInput(canvas) {
  const held = new Set();
  let actions = 0;
  let mouseX = 0;
  let mouseY = 0;
  let mouseAction = false;

  window.addEventListener('keydown', (event) => {
    if (UP.has(event.code) || DOWN.has(event.code) || LEFT.has(event.code) || RIGHT.has(event.code)) {
      held.add(event.code);
      event.preventDefault();
      return;
    }
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
      held.add(event.code);
      return;
    }
    if (event.repeat) return;
    if (CONFIRM.has(event.code)) actions |= ACTION_CONFIRM;
    else if (PAUSE.has(event.code)) actions |= ACTION_PAUSE;
    else if (event.code === 'KeyE') actions |= ACTION_EAT;
    else if (event.code === 'Digit1') actions |= ACTION_BUILD_FIRE;
    else if (event.code === 'Digit2') actions |= ACTION_BUILD_SHELTER;
    else if (event.code === 'Digit3') actions |= ACTION_BUILD_BENCH;
    else if (event.code === 'Digit4') actions |= ACTION_BUILD_SIGNAL;
    else if (event.code === 'Digit5') actions |= ACTION_CRAFT_HATCHET;
    else if (event.code === 'Digit6') actions |= ACTION_CRAFT_CLOAK;
    else if (event.code === 'Digit7') actions |= ACTION_CRAFT_TORCH;
    else if (event.code === 'Digit8') actions |= ACTION_BUILD_TRAP;
    else if (event.code === 'KeyC') actions |= ACTION_COOK;
    else if (event.code === 'KeyQ') actions |= ACTION_FEED_EMBER;
    else if (event.code === 'KeyF') actions |= ACTION_TAME;
    else if (event.code === 'KeyN') actions |= ACTION_MUTE;
    else if (event.code === 'KeyM') actions |= ACTION_MINIMAP;
    else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
  });
  window.addEventListener('blur', () => held.clear());

  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = event.clientX - rect.left;
    mouseY = event.clientY - rect.top;
  });
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = event.clientX - rect.left;
    mouseY = event.clientY - rect.top;
    mouseAction = true;
  });

  function has(...codes) {
    return codes.some((code) => held.has(code));
  }

  return {
    /** Normalised movement direction, -1..1 on each axis. */
    direction() {
      const dx = (has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0);
      const dy = (has('ArrowDown', 'KeyS') ? 1 : 0) - (has('ArrowUp', 'KeyW') ? 1 : 0);
      const magnitude = Math.hypot(dx, dy);
      if (magnitude === 0) return { dx: 0, dy: 0 };
      return { dx: dx / magnitude, dy: dy / magnitude };
    },
    sprint() {
      return held.has('ShiftLeft') || held.has('ShiftRight');
    },
    mouse() {
      return { x: mouseX, y: mouseY };
    },
    /** One-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** True once when the pointer was pressed since the last call. */
    takeMouseAction() {
      const taken = mouseAction;
      mouseAction = false;
      return taken;
    },
  };
}
