# Ember Isle — a survival game

An entry for the make.fun bounty **"Make the best survival game"**
(`best-survival-game-20261130-2200`) — a judged competition with $100 in
total prizes. You wake on a wild island with
nothing but a lantern — and the lantern is alive.

- **Gather**: chop trees for wood, mine rocks for stone, pick berry bushes
  for food and fibre. Resources regrow 60 s after being cleared.
- **Build**: a campfire (5 wood, 3 stone) for light, warmth and wolf
  protection; a shelter (8 wood, 4 fibre) to recover health.
- **Survive**: health, hunger and stamina drain as you play. Eat berries
  to restore hunger. At night, wolves hunt — ordinary wolves will not
  close within 240px of a lit campfire, so standing by your fire keeps
  you safe on night 1; the Grey Alpha hunts straight through firelight.
- **Score**: survive days, gather, build and drive off wolves.

## What makes it different

This is not an endless grind — it is a short story you finish, with a
choice at every turn about what your resources are *for*.

- **The living Ember**: the flame in your lantern is alive and it gets
  hungry. It dims as it starves (faster at night), shrinking your light
  and letting the dark press closer. Feed it wood (Q, +20 Ember per wood)
  to keep it bright.
  Every piece of wood is a choice: campfire, shelter, or the Ember itself.
- **The five old stones**: standing stones scattered across the island
  hold the story of Mara, the keeper before you, one fragment each. Their
  runes only glow bright enough to read when your Ember is at least half
  full — so keeping the Ember alive is how you learn the island's secret.
  Read 3 fragments and you know the signal pattern.
- **Befriend the wolves**: the wolves are hungry, not evil. Offer the
  nearest wolf 2 berries (F) instead of fighting it, and it wears a gold
  collar and fights beside you for the night, then slips away at dawn.
  Berries are food, or diplomacy — your call.
- **A way home**: read 3 memories, build the signal fire (4, 10 wood +
  5 stone), and when night falls a final wolf wave comes for your
  light — clear it, or hold until dawn with the flame lit, and a ship
  turns toward you. That is the win — rescued at dawn — not just
  surviving one more day.

## Visuals — 2.5D isometric pixel art, drawn in code

No image files, no copied sprites: every pixel is drawn procedurally on
the canvas, in a fine-pixel Terraria-like style (small 2-3px detail
pixels, not chunky blocks), now in **2.5D isometric**:
the ground is a diamond tile grid, trees / stones / structures stand up
from their ground anchor with real height, and nearer things overlap
farther ones by depth (x + y). The island's corners fall outside the
diamond, so the sea fills the view's edges — the isle sits in the ocean.
Mouse aim is inverse-projected back to the ground plane, so clicking
still chops and fights exactly where you point.

- **Pixel tile ground**: a 32px tile grid with fine 2px speckles,
  1px grass blades, tiny flowers, pebbles and mushrooms. The island changes
  colour as you go deeper — bright Meadow, deep-green Wildwood with
  orange mushrooms, dark teal Deep Isle with glowing ones — and the
  zone boundary is drawn as a darker tile edge on the ground and as
  rings on the minimap.
- **Fine-pixel sprites**: trees with a real trunk (bark dashes, roots)
  joined to a stepped, leaf-clustered canopy — bright green in the
  Meadow, deep green in the Wildwood, dark purple in the Deep Isle —
  each with a violet ground shadow; faceted boulders with a light top
  face and 2px cracks, berry bushes with shiny 4px berries, tall
  rune menhirs, a plank workbench with an anvil, a stone-ring campfire
  and a cairn signal fire — all two-tone shaded with dark outlines.
- **A readable keeper**: hooded cloak with belt and boots, a little
  pixel lantern in hand, the Ember Hatchet on the back when crafted,
  and gold Thorn Cloak trim. Wolves are blocky with animated legs,
  glowing eyes and a gold collar + heart when tamed; the Grey Alpha is
  bigger, darker, scarred and marked α.
