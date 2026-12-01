// Ember Isle renderer: everything the player sees, painted on one canvas.
// The logical view is 1280x720 and is scaled to the window; all drawing is
// canvas shapes, so the game needs no image files and no network.
//
// Visual style: 2.5D isometric pixel art (Terraria-style chunky pixels).
// The world is still simulated in plain (x, y) ground coordinates, but it is
// painted through an isometric projection: ground tiles become diamonds,
// everything with height is drawn standing up from its ground anchor, and
// drawables are depth-sorted by (x + y) so nearer things overlap farther
// ones. No sprites are copied from any game — every pixel is drawn here.
import { FIELD, NIGHT_END, NIGHT_START, PALETTE, PLAYER, WORLD, ZONES } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

// Isometric projection: 30° — a ground step of (dx, dy) paints as
// (dx - dy) * COS on screen-x and (dx + dy) * SIN on screen-y. Height is
// straight up (negative screen-y), so trees, stones and structures read as
// standing in the world instead of lying flat on it.
const ISO_COS = 0.8660254;
const ISO_SIN = 0.5;
// Projected-space bounds of the whole island, for camera clamping.
const PROJ_MIN_X = (0 - WORLD.height) * ISO_COS;
const PROJ_MAX_X = (WORLD.width - 0) * ISO_COS;
const PROJ_MIN_Y = 0;
const PROJ_MAX_Y = (WORLD.width + WORLD.height) * ISO_SIN;

// Chunky pixel fonts: monospace reads like a pixel font at small sizes.
const FONT_UI = 'bold 12px "Courier New", monospace';
const FONT_UI_BIG = 'bold 15px "Courier New", monospace';
const FONT_TITLE = 'bold 58px "Courier New", monospace';

function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// --- Terraria-style zone palettes, locked to the Endesga-32 ramp
// (Lospec, CC0 — values only, redrawn in code): one saturated ramp per
// zone, shadows drifting to violet, lights to warm yellow. Meadow is
// sunlit green, Wildwood deep emerald, Deep Isle violet — readable at a
// glance, on the main view and on the minimap alike. ---
const ZONE_VISUALS = {
  Meadow: {
    base: '#63c74d', alt: '#4da33f', dark: '#265c42', darkSoft: '#449147',
    blade: '#b5e853', tuft: '#7ec850', accent: '#feae34', accent2: '#e43b44', water: '#0099db',
  },
  Wildwood: {
    base: '#3e8948', alt: '#2f7a3c', dark: '#193c3e', darkSoft: '#2b6243',
    blade: '#63c74d', tuft: '#4da33f', accent: '#feae34', accent2: '#e8b796', water: '#2f8a8a',
  },
  'Deep Isle': {
    base: '#68386c', alt: '#5a2f5e', dark: '#3e2731', darkSoft: '#532f4e',
    blade: '#b55088', tuft: '#8a4a7a', accent: '#2ce8f5', accent2: '#b78ae8', water: '#124e89',
  },
};
// darkSoft is the midpoint of base and dark: the old dark tile fill (a
// full-strength vis.dark on ~10% of tiles) read as scattered black holes
// in the grass — especially Wildwood #193c3e against #3e8948. The deep
// dark still exists, but only as 2px speckle pixels, never a whole tile.
// Soft full-screen colour wash per zone, drawn over the terrain so the
// whole view leans into the zone's mood without hiding the ground.
const ZONE_WASH = {
  Meadow: 'rgba(255, 214, 110, 0.05)',
  Wildwood: 'rgba(40, 160, 90, 0.06)',
  'Deep Isle': 'rgba(180, 110, 230, 0.10)',
};

function zoneAt(x, y) {
  const d = Math.hypot(x - WORLD.width / 2, y - WORLD.height / 2);
  if (d < ZONES.meadow) return 'Meadow';
  if (d < ZONES.wildwood) return 'Wildwood';
  return 'Deep Isle';
}

// Pixel helpers: crisp rects, dark outlines, two-tone shading.
function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function outlineRect(ctx, x, y, w, h, color, width = 2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
}

// Chunky panel with a dark border and a lighter top edge, Terraria-inventory style.
function panel(ctx, x, y, w, h, fill = PALETTE.hudPanel) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#14100a';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(x + 3, y + 3, w - 6, 2);
}

