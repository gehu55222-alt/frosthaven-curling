// Frosthaven Curling — canvas painter.
//
// Everything on the 1280x720 stage is drawn here from scratch each frame:
// the hall around the sheet, the pebbled ice and painted house, the
// forecast ribbon while aiming, stones with their granite shading, the
// top-down curlers (deliverer, two sweepers, skip), a magnified house
// camera inset, and the cosmetic layers the game core spawns (trails,
// frost spray, impact rings, floating callouts).
//
// The painter is read-only with respect to the game object. Its only
// inputs are the canvas handed to the constructor, the venue id pushed
// through setVenue(), and whatever fields render(game) finds that frame.

import { VIEW, SHEET, STONE, TEAMS, VENUES } from './constants.js';

// ---------------------------------------------------------------- helpers

const TAU = Math.PI * 2;

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Deterministic pseudo-random in [0,1) from an integer seed, so the ice
// pebble and crowd dots stay put between frames instead of shimmering.
function hash01(seed) {
  let n = (seed * 2654435761) >>> 0;
  n ^= n >> 13;
  n = (n * 1274126177) >>> 0;
  n ^= n >> 16;
  return (n >>> 0) / 4294967296;
}

// '#rrggbb' plus alpha -> rgba() string.
function withAlpha(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha)})`;
}

// Rounded-rectangle path; the caller decides fill vs stroke.
function rr(ctx, x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function disc(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

function ellipse(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}

// A forecast may arrive as a bare point list or wrapped in an object;
// normalise both shapes (and drop anything malformed) to [{x, y}, ...].
function forecastPoints(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.points) ? raw.points : [];
  return list.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
}

const FONT_STACK = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

// ---------------------------------------------------------------- painter

export class CurlingRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.venueId = 'alpine';
    // Pre-scattered decoration: pebble grain on the ice, spectators in
    // the dark stands, dust motes drifting in the light beams.
    this.pebble = this._scatter(900, SHEET.x + 8, SHEET.y + 8, SHEET.w - 16, SHEET.h - 16, 11);
    this.crowd = this._scatter(340, 14, 18, VIEW.width - 28, VIEW.height - 36, 977);
    this.motes = this._scatter(70, 0, 0, VIEW.width, VIEW.height, 4242);
  }

  setVenue(venueId) {
    if (venueId in VENUES) this.venueId = venueId;
  }

  _venue(game) {
    const id = (game && game.venueId) || this.venueId;
    return VENUES[id] ?? VENUES.alpine;
  }

  _scatter(count, x, y, w, h, seedBase) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        x: x + hash01(seedBase + i * 3) * w,
        y: y + hash01(seedBase + i * 3 + 1) * h,
        s: 0.6 + hash01(seedBase + i * 3 + 2) * 1.7,
        tw: hash01(seedBase + i * 7 + 5),
      });
    }
    return out;
  }

  render(game) {
    const ctx = this.ctx;
    if (!ctx || !game) return;
    const venue = this._venue(game);
    const t = game.pulseTime || 0;

    ctx.save();
    // Impact shake: a quick decaying jitter around the whole stage.
    if (game.shake > 0.05) {
      const j = game.shake;
      ctx.translate((hash01(Math.floor(t * 90)) - 0.5) * j, (hash01(Math.floor(t * 90) + 31) - 0.5) * j);
    }

    this._paintHall(ctx, venue, t);
    this._paintSheet(ctx, venue, t);
    this._paintTrails(ctx, game);
    if (game.phase === 'aim') this._paintForecast(ctx, game, venue, t);
    this._paintStones(ctx, game, t);
    this._paintCurlers(ctx, game, venue, t);
    this._paintEffects(ctx, game);
    this._paintSidePanels(ctx, game, venue, t);
    this._paintHouseCam(ctx, game, venue, t);
    this._paintCallouts(ctx, game);
    this._paintVignette(ctx, venue);
    ctx.restore();
  }

  // ------------------------------------------------------------ the hall

  _paintHall(ctx, venue, t) {
    // Radial wash: lit centre over the sheet, falling to near-black.
    const glow = ctx.createRadialGradient(
      SHEET.centerX, 330, 120,
      SHEET.centerX, 360, 860,
    );
    glow.addColorStop(0, venue.bgCenter);
    glow.addColorStop(0.55, venue.bgMid);
    glow.addColorStop(1, venue.bgEdge);
    ctx.fillStyle = glow;
    ctx.fillRect(-24, -24, VIEW.width + 48, VIEW.height + 48);

    // Stands: rows of dim spectator dots, kept off the sheet itself.
    for (const dot of this.crowd) {
      if (dot.x > SHEET.x - 46 && dot.x < SHEET.x + SHEET.w + 46) continue;
      const flicker = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 0.7 + dot.tw * TAU));
      ctx.fillStyle = dot.tw > 0.82
        ? `rgba(255, 220, 160, ${flicker})`
        : `rgba(170, 195, 225, ${flicker * 0.75})`;
      disc(ctx, dot.x, dot.y, dot.s);
      ctx.fill();
    }

    // Two soft light cones raking down from the rafters.
    for (const [apexX, footX] of [[330, 520], [950, 760]]) {
      const cone = ctx.createLinearGradient(apexX, 0, footX, SHEET.y + SHEET.h);
      cone.addColorStop(0, venue.bokehA);
      cone.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(apexX - 26, -10);
      ctx.lineTo(apexX + 26, -10);
      ctx.lineTo(footX + 190, SHEET.y + SHEET.h);
      ctx.lineTo(footX - 190, SHEET.y + SHEET.h);
      ctx.closePath();
      ctx.fill();
    }

    // Out-of-focus arena lights floating in the dark.
    const orbs = [
      [120, 110, 54], [1180, 90, 66], [90, 620, 72], [1205, 640, 58],
      [210, 360, 38], [1090, 420, 44],
    ];
    orbs.forEach(([x, y, r], i) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, i % 2 ? venue.bokehB : venue.bokehA);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      disc(ctx, x, y, r);
      ctx.fill();
    });

    // Dust motes drifting slowly through the beams.
    ctx.fillStyle = 'rgba(230, 242, 255, 0.35)';
    for (const mote of this.motes) {
      const y = (mote.y + t * 6 * mote.s) % VIEW.height;
      const x = mote.x + Math.sin(t * 0.4 + mote.tw * TAU) * 9;
      disc(ctx, x, y, mote.s * 0.7);
      ctx.fill();
    }
  }

  // ----------------------------------------------------------- the sheet

  _paintSheet(ctx, venue, t) {
    const { x, y, w, h } = SHEET;

    // Drop shadow so the ice slab sits above the hall floor.
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = venue.boardDark;
    rr(ctx, x - 26, y - 18, w + 52, h + 40, 26);
    ctx.fill();
    ctx.restore();

    // Timber boards framing the ice, with plank seams and a trim line.
    const boards = ctx.createLinearGradient(x - 26, y, x + w + 26, y + h);
    boards.addColorStop(0, venue.boardLight);
    boards.addColorStop(0.5, venue.boardMid);
    boards.addColorStop(1, venue.boardDark);
    ctx.fillStyle = boards;
    rr(ctx, x - 26, y - 18, w + 52, h + 40, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    for (let px = x - 10; px < x + w + 20; px += 46) {
      ctx.beginPath();
      ctx.moveTo(px, y - 16);
      ctx.lineTo(px, y - 2);
      ctx.moveTo(px, y + h + 4);
      ctx.lineTo(px, y + h + 20);
      ctx.stroke();
    }
    ctx.strokeStyle = withAlpha(venue.trim, 0.8);
    ctx.lineWidth = 2;
    rr(ctx, x - 13, y - 9, w + 26, h + 18, 18);
    ctx.stroke();

    // Ice slab: bright down the middle, cooler toward the edges.
    const ice = ctx.createLinearGradient(x, y, x + w, y);
    ice.addColorStop(0, venue.iceEdge);
    ice.addColorStop(0.28, venue.iceMid);
    ice.addColorStop(0.5, venue.iceCenter);
    ice.addColorStop(0.72, venue.iceMid);
    ice.addColorStop(1, venue.iceEdge);
    ctx.save();
    rr(ctx, x, y, w, h, 12);
    ctx.clip();
    ctx.fillStyle = ice;
    ctx.fillRect(x, y, w, h);

    // Long skate-polish streaks running the length of the sheet.
    for (let i = 0; i < 26; i += 1) {
      const sx = x + 18 + hash01(500 + i) * (w - 36);
      const len = 120 + hash01(700 + i) * 320;
      const sy = y + hash01(900 + i) * (h - len);
      ctx.strokeStyle = `rgba(255,255,255,${0.05 + hash01(1100 + i) * 0.08})`;
      ctx.lineWidth = 5 + hash01(1300 + i) * 13;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + (hash01(1500 + i) - 0.5) * 22, sy + len);
      ctx.stroke();
    }

    // Pebbled texture: thousands of tiny frozen droplets catching light.
    for (const grain of this.pebble) {
      ctx.fillStyle = grain.tw > 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(140,175,205,0.28)';
      disc(ctx, grain.x, grain.y, grain.s * 0.75);
      ctx.fill();
    }

    this._paintHouse(ctx, venue, SHEET.centerX, SHEET.teeY, 1, t);
    this._paintLines(ctx, venue);
    this._paintHack(ctx, venue);

    // Venue watermark stencilled across the lower ice.
    ctx.save();
    ctx.translate(SHEET.centerX, 468);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `700 21px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(28, 62, 96, 0.16)';
    ctx.fillText(venue.watermark, 0, 0);
    ctx.restore();

    // Glossy sheen sweeping diagonally, very faint.
    const sheen = ctx.createLinearGradient(x, y + h, x + w, y);
    sheen.addColorStop(0.42, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.10)');
    sheen.addColorStop(0.58, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    // Crisp ice edge.
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1.5;
    rr(ctx, x, y, w, h, 12);
    ctx.stroke();
  }

  // Concentric house rings, painted largest-first. `scale` lets the
  // house camera reuse the same artwork at magnification.
  _paintHouse(ctx, venue, cx, cy, scale, t) {
    const rings = [
      [SHEET.r12, venue.ring12],
      [SHEET.r8, '#f4f9fc'],
      [SHEET.r4, venue.ring4],
      [SHEET.rButton, '#fbf4df'],
    ];
    // Soft painted shadow under the whole target.
    ellipse(ctx, cx, cy + 5 * scale, SHEET.r12 * scale, SHEET.r12 * scale * 0.98);
    ctx.fillStyle = 'rgba(70, 110, 145, 0.18)';
    ctx.fill();
    for (const [radius, colour] of rings) {
      disc(ctx, cx, cy, radius * scale);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 45, 70, 0.22)';
      ctx.lineWidth = Math.max(1, 1.4 * scale);
      ctx.stroke();
    }
    // Gentle breathing highlight on the button so eyes land there.
    const pulse = 0.10 + 0.06 * Math.sin(t * 2.1);
    disc(ctx, cx, cy, SHEET.rButton * scale * 1.9);
    ctx.fillStyle = `rgba(255, 240, 190, ${pulse})`;
    ctx.fill();
    disc(ctx, cx, cy, 3.2 * scale);
    ctx.fillStyle = venue.ring4;
    ctx.fill();
  }

  _paintLines(ctx, venue) {
    const { x, w, centerX } = SHEET;
    const line = (yy, colour, width, dash = []) => {
      ctx.save();
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x + 10, yy);
      ctx.lineTo(x + w - 10, yy);
      ctx.stroke();
      ctx.restore();
    };

    // Centre line the whole length, tee line through the house.
    ctx.save();
    ctx.strokeStyle = 'rgba(26, 74, 122, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(centerX, SHEET.y + 8);
    ctx.lineTo(centerX, SHEET.y + SHEET.h - 8);
    ctx.stroke();
    ctx.restore();
    line(SHEET.teeY, 'rgba(33, 83, 124, 0.55)', 2.5);
    // Hog lines in red, back line dashed.
    line(SHEET.hogHouseY, 'rgba(200, 66, 59, 0.85)', 5);
    line(SHEET.hogDeliveryY, 'rgba(200, 66, 59, 0.85)', 5);
    line(SHEET.backLineY, 'rgba(33, 83, 124, 0.6)', 3, [10, 8]);

    // Free-guard-zone shading between house front and far hog line.
    ctx.fillStyle = 'rgba(64, 145, 200, 0.07)';
    ctx.fillRect(x + 10, SHEET.teeY + SHEET.r12, w - 20, SHEET.hogHouseY - SHEET.teeY - SHEET.r12);
    ctx.font = `700 11px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(28, 74, 116, 0.55)';
    ctx.fillText('FREE GUARD ZONE', x + 18, SHEET.hogHouseY - 9);
    ctx.textAlign = 'right';
    ctx.fillText('HOG LINE', x + w - 18, SHEET.hogDeliveryY - 9);
    ctx.fillText('BACK LINE', x + w - 18, SHEET.backLineY - 8);

    // Side ticks marking each ring's reach along the boards.
    ctx.strokeStyle = 'rgba(28, 74, 116, 0.4)';
    ctx.lineWidth = 2;
    for (const r of [SHEET.r12, SHEET.r8, SHEET.r4]) {
      for (const sx of [centerX - r, centerX + r]) {
        ctx.beginPath();
        ctx.moveTo(sx, SHEET.y + 4);
        ctx.lineTo(sx, SHEET.y + 16);
        ctx.stroke();
      }
    }
    void venue;
  }

  _paintHack(ctx, venue) {
    // The rubber footholds the deliverer pushes from.
    for (const side of [-1, 1]) {
      const hx = SHEET.centerX + side * 34;
      ctx.fillStyle = '#2b3442';
      rr(ctx, hx - 13, SHEET.hackY + 16, 26, 34, 6);
      ctx.fill();
      ctx.strokeStyle = withAlpha(venue.trim, 0.65);
      ctx.lineWidth = 1.5;
      rr(ctx, hx - 13, SHEET.hackY + 16, 26, 34, 6);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      for (let i = 0; i < 3; i += 1) ctx.fillRect(hx - 8, SHEET.hackY + 23 + i * 9, 16, 3);
    }
    ctx.font = `700 11px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(28, 74, 116, 0.55)';
    ctx.fillText('HACK', SHEET.centerX, SHEET.hackY + 64);
  }

  // --------------------------------------------------------------- trails

  // Polished tracks the stones leave behind; swept stretches shine
  // brighter and wider because the brushes melted the pebble flat.
  _paintTrails(ctx, game) {
    const trails = game.trails || [];
    trails.forEach((trail, index) => {
      const pts = trail.points || [];
      if (pts.length < 2) return;
      const fade = clamp01(trail.ageAlpha ?? 1);
      const live = index === trails.length - 1 && game.phase === 'sliding';

      // Wide soft groove first, then a bright centre thread.
      for (const [width, alpha, colour] of [
        [13, 0.10, '120, 170, 205'],
        [6, 0.16, '160, 205, 235'],
        [2.2, 0.30, '255, 255, 255'],
      ]) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < pts.length; i += 1) {
          const sweptBoost = pts[i].swept ? 1.9 : 1;
          ctx.strokeStyle = `rgba(${colour}, ${alpha * fade * sweptBoost})`;
          ctx.lineWidth = width * (pts[i].swept ? 1.35 : 1);
          ctx.beginPath();
          ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
          ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Sparkle flecks along a swept stretch while it is still fresh.
      if (live) {
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        for (let i = 0; i < pts.length; i += 3) {
          if (!pts[i].swept) continue;
          const jx = (hash01(i * 13 + 7) - 0.5) * 16;
          const jy = (hash01(i * 17 + 3) - 0.5) * 10;
          disc(ctx, pts[i].x + jx, pts[i].y + jy, 1.3);
          ctx.fill();
        }
      }
    });
  }

  // ------------------------------------------------------------- forecast

  // While aiming: the plain forecast as a dotted ribbon, the swept
  // forecast ghosted beside it, a landing marker, and the deliverer's
  // stone waiting in the hack.
  _paintForecast(ctx, game, venue, t) {
    const team = TEAMS[game.currentTeam] || TEAMS.red;
    const plain = forecastPoints(game.prediction);
    const swept = forecastPoints(game.predictionSweep);

    // Ghost of where sweeping would carry the same delivery.
    if (swept.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(124, 224, 255, 0.35)';
      ctx.lineWidth = 3;
      ctx.setLineDash([3, 9]);
      ctx.lineCap = 'round';
      ctx.beginPath();
      swept.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();
      const end = swept[swept.length - 1];
      disc(ctx, end.x, end.y, STONE.radius * 0.8);
      ctx.strokeStyle = 'rgba(124, 224, 255, 0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (plain.length > 1) {
      // Dots that shrink and fade as the forecast runs out of steam.
      plain.forEach((p, i) => {
        if (i % 2 === 1) return;
        const k = i / plain.length;
        const r = lerp(5.2, 2.0, k) * (1 + 0.16 * Math.sin(t * 5 - i * 0.55));
        disc(ctx, p.x, p.y, Math.max(1.2, r));
        ctx.fillStyle = withAlpha(team.glow, lerp(0.85, 0.25, k));
        ctx.fill();
      });

      // Landing marker: pulsing ring plus a crosshair at rest point.
      const rest = plain[plain.length - 1];
      const ringR = STONE.radius + 5 + Math.sin(t * 4) * 2.4;
      disc(ctx, rest.x, rest.y, ringR);
      ctx.strokeStyle = withAlpha(team.glow, 0.9);
      ctx.lineWidth = 2.5;
      ctx.stroke();
      disc(ctx, rest.x, rest.y, STONE.radius);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.strokeStyle = withAlpha(team.glow, 0.85);
      ctx.lineWidth = 2;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.beginPath();
        ctx.moveTo(rest.x + dx * (ringR + 3), rest.y + dy * (ringR + 3));
        ctx.lineTo(rest.x + dx * (ringR + 11), rest.y + dy * (ringR + 11));
        ctx.stroke();
      }
    }

    // Aim arrow out of the hack showing launch direction and weight.
    const aim = game.aim || { angle: 0, speed: 370, spin: 1 };
    const originX = SHEET.centerX;
    const originY = SHEET.hackY;
    const reach = 46 + ((aim.speed - 130) / 415) * 74;
    const tipX = originX + Math.sin(aim.angle) * reach;
    const tipY = originY - Math.cos(aim.angle) * reach;
    ctx.save();
    ctx.strokeStyle = withAlpha(team.glow, 0.95);
    ctx.fillStyle = withAlpha(team.glow, 0.95);
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(originX, originY - STONE.radius - 4);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    const head = Math.atan2(tipY - originY, tipX - originX);
    ctx.beginPath();
    ctx.moveTo(tipX + Math.cos(head) * 13, tipY + Math.sin(head) * 13);
    ctx.lineTo(tipX + Math.cos(head + 2.55) * 11, tipY + Math.sin(head + 2.55) * 11);
    ctx.lineTo(tipX + Math.cos(head - 2.55) * 11, tipY + Math.sin(head - 2.55) * 11);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Spin badge beside the waiting stone: curved arrow, CW or CCW.
    const badgeX = originX + 52;
    const badgeY = originY - 6;
    disc(ctx, badgeX, badgeY, 15);
    ctx.fillStyle = 'rgba(10, 22, 38, 0.72)';
    ctx.fill();
    ctx.strokeStyle = withAlpha(venue.trim, 0.85);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.save();
    ctx.translate(badgeX, badgeY);
    ctx.scale(aim.spin >= 0 ? 1 : -1, 1);
    ctx.strokeStyle = '#eaf6ff';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, -0.4, 3.9);
    ctx.stroke();
    ctx.fillStyle = '#eaf6ff';
    ctx.beginPath();
    ctx.moveTo(8.6, 3.4);
    ctx.lineTo(3.2, 5.6);
    ctx.lineTo(6.4, -0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // The stone about to be delivered, breathing in the hack.
    const bob = Math.sin(t * 2.4) * 1.2;
    this._paintStone(ctx, {
      team: game.currentTeam,
      x: originX,
      y: originY + bob,
      angle: aim.spin >= 0 ? 0.45 : -0.45,
      vx: 0,
      vy: 0,
    }, t, true);
  }

  // --------------------------------------------------------------- stones

  _paintStones(ctx, game, t) {
    const stones = (game.stones || []).filter((s) => s && !s.removed);
    // Far stones first so nearer ones overlap naturally.
    const ordered = [...stones].sort((a, b) => a.y - b.y);
    for (const stone of ordered) {
      const isActive = game.activeStone && stone === game.activeStone;
      this._paintStone(ctx, stone, t, isActive);
    }
  }

  // One granite stone seen from above: contact shadow, bevelled body,
  // coloured cap, and the swan-neck handle rotated by the stone's angle.
  _paintStone(ctx, stone, t, highlighted = false) {
    const kit = TEAMS[stone.team] || TEAMS.red;
    const r = STONE.radius;
    const speed = Math.hypot(stone.vx || 0, stone.vy || 0);

    // Motion wake: a soft smear trailing a fast stone.
    if (speed > 60) {
      const back = Math.min(46, speed * 0.09);
      const ux = (stone.vx || 0) / speed;
      const uy = (stone.vy || 0) / speed;
      const wake = ctx.createLinearGradient(
        stone.x, stone.y,
        stone.x - ux * back, stone.y - uy * back,
      );
      wake.addColorStop(0, 'rgba(255,255,255,0.35)');
      wake.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = wake;
      ctx.lineWidth = r * 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(stone.x - ux * r * 0.4, stone.y - uy * r * 0.4);
      ctx.lineTo(stone.x - ux * back, stone.y - uy * back);
      ctx.stroke();
    }

    // Halo under the live stone so the eye can follow it.
    if (highlighted) {
      const halo = ctx.createRadialGradient(stone.x, stone.y, r * 0.4, stone.x, stone.y, r * 2.3);
      halo.addColorStop(0, withAlpha(kit.glow, 0.4 + 0.12 * Math.sin(t * 6)));
      halo.addColorStop(1, withAlpha(kit.glow, 0));
      ctx.fillStyle = halo;
      disc(ctx, stone.x, stone.y, r * 2.3);
      ctx.fill();
    }

    // Contact shadow, offset down-right like the hall lighting.
    ellipse(ctx, stone.x + 3, stone.y + 5, r * 1.02, r * 0.92);
    ctx.fillStyle = 'rgba(35, 60, 85, 0.35)';
    ctx.fill();

    // Granite body with a lit upper-left shoulder.
    const body = ctx.createRadialGradient(
      stone.x - r * 0.42, stone.y - r * 0.48, r * 0.18,
      stone.x, stone.y, r * 1.12,
    );
    body.addColorStop(0, '#f2f5f7');
    body.addColorStop(0.45, '#c3ccd4');
    body.addColorStop(0.82, '#79858f');
    body.addColorStop(1, '#4c565f');
    disc(ctx, stone.x, stone.y, r);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = 'rgba(25, 35, 45, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Speckle in the granite, rotating with the stone.
    ctx.save();
    disc(ctx, stone.x, stone.y, r);
    ctx.clip();
    ctx.translate(stone.x, stone.y);
    ctx.rotate(stone.angle || 0);
    ctx.fillStyle = 'rgba(40, 52, 64, 0.35)';
    for (let i = 0; i < 14; i += 1) {
      const a = hash01(3100 + i) * TAU;
      const d = (0.35 + hash01(3200 + i) * 0.6) * r;
      disc(ctx, Math.cos(a) * d, Math.sin(a) * d, 1 + hash01(3300 + i) * 1.4);
      ctx.fill();
    }
    ctx.restore();

    // Team cap: domed disc in the team colour.
    const cap = ctx.createRadialGradient(
      stone.x - r * 0.3, stone.y - r * 0.36, r * 0.12,
      stone.x, stone.y, r * 0.78,
    );
    cap.addColorStop(0, kit.bodyLight);
    cap.addColorStop(0.65, kit.body);
    cap.addColorStop(1, kit.rim);
    disc(ctx, stone.x, stone.y, r * 0.74);
    ctx.fillStyle = cap;
    ctx.fill();
    ctx.strokeStyle = withAlpha(kit.rim, 0.9);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Handle: two feet and a grip bar, swung by the stone's rotation.
    ctx.save();
    ctx.translate(stone.x, stone.y);
    ctx.rotate(stone.angle || 0);
    ctx.fillStyle = kit.rim;
    disc(ctx, -r * 0.34, 0, r * 0.17);
    ctx.fill();
    disc(ctx, r * 0.34, 0, r * 0.17);
    ctx.fill();
    const grip = ctx.createLinearGradient(-r * 0.4, -r * 0.2, r * 0.4, r * 0.2);
    grip.addColorStop(0, kit.handleAccent);
    grip.addColorStop(0.5, kit.handle);
    grip.addColorStop(1, kit.handleAccent);
    ctx.strokeStyle = grip;
    ctx.lineWidth = r * 0.30;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.36, 0);
    ctx.quadraticCurveTo(0, -r * 0.30, r * 0.36, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.36, r * 0.10);
    ctx.quadraticCurveTo(0, -r * 0.18, r * 0.36, r * 0.10);
    ctx.stroke();
    ctx.restore();

    // Specular kiss on the shoulder.
    ellipse(ctx, stone.x - r * 0.44, stone.y - r * 0.52, r * 0.30, r * 0.16, -0.6);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fill();
  }

  // -------------------------------------------------------------- curlers

  // Top-down athletes. Who is on the ice depends on the phase: the
  // deliverer crouched in the hack while aiming, two sweepers flanking
  // the travelling stone, and the skip standing by the house calling
  // the line with a raised broom.
  _paintCurlers(ctx, game, venue, t) {
    const throwing = TEAMS[game.currentTeam] || TEAMS.red;
    const defending = TEAMS[game.currentTeam === 'red' ? 'yellow' : 'red'];

    // Skip of the throwing team, parked beside the house all end.
    const skipX = SHEET.centerX + SHEET.r12 + 52;
    const skipY = SHEET.teeY + 26 + Math.sin(t * 1.6) * 2;
    this._paintCurler(ctx, {
      x: skipX, y: skipY, kit: throwing, facing: -Math.PI / 2,
      pose: 'skip', t, phase: 0,
    });
    // Rival skip watches from the far side, broom grounded.
    this._paintCurler(ctx, {
      x: SHEET.centerX - SHEET.r12 - 52, y: SHEET.teeY - 34,
      kit: defending, facing: Math.PI / 2, pose: 'watch', t, phase: 2.1,
    });

    if (game.phase === 'aim' || game.phase === 'title' || game.phase === 'ai_thinking') {
      // Deliverer low in the hack, slider leg stretched toward the house.
      const sway = Math.sin(t * 1.8) * 1.6;
      this._paintCurler(ctx, {
        x: SHEET.centerX - 30 + sway, y: SHEET.hackY + 34,
        kit: throwing, facing: -Math.PI / 2, pose: 'deliver', t, phase: 0.6,
      });
      // Sweepers waiting at the hog line, brooms resting.
      for (const side of [-1, 1]) {
        this._paintCurler(ctx, {
          x: SHEET.centerX + side * 120, y: SHEET.hogDeliveryY + 30,
          kit: throwing, facing: -Math.PI / 2, pose: 'wait', t,
          phase: side > 0 ? 1.4 : 3.0,
        });
      }
    }

    if (game.phase === 'sliding' && game.activeStone && !game.activeStone.removed) {
      const stone = game.activeStone;
      const sweeping = Boolean(game.isSweeping);
      const scrub = game.sweepPhase || 0;
      // One sweeper each side, a stride ahead of the stone, brushes
      // working the ice right in its path when sweeping is on.
      for (const side of [-1, 1]) {
        const stride = Math.sin(t * 9 + (side > 0 ? Math.PI : 0)) * 4;
        this._paintCurler(ctx, {
          x: stone.x + side * 44,
          y: stone.y - 26 + stride * 0.4,
          kit: throwing,
          facing: -Math.PI / 2 + side * 0.22,
          pose: sweeping ? 'sweep' : 'escort',
          t,
          phase: scrub * 14 + (side > 0 ? Math.PI : 0),
          brushSide: side,
        });
      }
      if (sweeping) this._paintSweepFrost(ctx, stone, t);
    }
    void venue;
  }

  // Frost plume kicked up by two brushes working hard.
  _paintSweepFrost(ctx, stone, t) {
    for (let i = 0; i < 26; i += 1) {
      const seed = Math.floor(t * 18) * 31 + i * 7;
      const spread = (hash01(seed) - 0.5) * 74;
      const lift = hash01(seed + 1) * 30;
      const px = stone.x + spread;
      const py = stone.y - STONE.radius - 8 - lift;
      const r = 3 + hash01(seed + 2) * 8;
      const puff = ctx.createRadialGradient(px, py, 0, px, py, r);
      puff.addColorStop(0, 'rgba(255,255,255,0.55)');
      puff.addColorStop(1, 'rgba(220,242,255,0)');
      ctx.fillStyle = puff;
      disc(ctx, px, py, r);
      ctx.fill();
    }
    // Melted sheen directly ahead of the stone.
    ellipse(ctx, stone.x, stone.y - STONE.radius - 16, 34, 13);
    ctx.fillStyle = 'rgba(190, 232, 255, 0.30)';
    ctx.fill();
  }

  // A single top-down curler: shadow, legs, jacket torso with team
  // trim, head with cap, arms, and a broom whose angle sells the pose.
  _paintCurler(ctx, { x, y, kit, facing, pose, t, phase, brushSide = 1 }) {
    ctx.save();
    ctx.translate(x, y);

    // Soft shadow pooled under the athlete.
    ellipse(ctx, 4, 8, 21, 15);
    ctx.fillStyle = 'rgba(30, 55, 80, 0.32)';
    ctx.fill();

    ctx.rotate(facing + Math.PI / 2); // local -y now points "forward"

    const bob = pose === 'sweep' || pose === 'escort'
      ? Math.abs(Math.sin(phase)) * 2.4
      : Math.sin(t * 2 + phase) * 1.1;
    ctx.translate(0, -bob * 0.35);

    // Legs: slider leg stretched forward when delivering, scissoring
    // strides while escorting, planted stance otherwise.
    ctx.lineCap = 'round';
    const legSpread = pose === 'deliver' ? 7 : 9;
    const stride = pose === 'escort' || pose === 'sweep' ? Math.sin(phase) * 11 : 0;
    for (const side of [-1, 1]) {
      const footY = pose === 'deliver'
        ? (side < 0 ? -30 : 15)
        : 17 + (side < 0 ? stride : -stride);
      const footX = side * legSpread + (pose === 'deliver' && side < 0 ? 3 : 0);
      ctx.strokeStyle = '#1d2735';
      ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.moveTo(side * 6, 6);
      ctx.lineTo(footX, footY);
      ctx.stroke();
      // Shoe with a pale slider pad.
      ellipse(ctx, footX, footY + 2, 5.5, 8);
      ctx.fillStyle = '#10161f';
      ctx.fill();
      ellipse(ctx, footX, footY + 2, 3.4, 5.4);
      ctx.fillStyle = 'rgba(220,238,250,0.85)';
      ctx.fill();
    }

    // Broom, drawn before the torso so hands can grip over the shaft.
    this._paintBroom(ctx, kit, pose, phase, brushSide);

    // Torso: jacket rounded at the shoulders, tapering to the waist.
    const jacket = ctx.createLinearGradient(-15, -14, 15, 14);
    jacket.addColorStop(0, kit.bodyLight);
    jacket.addColorStop(0.55, kit.jacket);
    jacket.addColorStop(1, kit.rim);
    ctx.beginPath();
    ctx.moveTo(-15, -6);
    ctx.quadraticCurveTo(-16, -16, -6, -17);
    ctx.lineTo(6, -17);
    ctx.quadraticCurveTo(16, -16, 15, -6);
    ctx.quadraticCurveTo(13, 9, 7, 13);
    ctx.lineTo(-7, 13);
    ctx.quadraticCurveTo(-13, 9, -15, -6);
    ctx.closePath();
    ctx.fillStyle = jacket;
    ctx.fill();
    ctx.strokeStyle = 'rgba(10, 16, 26, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Trim stripe across the chest and a zipper line.
    ctx.strokeStyle = kit.jacketTrim;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-13.5, -3);
    ctx.quadraticCurveTo(0, 1.5, 13.5, -3);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(0, 12);
    ctx.stroke();

    // Arms reaching to the broom (or raised for the skip's call).
    ctx.strokeStyle = kit.jacket;
    ctx.lineWidth = 7;
    const hands = this._handTargets(pose, phase, brushSide);
    for (const side of [-1, 1]) {
      const hand = hands[side < 0 ? 0 : 1];
      ctx.beginPath();
      ctx.moveTo(side * 13, -11);
      ctx.quadraticCurveTo(side * 19, (hand.y - 11) / 2, hand.x, hand.y);
      ctx.stroke();
      disc(ctx, hand.x, hand.y, 4.4);
      ctx.fillStyle = '#e8b98d';
      ctx.fill();
    }

    // Head: skin, hair cap in team trim, tiny ear hints.
    disc(ctx, 0, -21, 8.6);
    ctx.fillStyle = '#eec39b';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -21.5, 8.6, Math.PI * 0.95, Math.PI * 2.05);
    ctx.quadraticCurveTo(0, -27, -8.6, -21.5);
    ctx.closePath();
    ctx.fillStyle = kit.jacketTrim === '#f5efe1' ? kit.jacket : kit.jacketTrim;
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,16,26,0.35)';
    ctx.lineWidth = 1;
    disc(ctx, 0, -21, 8.6);
    ctx.stroke();

    ctx.restore();
  }

  _handTargets(pose, phase, brushSide) {
    switch (pose) {
      case 'sweep': {
        const scrub = Math.sin(phase) * 9;
        return [
          { x: brushSide * 16 + scrub * 0.4, y: -22 + scrub },
          { x: brushSide * 24 + scrub * 0.4, y: -34 + scrub },
        ];
      }
      case 'escort':
        return [{ x: -18, y: -16 }, { x: 18, y: -16 }];
      case 'deliver':
        return [{ x: 14, y: -26 }, { x: -17, y: 2 }];
      case 'skip':
        return [{ x: -6, y: -38 }, { x: 17, y: -8 }];
      case 'watch':
        return [{ x: -15, y: -14 }, { x: 13, y: -20 }];
      default: // wait
        return [{ x: -16, y: -12 }, { x: 16, y: -12 }];
    }
  }

  // Broom shaft and brush head, angled per pose. Sweeping brushes sit
  // flat ahead of the athlete and saw back and forth with the phase.
  _paintBroom(ctx, kit, pose, phase, brushSide) {
    ctx.save();
    ctx.lineCap = 'round';
    let tipX = 20;
    let tipY = -30;
    let buttX = -14;
    let buttY = 8;
    if (pose === 'sweep') {
      const scrub = Math.sin(phase) * 10;
      tipX = brushSide * 27 + scrub * 0.4;
      tipY = -40 + scrub;
      buttX = brushSide * 8;
      buttY = -6 + scrub * 0.5;
    } else if (pose === 'skip') {
      tipX = -8;
      tipY = -52;
      buttX = 4;
      buttY = -2;
    } else if (pose === 'deliver') {
      tipX = 26;
      tipY = -18;
      buttX = -20;
      buttY = 16;
    } else if (pose === 'escort') {
      tipX = 24;
      tipY = -26;
      buttX = -18;
      buttY = 10;
    }

    // Shaft.
    ctx.strokeStyle = '#3a4656';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(buttX, buttY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(buttX, buttY - 1);
    ctx.lineTo(tipX, tipY - 1);
    ctx.stroke();

    // Brush head: pad plus bristle fringe, perpendicular to the shaft.
    const ang = Math.atan2(tipY - buttY, tipX - buttX) + Math.PI / 2;
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(ang);
    rr(ctx, -13, -4.5, 26, 9, 4);
    ctx.fillStyle = kit.jacket;
    ctx.fill();
    ctx.strokeStyle = kit.jacketTrim;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240, 248, 255, 0.8)';
    ctx.lineWidth = 1.1;
    for (let i = -5; i <= 5; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * 2.3, 4.5);
      ctx.lineTo(i * 2.3, 8);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }

  // -------------------------------------------------------------- effects

  // Impact rings, frost spray particles, and the sweeping shout.
  _paintEffects(ctx, game) {
    for (const wave of game.shockwaves || []) {
      const lifeK = clamp01(wave.life / (wave.maxLife || 0.42));
      disc(ctx, wave.x, wave.y, wave.r);
      ctx.strokeStyle = withAlpha(
        wave.color && wave.color.startsWith('#') ? wave.color : '#ffe6a3',
        lifeK * 0.85,
      );
      ctx.lineWidth = 1 + lifeK * 4;
      ctx.stroke();
      disc(ctx, wave.x, wave.y, wave.r * 0.62);
      ctx.strokeStyle = `rgba(255,255,255,${lifeK * 0.5})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    for (const p of game.particles || []) {
      const lifeK = clamp01(p.life / (p.maxLife || 0.62));
      disc(ctx, p.x, p.y, Math.max(0.6, p.size * (0.5 + lifeK * 0.7)));
      ctx.fillStyle = p.color && p.color.startsWith('#')
        ? withAlpha(p.color, lifeK)
        : `rgba(255,255,255,${lifeK})`;
      ctx.fill();
    }

    // While the brushes are down, the skip's shout rides over the stone.
    if (game.phase === 'sliding' && game.isSweeping && game.activeStone) {
      const stone = game.activeStone;
      const bounce = Math.abs(Math.sin((game.pulseTime || 0) * 7)) * 5;
      ctx.save();
      ctx.font = `900 25px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(8, 24, 42, 0.85)';
      const label = 'HURRY HARD!';
      ctx.strokeText(label, stone.x, stone.y - 74 - bounce);
      ctx.fillStyle = '#bfeaff';
      ctx.fillText(label, stone.x, stone.y - 74 - bounce);
      ctx.restore();
    }
  }

  // ---------------------------------------------------------- side panels

  // Broadcast furniture in the dark margins: venue card and aim gauge
  // on the left, end/score summary under the house camera on the right.
  _paintSidePanels(ctx, game, venue, t) {
    this._panel(ctx, venue, 26, 40, 218, 196);
    ctx.textAlign = 'left';
    ctx.fillStyle = withAlpha(venue.trim, 0.95);
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('FROSTHAVEN CLASSIC', 44, 70);
    ctx.fillStyle = '#f7f1e3';
    ctx.font = `800 23px ${FONT_STACK}`;
    venue.name.split(' ').forEach((word, i) => {
      ctx.fillText(word.toUpperCase(), 44, 100 + i * 27);
    });
    ctx.font = `600 12px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(225, 236, 248, 0.75)';
    const iceNote = venue.frictionMult < 0.99
      ? 'Keen ice · stones run on'
      : venue.frictionMult > 1.01
        ? 'Heavy ice · hold your weight'
        : 'True ice · honest curl';
    ctx.fillText(iceNote, 44, 100 + venue.name.split(' ').length * 27 + 6);
    ctx.fillText(
      game.mode === 'drills' ? `Skill drill ${(game.drillIndex ?? 0) + 1} of 6` : `End ${game.end} of ${game.totalEnds}`,
      44, 216,
    );

    // Aim gauge: weight bar, spin direction, whose stone is next.
    this._panel(ctx, venue, 26, 258, 218, 168);
    ctx.fillStyle = withAlpha(venue.trim, 0.95);
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('DELIVERY', 44, 286);
    const aim = game.aim || { angle: 0, speed: 370, spin: 1 };
    const weightK = clamp01((aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed));
    ctx.fillStyle = 'rgba(225,236,248,0.8)';
    ctx.font = `600 12px ${FONT_STACK}`;
    ctx.fillText('WEIGHT', 44, 312);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(weightK * 100)}%`, 226, 312);
    ctx.textAlign = 'left';
    rr(ctx, 44, 320, 182, 12, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    if (weightK > 0.01) {
      const bar = ctx.createLinearGradient(44, 0, 226, 0);
      bar.addColorStop(0, '#7ce0ff');
      bar.addColorStop(0.65, '#ffd166');
      bar.addColorStop(1, '#ff7a66');
      rr(ctx, 44, 320, 182 * weightK, 12, 6);
      ctx.fillStyle = bar;
      ctx.fill();
    }
    // Tick marks for draw / guard / takeout neighbourhoods.
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const k of [0.42, 0.58, 0.9]) ctx.fillRect(44 + 182 * k, 318, 2, 16);
    ctx.font = `600 10px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(225,236,248,0.65)';
    ctx.textAlign = 'center';
    // Centres spread wider than the tick marks so GUARD and DRAW keep a
    // clear gap between them even at thumbnail size.
    ctx.fillText('GUARD', 110, 348);
    ctx.fillText('DRAW', 160, 348);
    ctx.fillText('HIT', 44 + 182 * 0.9, 348);
    ctx.textAlign = 'left';

    ctx.font = `700 13px ${FONT_STACK}`;
    ctx.fillStyle = '#f7f1e3';
    ctx.fillText(aim.spin >= 0 ? 'Spin: clockwise ↻' : 'Spin: counter ↺', 44, 376);
    const turnKit = TEAMS[game.currentTeam] || TEAMS.red;
    disc(ctx, 52, 400, 8);
    ctx.fillStyle = turnKit.body;
    ctx.fill();
    ctx.strokeStyle = turnKit.rim;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#f7f1e3';
    ctx.font = `800 14px ${FONT_STACK}`;
    ctx.fillText(`${turnKit.name} TO THROW`, 68, 405);

    // Stones remaining, as two rows of mini stones bottom-left.
    this._panel(ctx, venue, 26, 448, 218, 150);
    ctx.fillStyle = withAlpha(venue.trim, 0.95);
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('STONES IN HAND', 44, 476);
    ['red', 'yellow'].forEach((teamId, row) => {
      const kit = TEAMS[teamId];
      const left = game.stonesLeft ? game.stonesLeft[teamId] : 0;
      ctx.fillStyle = '#f7f1e3';
      ctx.font = `800 13px ${FONT_STACK}`;
      ctx.fillText(kit.short, 44, 508 + row * 44);
      for (let i = 0; i < 6; i += 1) {
        const cx = 104 + i * 21;
        const cy = 502 + row * 44;
        disc(ctx, cx, cy, 8.5);
        ctx.fillStyle = i < left ? kit.body : 'rgba(255,255,255,0.10)';
        ctx.fill();
        ctx.strokeStyle = i < left ? kit.rim : 'rgba(255,255,255,0.25)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        if (i < left) {
          disc(ctx, cx - 2.5, cy - 2.5, 2.4);
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.fill();
        }
      }
      if (game.hammer === teamId && game.mode !== 'drills') {
        ctx.fillStyle = withAlpha(venue.trim, 0.95);
        ctx.font = `800 11px ${FONT_STACK}`;
        ctx.fillText('HAMMER', 44, 526 + row * 44);
      }
    });

    // Right margin under the house cam: running score and phase note.
    this._panel(ctx, venue, VIEW.width - 244, 356, 218, 242);
    ctx.fillStyle = withAlpha(venue.trim, 0.95);
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('SCOREBOARD', VIEW.width - 226, 384);
    ['red', 'yellow'].forEach((teamId, row) => {
      const kit = TEAMS[teamId];
      const yy = 418 + row * 58;
      rr(ctx, VIEW.width - 226, yy - 26, 182, 46, 10);
      ctx.fillStyle = withAlpha(kit.body, 0.22);
      ctx.fill();
      ctx.strokeStyle = withAlpha(kit.glow, 0.55);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      disc(ctx, VIEW.width - 206, yy - 3, 11);
      ctx.fillStyle = kit.body;
      ctx.fill();
      ctx.strokeStyle = kit.rim;
      ctx.stroke();
      ctx.fillStyle = '#f7f1e3';
      ctx.font = `800 16px ${FONT_STACK}`;
      ctx.fillText(kit.name, VIEW.width - 188, yy + 3);
      ctx.textAlign = 'right';
      ctx.font = `900 30px ${FONT_STACK}`;
      ctx.fillText(String(game.scores ? game.scores[teamId] : 0), VIEW.width - 58, yy + 7);
      ctx.textAlign = 'left';
    });

    ctx.font = `600 12.5px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(225,236,248,0.8)';
    const phaseNote = {
      title: 'Welcome to the bonspiel.',
      aim: 'Drag on the ice to aim.',
      sliding: game.isSweeping ? 'Brushes down — hurry hard!' : 'Stone away…',
      ai_thinking: 'Amber skip is reading it.',
      end_summary: 'Measuring the house…',
      drill_result: 'Drill judged.',
      match_over: 'Match decided.',
    }[game.phase] || '';
    ctx.fillText(phaseNote, VIEW.width - 226, 552);
    // Blinking live dot, broadcast style.
    if (Math.sin(t * 3.2) > -0.2) {
      disc(ctx, VIEW.width - 218, 576, 5);
      ctx.fillStyle = '#ff5a52';
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(247,241,227,0.9)';
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('LIVE · SHEET A', VIEW.width - 206, 580);
  }

  // Frosted dark card with a trim hairline, used by every side panel.
  _panel(ctx, venue, x, y, w, h) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    rr(ctx, x, y, w, h, 16);
    const fill = ctx.createLinearGradient(x, y, x, y + h);
    fill.addColorStop(0, 'rgba(24, 36, 54, 0.88)');
    fill.addColorStop(1, 'rgba(10, 16, 28, 0.92)');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = withAlpha(venue.trim, 0.4);
    ctx.lineWidth = 1.2;
    rr(ctx, x, y, w, h, 16);
    ctx.stroke();
  }

  // ------------------------------------------------------------- house cam

  // Magnified inset of the house, top-right, so tight measures and
  // freezes read clearly even from across the room.
  _paintHouseCam(ctx, game, venue, t) {
    const cx = VIEW.width - 135;
    const cy = 172;
    const radius = 118;
    const zoom = 0.92;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    disc(ctx, cx, cy, radius + 7);
    ctx.fillStyle = venue.boardDark;
    ctx.fill();
    ctx.restore();

    ctx.save();
    disc(ctx, cx, cy, radius);
    ctx.clip();
    const ice = ctx.createRadialGradient(cx, cy, 10, cx, cy, radius);
    ice.addColorStop(0, venue.iceCenter);
    ice.addColorStop(1, venue.iceEdge);
    ctx.fillStyle = ice;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    // Tee and centre lines through the magnified house.
    ctx.strokeStyle = 'rgba(33, 83, 124, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();

    this._paintHouse(ctx, venue, cx, cy, zoom, t);

    // Stones near the house, remapped into inset coordinates.
    for (const stone of game.stones || []) {
      if (!stone || stone.removed) continue;
      const dx = (stone.x - SHEET.centerX) * zoom;
      const dy = (stone.y - SHEET.teeY) * zoom;
      if (Math.hypot(dx, dy) > radius + STONE.radius) continue;
      this._paintStone(ctx, {
        ...stone,
        x: cx + dx,
        y: cy + dy,
        vx: 0,
        vy: 0,
      }, t, game.activeStone === stone);
    }

    // Forecast rest point, if it lands in frame.
    if (game.phase === 'aim') {
      const pts = forecastPoints(game.prediction);
      if (pts.length > 1) {
        const rest = pts[pts.length - 1];
        const dx = (rest.x - SHEET.centerX) * zoom;
        const dy = (rest.y - SHEET.teeY) * zoom;
        if (Math.hypot(dx, dy) < radius) {
          disc(ctx, cx + dx, cy + dy, STONE.radius + 3 + Math.sin(t * 4) * 2);
          ctx.strokeStyle = 'rgba(255, 209, 102, 0.95)';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      }
    }

    // Glass glare across the lens.
    const glare = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    glare.addColorStop(0.3, 'rgba(255,255,255,0)');
    glare.addColorStop(0.46, 'rgba(255,255,255,0.16)');
    glare.addColorStop(0.6, 'rgba(255,255,255,0)');
    ctx.fillStyle = glare;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.restore();

    // Bezel, label tab, and recording dot.
    disc(ctx, cx, cy, radius + 3);
    ctx.strokeStyle = withAlpha(venue.trim, 0.9);
    ctx.lineWidth = 3;
    ctx.stroke();
    rr(ctx, cx - 58, cy - radius - 16, 116, 26, 13);
    ctx.fillStyle = 'rgba(8, 16, 28, 0.92)';
    ctx.fill();
    ctx.strokeStyle = withAlpha(venue.trim, 0.7);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    if (Math.sin(t * 3.2) > -0.2) {
      disc(ctx, cx - 40, cy - radius - 3, 4.5);
      ctx.fillStyle = '#ff5a52';
      ctx.fill();
    }
    ctx.fillStyle = '#f7f1e3';
    ctx.font = `800 13px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('HOUSE CAM', cx + 8, cy - radius + 1.5);
  }

  // -------------------------------------------------------------- callouts

  // Floating announcements: scale in, drift up, fade out, always with
  // a dark outline so they read over bright ice.
  _paintCallouts(ctx, game) {
    for (const callout of game.callouts || []) {
      const lifeK = clamp01(callout.life / (callout.maxLife || 1.45));
      const enterK = clamp01((1 - lifeK) * 6);
      const scale = 0.7 + 0.3 * (1 - (1 - enterK) ** 3);
      const alpha = Math.min(1, lifeK * 2.4);
      ctx.save();
      ctx.translate(callout.x, callout.y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = `900 30px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(7, 18, 32, 0.88)';
      ctx.strokeText(callout.text, 0, 0);
      ctx.fillStyle = callout.color || '#ffe29a';
      ctx.fillText(callout.text, 0, 0);
      // Underline flourish that shrinks as the callout ages.
      const w = ctx.measureText(callout.text).width;
      ctx.fillStyle = callout.color || '#ffe29a';
      rr(ctx, (-w / 2) * lifeK, 10, w * lifeK, 4, 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _paintVignette(ctx, venue) {
    const v = ctx.createRadialGradient(
      VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.42,
      VIEW.width / 2, VIEW.height / 2, VIEW.width * 0.72,
    );
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, withAlpha(venue.bgEdge, 0.55));
    ctx.fillStyle = v;
    ctx.fillRect(-24, -24, VIEW.width + 48, VIEW.height + 48);
  }
}