- **Torchlight at night**: the Ember's light pool has a hot core and a
  soft falloff, flickers, and shrinks as the Ember starves; campfires
  and the signal fire add their own pools. Pixel stars twinkle and
  fireflies drift over the Wildwood.
- **Chunky HUD**: bordered panels with rivet-like top edges, segmented
  vitals bars, inventory slots, and a title/end screen with a pixel
  flame, a hard-shadow title and a bordered parchment panel.

## Playability — what makes a short session fun to play (and replay)

- **The first 60 seconds hook**: you wake next to trees, a rock, a
  bush and a memory stone. The first chop pays +10 with a pop, a
  3-step starter quest is always on screen (gather 3 wood → build a
  campfire → survive the first night, +10 each), the first island event
  arrives at 12–22 s, sprint costs half stamina on day 1, and the first
  berry / stone / wolf friend / craft each pay a +10 discovery bonus.
  Measured in a scripted run: first gather 0.48 s, first starter goal
  2.23 s, first event 13.37 s.
- **Goals, not just meters**: a checklist of 8 sits under your vitals —
  gather 5 wood, build a campfire, build a workbench, craft an Ember
  tool, feed the Ember, read a memory stone, build the signal fire, drive
  off the Grey Alpha. Each finished goal pays +10 and names the next step,
  so you always know what to do next in the first minutes.
