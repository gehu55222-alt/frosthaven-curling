// Canvas painter for Frosthaven Curling.
//
// Rendering splits into a baked layer and a live layer. Everything that
// never moves during a match — lodge backdrop, timber frame, pebbled ice,
// rings, lines, lanterns — is painted once onto an off-screen canvas at
// construction time. Each frame then blits that sheet and draws only what
// changed: brush trails, the aim forecast, stones, the broom, spray and
// callouts. That keeps the frame cost proportional to the action instead
// of the scenery, and the sheet can afford detail a per-frame repaint
// could not.
//
// The look is a cedar lodge at night: warm wood and brass around a cold,
// bright sheet, so the ice reads as the stage and the room as the frame.

import { VIEW, SHEET, STONE, TEAMS, PALETTE } from './constants.js';
import { isStoneInHouse, distanceToButton } from './physics.js';

const TAU = Math.PI * 2;

// Deterministic speckle source for the ice pebble. A tiny linear congruential
// generator keeps the frost pattern identical on every load and in every
// screenshot, which matters when screenshots are the cover art.
function frostRandom(seedStart) {
  let seed = seedStart;
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

function roundedPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function disc(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function ringStroke(ctx, x, y, r, stroke, width) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

function label(ctx, text, x, y, font, fill, align = 'center') {
  ctx.font = font;
  ctx.fillStyle = fill;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
}

// ---------------------------------------------------------------------------
// Baked layer painters. Each takes the 2d context of the off-screen sheet.
// ---------------------------------------------------------------------------

function paintLodge(ctx) {
  const glow = ctx.createRadialGradient(
    VIEW.width / 2, VIEW.height / 2, 140,
    VIEW.width / 2, VIEW.height / 2, 780,
  );
  glow.addColorStop(0, '#2e211a');
  glow.addColorStop(0.62, '#1e1611');
  glow.addColorStop(1, '#110c0a');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  // Vertical cedar boards, suggested rather than drawn: one hairline of
  // warm light every plank width is enough at this scale.
  ctx.strokeStyle = 'rgba(255, 226, 188, 0.035)';
  ctx.lineWidth = 1;
  for (let x = 24; x < VIEW.width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, VIEW.height);
    ctx.stroke();
  }
}

function paintFrame(ctx) {
  const fx = SHEET.x - 22;
  const fy = SHEET.y - 16;
  const fw = SHEET.w + 44;
  const fh = SHEET.h + 32;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.66)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 10;
  roundedPath(ctx, fx, fy, fw, fh, 18);
  const timber = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
  timber.addColorStop(0, PALETTE.timberHighlight);
  timber.addColorStop(0.28, PALETTE.timberMid);
  timber.addColorStop(0.74, PALETTE.timberDark);
  timber.addColorStop(1, '#3a271e');
  ctx.fillStyle = timber;
  ctx.fill();
  ctx.restore();

  // Brass inlay where timber meets ice.
  roundedPath(ctx, SHEET.x - 5, SHEET.y - 5, SHEET.w + 10, SHEET.h + 10, 12);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  return { fx, fy, fw, fh };
}

function paintIce(ctx) {
  ctx.save();
  roundedPath(ctx, SHEET.x, SHEET.y, SHEET.w, SHEET.h, 8);
  ctx.clip();

  const ice = ctx.createLinearGradient(SHEET.x, 0, SHEET.x + SHEET.w, 0);
  ice.addColorStop(0, '#c7deec');
  ice.addColorStop(0.09, '#e4f1f9');
  ice.addColorStop(0.5, '#f5fbfe');
  ice.addColorStop(0.91, '#e4f1f9');
  ice.addColorStop(1, '#c7deec');
  ctx.fillStyle = ice;
  ctx.fillRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h);

  // Pebble: thousands of frozen droplets catching the light. Two tones,
  // bright sparkle and cool shadow, at sub-pixel radii.
  const rand = frostRandom(90210);
  for (let i = 0; i < 2600; i += 1) {
    const px = SHEET.x + rand() * SHEET.w;
    const py = SHEET.y + rand() * SHEET.h;
    const r = 0.55 + rand() * 1.15;
    disc(ctx, px, py, r, rand() > 0.48 ? 'rgba(255,255,255,0.55)' : 'rgba(128,172,204,0.14)');
  }

  paintSheetMarkings(ctx);
  paintRailShadows(ctx);
  ctx.restore();
}