function drawBar(ctx, x, y, width, height, fraction, fill, label, value) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x - 2, y - 2, width + 4, height + 4);
  ctx.fillStyle = '#20241e';
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, width * Math.max(0, Math.min(1, fraction)), height);
  // Segmented notches, like a Terraria health bar.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  for (let i = 1; i < 5; i += 1) ctx.fillRect(x + (width / 5) * i - 1, y, 2, height);
  ctx.fillStyle = '#ffffff';
  ctx.font = FONT_UI;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${label} ${value}`, x + 6, y + height / 2 + 0.5);
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');

  // Fog of war (visual only, unnamed_rts pattern): a Uint8Array explored
  // grid over 32px world cells, permanently revealed in a circle around
  // the player. The minimap respects it; gameplay never reads it.
  const FOG_CELL = 32;
  const FOG_W = Math.ceil(WORLD.width / FOG_CELL);
  const FOG_H = Math.ceil(WORLD.height / FOG_CELL);
  const explored = new Uint8Array(FOG_W * FOG_H);
  // Minimap visibility, toggled with M (mute moved to N).
  let minimapOn = true;
  // Ember-feed pulse: when the Ember jumps up, a gold ring blooms from
  // the lantern and fades — the feed you can see.
  let emberPulse = 0;
  let lastEmber = null;
  // Ember-feed spark burst: gold motes that fly off the lantern on a feed.
  const feedSparks = [];
  let feedCount = 0;
  // Wolf hit-flash: render-local only (world.js owns no hit timer). The
  // last seen health per wolf lives here; a drop starts a 0.18 s white
  // flash over the wolf, so a landed swing reads instantly.
  const wolfFlash = new WeakMap();

  function resize() {
    const scale = Math.min(window.innerWidth / FIELD.width, window.innerHeight / FIELD.height);
    canvas.width = Math.round(FIELD.width * scale * (window.devicePixelRatio || 1));
    canvas.height = Math.round(FIELD.height * scale * (window.devicePixelRatio || 1));
    canvas.style.width = `${Math.round(FIELD.width * scale)}px`;
    canvas.style.height = `${Math.round(FIELD.height * scale)}px`;
  }
  resize();
  window.addEventListener('resize', resize);

  function camera(state) {
    // Camera lives in projected space, centred on the player, clamped so
    // the 1280x720 view never shows past the island's projected edges.
    const px = (state.player.x - state.player.y) * ISO_COS;
    const py = (state.player.x + state.player.y) * ISO_SIN;
    return {
      x: Math.max(PROJ_MIN_X, Math.min(PROJ_MAX_X - FIELD.width, px - FIELD.width / 2)),
      y: Math.max(PROJ_MIN_Y, Math.min(PROJ_MAX_Y - FIELD.height, py - FIELD.height / 2)),
    };
  }

  // World ground point -> screen point. h lifts the point straight up
  // (for flames, treetops, floating text) in screen space.
  function proj(cam, wx, wy, h = 0) {
    return {
      x: (wx - wy) * ISO_COS - cam.x,
      y: (wx + wy) * ISO_SIN - h - cam.y,
    };
  }

  // Inverse projection: a screen point (logical 1280x720 space) back to a
  // world ground point — used for mouse aim. h is ignored (ground plane).
  function screenToWorld(state, sx, sy) {
    const cam = camera(state);
    const px = sx + cam.x;
    const py = sy + cam.y;
    return {
      x: (px / ISO_COS + py / ISO_SIN) / 2,
      y: (py / ISO_SIN - px / ISO_COS) / 2,
    };
  }

  function drawTerrain(state, cam) {
    // 2.5D ground: 32px world tiles painted as isometric diamonds. Every
    // tile in the world is projected and culled against the view — 3,750
    // tiles is cheap, and it keeps the diamond grid seamless at the edges.
    const TILE = 32;
    const tilesX = Math.ceil(WORLD.width / TILE);
    const tilesY = Math.ceil(WORLD.height / TILE);
    for (let tx = 0; tx < tilesX; tx += 1) {
      for (let ty = 0; ty < tilesY; ty += 1) {
        const x = tx * TILE;
        const y = ty * TILE;
        const cx = x + TILE / 2;
        const cy = y + TILE / 2;
        const c = proj(cam, cx, cy);
        if (c.x < -60 || c.x > FIELD.width + 60 || c.y < -60 || c.y > FIELD.height + 60) continue;
        const zone = zoneAt(cx, cy);
        const vis = ZONE_VISUALS[zone];
        const h = hash(x, y);
        // Diamond corners: (x,y) top, (x+T,y) right, (x+T,y+T) bottom, (x,y+T) left.
        const p0 = proj(cam, x, y);
        const p1 = proj(cam, x + TILE, y);
        const p2 = proj(cam, x + TILE, y + TILE);
        const p3 = proj(cam, x, y + TILE);
        // Mostly base, sometimes alt, rarely darkSoft: a meadow, not a
        // chessboard. A little per-tile brightness jitter keeps the ground
        // from looking flat.
        ctx.fillStyle = h < 0.68 ? vis.base : h < 0.93 ? vis.alt : vis.darkSoft;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.closePath();
        ctx.fill();
        if (h > 0.55 && h < 0.62) {
          // Sun-dappled tile: a soft warm kiss of light on the grass.
          ctx.fillStyle = 'rgba(255, 240, 170, 0.10)';
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p3.x, p3.y);
          ctx.closePath();
          ctx.fill();
        }
        // Bayer dither on zone edges only (pixel-plays rule): where two
        // zones meet, the shared edge dissolves in a 2x2 checker of the
        // two zone colours instead of a hard line.
        const zR = zoneAt(x + TILE + TILE / 2, cy);
        if (zR !== zone) {
          const visR = ZONE_VISUALS[zR];
          for (let d = 0; d < 4; d += 1) {
            const dp = proj(cam, x + TILE, y + ((d + 0.5) * TILE) / 4);
            ctx.fillStyle = d % 2 ? vis.base : visR.base;
            ctx.fillRect(dp.x - 2, dp.y - 2, 4, 4);
          }
        }
        // Fine-pixel speckle texture and grass tufts, placed on the
        // diamond: 2px speckles and 1px blades (Terraria-style fine
        // detail, not chunky blocks), so the ground reads as grass.
        const h2 = hash(x + 7, y + 3);
        const h3 = hash(x + 13, y + 11);
        px(ctx, c.x - 9 + h2 * 14, c.y - 4 + h * 7, 2, 2, vis.dark);
        px(ctx, c.x - 5 + h3 * 10, c.y + 1 + h2 * 5, 2, 1, vis.blade);
        px(ctx, c.x + 3 + h * 8, c.y - 2 + h3 * 6, 2, 2, vis.alt);
        px(ctx, c.x - 2 + h2 * 6, c.y + 4 + h3 * 3, 1, 2, vis.tuft);
        if (h > 0.82 && h <= 0.9) {
          // Grass tuft: five 1px blades of different heights, leaning.
          px(ctx, c.x - 7, c.y - 6, 1, 6, vis.tuft);
          px(ctx, c.x - 4, c.y - 9, 1, 9, vis.blade);
          px(ctx, c.x - 1, c.y - 7, 1, 7, vis.tuft);
          px(ctx, c.x + 2, c.y - 10, 1, 10, vis.blade);
          px(ctx, c.x + 5, c.y - 6, 1, 6, vis.tuft);
          px(ctx, c.x - 4, c.y - 10, 2, 1, vis.blade);
        } else if (h > 0.9 && h <= 0.94) {
          // Tiny flower: 2px petals around a 2px white heart.
          px(ctx, c.x - 3, c.y - 4, 2, 2, vis.accent);
          px(ctx, c.x + 1, c.y - 4, 2, 2, vis.accent);
          px(ctx, c.x - 1, c.y - 5, 2, 2, '#ffffff');
          px(ctx, c.x - 1, c.y - 2, 2, 3, '#4a7a3a');
        } else if (h > 0.94 && h <= 0.97) {
          // Pebble: 3x2 stone with a 2px light top edge.
          px(ctx, c.x - 4, c.y + 1, 7, 2, '#8d8d94');
          px(ctx, c.x - 3, c.y, 5, 1, '#b9b9c2');
          px(ctx, c.x - 2, c.y + 2, 3, 1, '#5a5a62');
        } else if (h > 0.97) {
          // Mushroom: 5px cap, 2px stem, 1px dots on the cap.
          const cap = zone === 'Deep Isle' ? vis.accent : vis.accent2;
          px(ctx, c.x - 3, c.y - 5, 6, 3, cap);
          px(ctx, c.x - 2, c.y - 6, 4, 1, '#ffffff');
          px(ctx, c.x - 1, c.y - 2, 2, 3, '#e8dcc0');
          px(ctx, c.x - 2, c.y - 5, 1, 1, '#ffffff');
          px(ctx, c.x + 1, c.y - 5, 1, 1, '#ffffff');
        }
      }
    }
    // The lake, bottom-right of the island: a projected ellipse polygon
    // with a sandy shore, so the water reads as a hollow in the diamonds.
    const lake = { x: 1850, y: 1150, rx: 260, ry: 150 };
    const lakePoly = (rx, ry) => {
      const pts = [];
      for (let i = 0; i < 28; i += 1) {
        const a = (i / 28) * Math.PI * 2;
        pts.push(proj(cam, lake.x + Math.cos(a) * rx, lake.y + Math.sin(a) * ry));
      }
      return pts;
    };
    const poly = (pts, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fill();
    };
    poly(lakePoly(lake.rx + 26, lake.ry + 20), PALETTE.sand);
    poly(lakePoly(lake.rx, lake.ry), PALETTE.water);
    poly(lakePoly(lake.rx * 0.62, lake.ry * 0.55), PALETTE.waterDeep);
    // Pixel wave sparkles on the water.
    for (let i = 0; i < 10; i += 1) {
      const w = proj(cam, lake.x - lake.rx + hash(i, 3) * lake.rx * 2, lake.y - lake.ry + hash(i, 9) * lake.ry * 2);
      const tw = 0.5 + 0.5 * Math.sin(state.elapsed * 2 + i * 1.7);
      ctx.fillStyle = `rgba(255,255,255,${(0.25 + tw * 0.4).toFixed(2)})`;
      ctx.fillRect(w.x, w.y, 10, 3);
    }
    // Expanding ripple rings on the lake, so the water is never still.
    for (let r = 0; r < 3; r += 1) {
      const phase = (state.elapsed * 0.12 + r / 3) % 1;
      const rp = proj(cam, lake.x, lake.y);
      ctx.strokeStyle = `rgba(255,255,255,${(0.22 * (1 - phase)).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, 40 + phase * 180, 20 + phase * 90, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Spawn clearing: worn dirt where the survivor woke up — soft, not a
    // solid brown blob, with grass tufts growing back through it.
    const sc = proj(cam, WORLD.width / 2, WORLD.height / 2);
    ctx.fillStyle = 'rgba(138, 107, 72, 0.55)';
    ctx.beginPath();
    ctx.ellipse(sc.x, sc.y, 92, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(138, 107, 72, 0.35)';
    ctx.beginPath();
    ctx.ellipse(sc.x, sc.y, 60, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7fb35a';
    for (let i = 0; i < 8; i += 1) {
      ctx.fillRect(sc.x - 70 + hash(i, 5) * 140, sc.y - 24 + hash(i, 11) * 48, 6, 3);
    }
    for (let i = 0; i < 5; i += 1) {
      const tx = sc.x - 60 + hash(i, 17) * 120;
      const ty = sc.y - 18 + hash(i, 19) * 36;
      px(ctx, tx, ty - 6, 2, 6, '#8cc464');
      px(ctx, tx + 3, ty - 8, 2, 8, '#8cc464');
    }
  }

  // Pixel flame: stacked chunky rects, orange -> yellow -> white core,
  // wrapped in a soft warm halo so fire reads as light, not just paint.
  function drawFlame(ctx, x, y, size, flicker) {
    const s = size * flicker;
    const halo = ctx.createRadialGradient(x, y - 14 * s, 2, x, y - 14 * s, 44 * s);
    halo.addColorStop(0, 'rgba(255, 180, 80, 0.45)');
    halo.addColorStop(0.6, 'rgba(255, 140, 40, 0.16)');
    halo.addColorStop(1, 'rgba(255, 140, 40, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y - 14 * s, 44 * s, 0, Math.PI * 2);
    ctx.fill();
    px(ctx, x - 7 * s, y - 22 * s, 14 * s, 22 * s, '#ff7a1e');
    px(ctx, x - 5 * s, y - 30 * s, 10 * s, 20 * s, '#ff9a2e');
    px(ctx, x - 3 * s, y - 20 * s, 6 * s, 18 * s, '#ffd23f');
    px(ctx, x - 2 * s, y - 12 * s, 4 * s, 12 * s, '#fff3c9');
    // Fine-pixel flame detail: 2px tongues and embers inside the core.
    px(ctx, x - 4 * s, y - 32 * s, 2 * s, 4 * s, '#ffd23f');
    px(ctx, x + 2 * s, y - 28 * s, 2 * s, 3 * s, '#fff3c9');
    px(ctx, x - 1 * s, y - 8 * s, 2 * s, 2 * s, '#ffffff');
    px(ctx, x - 8 * s, y - 6 * s, 3 * s, 3 * s, '#ff9a2e');
    px(ctx, x + 6 * s, y - 10 * s, 3 * s, 3 * s, '#ffd23f');
  }

  // Rising ember sparks above a fire: deterministic (hash + elapsed), so
  // the same frame always shows the same sparks.
  function drawSparks(ctx, x, y, seed, elapsed) {
    for (let i = 0; i < 4; i += 1) {
      const cycle = (elapsed * 0.5 + hash(seed, i) * 2) % 2;
      const sx = x - 10 + hash(i, seed) * 20 + Math.sin(elapsed * 2 + i * 2.2) * 4;
      const sy = y - 34 - cycle * 34;
      ctx.globalAlpha = Math.max(0, 0.9 - cycle * 0.45);
      ctx.fillStyle = i % 2 ? '#ffd23f' : '#ff9a2e';
      ctx.fillRect(sx, sy, 3, 3);
    }
    ctx.globalAlpha = 1;
  }

  // --- Fine-pixel tree / rock / bush drawing (Terraria style) ---
  // The old tree was broken in a specific way: the trunk ran from the
  // ground up to 32px, but the canopy's bottom tier sat 20px ABOVE the
  // trunk's top, so the two halves read as separate objects — a thin
  // brown stick on the ground and a flat dark-green square floating
  // over it. A big outlineRect around the whole canopy then squared
  // it off into a bush/rock lookalike, there was no ground shadow, and
  // every zone used the same PALETTE leaf green. The fix: one connected
  // silhouette (every tier overlaps the one below by 2-3px, trunk
  // included), a violet ground shadow offset screen-right, zone
  // canopy colours, and 2-3px leaf pixels instead of 12-16px blocks.
  const TREE_CANOPY = {
    Meadow: { dark: '#1d5c26', base: '#2f8a3a', mid: '#4da33f', light: '#7ec850', hi: '#b5e853' },
    Wildwood: { dark: '#0f3d24', base: '#1f6b34', mid: '#2f7a3c', light: '#4da33f', hi: '#7ec850' },
    'Deep Isle': { dark: '#2a1633', base: '#5a2f5e', mid: '#8a4a7a', light: '#b55088', hi: '#d98ac0' },
  };
  function groundShadow(x, gy, rx, ry) {
    ctx.fillStyle = 'rgba(43, 16, 80, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x + 6, gy + 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // One stepped canopy tier: inset top row (light), full middle (base),
  // inset dark bottom row, plus 2px sun glints and leaf speckles — a
  // jagged pixel silhouette, never a smooth rounded square.
  function canopyTier(cx, top, w, h, dark, base, light, ox, seed) {
    const x0 = Math.round(cx - w / 2 + ox);
    px(ctx, x0 + 3, top, w - 6, 3, light);
    px(ctx, x0, top + 3, w, h - 5, base);
    px(ctx, x0 + 2, top + h - 2, w - 4, 2, dark);
    px(ctx, x0 + 2, top + 1, 2, 2, light);
    px(ctx, x0 + 5, top, 2, 2, '#ffffff');
    px(ctx, x0 + w - 8, top + 1, 2, 2, light);
    px(ctx, x0 + w - 5, top + h - 4, 2, 2, dark);
    // 2px leaf clusters: darker and lighter pixels inside the tier.
    for (let i = 0; i < 4; i += 1) {
      const lx = x0 + 3 + hash(seed, i * 3) * (w - 8);
      const ly = top + 4 + hash(i, seed) * (h - 8);
      px(ctx, lx, ly, 2, 2, i % 2 ? dark : light);
    }
  }

  function drawResource(state, cam, resource) {
    // 2.5D anchor: the projected ground point is the sprite's feet.
    // All heights are measured UP from it (gy), so trunk, canopy and
    // shadow share one anchor and can never separate.
    const p = proj(cam, resource.x, resource.y);
    const x = p.x;
    const gy = p.y;
    if (x < -80 || x > FIELD.width + 80 || gy < -90 || gy > FIELD.height + 80) return;
    // Plants sway in whole pixels at 8 fps: the phase is quantized, so
    // the canopy steps instead of sliding. Only the canopy sways; the
    // trunk and shadow stay planted, and the sway (±2px) is smaller
    // than the tier overlaps, so it can never detach the canopy.
    const stepT = Math.floor(state.elapsed * 8) / 8;
    const sway = Math.sin(stepT * 1.2 + resource.sway) * 2;
    const worn = resource.hits / resource.maxHits;
    if (resource.kind === 'tree') {
      const zone = zoneAt(resource.x, resource.y);
      const c = TREE_CANOPY[zone];
      const ox = Math.round(sway);
      // Ground shadow first, so the trunk stands on it.
      groundShadow(x, gy, 22, 7);
      // Trunk, 12px tall, 10px wide: dark right side, warm middle,
      // 2px sun highlight on the left, 2px bark dashes, root steps.
      px(ctx, x - 5, gy - 12, 10, 12, '#3a2410');
      px(ctx, x - 4, gy - 12, 7, 12, '#6b4a2f');
      px(ctx, x - 4, gy - 12, 2, 12, '#a67c52');
      px(ctx, x - 1, gy - 10, 2, 4, '#3a2410');
      px(ctx, x + 1, gy - 6, 2, 3, '#8a6b48');
      px(ctx, x - 7, gy - 2, 4, 2, '#4a3018');
      px(ctx, x + 3, gy - 2, 4, 2, '#4a3018');
      // Canopy: three stacked tiers + a tuft, total height 44px above
      // the ground. Each tier overlaps the one below by 2-3px and the
      // bottom tier overlaps the trunk top by 2px — one tree, no gap.
      // A chopped tree loses its tuft, then its top tier, and dulls.
      const dull = worn <= 0.34;
      const dark = dull ? '#4a5a2a' : c.dark;
      const base = dull ? '#6b7a3a' : c.base;
      const mid = dull ? '#7a8a3a' : c.mid;
      const light = dull ? '#8a9a4a' : c.light;
      canopyTier(x, gy - 24, 42, 14, dark, base, mid, ox, resource.x);
      canopyTier(x, gy - 32, 32, 11, dark, mid, light, ox, resource.y);
      if (resource.hits >= 2) canopyTier(x, gy - 40, 22, 10, dark, mid, light, ox, resource.x + resource.y);
      if (resource.hits >= 3) {
        px(ctx, x - 6 + ox, gy - 46, 12, 6, light);
        px(ctx, x - 4 + ox, gy - 46, 8, 2, c.hi);
        px(ctx, x - 2 + ox, gy - 44, 2, 2, '#ffffff');
      }
      // One falling leaf per tree, drifting down on a sine — cheap life.
      const leafPhase = (state.elapsed * 0.25 + hash(resource.x, resource.y)) % 1;
      ctx.globalAlpha = 0.85 * (1 - leafPhase);
      ctx.fillStyle = c.light;
      ctx.fillRect(x + Math.sin(state.elapsed * 1.8 + resource.sway) * 16 - 12, gy - 28 + leafPhase * 26, 3, 2);
      ctx.globalAlpha = 1;
      if (resource.hits < resource.maxHits) {
        ctx.fillStyle = '#fff';
        ctx.font = FONT_UI;
        ctx.textAlign = 'center';
        ctx.fillText(`${resource.hits}/${resource.maxHits}`, x, gy - 52);
      }
    } else if (resource.kind === 'rock') {
      // Faceted boulder, drawn in 2-3px faces instead of one grey
      // square with a box outline: a light top face, a mid left face,
      // a dark right face, a 2px crack and moss flecks.
      groundShadow(x, gy, 20, 6);
      px(ctx, x - 20, gy - 8, 40, 8, '#5a5a62');
      px(ctx, x - 20, gy - 8, 24, 8, '#8d8d94');
      px(ctx, x - 18, gy - 16, 36, 8, '#8d8d94');
      px(ctx, x - 18, gy - 16, 20, 8, '#a8a8b2');
      px(ctx, x - 14, gy - 22, 26, 6, '#c9c9d4');
      px(ctx, x - 14, gy - 22, 26, 2, '#e8e8f0');
      px(ctx, x - 12, gy - 22, 3, 2, '#ffffff');
      px(ctx, x - 2, gy - 20, 2, 12, '#5a5a62');
      px(ctx, x + 8, gy - 14, 2, 6, '#5a5a62');
      px(ctx, x - 10, gy - 24, 4, 2, '#4f9a45');
      px(ctx, x + 4, gy - 23, 3, 2, '#4f9a45');
      px(ctx, x - 18, gy - 9, 2, 2, '#c9c9d4');
      // Dark bottom edge: grounds the boulder on the grass instead of
      // letting it float on its own shadow.
      px(ctx, x - 20, gy - 2, 40, 2, '#3f3f46');
      if (resource.hits < resource.maxHits) {
        ctx.fillStyle = '#fff';
        ctx.font = FONT_UI;
        ctx.textAlign = 'center';
        ctx.fillText(`${resource.hits}/${resource.maxHits}`, x, gy - 30);
      }
    } else {
      // Berry bush: short and wide (22px tall, no trunk) so it can
      // never be mistaken for a tree — stepped leaf tiers with 2px
      // speckles and 4px berries with a 1px glint that catch the eye.
      const zone = zoneAt(resource.x, resource.y);
      const c = TREE_CANOPY[zone];
      groundShadow(x, gy, 16, 5);
      px(ctx, x - 18, gy - 9, 36, 9, c.dark);
      px(ctx, x - 19, gy - 16, 38, 8, c.base);
      px(ctx, x - 19, gy - 16, 38, 2, c.mid);
      px(ctx, x - 14, gy - 22, 28, 7, c.mid);
      px(ctx, x - 14, gy - 22, 28, 2, c.light);
      px(ctx, x - 12, gy - 21, 2, 2, c.hi);
      px(ctx, x + 8, gy - 20, 2, 2, c.light);
      for (let i = 0; i < 4; i += 1) {
        px(ctx, x - 14 + hash(resource.x, i) * 24, gy - 14 + hash(i, resource.y) * 6, 2, 2, i % 2 ? c.dark : c.light);
      }
      if (resource.hits > 0) {
        for (let i = 0; i < 5; i += 1) {
          const bx = x - 15 + hash(resource.x, i) * 28;
          const by = gy - 15 + hash(i, resource.y) * 12;
          const glint = 0.7 + 0.3 * Math.sin(state.elapsed * 3 + i * 2 + resource.x);
          ctx.globalAlpha = glint;
          px(ctx, bx, by, 4, 4, PALETTE.berry);
          px(ctx, bx, by, 1, 1, '#ff9ab0');
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  function drawStone(state, cam, stone) {
    const p = proj(cam, stone.x, stone.y);
    const x = p.x;
    const y = p.y - 20;
    if (x < -80 || x > FIELD.width + 80 || y < -80 || y > FIELD.height + 80) return;
    const glow = state.ember >= 50 ? 0.85 : 0.18;
    // Tall pixel menhir: stepped monolith with a ground shadow, a 2px
    // light left face, a dark right face, 2px cracks and moss flecks.
    groundShadow(x, p.y, 20, 6);
    px(ctx, x - 18, y - 52, 36, 72, '#4a4e58');
    px(ctx, x - 14, y - 52, 28, 72, '#5e636e');
    px(ctx, x - 14, y - 52, 3, 72, '#8a90a0');
    px(ctx, x - 16, y - 52, 32, 2, '#767b88');
    px(ctx, x - 18, y + 14, 36, 6, '#3f6b2f');
    px(ctx, x - 16, y + 14, 4, 2, '#6fbf5a');
    px(ctx, x + 8, y + 15, 3, 2, '#6fbf5a');
    px(ctx, x - 8, y - 52, 2, 18, '#3a3e46');
    px(ctx, x + 4, y - 30, 2, 10, '#3a3e46');
    px(ctx, x - 6, y - 44, 2, 2, '#767b88');
    outlineRect(ctx, x - 18, y - 52, 36, 72, 'rgba(20,20,26,0.8)', 1);
    // Rune glow: bright when the Ember is strong, faint when it starves.
    ctx.fillStyle = `rgba(127, 227, 255, ${glow.toFixed(2)})`;
    ctx.font = 'bold 16px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(stone.found ? '✦' : 'ᚱ', x, y - 12);
    if (glow > 0.5) {
      ctx.fillStyle = 'rgba(127, 227, 255, 0.25)';
      ctx.fillRect(x - 16, y - 30, 32, 26);
    }
    if (stone.found) {
      ctx.fillStyle = '#ffd23f';
      ctx.font = FONT_UI;
      ctx.fillText('read', x, y + 34);
    }
  }

  function drawStructure(state, cam, structure) {
    const p = proj(cam, structure.x, structure.y);
    const lift = structure.kind === 'bench' ? 18 : structure.kind === 'signal' ? 14 : structure.kind === 'campfire' ? 12 : structure.kind === 'trap' ? 4 : 16;
    const x = p.x;
    const y = p.y - lift;
    if (structure.kind === 'bench') {
      // The Keeper's Bench: plank table with wood grain, stone anvil, hammer.
      px(ctx, x - 32, y - 20, 64, 12, '#4a3018');
      px(ctx, x - 32, y - 20, 64, 12, '#8a6b48');
      px(ctx, x - 32, y - 17, 64, 2, '#6b4a2f');
      px(ctx, x - 28, y - 8, 7, 26, '#5a3a22');
      px(ctx, x + 21, y - 8, 7, 26, '#5a3a22');
      px(ctx, x - 10, y - 34, 20, 14, '#6e6e75');
      px(ctx, x - 8, y - 34, 16, 5, '#a8a8b2');
      px(ctx, x + 12, y - 30, 12, 4, '#8a6b48');
      px(ctx, x + 20, y - 34, 5, 8, '#b9b9c2');
      outlineRect(ctx, x - 32, y - 20, 64, 12, 'rgba(20,14,8,0.7)', 1);
      ctx.fillStyle = '#ffd23f';
      ctx.font = FONT_UI;
      ctx.textAlign = 'center';
      ctx.fillText('BENCH', x, y + 34);
      return;
    }
    if (structure.kind === 'signal') {
      // A tall cairn with a great flame: the way off the island.
      px(ctx, x - 32, y - 2, 64, 16, '#5a5a62');
      px(ctx, x - 26, y - 16, 52, 14, '#6e6e75');
      px(ctx, x - 18, y - 28, 36, 12, PALETTE.rock);
      px(ctx, x - 10, y - 36, 20, 8, '#a8a8b2');
      outlineRect(ctx, x - 32, y - 36, 64, 50, 'rgba(30,30,36,0.7)', 1);
      const flicker = 1 + Math.sin(state.elapsed * 9 + structure.x) * 0.12;
      drawFlame(ctx, x, y - 30, 1.6, flicker);
      drawSparks(ctx, x, y - 30, structure.x, state.elapsed);
      ctx.fillStyle = '#ffd23f';
      ctx.font = FONT_UI;
      ctx.textAlign = 'center';
      ctx.fillText('SIGNAL', x, y + 32);
      return;
    }
    if (structure.kind === 'trap') {
      // Spike trap: a pit of sharpened stakes — the Forest-style base
      // defence. It springs once when a wolf steps on it.
      px(ctx, x - 20, y - 2, 40, 6, '#3a2a18');
      px(ctx, x - 20, y - 2, 40, 6, '#5a3a22');
      for (let i = 0; i < 5; i += 1) {
        const sx = x - 16 + i * 8;
        px(ctx, sx, y - 16, 4, 14, '#c9c9d4');
        px(ctx, sx + 1, y - 16, 2, 4, '#ffffff');
      }
      outlineRect(ctx, x - 20, y - 16, 40, 20, 'rgba(20,14,8,0.7)', 1);
      return;
    }
    if (structure.kind === 'campfire') {
      // Stone ring (6px stones, 2px light tops), crossed logs with
      // 2px grain, layered pixel flame.
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        px(ctx, x + Math.cos(a) * 26 - 3, y + 8 + Math.sin(a) * 10 - 3, 6, 6, i % 2 ? '#8d8d94' : '#6e6e75');
        px(ctx, x + Math.cos(a) * 26 - 3, y + 8 + Math.sin(a) * 10 - 3, 6, 2, '#b9b9c2');
      }
      px(ctx, x - 22, y + 4, 44, 6, '#4a3018');
      px(ctx, x - 22, y + 8, 44, 6, '#6b4a2f');
      px(ctx, x - 18, y + 5, 10, 2, '#8a6b48');
      px(ctx, x + 6, y + 9, 10, 2, '#8a6b48');
      const flicker = 1 + Math.sin(state.elapsed * 9 + structure.x) * 0.12 + Math.sin(state.elapsed * 23) * 0.06;
      drawFlame(ctx, x, y + 6, 1.15, flicker);
      drawSparks(ctx, x, y + 6, structure.x, state.elapsed);
      // Campfire glow ring: a pulsing warm ring around the stone circle.
      const ringPulse = 0.16 + 0.09 * Math.sin(state.elapsed * 3 + structure.x);
      ctx.strokeStyle = `rgba(255, 180, 80, ${ringPulse.toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y + 8, 36, 17, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Smoke wisps: three grey puffs rising off the fire on a slow
      // deterministic cycle — they grow and thin as they climb, then loop.
      for (let i = 0; i < 3; i += 1) {
        const cycle = (state.elapsed * 0.35 + hash(structure.x, i) * 1.4) % 1.4;
        const smx = x - 6 + i * 6 + Math.sin(state.elapsed * 1.2 + i * 2.4) * 4 + cycle * 5;
        const smy = y - 24 - cycle * 26;
        const ssize = 5 + cycle * 4;
        ctx.globalAlpha = Math.max(0, 0.16 * (1 - cycle / 1.4));
        ctx.fillStyle = '#b9b9c2';
        ctx.fillRect(smx - ssize / 2, smy - ssize / 2, ssize, ssize);
      }
      ctx.globalAlpha = 1;
    } else {
      // Shelter: pixel log lean-to with thatch lines and a dark doorway.
      px(ctx, x - 38, y - 28, 76, 10, '#4a3018');
      px(ctx, x - 38, y - 28, 76, 10, '#6b4a2f');
      px(ctx, x - 38, y - 18, 76, 34, '#2f5b2f');
      px(ctx, x - 38, y - 18, 76, 8, '#3f6b2f');
      px(ctx, x - 30, y - 10, 60, 4, '#2a4a26');
      px(ctx, x - 22, y - 2, 44, 18, '#8a6b48');
      px(ctx, x - 8, y - 2, 16, 18, '#241608');
      px(ctx, x - 22, y + 12, 44, 4, '#6b4a2f');
      outlineRect(ctx, x - 38, y - 28, 76, 44, 'rgba(20,30,16,0.7)', 1);
    }
  }

  function drawWolf(state, cam, wolf) {
    const p = proj(cam, wolf.x, wolf.y);
    const x = p.x;
    const y = p.y;
    // The Grey Alpha is a third bigger, darker, and marked with a gold α.
    const scale = wolf.alpha ? 1.35 : 1;
    const runPhase = state.elapsed * 14 + wolf.x * 0.1;
    const run = Math.sin(runPhase) * 3.5;
    // Run cycle: the body bobs on the stride and the tail wags — a wolf
    // at full run stretches and compresses with every step.
    const bob = Math.abs(Math.cos(runPhase)) * -2.5;
    const dir = wolf.facing || 1;
    const body = wolf.alpha ? '#3a3f4a' : PALETTE.wolf;
    const dark = wolf.alpha ? '#2a2e38' : PALETTE.wolfDark;
    const wag = Math.sin(state.elapsed * 6 + wolf.x * 0.2) * 3;
    // Legs, animated.
    px(ctx, x - 16 * scale, y + 8 + run, 5, 10, dark);
    px(ctx, x - 4 * scale, y + 8 - run, 5, 10, dark);
    px(ctx, x + 8 * scale, y + 8 + run, 5, 10, dark);
    px(ctx, x + 18 * scale, y + 8 - run, 5, 10, dark);
    // Shadow, body, back highlight. Violet, cast screen-right.
    ctx.fillStyle = 'rgba(43, 16, 80, 0.38)';
    ctx.beginPath();
    ctx.ellipse(x + 6, y + 18, 22 * scale, 6 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    px(ctx, x - 24 * scale, y - 8 + bob, 48 * scale, 18 * scale, dark);
    px(ctx, x - 24 * scale, y - 8 + bob, 48 * scale, 18 * scale, body);
    px(ctx, x - 20 * scale, y - 8 + bob, 40 * scale, 5, wolf.alpha ? '#6a707c' : '#8b90a0');
    // Tail, wagging as it runs.
    px(ctx, x - dir * 24 * scale - 8, y - 12 + bob + wag, 12, 6, dark);
    // Head: blocky snout, ears, glowing eyes. The eyes glow so a wolf
    // reads in the dark — two red dots before you see the body.
    px(ctx, x + dir * 20 * scale - 7, y - 16 + bob, 16, 14, body);
    px(ctx, x + dir * 20 * scale + (dir > 0 ? 6 : -12), y - 10 + bob, 8, 6, dark);
    px(ctx, x + dir * 16 * scale - 2, y - 26 + bob, 6, 10, body);
    px(ctx, x + dir * 24 * scale - 2, y - 26 + bob, 6, 10, body);
    px(ctx, x + dir * 16 * scale, y - 24 + bob, 3, 5, '#e8b0c0');
    const eyeGlow = ctx.createRadialGradient(x + dir * 26 * scale, y - 11 + bob, 0, x + dir * 26 * scale, y - 11 + bob, 7);
    eyeGlow.addColorStop(0, wolf.tamed ? 'rgba(255, 210, 63, 0.9)' : 'rgba(255, 90, 60, 0.9)');
    eyeGlow.addColorStop(1, 'rgba(255, 90, 60, 0)');
    ctx.fillStyle = eyeGlow;
    ctx.beginPath();
    ctx.arc(x + dir * 26 * scale, y - 11 + bob, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = wolf.tamed ? '#ffd23f' : '#ff5a3c';
    ctx.fillRect(x + dir * 26 * scale - 1, y - 12 + bob, 3, 3);
    // Watching wolves: eyes in the treeline. Two bright dots and a
    // question mark — you see them before they hunt.
    if (wolf.watching) {
      ctx.fillStyle = '#ff5a3c';
      ctx.font = 'bold 16px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('?', x, y - 40 + bob);
      ctx.fillStyle = 'rgba(255, 90, 60, 0.9)';
      ctx.fillRect(x - 8, y - 14 + bob, 3, 3);
      ctx.fillRect(x + 5, y - 14 + bob, 3, 3);
    }
    if (wolf.alpha) {
      // Scar across the flank.
      px(ctx, x - 6 * scale, y - 6 + bob, 3, 12, '#c94f4f');
      ctx.fillStyle = '#ffd23f';
      ctx.font = 'bold 15px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('α', x, y - 36 + bob);
    }
    if (wolf.tamed) {
      // A friend wears gold: a collar, and a heart over its head.
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + dir * 10 - 4, y - 2 + bob, 9, 9);
      ctx.fillStyle = '#ffd23f';
      ctx.font = FONT_UI;
      ctx.textAlign = 'center';
      ctx.fillText('♥', x, y - 32 + bob);
    }
    // Health bar when hurt.
    const maxHealth = wolf.maxHealth || 60;
    // Hit flash: a health drop since last frame starts a short white
    // blink over the body — the swing you just landed, made visible.
    let flash = wolfFlash.get(wolf);
    if (!flash) {
      flash = { hp: wolf.health, until: 0 };
      wolfFlash.set(wolf, flash);
    } else {
      if (wolf.health < flash.hp) flash.until = state.elapsed + 0.18;
      flash.hp = wolf.health;
    }
    if (state.elapsed < flash.until) {
      const remain = (flash.until - state.elapsed) / 0.18;
      ctx.globalAlpha = 0.65 * remain;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 26 * scale, y - 27 + bob, 56 * scale, 46 * scale);
      ctx.globalAlpha = 1;
    }
    if (wolf.health < maxHealth) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x - 18, y - 32, 36, 5);
      ctx.fillStyle = '#e5534b';
      ctx.fillRect(x - 18, y - 32, 36 * (wolf.health / maxHealth), 5);
    }
  }

  function drawPlayer(state, cam) {
    const player = state.player;
    const p = proj(cam, player.x, player.y);
    const x = p.x;
    const y = p.y;
    // Walk cycle: the whole body bobs on the step, boots alternate, and
    // the lantern swings against the stride — a still sprite reads dead.
    const walkPhase = state.elapsed * 12;
    const walk = player.moving ? Math.sin(walkPhase) * 3 : 0;
    const bob = player.moving ? -Math.abs(Math.cos(walkPhase)) * 3 : Math.sin(state.elapsed * 2) * 1;
    const cloak = state.gear && state.gear.cloak;
    // Shadow: violet-tinted and cast hard to the screen-right (pixel-plays
    // rule — shadows drift to violet, lights to warm yellow).
    ctx.fillStyle = 'rgba(43, 16, 80, 0.38)';
    ctx.beginPath();
    ctx.ellipse(x + 6, y + 16, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Boots.
    px(ctx, x - 9 + walk * 0.5, y + 10, 8, 6, '#3a2a18');
    px(ctx, x + 1 - walk * 0.5, y + 10, 8, 6, '#3a2a18');
    // Cloak body: chunky, outlined, gold trim when the Thorn Cloak is crafted.
    // A dark rim around the whole figure keeps the player readable at night.
    px(ctx, x - 14, y - 25 + bob, 28, 38, '#241608');
    px(ctx, x - 13, y - 24 + bob, 26, 36, '#8a4a12');
    px(ctx, x - 11, y - 24 + bob, 22, 36, PALETTE.playerCloak);
    px(ctx, x - 11, y - 24 + bob, 22, 6, '#e88a3a');
    px(ctx, x - 11, y + 0 + bob, 22, 4, '#6b3a10');
    px(ctx, x - 11, y + 0 + bob, 4, 4, '#ffd23f');
    if (cloak) {
      px(ctx, x - 11, y + 10 + bob, 22, 3, '#ffd23f');
      px(ctx, x - 13, y - 24 + bob, 3, 36, '#7a9a4a');
      px(ctx, x + 10, y - 24 + bob, 3, 36, '#7a9a4a');
    }
    // Hood and face.
    px(ctx, x - 12, y - 39 + bob, 24, 18, '#241608');
    px(ctx, x - 11, y - 38 + bob, 22, 16, '#8a4a12');
    px(ctx, x - 9, y - 38 + bob, 18, 16, '#b85f1e');
    px(ctx, x - 6 + player.facing * 2, y - 34 + bob, 12, 10, PALETTE.playerSkin);
    px(ctx, x - 2 + player.facing * 3, y - 31 + bob, 2, 2, '#1a140e');
    px(ctx, x + 3 + player.facing * 3, y - 31 + bob, 2, 2, '#1a140e');
    // Lantern in the hand: swings against the stride, warm core, halo at night.
    const lx = x + player.facing * 18;
    const ly = y + 2 - walk * 0.6;
    px(ctx, lx - 4, ly - 6, 8, 12, '#3a2a18');
    px(ctx, lx - 3, ly - 4, 6, 8, '#ffd23f');
    px(ctx, lx - 4, ly - 8, 8, 3, '#8a6b48');
    // A crafted Ember Hatchet rides on the back: a handle and a grey head.
    if (state.gear && state.gear.hatchet) {
      px(ctx, x - player.facing * 10 - 2, y - 22 + bob, 4, 22, '#6b4a2f');
      px(ctx, x - player.facing * 20 - 2, y - 28 + bob, 10, 8, '#b9b9c2');
      px(ctx, x - player.facing * 20 - 2, y - 28 + bob, 10, 3, '#e8e8f0');
    }
    // Swing arc when attacking / gathering.
    if (player.swing > 0) {
      const progress = 1 - player.swing / PLAYER.attackCooldown;
      const angle = player.swingAngle - 0.9 + progress * 1.8;
      ctx.strokeStyle = 'rgba(255, 240, 180, 0.9)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 46, angle - 0.4, angle + 0.4);
      ctx.stroke();
    }
    if (player.hurt > 0) {
      // Hurt flash: red ring plus a white blink over the body.
      ctx.strokeStyle = 'rgba(229, 83, 75, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = Math.max(0, player.hurt) * 0.8;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 13, y - 38 + bob, 26, 50);
      ctx.globalAlpha = 1;
    }
  }

  function drawNight(state, cam) {
    const t = state.timeOfDay;
    let darkness = 0;
    if (t >= NIGHT_START && t < NIGHT_END) {
      const mid = (NIGHT_START + NIGHT_END) / 2;
      // Night never goes pitch black: the moon keeps the island readable
      // and the player is never lost in black.
      darkness = t < mid ? 0.26 + ((t - NIGHT_START) / (mid - NIGHT_START)) * 0.3 : 0.56 - ((t - mid) / (NIGHT_END - mid)) * 0.3;
    } else if (t >= NIGHT_START - 0.05) {
      // Dusk ramp: the dark eases in over the last 6 seconds before night
      // instead of popping from 0 to 0.26 in one frame at NIGHT_START.
      darkness = 0.26 * ((t - (NIGHT_START - 0.05)) / 0.05);
    } else if (t >= NIGHT_END) {
      darkness = Math.max(0, 0.26 - (t - NIGHT_END) * 2);
    } else if (t < 0.06) {
      darkness = 0.1 - t * 1.2;
    }
    // A starving Ember lets the dark press closer.
    const ember = state.ember ?? 80;
    darkness = Math.min(0.72, darkness + (1 - ember / 100) * 0.18);
    if (darkness <= 0.01) return;
    ctx.fillStyle = `rgba(6, 10, 28, ${darkness.toFixed(3)})`;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Cool moonlight over the dark: a faint blue wash so terrain, trees
    // and wolves stay readable instead of sinking into black.
    if (darkness > 0.2) {
      ctx.fillStyle = `rgba(120, 150, 255, ${(0.05 + darkness * 0.06).toFixed(3)})`;
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    }
    // Warm light pools around the player and every campfire. The player's
    // light is the living Ember: bright when fed, a guttering stub when starved.
    ctx.globalCompositeOperation = 'lighter';
    const flick = 1 + Math.sin(state.elapsed * 7) * 0.04 + Math.sin(state.elapsed * 17) * 0.02;
    // An Ember Torch widens the light: the lantern burns further.
    const torchBoost = state.gear && state.gear.torch ? 1.3 : 1;
    const pp = proj(cam, state.player.x, state.player.y);
    const lights = [{ x: pp.x, y: pp.y, r: Math.round((150 + ember * 1.1) * flick * torchBoost), a: 0.26 }];
    for (const structure of state.structures) {
      const sp = proj(cam, structure.x, structure.y);
      if (structure.kind === 'campfire') {
        lights.push({ x: sp.x, y: sp.y, r: Math.round(270 * flick), a: 0.32 });
      } else if (structure.kind === 'signal') {
        lights.push({ x: sp.x, y: sp.y, r: Math.round(380 * flick), a: 0.4 });
      }
    }
    for (const light of lights) {
      // Three-stop falloff: a hot core, a warm middle, then a soft edge.
      const gradient = ctx.createRadialGradient(light.x, light.y, 8, light.x, light.y, light.r);
      gradient.addColorStop(0, `rgba(255, 214, 130, ${light.a})`);
      gradient.addColorStop(0.45, `rgba(255, 180, 80, ${(light.a * 0.7).toFixed(3)})`);
      gradient.addColorStop(0.8, `rgba(255, 160, 60, ${(light.a * 0.25).toFixed(3)})`);
      gradient.addColorStop(1, 'rgba(255, 180, 80, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(light.x, light.y, light.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    // Pixel stars at night, twinkling.
    if (darkness > 0.3) {
      for (let i = 0; i < 60; i += 1) {
        const tw = 0.5 + 0.5 * Math.sin(state.elapsed * 3 + i * 2.4);
        ctx.fillStyle = `rgba(255,255,255,${((darkness - 0.3) * 1.4 * tw).toFixed(2)})`;
        const sx = hash(i, 7) * FIELD.width;
        const sy = hash(i, 13) * 260;
        ctx.fillRect(sx, sy, 3, 3);
      }
      // A pixel moon, between the day dial and the inventory, with a soft
      // halo — the night's own lamp. (Placed clear of both HUD panels.)
      const mx = FIELD.width - 400;
      const my = 84;
      const moonGlow = ctx.createRadialGradient(mx, my, 4, mx, my, 60);
      moonGlow.addColorStop(0, 'rgba(220, 230, 255, 0.35)');
      moonGlow.addColorStop(1, 'rgba(220, 230, 255, 0)');
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(mx, my, 60, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8eefc';
      ctx.beginPath();
      ctx.arc(mx, my, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c8d4f0';
      ctx.fillRect(mx - 8, my - 4, 8, 6);
      ctx.fillRect(mx + 4, my + 6, 6, 5);
    }
    // Fireflies drift over the Wildwood at night.
    if (darkness > 0.25) {
      for (let i = 0; i < 8; i += 1) {
        const fx = (hash(i, 21) * FIELD.width + Math.sin(state.elapsed * 0.7 + i * 2) * 30) % FIELD.width;
        const fy = 200 + hash(i, 33) * 300 + Math.cos(state.elapsed * 0.9 + i) * 20;
        ctx.fillStyle = `rgba(180,255,140,${(0.4 + 0.4 * Math.sin(state.elapsed * 4 + i)).toFixed(2)})`;
        ctx.fillRect(fx, fy, 3, 3);
      }
    }
  }

  function drawHud(state, screen, best) {
    const player = state.player;
    const inv = player.inventory;
    // Top-left vitals, plus the living Ember, the memories found — and
    // Sanity, the Don't Starve meter: darkness and monsters drain it,
    // firelight and food restore it.
    panel(ctx, 14, 12, 250, 166);
    drawBar(ctx, 24, 22, 200, 18, player.health / PLAYER.maxHealth, PALETTE.health, '♥', `${Math.ceil(player.health)}`);
    drawBar(ctx, 24, 48, 200, 18, player.hunger / PLAYER.maxHunger, PALETTE.hunger, '🍖', `${Math.ceil(player.hunger)}`);
    drawBar(ctx, 24, 74, 200, 18, player.stamina / PLAYER.maxStamina, PALETTE.stamina, '⚡', `${Math.ceil(player.stamina)}`);
    drawBar(ctx, 24, 100, 200, 18, (state.ember ?? 80) / 100, '#ffd23f', '🔥', `${Math.ceil(state.ember ?? 80)}`);
    // Low Ember pulses gold around its bar — feed it before it gutters.
    if ((state.ember ?? 80) < 30) {
      const ep = 0.5 + 0.5 * Math.sin(state.elapsed * 6);
      ctx.strokeStyle = `rgba(255, 210, 63, ${(0.35 + 0.45 * ep).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(22, 98, 204, 22);
    }
    drawBar(ctx, 24, 126, 200, 18, (state.sanity ?? 100) / 100, '#b78ae8', '🧠', `${Math.ceil(state.sanity ?? 100)}`);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = FONT_UI;
    ctx.textAlign = 'left';
    ctx.fillText(`Score ${state.score}`, 24, 158);
    ctx.fillText(`Best ${best}`, 108, 158);
    ctx.fillStyle = '#7fe3ff';
    ctx.fillText(`✦ ${state.fragments ?? 0}/5`, 186, 158);

    // Goals checklist, under the vitals: the next thing to do, always visible.
    const quests = state.quests || [];
    const questsDone = quests.filter((q) => q.done).length;
    const todo = quests.filter((q) => !q.done).slice(0, 3);
    const panelH = 26 + todo.length * 18 + (todo.length === 0 ? 18 : 0);
    panel(ctx, 14, 186, 250, panelH);
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 13px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`Goals ${questsDone}/${quests.length}`, 24, 204);
    ctx.font = FONT_UI;
    if (todo.length === 0) {
      ctx.fillStyle = '#7fe3ff';
      ctx.fillText('✓ All goals done — signal for home!', 24, 222);
    } else {
      todo.forEach((quest, i) => {
        ctx.fillStyle = PALETTE.hudText;
        ctx.fillText(`○ ${quest.label}`, 24, 222 + i * 18);
      });
    }

    // Starter quest: the 3-step hook (gather -> campfire -> survive night),
    // always on screen until all three are checked off. The panel is sized
    // for ALL three lines, done or not, so nothing is ever clipped.
    const starter = (state.starterQuests || []).filter((q) => !q.done);
    const starterDone = (state.starterQuests || []).filter((q) => q.done).length;
    if (state.starterQuests && starter.length > 0) {
      const sy = 186 + panelH + 8;
      panel(ctx, 14, sy, 250, 30 + state.starterQuests.length * 18, 'rgba(217, 123, 46, 0.85)');
      ctx.fillStyle = '#ffe9c9';
      ctx.font = 'bold 13px "Courier New", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`▶ Start here ${starterDone}/3`, 24, sy + 18);
      ctx.font = FONT_UI;
      (state.starterQuests || []).forEach((quest, i) => {
        ctx.fillStyle = quest.done ? '#7ec850' : '#ffffff';
        ctx.fillText(`${quest.done ? '✓' : '○'} ${quest.label}`, 24, sy + 36 + i * 18);
      });
    }

    // Top-centre stack (R-3): the day dial owns y 12..56 and everything
    // below it shares one centred column, so each banner takes the next
    // free slot instead of all sitting at y=64. Slot 1 (y=64): the
    // defence banner or the signal hint (mutually exclusive). Slot 2:
    // the message when a banner is up, else the message itself takes
    // slot 1. Slot 3 (y=136): the wave / dawn banner when the message
    // was pushed down to slot 2. topStackDeep records a banner actually
    // rendered at y=136 so the low-health / low-sanity lines below can
    // step down clear of it.
    const msgVisible = state.messageTimer > 0 && state.message;
    const topBannerUp = Boolean(state.defence || state.signalHint);
    const msgY = topBannerUp ? 100 : 64;
    const waveY = (topBannerUp && msgVisible) ? 136 : 100;
    let topStackDeep = false;

    // Night wave banner (Don't Starve): the count of the pack hunting
    // tonight, shown as night falls. Prefers the world's banner when it
    // set one; otherwise computes it from the wolves on the field.
    const night = state.timeOfDay >= NIGHT_START && state.timeOfDay < NIGHT_END;
    if (screen === SCREEN_PLAY) {
      let waveText = null;
      if (state.waveBanner && (state.waveBannerTimer ?? 0) > 0) waveText = state.waveBanner;
      else if (night && state.timeOfDay < NIGHT_START + 0.06 && state.wolves.length > 0) {
        waveText = `Night ${state.day} — ${state.wolves.length} ${state.wolves.length === 1 ? 'wolf' : 'wolves'} hunt`;
      }
      if (waveText) {
        if (waveY === 136) topStackDeep = true;
        ctx.font = 'bold 15px "Courier New", monospace';
        const ww = ctx.measureText(waveText).width + 36;
        panel(ctx, FIELD.width / 2 - ww / 2, waveY, ww, 30, 'rgba(40, 20, 60, 0.9)');
        ctx.fillStyle = '#d9b8ff';
        ctx.textAlign = 'center';
        ctx.fillText(waveText, FIELD.width / 2, waveY + 19);
      }
    }

    // Dawn summary (Stardew): what the night cost and earned, plus the
    // next goal — the "one more day" beat. Shown while its timer runs,
    // or early on a morning after the first night.
    if (screen === SCREEN_PLAY && state.dawnSummary
      && ((state.dawnSummaryTimer ?? 0) > 0 || (state.day > 1 && state.timeOfDay < 0.15))) {
      if (waveY === 136) topStackDeep = true;
      ctx.font = '13px "Courier New", monospace';
      const dw2 = ctx.measureText(state.dawnSummary).width + 36;
      panel(ctx, FIELD.width / 2 - dw2 / 2, waveY, dw2, 28, 'rgba(20, 26, 18, 0.85)');
      ctx.fillStyle = '#ffd23f';
      ctx.textAlign = 'center';
      ctx.fillText(state.dawnSummary, FIELD.width / 2, waveY + 18);
    }

    // Top-centre day / time dial, with the island zone you are standing in.
    panel(ctx, FIELD.width / 2 - 130, 12, 260, 44);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = FONT_UI_BIG;
    ctx.textAlign = 'center';
    ctx.fillText(`Day ${state.day}  ${night ? '☾ Night' : 'Daytime'} · ${state.zone || 'Meadow'}`, FIELD.width / 2, 30);
    ctx.fillStyle = '#3a3f35';
    ctx.fillRect(FIELD.width / 2 - 110, 40, 220, 6);
    ctx.fillStyle = night ? '#7a86c8' : '#ffd23f';
    ctx.fillRect(FIELD.width / 2 - 110, 40, 220 * state.timeOfDay, 6);

    // Top-right inventory: chunky slots, Terraria-inventory style.
    // A Grey Pelt (dropped by the Grey Alpha) is the boss-gate material
    // for the Thorn Cloak and the Ember Torch — it gets its own slot.
    panel(ctx, FIELD.width - 264, 12, 250, 142);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 13px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Inventory', FIELD.width - 252, 30);
    const slots = [
      ['🪵 Wood', inv.wood],
      ['🪨 Stone', inv.stone],
      ['🫐 Berry', inv.berry],
      ['🌿 Fibre', inv.fiber],
      ['🦴 Pelt', inv.pelt || 0],
    ];
    ctx.font = FONT_UI;
    slots.forEach((slot, i) => {
      const sx = FIELD.width - 252 + (i % 2) * 122;
      const sy = 50 + Math.floor(i / 2) * 26;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(sx - 4, sy - 13, 112, 20);
      ctx.fillStyle = PALETTE.hudText;
      ctx.fillText(`${slot[0]} × ${slot[1]}`, sx, sy);
    });
    // Crafted gear: what the workbench has made for you so far.
    const gear = state.gear || { hatchet: false, cloak: false };
    ctx.fillStyle = gear.hatchet ? '#ffd23f' : PALETTE.hudMuted;
    ctx.fillText(`🪓 Hatchet ${gear.hatchet ? '✓' : '—'}`, FIELD.width - 252, 126);
    ctx.fillStyle = gear.cloak ? '#ffd23f' : PALETTE.hudMuted;
    ctx.fillText(`🧥 Cloak ${gear.cloak ? '✓' : '—'}`, FIELD.width - 130, 126);
    ctx.fillStyle = gear.torch ? '#ffd23f' : PALETTE.hudMuted;
    ctx.fillText(`🔦 Torch ${gear.torch ? '✓' : '—'}`, FIELD.width - 252, 146);

    // Bottom-left build buttons. Signal needs 3 memories read first.
    // A spike trap (8) is the Forest-style base defence: 3 wood, 2 stone.
    const hasBench = state.structures.some((s) => s.kind === 'bench');
    let benchHintLines = 1;
    const traps = state.structures.filter((s) => s.kind === 'trap').length;
    const buttons = [
      { key: '1', label: '🔥 Campfire', cost: '5 wood · 3 stone', ok: inv.wood >= 5 && inv.stone >= 3 },
      { key: '2', label: '⛺ Shelter', cost: '8 wood · 4 fibre', ok: inv.wood >= 8 && inv.fiber >= 4 },
      { key: '4', label: '📡 Signal', cost: `10 wood · 5 stone ✦${state.fragments ?? 0}/3`, ok: inv.wood >= 10 && inv.stone >= 5 && (state.fragments ?? 0) >= 3 },
      { key: '3', label: '🛠 Bench', cost: '6 wood · 4 stone', ok: inv.wood >= 6 && inv.stone >= 4 && !hasBench },
      { key: 'E', label: '🫐 Eat berry', cost: `${inv.berry} in pack`, ok: inv.berry > 0 },
      { key: '8', label: '🪤 Spike trap', cost: `3 wood · 2 stone · ${traps}/3`, ok: inv.wood >= 3 && inv.stone >= 2 && traps < 3 },
    ];
    buttons.forEach((button, i) => {
      // 148px wide (was 124): the trap cost "3 wood · 2 stone · 0/3"
      // is 132px at 10px Courier and used to run past the button's
      // right edge; the signal cost was equally tight. The row now ends
      // at x=922, still well clear of the minimap panel (x=1086).
      const bx = 14 + i * 152;
      const by = FIELD.height - 56;
      panel(ctx, bx, by, 148, 42, button.ok ? 'rgba(217, 123, 46, 0.92)' : PALETTE.hudPanel);
      ctx.fillStyle = '#ffffff';
      ctx.font = FONT_UI;
      ctx.textAlign = 'left';
      ctx.fillText(`[${button.key}] ${button.label}`, bx + 8, by + 17);
      ctx.font = '10px "Courier New", monospace';
      ctx.fillStyle = button.ok ? '#ffe9c9' : PALETTE.hudMuted;
      ctx.fillText(button.cost, bx + 8, by + 33);
    });
    // Cooking hint (Zelda): stand by your campfire with 2 berries and
    // press C — a cooked meal beats raw berries (+80 hunger, +12 health,
    // +12 sanity, matching cookMeal in world.js).
    const nearFire = state.structures.some((s) => s.kind === 'campfire'
      && Math.hypot(player.x - s.x, player.y - s.y) < 170);
    if (nearFire && inv.berry >= 2 && !hasBench) {
      panel(ctx, 14, FIELD.height - 96, 600, 26);
      ctx.fillStyle = '#ffd23f';
      ctx.font = FONT_UI;
      ctx.textAlign = 'left';
      ctx.fillText('By the fire: [C] Cook a meal — 2 berries → +80 hunger, +12 health, +12 sanity', 24, FIELD.height - 79);
    }
    // Crafting hint: stand at the bench and press 5 / 6 — and 7 for the
    // Ember Torch once the Hatchet is crafted (tech-tree tier 2). The
    // costs name the Grey Pelt the cloak and torch really need: the old
    // hint said "6 fibre · 2 stone" / "3 wood · 2 stone" with no pelt,
    // so the craft failed with a message naming a cost the HUD hid.
    // The cooking hint used to vanish once a bench existed (both hints
    // shared one panel slot); now it is a second line in this panel.
    if (hasBench) {
      const nearBench = state.structures.some((s) => s.kind === 'bench'
        && Math.hypot(player.x - s.x, player.y - s.y) < 140);
      // One line per hint, panel grown to fit them all: the torch gets
      // its own line (it never fit on the hatchet/cloak line) and the
      // cooking line sits inside the panel, never below it.
      const lines = ['At the bench: [5] Hatchet 4 wood · 2 stone · [6] Cloak 6 fibre · 2 stone · 1 pelt'];
      if (state.gear && state.gear.hatchet && !state.gear.torch) lines.push('[7] Torch 3 wood · 2 stone · 1 pelt');
      if (nearFire && inv.berry >= 2) lines.push('[C] Cook a meal by the fire — 2 berries → +80 hunger, +12 health, +12 sanity');
      benchHintLines = lines.length;
      const panelY = FIELD.height - 96 - 18 * (lines.length - 1);
      panel(ctx, 14, panelY, 640, 26 + 18 * (lines.length - 1));
      ctx.font = FONT_UI;
      ctx.textAlign = 'left';
      const cookLine = nearFire && inv.berry >= 2 ? lines.length - 1 : -1;
      lines.forEach((line, i) => {
        ctx.fillStyle = (i === cookLine || nearBench) ? '#ffd23f' : PALETTE.hudMuted;
        ctx.fillText(line, 24, panelY + 17 + i * 18);
      });
    }

    // Message line — slot 1 (y=64) on its own, slot 2 (y=100) when the
    // defence banner or signal hint occupies slot 1 (see top-centre
    // stack above); the wave / dawn banner drops to slot 3 in that case.
    if (msgVisible) {
      ctx.font = FONT_UI;
      const width = ctx.measureText(state.message).width + 28;
      panel(ctx, FIELD.width / 2 - width / 2, msgY, width, 28);
      ctx.fillStyle = PALETTE.hudText;
      ctx.textAlign = 'center';
      ctx.fillText(state.message, FIELD.width / 2, msgY + 18);
    }

    // Minimap, bottom-right — the island diamond in the same zone colours
    // as the main view (Tanks of Freedom rule: one minimap palette per
    // tileset). Drawn from the live world state every frame, never a cached
    // copy, so a collected stone or a built signal vanishes / appears
    // instantly. Fog of war: unrevealed ground stays dark and markers
    // hide until their tile is revealed. Toggle with M.
    const mapW = 180;
    const mapH = 112;
    const mapX = FIELD.width - mapW - 14;
    const mapY = FIELD.height - mapH - 14;
    if (!minimapOn) {
      panel(ctx, FIELD.width - 158, FIELD.height - 40, 144, 26);
      ctx.fillStyle = PALETTE.hudMuted;
      ctx.font = '11px "Courier New", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('Map off — press M', FIELD.width - 148, FIELD.height - 23);
    } else {
      panel(ctx, mapX - 6, mapY - 6, mapW + 12, mapH + 12);
      const mx = (wx) => mapX + (wx / WORLD.width) * mapW;
      const my = (wy) => mapY + (wy / WORLD.height) * mapH;
      const isExplored = (wx, wy) => {
        const gx = Math.max(0, Math.min(FOG_W - 1, Math.floor(wx / FOG_CELL)));
        const gy = Math.max(0, Math.min(FOG_H - 1, Math.floor(wy / FOG_CELL)));
        return explored[gy * FOG_W + gx] === 1;
      };
      const diamond = () => {
        ctx.beginPath();
        ctx.moveTo(mapX + mapW / 2, mapY);
        ctx.lineTo(mapX + mapW, mapY + mapH / 2);
        ctx.lineTo(mapX + mapW / 2, mapY + mapH);
        ctx.lineTo(mapX, mapY + mapH / 2);
        ctx.closePath();
      };
      ctx.save();
      diamond();
      ctx.clip();
      // Unexplored ground: dark. Explored cells paint their zone colour.
      ctx.fillStyle = '#0d1420';
      ctx.fillRect(mapX, mapY, mapW, mapH);
      for (let gy = 0; gy < FOG_H; gy += 1) {
        for (let gx = 0; gx < FOG_W; gx += 1) {
          if (!explored[gy * FOG_W + gx]) continue;
          const cx = (gx + 0.5) * FOG_CELL;
          const cy = (gy + 0.5) * FOG_CELL;
          ctx.fillStyle = ZONE_VISUALS[zoneAt(cx, cy)].base;
          ctx.fillRect(mapX + ((gx * FOG_CELL) / WORLD.width) * mapW, mapY + ((gy * FOG_CELL) / WORLD.height) * mapH, 3.4, 3.2);
        }
      }
      // Lake.
      ctx.fillStyle = '#2f7fb8';
      ctx.beginPath();
      ctx.ellipse(mx(1850), my(1150), 14, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      // Live POI markers, hidden until their tile is revealed.
      for (const stone of state.stones || []) {
        if (!isExplored(stone.x, stone.y)) continue;
        const isNearest = state.nearestStone && stone.x === state.nearestStone.x && stone.y === state.nearestStone.y;
        ctx.fillStyle = stone.found ? '#ffd23f' : '#2ce8f5';
        ctx.beginPath();
        ctx.arc(mx(stone.x), my(stone.y), 3, 0, Math.PI * 2);
        ctx.fill();
        if (!stone.found && isNearest) {
          // Nearest unread stone pulses cyan — the active story objective.
          const sp = 0.5 + 0.5 * Math.sin(state.elapsed * 4);
          ctx.strokeStyle = `rgba(44, 232, 245, ${sp.toFixed(2)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(mx(stone.x), my(stone.y), 5 + sp * 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      for (const structure of state.structures) {
        if (!isExplored(structure.x, structure.y)) continue;
        const sx = mx(structure.x);
        const sy = my(structure.y);
        if (structure.kind === 'campfire') {
          ctx.fillStyle = '#ff9a2e';
          ctx.beginPath();
          ctx.moveTo(sx, sy - 4);
          ctx.lineTo(sx + 3, sy + 3);
          ctx.lineTo(sx - 3, sy + 3);
          ctx.closePath();
          ctx.fill();
        } else if (structure.kind === 'signal') {
          // Signal fire pulses red — the way home, always findable.
          const sp = 0.5 + 0.5 * Math.sin(state.elapsed * 5);
          ctx.strokeStyle = `rgba(255, 90, 60, ${sp.toFixed(2)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(sx, sy, 5 + sp * 3, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#ff5a3c';
          ctx.fillRect(sx - 2, sy - 2, 4, 4);
        } else if (structure.kind === 'shelter') {
          ctx.fillStyle = '#7ec850';
          ctx.fillRect(sx - 3, sy - 3, 6, 6);
        } else if (structure.kind === 'bench') {
          ctx.fillStyle = '#c9a06a';
          ctx.fillRect(sx - 3, sy - 3, 6, 6);
        } else {
          ctx.fillStyle = '#c9c9d4';
          ctx.fillRect(sx - 2, sy - 2, 4, 4);
        }
      }
      for (const wolf of state.wolves) {
        if (!isExplored(wolf.x, wolf.y)) continue;
        if (wolf.tamed) {
          ctx.fillStyle = '#ffd23f';
          ctx.beginPath();
          ctx.arc(mx(wolf.x), my(wolf.y), 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (wolf.alpha) {
          // Grey Alpha: a larger red dot with a gold ring.
          ctx.fillStyle = '#ff2a1e';
          ctx.beginPath();
          ctx.arc(mx(wolf.x), my(wolf.y), 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffd23f';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(mx(wolf.x), my(wolf.y), 7, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = '#ff5a3c';
          ctx.beginPath();
          ctx.arc(mx(wolf.x), my(wolf.y), 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Player arrow: a real triangle showing facing (Terasology lesson —
      // a dot cannot show facing).
      const ppx = mx(player.x);
      const ppy = my(player.y);
      const pdir = player.facing || 1;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(ppx + pdir * 6, ppy);
      ctx.lineTo(ppx - pdir * 4, ppy - 4);
      ctx.lineTo(ppx - pdir * 4, ppy + 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#14100a';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Night dimming on the minimap, with the Ember radius brightened
      // around the player — the map itself says "night, stay near light".
      const mapNight = state.timeOfDay >= NIGHT_START && state.timeOfDay < NIGHT_END;
      if (mapNight) {
        ctx.fillStyle = 'rgba(6, 10, 28, 0.45)';
        ctx.fillRect(mapX, mapY, mapW, mapH);
        const emberR = Math.max(10, ((150 + (state.ember ?? 80) * 1.1) / WORLD.width) * mapW);
        const mg = ctx.createRadialGradient(ppx, ppy, 2, ppx, ppy, emberR);
        mg.addColorStop(0, 'rgba(255, 200, 100, 0.5)');
        mg.addColorStop(1, 'rgba(255, 200, 100, 0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(ppx, ppy, emberR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      // Diamond outline + label with a dark backing so it never clips.
      diamond();
      ctx.strokeStyle = 'rgba(242, 234, 216, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(mapX, mapY - 16, 152, 14);
      ctx.fillStyle = PALETTE.hudMuted;
      ctx.font = '11px "Courier New", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('Map [M] — ▲ you ● wolf', mapX, mapY - 5);
    }

    // Off-screen warning arrows (projected positions in 2.5D): wolves get
    // ⚠, the Grey Alpha gets a gold-ringed α, and a built signal fire gets
    // a red ▲ — the live objectives are always findable.
    const cam = camera(state);
    for (const wolf of state.wolves) {
      const wp = proj(cam, wolf.x, wolf.y);
      const wx = wp.x;
      const wy = wp.y;
      if (wx < -20 || wx > FIELD.width + 20 || wy < -20 || wy > FIELD.height + 20) {
        const ax = Math.max(30, Math.min(FIELD.width - 30, wx));
        const ay = Math.max(120, Math.min(FIELD.height - 120, wy));
        if (wolf.alpha) {
          ctx.strokeStyle = '#ffd23f';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ax, ay - 8, 16, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#ff2a1e';
          ctx.font = 'bold 24px "Courier New", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('α', ax, ay);
        } else {
          ctx.fillStyle = '#e5534b';
          ctx.font = 'bold 22px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('⚠', ax, ay);
        }
      }
    }
    const signal = state.structures.find((s) => s.kind === 'signal');
    if (signal) {
      const sp = proj(cam, signal.x, signal.y);
      if (sp.x < -20 || sp.x > FIELD.width + 20 || sp.y < -20 || sp.y > FIELD.height + 20) {
        const ax = Math.max(30, Math.min(FIELD.width - 30, sp.x));
        const ay = Math.max(120, Math.min(FIELD.height - 120, sp.y));
        const pulse = 0.6 + 0.4 * Math.sin(state.elapsed * 5);
        ctx.fillStyle = `rgba(255, 90, 60, ${pulse.toFixed(2)})`;
        ctx.font = 'bold 22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('▲', ax, ay);
        ctx.fillStyle = '#ff8a7a';
        ctx.font = 'bold 11px "Courier New", monospace';
        ctx.fillText('SIGNAL', ax, ay + 14);
      }
    }

    // Befriend prompt: a wolf is close and you have berries — the F key
    // is the friendliest button in the game, so say so when it matters.
    if (screen === SCREEN_PLAY) {
      const nearWolf = state.wolves.find((w) => !w.tamed && w.health > 0
        && Math.hypot(w.x - player.x, w.y - player.y) < 130);
      if (nearWolf && inv.berry >= 2) {
        const btxt = '🐺 Wolf close — [F] Befriend it (2 berries)';
        ctx.font = 'bold 14px "Courier New", monospace';
        const bw = ctx.measureText(btxt).width + 36;
        // Lifted above the tutorial banner the same way the banner is
        // lifted above a multi-line bench panel: with a bench and 3 hint
        // lines the banner sits at y=556 and this prompt (fixed y=554)
        // used to paint over it almost entirely.
        const befY = FIELD.height - 166 - (hasBench ? 18 * (benchHintLines - 1) : 0);
        panel(ctx, FIELD.width / 2 - bw / 2, befY, bw, 30, 'rgba(120, 90, 20, 0.9)');
        ctx.fillStyle = '#ffd23f';
        ctx.textAlign = 'center';
        ctx.fillText(btxt, FIELD.width / 2, befY + 19);
      }
    }

    // Tutorial banner: the current first-minute step, bottom-centre above
    // the build buttons, so a new player never wonders what to do next.
    // Gold border, like a keycap, so it reads as "do this next".
    if (state.tutorialText && screen === SCREEN_PLAY) {
      // Lifted above a multi-line bench hint panel so the two never overlap.
      const tutY = FIELD.height - 128 - (hasBench ? 18 * (benchHintLines - 1) : 0);
      ctx.font = 'bold 14px "Courier New", monospace';
      const tw = ctx.measureText(state.tutorialText).width + 36;
      panel(ctx, FIELD.width / 2 - tw / 2, tutY, tw, 30, 'rgba(20, 26, 18, 0.85)');
      outlineRect(ctx, FIELD.width / 2 - tw / 2, tutY, tw, 30, 'rgba(255, 210, 63, 0.8)', 2);
      ctx.fillStyle = '#ffd23f';
      ctx.textAlign = 'center';
      ctx.fillText(state.tutorialText, FIELD.width / 2, tutY + 19);
    }

    // Defence wave banner: when the signal is lit, the wolves come for it.
    // Slot 1 of the top-centre stack (y=64); the message and wave banners
    // move down when this is up, so nothing paints over it.
    if (state.defence && screen === SCREEN_PLAY) {
      const left = state.wolves.filter((w) => !w.tamed && w.health > 0).length;
      ctx.font = 'bold 15px "Courier New", monospace';
      const dtxt = `⚔ DEFEND THE SIGNAL — ${left} ${left === 1 ? 'wolf' : 'wolves'} left`;
      const dw = ctx.measureText(dtxt).width + 36;
      panel(ctx, FIELD.width / 2 - dw / 2, 64, dw, 30, 'rgba(120, 20, 16, 0.9)');
      ctx.fillStyle = '#ffb0a0';
      ctx.textAlign = 'center';
      ctx.fillText(dtxt, FIELD.width / 2, 83);
    }

    // Signal hint: the pattern is known — build it, then defend it.
    // Slot 1 of the top-centre stack (y=64), mutually exclusive with the
    // defence banner above; the message moves down while this is up.
    if (state.signalHint && !state.defence && screen === SCREEN_PLAY) {
      ctx.font = 'bold 13px "Courier New", monospace';
      const stxt = '📡 You know the signal pattern — build it [4], then defend it at night!';
      const sw = ctx.measureText(stxt).width + 28;
      panel(ctx, FIELD.width / 2 - sw / 2, 64, sw, 28, 'rgba(20, 26, 18, 0.85)');
      ctx.fillStyle = '#7fe3ff';
      ctx.textAlign = 'center';
      ctx.fillText(stxt, FIELD.width / 2, 82);
    }

    // Stone compass: an arrow at the screen edge pointing at the nearest
    // unread memory stone, with its distance, so the story is findable.
    // Clamped clear of the HUD: the old lower bound (FIELD.height − 140)
    // put the label right where the tutorial banner sits (y 556–622),
    // so the banner clipped the "✦ stone …m" text in the day shot; the
    // label x is clamped too, so a stone at the screen edge can't push
    // half the text off the left or right of the 1280px field.
    if (state.nearestStone && (state.fragments ?? 0) < 5 && screen === SCREEN_PLAY) {
      const sp = proj(cam, state.nearestStone.x, state.nearestStone.y);
      const cx = Math.max(40, Math.min(FIELD.width - 40, sp.x));
      const cy = Math.max(170, Math.min(FIELD.height - 200, sp.y));
      const lx = Math.max(70, Math.min(FIELD.width - 70, cx));
      ctx.fillStyle = '#7fe3ff';
      ctx.font = 'bold 13px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`✦ stone ${Math.round(state.nearestStone.dist)}m`, lx, cy - 14);
      ctx.fillStyle = 'rgba(127, 227, 255, 0.9)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx - 6, cy + 6);
      ctx.lineTo(cx + 6, cy + 6);
      ctx.closePath();
      ctx.fill();
    }

    // Low-health vignette: a pulsing red frame — eat, or get to your fire.
    if (state.lowHealth && screen === SCREEN_PLAY) {
      const pulse = 0.25 + 0.15 * Math.sin(state.elapsed * 6);
      ctx.strokeStyle = `rgba(229, 83, 75, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, FIELD.width - 10, FIELD.height - 10);
      ctx.fillStyle = '#ff8a7a';
      ctx.font = 'bold 15px "Courier New", monospace';
      ctx.textAlign = 'center';
      // y=152, not 118: the old line sat inside the night-wave banner
      // band (y 100–130) and the two centred texts collided. When the
      // top-centre stack reaches slot 3 (y=136, topStackDeep) the line
      // steps down to 178 so it stays clear of that banner too.
      ctx.fillText('LOW HEALTH — eat a berry (E) or rest by your fire!', FIELD.width / 2, topStackDeep ? 178 : 152);
    }
    // Low-sanity vignette: a purple frame — the dark is getting to you.
    if ((state.sanityLow || (state.sanity ?? 100) < 20) && screen === SCREEN_PLAY) {
      const pulse = 0.2 + 0.12 * Math.sin(state.elapsed * 4);
      ctx.strokeStyle = `rgba(183, 138, 232, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 8;
      ctx.strokeRect(9, 9, FIELD.width - 18, FIELD.height - 18);
      ctx.fillStyle = '#d9b8ff';
      ctx.font = 'bold 13px "Courier New", monospace';
      ctx.textAlign = 'center';
      // y=172, clear of the low-health line above (152) and the banner band;
      // steps down with it (198) when the stack reaches slot 3.
      ctx.fillText('Your mind frays in the dark — get to firelight!', FIELD.width / 2, topStackDeep ? 198 : 172);
    }
    void screen;
  }

  function overlay(title, lines, hint) {
    ctx.fillStyle = 'rgba(8, 12, 8, 0.62)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Pixel Ember flame above the title, haloed, with sparks rising.
    const flameHalo = ctx.createRadialGradient(FIELD.width / 2, 150, 4, FIELD.width / 2, 150, 130);
    flameHalo.addColorStop(0, 'rgba(255, 190, 90, 0.35)');
    flameHalo.addColorStop(1, 'rgba(255, 190, 90, 0)');
    ctx.fillStyle = flameHalo;
    ctx.beginPath();
    ctx.arc(FIELD.width / 2, 150, 130, 0, Math.PI * 2);
    ctx.fill();
    drawFlame(ctx, FIELD.width / 2, 168, 1.5, 1 + Math.sin(Date.now() / 300) * 0.08);
    for (let i = 0; i < 6; i += 1) {
      const rise = (Date.now() / 900 + i * 0.35) % 1.6;
      const sx = FIELD.width / 2 - 30 + ((i * 53) % 60) + Math.sin(Date.now() / 400 + i * 2) * 5;
      ctx.globalAlpha = Math.max(0, 0.85 - rise * 0.5);
      ctx.fillStyle = i % 2 ? '#ffd23f' : '#ff9a2e';
      ctx.fillRect(sx, 150 - rise * 70, 3, 3);
    }
    ctx.globalAlpha = 1;
    // Title with a hard pixel shadow.
    ctx.font = FONT_TITLE;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#14100a';
    ctx.fillText(title, FIELD.width / 2 + 4, 254);
    ctx.fillStyle = '#f2ead8';
    ctx.fillText(title, FIELD.width / 2, 250);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(FIELD.width / 2 - 90, 268, 180, 4);
    // Lines on a bordered parchment panel. Word-wrap long lines so none
    // runs past the panel or off the 1280px field (the title screen's
    // bench/Alpha/controls lines used to be clipped at both edges).
    ctx.font = '16px system-ui, sans-serif';
    const panelW = 1020;
    const maxW = panelW - 40;
    const wrapped = [];
    for (const line of lines) {
      let rest = line;
      while (ctx.measureText(rest).width > maxW) {
        const guess = Math.floor(rest.length * maxW / ctx.measureText(rest).width);
        let cut = rest.lastIndexOf(' ', guess);
        if (cut <= 0) cut = rest.indexOf(' ');
        if (cut <= 0) break;
        wrapped.push(rest.slice(0, cut));
        rest = rest.slice(cut + 1);
      }
      wrapped.push(rest);
    }
    const panelH = wrapped.length * 30 + 40;
    const panelX = FIELD.width / 2 - panelW / 2;
    const panelY = 288;
    panel(ctx, panelX, panelY, panelW, panelH, 'rgba(20, 26, 18, 0.72)');
    ctx.fillStyle = PALETTE.hudText;
    wrapped.forEach((line, i) => {
      ctx.fillText(line, FIELD.width / 2, panelY + 30 + i * 30);
    });
    if (hint) {
      ctx.fillStyle = '#ffd23f';
      ctx.font = 'bold 17px "Courier New", monospace';
      ctx.fillText(hint, FIELD.width / 2, panelY + panelH + 30);
    }
  }

  function draw(state, screen, best) {
    const scale = canvas.width / FIELD.width;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const cam = camera(state);
    // Fog of war reveal: a circle around the player, wider when the Ember
    // burns bright. Permanent — once seen, always seen.
    {
      const revealR = 380 + (state.ember ?? 80) * 1.5;
      const pcx = Math.floor(state.player.x / FOG_CELL);
      const pcy = Math.floor(state.player.y / FOG_CELL);
      const cr = Math.ceil(revealR / FOG_CELL);
      for (let gy = pcy - cr; gy <= pcy + cr; gy += 1) {
        for (let gx = pcx - cr; gx <= pcx + cr; gx += 1) {
          if (gx < 0 || gy < 0 || gx >= FOG_W || gy >= FOG_H) continue;
          const dx = (gx + 0.5) * FOG_CELL - state.player.x;
          const dy = (gy + 0.5) * FOG_CELL - state.player.y;
          if (dx * dx + dy * dy <= revealR * revealR) explored[gy * FOG_W + gx] = 1;
        }
      }
    }
    // Ember-feed pulse trigger: the Ember jumped since last frame.
    if (lastEmber !== null && state.ember > lastEmber + 0.5) {
      emberPulse = 0.6;
      // Gold spark burst off the lantern: ten motes that fly up and out
      // and fade in 0.7 s. Hash-seeded per feed so it stays deterministic
      // for a given feed count.
      feedCount += 1;
      for (let i = 0; i < 10; i += 1) {
        feedSparks.push({
          x: state.player.x + (hash(i, feedCount) - 0.5) * 36,
          y: state.player.y - 6,
          vx: (hash(i, feedCount + 7) - 0.5) * 70,
          vy: -50 - hash(i, feedCount + 3) * 70,
          life: 0.7,
          maxLife: 0.7,
        });
      }
      if (feedSparks.length > 40) feedSparks.splice(0, feedSparks.length - 40);
    }
    lastEmber = state.ember;
    // Screen shake when a wolf lands a hit: a short jolt, then it settles.
    if (state.shake > 0) {
      cam.x += (Math.random() - 0.5) * state.shake * 36;
      cam.y += (Math.random() - 0.5) * state.shake * 36;
    }
    // The island is a diamond in isometric space, so the rectangular view's
    // corners fall outside it: paint the sea first, so the corners read as
    // ocean around the isle instead of black void. A vertical gradient
    // (deep blue to teal) plus drifting shimmer keeps the water alive.
    const seaGrad = ctx.createLinearGradient(0, 0, 0, FIELD.height);
    seaGrad.addColorStop(0, '#1a4a6e');
    seaGrad.addColorStop(0.6, '#1d5a74');
    seaGrad.addColorStop(1, '#2a7a8a');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Animated shimmer: dashes that drift with the elapsed time.
    for (let i = 0; i < 36; i += 1) {
      const sx = (hash(i, 41) * FIELD.width + state.elapsed * (6 + hash(i, 43) * 14)) % (FIELD.width + 40) - 20;
      const sy = hash(i, 47) * FIELD.height;
      const tw = 0.5 + 0.5 * Math.sin(state.elapsed * 1.6 + i * 1.9);
      ctx.fillStyle = `rgba(255,255,255,${(0.06 + tw * 0.14).toFixed(2)})`;
      ctx.fillRect(sx, sy, 16, 3);
    }
    // Foam ring where the sea meets the island diamond: a pulsing white
    // edge projected around the island's bounds.
    {
      const foam = [];
      for (let i = 0; i < 40; i += 1) {
        const a = (i / 40) * Math.PI * 2;
        foam.push(proj(cam, WORLD.width / 2 + Math.cos(a) * (WORLD.width / 2 + 24), WORLD.height / 2 + Math.sin(a) * (WORLD.height / 2 + 24)));
      }
      const pulse = 0.10 + 0.06 * Math.sin(state.elapsed * 1.4);
      ctx.strokeStyle = `rgba(255,255,255,${pulse.toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(foam[0].x, foam[0].y);
      for (let i = 1; i < foam.length; i += 1) ctx.lineTo(foam[i].x, foam[i].y);
      ctx.closePath();
      ctx.stroke();
    }
    drawTerrain(state, cam);
    // Zone colour wash: the whole view leans into the zone you're standing
    // in, so Meadow / Wildwood / Deep Isle read instantly.
    ctx.fillStyle = ZONE_WASH[state.zone] || ZONE_WASH.Meadow;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Time-of-day colour grade: golden dawn, warm dusk — the day itself
    // has a mood, not just the night.
    const tod = state.timeOfDay;
    let grade = null;
    if (tod < 0.12) grade = 'rgba(255, 190, 110, 0.07)';
    else if (tod >= 0.5 && tod < NIGHT_START) grade = 'rgba(255, 140, 60, 0.09)';
    if (grade) {
      ctx.fillStyle = grade;
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    }
    const drawables = [];
    for (const stone of state.stones || []) {
      drawables.push({ depth: stone.x + stone.y, draw: () => drawStone(state, cam, stone) });
    }
    for (const resource of state.resources) {
      if (resource.hits > 0) drawables.push({ depth: resource.x + resource.y, draw: () => drawResource(state, cam, resource) });
    }
    for (const structure of state.structures) {
      drawables.push({ depth: structure.x + structure.y, draw: () => drawStructure(state, cam, structure) });
    }
    for (const wolf of state.wolves) {
      drawables.push({ depth: wolf.x + wolf.y, draw: () => drawWolf(state, cam, wolf) });
    }
    drawables.push({ depth: state.player.x + state.player.y, draw: () => drawPlayer(state, cam) });
    // 2.5D depth sort: nearer ground (larger x + y) paints over farther ground.
    drawables.sort((a, b) => a.depth - b.depth);
    for (const item of drawables) item.draw();
    // Particles and floating text, projected from world ground points.
    // Particles glow ('lighter') and shrink as they fade, with a white
    // core — a pickup burst reads as a sparkle, not a grey square.
    for (const particle of state.particles) {
      const pp = proj(cam, particle.x, particle.y);
      const life = Math.max(0, particle.life);
      const size = 3 + life * 3;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, life + 0.25);
      ctx.fillStyle = particle.color;
      ctx.fillRect(pp.x - size / 2, pp.y - size / 2, size, size);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pp.x - 1, pp.y - 1, 2, 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // Ember-feed spark burst (render-local, see the pulse trigger above):
    // gold motes rising off the lantern, drawn in the same 'lighter'
    // glow pass as world particles so they read as light, not paint.
    for (let i = feedSparks.length - 1; i >= 0; i -= 1) {
      const spark = feedSparks[i];
      spark.life -= 1 / 60;
      if (spark.life <= 0) {
        feedSparks.splice(i, 1);
        continue;
      }
      spark.x += spark.vx / 60;
      spark.y += spark.vy / 60;
      spark.vy += 26 / 60;
      const sp = proj(cam, spark.x, spark.y, 10);
      const ssize = 2 + (spark.life / spark.maxLife) * 3;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, spark.life / spark.maxLife + 0.25);
      ctx.fillStyle = i % 2 ? '#ffd23f' : '#ff9a2e';
      ctx.fillRect(sp.x - ssize / 2, sp.y - ssize / 2, ssize, ssize);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sp.x - 1, sp.y - 1, 2, 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.font = 'bold 14px "Courier New", monospace';
    ctx.textAlign = 'center';
    for (const float of state.floats) {
      const fp = proj(cam, float.x, float.y, 10);
      ctx.globalAlpha = Math.max(0, Math.min(1, float.life));
      // Dark outline first, so the text reads over any terrain.
      ctx.fillStyle = '#14100a';
      ctx.fillText(float.text, fp.x + 1, fp.y + 1);
      ctx.fillStyle = float.color;
      ctx.fillText(float.text, fp.x, fp.y);
    }
    ctx.globalAlpha = 1;
    // Ember-feed pulse: an expanding gold ring blooms from the lantern
    // when the Ember is fed, then fades.
    if (emberPulse > 0) {
      const pp = proj(cam, state.player.x, state.player.y);
      const progress = 1 - emberPulse / 0.6;
      ctx.strokeStyle = `rgba(255, 210, 63, ${(emberPulse * 1.2).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y - 10, 20 + progress * 70, 0, Math.PI * 2);
      ctx.stroke();
      emberPulse = Math.max(0, emberPulse - 1 / 60);
    }
    drawNight(state, cam);
    if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED) drawHud(state, screen, best);
    if (screen === SCREEN_TITLE) {
      overlay('EMBER ISLE', [
        'You wake on a wild island with nothing but a lantern — and the lantern is alive.',
        'Feed your Ember wood (Q). By its light, read the five old stones and learn the way home.',
        'Wolves hunt at night — fire keeps them back, or offer one berries (F) and it will fight beside you.',
        'Read 3 memories, build the signal fire (4), and be rescued at nightfall.',
        'Build a workbench (3) and craft an Ember Hatchet (5) and a Thorn Cloak (6); deeper parts of the isle pay more — and the Grey Alpha hunts from the second night.',
        'Follow the Goals list (top left) — each goal is +10, and the island throws a surprise at you about once a minute.',
        'WASD move · Shift sprint · Click chop / fight · E eat · C cook by the fire · 1 campfire · 2 shelter · 3 bench · 4 signal · 5 hatchet · 6 cloak · 7 torch · 8 trap · Q feed Ember · F befriend wolf · M map · N mute · P pause',
      ], 'Press Space or click to start — survive, remember, and signal for home');
    } else if (screen === SCREEN_PAUSED) {
      overlay('PAUSED', [`Day ${state.day} — score ${state.score}`], 'Press P or Space to keep playing');
    } else if (screen === SCREEN_OVER && state.rescued) {
      const questsDone = (state.quests || []).filter((q) => q.done).length;
      const story = state.runStory
        || `Survived ${state.day - 1} night${state.day - 1 === 1 ? '' : 's'}, befriended ${state.tamedCount ?? 0} wolves, read ${state.fragments ?? 0} stones, built ${state.built} structures.`;
      overlay('RESCUED AT DAWN', [
        `A ship turns toward your flame. You survived ${state.day - 1} night${state.day - 1 === 1 ? '' : 's'} · Score ${state.score} · Best ${best}`,
        `Memories read ${state.fragments}/5 · Gathered ${state.gathered} times · Built ${state.built} structures · Grey Alpha beaten ${state.alphaBeaten ?? 0}`,
        `Goals ${questsDone}/${(state.quests || []).length} · Wolf friends ${state.tamedCount ?? 0} · Island events ${state.eventsSeen ?? 0}`,
        story,
        '“Tell them Mara kept the Ember burning.”',
      ], state.newBest ? '★ NEW BEST! Press Space or click to play again' : 'Press Space or click to play again');
    } else if (screen === SCREEN_OVER) {
      const questsDone = (state.quests || []).filter((q) => q.done).length;
      const story = state.runStory
        || `Survived ${state.day - 1} night${state.day - 1 === 1 ? '' : 's'}, befriended ${state.tamedCount ?? 0} wolves, read ${state.fragments ?? 0} stones, built ${state.built} structures.`;
      overlay('THE ISLE CLAIMS YOU', [
        `You survived ${state.day - 1} night${state.day - 1 === 1 ? '' : 's'} · Score ${state.score} · Best ${best}`,
        `Memories read ${state.fragments ?? 0}/5 · Gathered ${state.gathered} times · Built ${state.built} structures · Drove off ${state.wolvesBeaten} wolves · Grey Alpha beaten ${state.alphaBeaten ?? 0}`,
        `Goals ${questsDone}/${(state.quests || []).length} · Wolf friends ${state.tamedCount ?? 0} · Island events ${state.eventsSeen ?? 0}`,
        story,
      ], state.newBest ? '★ NEW BEST! Press Space or click to try again' : 'Press Space or click to try again');
    }
  }

  function toggleMinimap() {
    minimapOn = !minimapOn;
    return minimapOn;
  }

  return { draw, resize, screenToWorld, toggleMinimap };
}