- **Sanity (Don't Starve)**: a fifth meter, purple. Darkness, a
  starving Ember and wolves nearby drain it; firelight, eating and
  reading stones restore it. Below 40 wolves sense you further and hit
  harder; below 20 the screen frays purple and the dark whispers. At 0
  your health stops regenerating — but sanity itself never kills you.
- **A boss-gated ladder (Terraria / Valheim)**: the Grey Alpha drops a
  **Grey Pelt**, and the Thorn Cloak and the tier-2 **Ember Torch**
  (7, needs the Hatchet + 1 pelt, Ember drains 25% slower, wider
  light) both require one. The Deep Isle without a Torch drains your
  Ember and sanity faster and warns you — zones are a progression
  ladder now, not just a walk.
- **Wolves that watch, and a base worth defending (The Forest)**:
  at dusk, eyes appear in the treeline — 1–2 wolves stare for ~10 s
  before the night wave hits, announced by a "Night N — X wolves"
  banner. A **spike trap** (8, 3 wood + 2 stone, max 3) springs for
  −30 on the first wolf that steps on it.
- **Cooking and dawn (Zelda / Stardew)**: by a campfire, press C to
  cook 2 berries into a meal (+80 hunger, +12 health, +12 sanity, +5 score). At
  dawn a summary appears — night survived, friends made, stones read,
  and the next goal — so every morning asks for one more day.
- **A director, not dice (RimWorld)**: island events scale with how
  well you are doing — a rich stockpile can roll an ember storm or a
  whole extra pack. Death is content too: the end screen tells your
  run's story in one line ("Survived N nights, befriended X wolves…").
- **The rescue is earned**: the signal fire no longer rescues you on
  sight. Build it, and at nightfall a final wave comes for your light
  — clear it, or hold until dawn with the flame lit, and the ship
  turns toward you.
- **Last Stand**: the first lethal hit leaves you at 20 health and
  knocks the wolves back — one second chance per run, so a death
  feels earned, not cheap. Night 1 is gentler (slower wolves, 8
  damage); night 2+ is the real hunt.
- **The island surprises you**: the first surprise comes 12–22 s after
  you start moving, then about once a minute — berry bushes burst into
  bloom, driftwood washes ashore (+3 wood), a warm wind flares your Ember
  (+20), or a lone wolf answers a distant howl. Same seed, same surprises,
  so a run is replayable and fair.
- **Gathering streaks**: gather again within 10 seconds and your streak
  climbs; every third gather in a row pays +5. Staying busy beats
  standing still.
- **It feels like it hits**: a wolf landing a bite shakes the screen,
  and finishing a goal or an island event plays its own little chime.
- **A run summary worth beating**: the end screen now shows goals done,
  wolf friends made, and island events seen — plus a ★ NEW BEST! callout
  when you beat your best score. One more try is one click away.
- **Ember pacing checked**: an unfed lantern still has light through
  the whole first night (about 55 Ember at nightfall, still lit at
  dawn), so first-time players are not punished for learning — but
  leaving it unfed into the second night will leave you in the dark.

## Borrowed from Minecraft & Terraria — made Ember Isle's own

No assets, names or code were taken from either game; the ideas below
are the proven shapes, rebuilt around this island's lantern, stones and
wolves.

- **Minecraft — a workbench and tool tiers.** Raw wood and stone are
  only the start. Build a Keeper's Bench (3, 6 wood + 4 stone), stand
  beside it and craft: an **Ember Hatchet** (5, 4 wood + 2 stone) that
  pays +1 on every gather and hits wolves for 46 instead of 34, and a
  **Thorn Cloak** (6, 6 fibre + 2 stone + 1 Grey Pelt from the Alpha)
  that cuts a wolf bite from 8 to 5 and halves sprint stamina cost.
  A tier-2 **Ember Torch** (7, 3 wood + 2 stone + 1 Grey Pelt, needs
  the Hatchet) slows the Ember's drain by 25% and widens its light —
  and the Deep Isle punishes you for entering without it. The first
  craft is a turning point: everything after it is faster, so the Goals
  list now walks you there (gather → campfire → bench → hatchet → feed
  the Ember → stone → signal → Grey Alpha).
- **Terraria — exploration tiers.** The island is richer the further
  you go from where you woke up. The **Meadow** (the safe middle) pays
  normal yields; the **Wildwood** ring pays +1 on every gather; the
  **Deep Isle** beyond it pays +2 — but wolves there sense you from
  700 instead of 460, and your Ember drains a little faster in the
  dark. The zone you are standing in is in the day dial, and its rings
  are drawn on the minimap, so the risk/reward choice is always visible.
- **Terraria — an event night with a boss.** From the second night on,
  the **Grey Alpha** hunts with the pack: one big wolf (220 health,
  12 damage, faster than the rest, marked with a gold α) that ignores
  campfire light. Driving it
  off pays +50, feeds your Ember +20 and drops a **Grey Pelt** — the
  material the Cloak and Torch need — a run-defining fight, not
  just another wolf. A tamed wolf friend can help you kill it, too.

## Controls

- WASD / arrows — move, Shift — sprint
- Mouse click — chop / mine / pick / fight (click a HUD button to build or eat)
- E — eat a berry · C — cook a meal by the campfire (2 berries) · 1 — build campfire · 2 — build shelter · 3 — build workbench · 4 — build signal fire · 8 — build spike trap
- 5 — craft Ember Hatchet at the bench · 6 — craft Thorn Cloak at the bench (needs a Grey Pelt) · 7 — craft Ember Torch at the bench (needs Hatchet + Grey Pelt)
- Q — feed wood to the Ember · F — befriend a wolf with 2 berries
- P / Esc — pause · M — minimap (on by default) · N — mute · Space — start / restart

## Play

```sh
node serve.ts   # then open http://localhost:8080
```

The game is plain static files under `game/` and plays offline with no
network requests. Screenshots in `screenshots/` are real renders of the
game, staged with `?shot=start|day|night|end&seed=1`.

## Hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to the output directory and
writes `dossier.json` with the vendored `vendor/makefun-game.ts`.

## Post-opening revision (2026-12-01, after the competition opened)

Night-1 campfire safety ring widened: `WOLF.fireKeepAway` 150 → 180, so
the repel ring (`fireKeepAway + 60`) is now 240px instead of 210px — a
keeper standing at the fire's edge was still getting nipped, so "stand
by your fire" is now genuinely safe on night 1. The Grey Alpha still
hunts straight through firelight. Pinned by the campfire test in
`tests/world25.test.mjs` (wolves at 150px and 230px both turn away).

## License

MIT — see `LICENSE`.