function paintSheetMarkings(ctx) {
  const cx = SHEET.centerX;
  const ty = SHEET.teeY;

  // Centre line, dashed so stones crossing it stay readable.
  ctx.strokeStyle = PALETTE.lineCenter;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(cx, SHEET.y);
  ctx.lineTo(cx, SHEET.y + SHEET.h);
  ctx.stroke();
  ctx.setLineDash([]);

  // The house, outside in: twelve, eight, four, button.
  const rings = [
    [SHEET.r12, PALETTE.ring12, '#173a5c'],
    [SHEET.r8, PALETTE.ring8, 'rgba(31,78,121,0.35)'],
    [SHEET.r4, PALETTE.ring4, '#8d2b27'],
    [SHEET.rButton, PALETTE.ringButton, '#8d2b27'],
  ];
  for (const [r, fill, edge] of rings) {
    disc(ctx, cx, ty, r, fill);
    ringStroke(ctx, cx, ty, r, edge, 1.5);
  }

  // Brass pin at the exact tee.
  ctx.strokeStyle = 'rgba(20, 40, 60, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 8, ty);
  ctx.lineTo(cx + 8, ty);
  ctx.moveTo(cx, ty - 8);
  ctx.lineTo(cx, ty + 8);
  ctx.stroke();

  // Tee and back lines run the full width of the sheet.
  const fullLine = (y, colour, width) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(SHEET.x, y);
    ctx.lineTo(SHEET.x + SHEET.w, y);
    ctx.stroke();
  };
  fullLine(ty, PALETTE.lineTee, 2);
  fullLine(SHEET.backLineY, 'rgba(31,78,121,0.6)', 2);

  // Hog lines are bands, not hairlines, with their names stencilled on.
  const hogBand = (y, name) => {
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = PALETTE.lineHog;
    ctx.fillRect(SHEET.x, y - 3, SHEET.w, 6);
    ctx.restore();
    label(ctx, name, SHEET.x + 12, y - 7, '600 10px system-ui, sans-serif', 'rgba(130,35,35,0.55)', 'left');
  };
  hogBand(SHEET.hogHouseY, 'HOG LINE');
  hogBand(SHEET.hogDeliveryY, 'RELEASE LINE');

  label(ctx, 'HOUSE', SHEET.x + SHEET.w - 14, ty - SHEET.r12 + 16,
    '600 11px system-ui, sans-serif', 'rgba(31,78,121,0.28)', 'right');
  label(ctx, 'FREE GUARD ZONE', SHEET.x + SHEET.w - 14, SHEET.hogHouseY - 12,
    '600 11px system-ui, sans-serif', 'rgba(31,78,121,0.28)', 'right');

  // Ring size stencils along the centre line.
  label(ctx, '12 FT', cx, ty + SHEET.r12 - 6, '600 9px system-ui, sans-serif', 'rgba(255,255,255,0.4)');
  label(ctx, '8 FT', cx, ty + SHEET.r8 - 6, '600 9px system-ui, sans-serif', 'rgba(31,78,121,0.5)');
  label(ctx, '4 FT', cx, ty + SHEET.r4 - 6, '600 9px system-ui, sans-serif', 'rgba(255,255,255,0.75)');

  // The hack: a dark block with two brass footholds.
  ctx.fillStyle = '#2d3748';
  roundedPath(ctx, cx - 28, SHEET.hackY - 8, 56, 16, 4);
  ctx.fill();
  ctx.fillStyle = PALETTE.brass;
  ctx.fillRect(cx - 22, SHEET.hackY - 4, 16, 8);
  ctx.fillRect(cx + 6, SHEET.hackY - 4, 16, 8);
}

function paintRailShadows(ctx) {
  const shade = (y0, y1, from, to) => {
    const grad = ctx.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, from);
    grad.addColorStop(1, to);
    ctx.fillStyle = grad;
    ctx.fillRect(SHEET.x, Math.min(y0, y1), SHEET.w, Math.abs(y1 - y0));
  };
  shade(SHEET.y, SHEET.y + 18, 'rgba(18,42,62,0.22)', 'rgba(18,42,62,0)');
  shade(SHEET.y + SHEET.h, SHEET.y + SHEET.h - 18, 'rgba(18,42,62,0.16)', 'rgba(18,42,62,0)');
}

function paintLanterns(ctx, frame) {
  const corners = [
    [frame.fx + 10, frame.fy + 10],
    [frame.fx + frame.fw - 10, frame.fy + 10],
    [frame.fx + 10, frame.fy + frame.fh - 10],
    [frame.fx + frame.fw - 10, frame.fy + frame.fh - 10],
  ];
  for (const [lx, ly] of corners) {
    const halo = ctx.createRadialGradient(lx, ly, 2, lx, ly, 58);
    halo.addColorStop(0, 'rgba(255, 212, 128, 0.45)');
    halo.addColorStop(0.35, 'rgba(220, 155, 68, 0.16)');
    halo.addColorStop(1, 'rgba(220, 155, 68, 0)');
    disc(ctx, lx, ly, 58, halo);
    disc(ctx, lx, ly, 4.5, '#ffe29a');
    ringStroke(ctx, lx, ly, 4.5, PALETTE.brass, 1.6);
  }
}

// ---------------------------------------------------------------------------
// Live layer. The renderer class holds the baked sheet and paints one frame
// of action over it.
// ---------------------------------------------------------------------------

export class CurlingRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sheet = this.bakeSheet();
  }

  bakeSheet() {
    const off = document.createElement('canvas');
    off.width = VIEW.width;
    off.height = VIEW.height;
    const ctx = off.getContext('2d');
    paintLodge(ctx);
    const frame = paintFrame(ctx);
    paintIce(ctx);
    paintLanterns(ctx, frame);
    return off;
  }

  render(state) {
    const ctx = this.ctx;
    ctx.save();
    if (state.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * state.shake * 2, (Math.random() - 0.5) * state.shake * 2);
    }

    ctx.drawImage(this.sheet, 0, 0);
    this.paintTrails(state.trails);
    this.paintShotRing(state.stones);

    if (state.phase === 'aim' && state.currentTeam === 'red') {
      this.paintForecast(state.prediction, state.predictionSweep, state.aim);
    }
    if (state.phase === 'sliding' && state.isSweeping && state.activeStone && !state.activeStone.removed) {
      this.paintBroom(state.activeStone, state.sweepPhase);
    }

    for (const stone of state.stones) {
      if (!stone.removed) this.paintStone(stone, stone === state.activeStone);
    }

    if (state.phase === 'aim') {
      this.paintStone(
        {
          team: state.currentTeam,
          x: SHEET.centerX,
          y: SHEET.hackY,
          angle: state.aim.spin * 0.45,
          spin: state.aim.spin,
        },
        true,
      );
      this.paintAimArrow(state.aim);
    }

    this.paintParticles(state.particles);
    this.paintCallouts(state.callouts);
    ctx.restore();
  }

  // Brush trails: a swept stretch leaves a polished, bright lane; an
  // unswept stone leaves only a faint scuff. Segments fade with age and
  // toward the tail, so the newest line is always the loudest.
  paintTrails(trails) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const trail of trails) {
      const pts = trail.points;
      for (let i = 1; i < pts.length; i += 1) {
        const fade = trail.ageAlpha * (i / pts.length);
        const seg = (colour, width) => {
          ctx.strokeStyle = colour;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
          ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        };
        if (pts[i].swept) {
          seg(`rgba(110, 200, 245, ${0.42 * fade})`, 17);
          seg(`rgba(255, 255, 255, ${0.72 * fade})`, 7);
        } else {
          seg(`rgba(118, 165, 198, ${0.18 * fade})`, 6);
        }
      }
    }
    ctx.restore();
  }

  // Dashed circle through the shot stone: every stone inside it is losing,
  // which is the one fact a skip actually reads off the house.
  paintShotRing(stones) {
    const inHouse = stones
      .filter((s) => !s.removed && isStoneInHouse(s))
      .sort((a, b) => distanceToButton(a) - distanceToButton(b));
    if (inHouse.length === 0) return;

    const shot = inHouse[0];
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 4]);
    ringStroke(ctx, SHEET.centerX, SHEET.teeY, distanceToButton(shot), TEAMS[shot.team].glow, 1.6);
    ctx.restore();
  }

  paintForecast(forecast, sweptForecast, aim) {
    if (!forecast || forecast.points.length < 2) return;
    const ctx = this.ctx;
    ctx.save();

    const trace = (points, colour, width, dash) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const p of points) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    if (sweptForecast) {
      trace(sweptForecast.points, 'rgba(72, 180, 232, 0.35)', 2, [3, 5]);
      ringStroke(ctx, sweptForecast.endX, sweptForecast.endY, STONE.radius * 0.9, 'rgba(72,180,232,0.35)', 2);
    }

    trace(
      forecast.points,
      aim.spin > 0 ? 'rgba(184, 50, 47, 0.65)' : 'rgba(31, 78, 121, 0.65)',
      2.6,
      [7, 7],
    );

    // Ghost of the stone where the forecast says it will rest, coloured to
    // match its line: red for a clockwise handle, blue for counter.
    const ghostFill = aim.spin > 0 ? 'rgba(184, 50, 47, 0.16)' : 'rgba(31, 78, 121, 0.16)';
    const ghostRing = aim.spin > 0 ? 'rgba(184, 50, 47, 0.72)' : 'rgba(31, 78, 121, 0.72)';
    disc(ctx, forecast.endX, forecast.endY, STONE.radius, ghostFill);
    ringStroke(ctx, forecast.endX, forecast.endY, STONE.radius, ghostRing, 2);
    ctx.restore();
  }

  paintAimArrow(aim) {
    const ctx = this.ctx;
    const reach = 36 + ((aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed)) * 62;
    const tipX = SHEET.centerX + Math.sin(aim.angle) * reach;
    const tipY = SHEET.hackY - Math.cos(aim.angle) * reach;

    ctx.save();
    ctx.strokeStyle = 'rgba(20, 28, 38, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(SHEET.centerX, SHEET.hackY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    disc(ctx, tipX, tipY, 5, PALETTE.brass);
    ctx.restore();
  }

  paintBroom(stone, phase) {
    const ctx = this.ctx;
    const swing = Math.sin(phase * 18);
    ctx.save();
    ctx.translate(stone.x + swing * 14, stone.y - STONE.radius - 13);
    ctx.rotate(swing * 0.25);

    // Pad, glowing melt line, and shaft leaning back toward the sweeper.
    ctx.fillStyle = '#e63946';
    roundedPath(ctx, -18, -5, 36, 10, 4);
    ctx.fill();
    ctx.strokeStyle = '#1d1511';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = 'rgba(130, 215, 255, 0.55)';
    ctx.fillRect(-16, 4, 32, 4);

    ctx.strokeStyle = '#3d281c';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(22, -36);
    ctx.stroke();
    ctx.restore();
  }

  paintStone(stone, highlighted) {
    const ctx = this.ctx;
    const team = TEAMS[stone.team];
    const r = STONE.radius;

    ctx.save();
    ctx.translate(stone.x, stone.y);

    // Contact shadow, offset down-sheet from the light.
    ctx.fillStyle = 'rgba(14, 32, 48, 0.34)';
    ctx.beginPath();
    ctx.ellipse(2, 4, r * 1.02, r * 0.94, 0, 0, TAU);
    ctx.fill();

    // Granite body with a lit shoulder.
    const granite = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.15, 0, 0, r);
    granite.addColorStop(0, '#8d99a6');
    granite.addColorStop(0.55, '#596572');
    granite.addColorStop(1, '#313942');
    disc(ctx, 0, 0, r, granite);

    if (highlighted) ringStroke(ctx, 0, 0, r + 2.2, team.glow, 2.2);

    // Team collar and its rim.
    disc(ctx, 0, 0, r * 0.72, team.body);
    ringStroke(ctx, 0, 0, r * 0.72, team.rim, 1.6);

    // Specular glint on the running band.
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.3, -r * 0.32, r * 0.34, r * 0.18, -0.65, 0, TAU);
    ctx.fill();

    // Handle, turned by the stone's own rotation.
    ctx.rotate(stone.angle || 0);
    ctx.fillStyle = team.handle;
    roundedPath(ctx, -r * 0.42, -r * 0.17, r * 0.84, r * 0.34, 3);
    ctx.fill();
    ctx.strokeStyle = team.handleAccent;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  paintParticles(particles) {
    const ctx = this.ctx;
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      disc(ctx, p.x, p.y, p.size, p.color);
      ctx.restore();
    }
  }

  paintCallouts(callouts) {
    const ctx = this.ctx;
    // Stack simultaneous banners vertically so e.g. HURRY HARD! and
    // TAKEOUT! never print on top of each other: each later callout that
    // would land within a line-height of an earlier one steps up a row.
    const placed = [];
    for (const c of callouts) {
      let drawY = c.y;
      for (const other of placed) {
        if (Math.abs(other.x - c.x) < 190 && Math.abs(other.y - drawY) < 30) {
          drawY = other.y - 30;
        }
      }
      placed.push({ x: c.x, y: drawY });
      ctx.save();
      ctx.globalAlpha = Math.min(1, c.life / 0.4);
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(18, 13, 11, 0.85)';
      ctx.strokeText(c.text, c.x, drawY);
      ctx.fillStyle = c.color || '#ffe29a';
      ctx.fillText(c.text, c.x, drawY);
      ctx.restore();
    }
  }
}
