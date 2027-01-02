// Frosthaven Curling v4.1 — broadcast-style 2.5D canvas renderer (Round 3).
//
// Layering, back to front: cached arena/ice backdrop (pebbled sheet, house
// rings, LED rail, crowd wings), brush trails, shot-stone measure ring,
// predicted curl path with its sweet-spot halo, impact shockwaves, the Skip
// behind the house, granite stones, flanking sweepers with the sweep-rhythm
// pulse, the thrower at the hack while aiming, particles, floating callouts,
// then the two screen-space overlays that sit outside the sheet: the
// left-wing delivery/streak telemetry card and the House Cam picture-in-picture.

import { VIEW, SHEET, STONE, TEAMS, VENUES, POWER_ZONES } from './constants.js';
import { getHouseMeasure } from './physics.js';
import { getPowerZone, getStreakMultiplier } from './game.js';

// ---- small drawing helpers (v4.1) -------------------------------------------
// These only fold repeated path boilerplate; every call below issues exactly
// the same canvas operations, in the same order, as the inline code it replaces.

const TAU = Math.PI * 2;
const FONT = 'system-ui, sans-serif';

// Clamp `value` into [low, high].
const clampTo = (value, low, high) => Math.min(high, Math.max(low, value));

// 0..1 breathing pulse driven by the shared pulse clock.
const pulse01 = (clock, rate) => 0.5 + 0.5 * Math.sin(clock * rate);

// Begin a full-circle path (caller sets style, then fills or strokes).
function circlePath(g, cx, cy, radius) {
  g.beginPath();
  g.arc(cx, cy, radius, 0, TAU);
}

function fillCircle(g, cx, cy, radius) {
  circlePath(g, cx, cy, radius);
  g.fill();
}

function strokeCircle(g, cx, cy, radius) {
  circlePath(g, cx, cy, radius);
  g.stroke();
}

// Filled ellipse centred at (cx, cy); rotation defaults to axis-aligned.
function fillEllipse(g, cx, cy, rx, ry, rotation = 0) {
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, rotation, 0, TAU);
  g.fill();
}

// Straight segment as its own path, stroked with the current style.
function strokeSegment(g, x0, y0, x1, y1) {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}

// Radial gradient from a list of [offset, colour] stops.
function radialStops(g, x0, y0, r0, x1, y1, r1, stops) {
  const gradient = g.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (const [offset, colour] of stops) gradient.addColorStop(offset, colour);
  return gradient;
}

export class CurlingRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.venueId = 'alpine';
    this.iceCache = null;
    this.stoneTextures = {};
    this.buildIceCache('alpine');
    this.buildStoneTexture('red');
    this.buildStoneTexture('yellow');
  }

  setVenue(venueId) {
    if (this.venueId === venueId && this.iceCache) return;
    this.venueId = VENUES[venueId] ? venueId : 'alpine';
    this.buildIceCache(this.venueId);
  }

  // Deterministic Park–Miller generator so cached textures never shimmer
  // between rebuilds; seeds are part of the look, do not change them.
  makeRand(seedInit) {
    let state = seedInit;
    return () => {
      state = (state * 16807) % 2147483647;
      return (state - 1) / 2147483646;
    };
  }

  // Pre-render one granite stone sprite per team (body, speckles, cap, glints).
  buildStoneTexture(teamId) {
    const radius = STONE.radius;
    const spriteSize = Math.ceil(radius * 2 + 12);
    const centre = spriteSize / 2;
    const sprite = document.createElement('canvas');
    sprite.width = spriteSize;
    sprite.height = spriteSize;
    const g = sprite.getContext('2d');
    const team = TEAMS[teamId];
    const nextRandom = this.makeRand(teamId === 'red' ? 913 : 2771);

    g.save();
    g.translate(centre, centre);

    // Bevelled granite body, lit from the upper left.
    g.fillStyle = radialStops(g, -radius * 0.36, -radius * 0.36, radius * 0.1, 0, 0, radius, [
      [0, '#c8d4e0'],
      [0.42, '#6b7988'],
      [0.8, '#303a45'],
      [1, '#161c24'],
    ]);
    fillCircle(g, 0, 0, radius);

    // Mineral speckle, clipped to the stone outline.
    g.save();
    circlePath(g, 0, 0, radius);
    g.clip();
    for (let speck = 0; speck < 92; speck++) {
      const angle = nextRandom() * TAU;
      const distance = nextRandom() * radius;
      g.fillStyle = nextRandom() > 0.43 ? 'rgba(248, 253, 255, 0.38)' : 'rgba(12, 18, 26, 0.45)';
      fillCircle(g, Math.cos(angle) * distance, Math.sin(angle) * distance, 0.6 + nextRandom() * 1.15);
    }
    g.restore();

    // Polished striking-band highlight.
    g.strokeStyle = 'rgba(238, 246, 255, 0.62)';
    g.lineWidth = 1.9;
    strokeCircle(g, 0, 0, radius * 0.89);

    // Glossy recessed cap in the team colour.
    g.fillStyle = radialStops(g, -radius * 0.25, -radius * 0.28, radius * 0.08, 0, 0, radius * 0.72, [
      [0, team.bodyLight],
      [0.54, team.body],
      [1, team.rim],
    ]);
    fillCircle(g, 0, 0, radius * 0.72);

    // Glassy inner bevel, upper arc only.
    g.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    g.lineWidth = 1.25;
    g.beginPath();
    g.arc(0, 0, radius * 0.63, -Math.PI * 0.92, Math.PI * 0.08);
    g.stroke();

    // Two specular glints: a strong one top-left, a faint bounce bottom-right.
    g.fillStyle = 'rgba(255, 255, 255, 0.45)';
    fillEllipse(g, -radius * 0.28, -radius * 0.3, radius * 0.34, radius * 0.16, -0.68);
    g.fillStyle = 'rgba(255, 255, 255, 0.2)';
    fillEllipse(g, radius * 0.28, radius * 0.36, radius * 0.2, radius * 0.09, -0.65);

    g.restore();
    this.stoneTextures[teamId] = sprite;
  }

  // Paint the whole static scene once per venue; render() just blits it.
  buildIceCache(venueId = 'alpine') {
    const venue = VENUES[venueId] || VENUES.alpine;
    const backdrop = document.createElement('canvas');
    backdrop.width = VIEW.width;
    backdrop.height = VIEW.height;
    const g = backdrop.getContext('2d');
    const nextRandom = this.makeRand(4219);

    // Arena atmosphere: radial wash from the venue palette.
    g.fillStyle = radialStops(g, VIEW.width / 2, VIEW.height * 0.4, 165, VIEW.width / 2, VIEW.height / 2, 810, [
      [0, venue.bgCenter],
      [0.55, venue.bgMid],
      [1, venue.bgEdge],
    ]);
    g.fillRect(0, 0, VIEW.width, VIEW.height);

    // Faint roof-truss diagonals across both wings.
    g.save();
    g.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    g.lineWidth = 2;
    for (let beamY = 80; beamY < VIEW.height; beamY += 92) {
      g.beginPath();
      g.moveTo(0, beamY);
      g.lineTo(SHEET.x - 24, beamY - 16);
      g.moveTo(VIEW.width, beamY);
      g.lineTo(SHEET.x + SHEET.w + 24, beamY - 16);
      g.stroke();
    }
    g.restore();

    // Tiered crowd silhouettes flanking the sheet, with scattered colours.
    for (let side = 0; side < 2; side++) {
      const wingLeft = side === 0 ? 0 : SHEET.x + SHEET.w + 26;
      const wingRight = side === 0 ? SHEET.x - 26 : VIEW.width;
      const wingWidth = wingRight - wingLeft;
      for (let tier = 0; tier < 12; tier++) {
        const tierX = wingLeft + (side === 0 ? tier * 12 : wingWidth - tier * 12 - 10);
        g.fillStyle = tier % 2 === 0 ? 'rgba(26, 42, 68, 0.4)' : 'rgba(10, 18, 32, 0.56)';
        g.fillRect(tierX, 0, 12, VIEW.height);
        for (let fan = 0; fan < 24; fan++) {
          const fanY = nextRandom() * VIEW.height;
          const fanRadius = 2.6 + nextRandom() * 3.8;
          const colourPick = nextRandom();
          if (colourPick < 0.14) g.fillStyle = 'rgba(224, 98, 90, 0.25)';
          else if (colourPick < 0.29) g.fillStyle = 'rgba(246, 200, 106, 0.24)';
          else if (colourPick < 0.48) g.fillStyle = 'rgba(136, 202, 248, 0.2)';
          else g.fillStyle = 'rgba(65, 88, 118, 0.24)';
          fillCircle(g, tierX + 6 + (nextRandom() - 0.5) * 6, fanY, fanRadius);
        }
      }
    }

    // Out-of-focus spotlight bokeh on the wings.
    const bokehSpots = [
      { x: 112, y: 122, r: 108, col: venue.bokehA },
      { x: 196, y: 392, r: 120, col: venue.bokehB },
      { x: 96, y: 610, r: 92, col: venue.bokehA },
      { x: 1168, y: 132, r: 108, col: venue.bokehA },
      { x: 1086, y: 395, r: 126, col: venue.bokehB },
      { x: 1184, y: 605, r: 92, col: venue.bokehA },
    ];
    for (const spot of bokehSpots) {
      g.fillStyle = radialStops(g, spot.x, spot.y, 4, spot.x, spot.y, spot.r, [
        [0, spot.col],
        [1, 'rgba(0,0,0,0)'],
      ]);
      fillCircle(g, spot.x, spot.y, spot.r);
    }

    // Rotated venue banners down each wing.
    const wingBanner = (bannerX, rotation, text) => {
      g.save();
      g.fillStyle = 'rgba(255, 244, 218, 0.08)';
      g.font = `800 16px ${FONT}`;
      g.textAlign = 'center';
      g.translate(bannerX, 360);
      g.rotate(rotation);
      g.fillText(text, 0, 0);
      g.restore();
    };
    wingBanner(254, -Math.PI / 2, `${venue.name.toUpperCase()}  ·  FROSTHAVEN CLASSIC`);
    wingBanner(1026, Math.PI / 2, 'CHAMPIONSHIP SHEET A  ·  PEBBLED ICE');

    // Raised rink frame around the sheet, dropped onto the arena floor.
    const frameX = SHEET.x - 22;
    const frameY = SHEET.y - 12;
    const frameW = SHEET.w + 44;
    const frameH = SHEET.h + 24;

    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.8)';
    g.shadowBlur = 42;
    g.shadowOffsetY = 12;
    this.roundRect(g, frameX, frameY, frameW, frameH, 16);
    const frameGradient = g.createLinearGradient(frameX, frameY, frameX + frameW, frameY + frameH);
    frameGradient.addColorStop(0, venue.boardLight);
    frameGradient.addColorStop(0.28, venue.boardMid);
    frameGradient.addColorStop(0.72, venue.boardDark);
    frameGradient.addColorStop(1, venue.boardMid);
    g.fillStyle = frameGradient;
    g.fill();
    g.restore();

    // Venue-coloured LED glow just inside the rail.
    g.save();
    this.roundRect(g, SHEET.x - 5.5, SHEET.y - 5.5, SHEET.w + 11, SHEET.h + 11, 11);
    g.strokeStyle = venue.ledStrip;
    g.globalAlpha = 0.34;
    g.lineWidth = 4.2;
    g.stroke();
    g.restore();

    // Slate inner bevel, then the metallic trim line.
    this.roundRect(g, SHEET.x - 7, SHEET.y - 7, SHEET.w + 14, SHEET.h + 14, 11);
    g.strokeStyle = '#182434';
    g.lineWidth = 4.5;
    g.stroke();

    this.roundRect(g, SHEET.x - 3.5, SHEET.y - 3.5, SHEET.w + 7, SHEET.h + 7, 10);
    g.strokeStyle = venue.trim;
    g.lineWidth = 2.0;
    g.stroke();

    // Everything ice-bound from here is clipped to the sheet.
    g.save();
    this.roundRect(g, SHEET.x, SHEET.y, SHEET.w, SHEET.h, 8);
    g.clip();

    // Ice base: darker at the boards, brightest down the middle.
    const iceGradient = g.createLinearGradient(SHEET.x, SHEET.y, SHEET.x + SHEET.w, SHEET.y);
    iceGradient.addColorStop(0, venue.iceEdge);
    iceGradient.addColorStop(0.08, venue.iceMid);
    iceGradient.addColorStop(0.5, venue.iceCenter);
    iceGradient.addColorStop(0.92, venue.iceMid);
    iceGradient.addColorStop(1, venue.iceEdge);
    g.fillStyle = iceGradient;
    g.fillRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h);

    // Brushed lane grain running the length of the sheet.
    for (let lane = 0; lane < 42; lane++) {
      const laneX = SHEET.x + 28 + nextRandom() * (SHEET.w - 56);
      const laneW = 1.5 + nextRandom() * 5.5;
      g.fillStyle = nextRandom() > 0.5 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(130, 178, 212, 0.06)';
      g.fillRect(laneX, SHEET.y, laneW, SHEET.h);
    }

    // Overhead spotlight pools, strongest over the house.
    const lightPools = [
      { x: SHEET.centerX, y: SHEET.teeY, r: 245, a: 0.34 },
      { x: SHEET.centerX, y: 428, r: 268, a: 0.16 },
      { x: SHEET.centerX - 185, y: 258, r: 165, a: 0.13 },
      { x: SHEET.centerX + 185, y: 258, r: 165, a: 0.13 },
    ];
    for (const pool of lightPools) {
      g.fillStyle = radialStops(g, pool.x, pool.y, 12, pool.x, pool.y, pool.r, [
        [0, `rgba(255, 255, 255, ${pool.a})`],
        [1, 'rgba(255, 255, 255, 0)'],
      ]);
      fillCircle(g, pool.x, pool.y, pool.r);
    }

    // Crystalline pebble frost.
    for (let pebble = 0; pebble < 4200; pebble++) {
      const pebbleX = SHEET.x + nextRandom() * SHEET.w;
      const pebbleY = SHEET.y + nextRandom() * SHEET.h;
      const pebbleRadius = 0.5 + nextRandom() * 1.2;
      g.fillStyle = nextRandom() > 0.45 ? 'rgba(255,255,255,0.68)' : 'rgba(108,158,196,0.15)';
      fillCircle(g, pebbleX, pebbleY, pebbleRadius);
    }

    // Diagonal broadcast sheen across the ice.
    const sheen = g.createLinearGradient(SHEET.x, SHEET.y + 70, SHEET.x + SHEET.w, SHEET.y + 440);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.44, 'rgba(255,255,255,0.22)');
    sheen.addColorStop(0.54, 'rgba(255,255,255,0.03)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sheen;
    g.fillRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h);

    // Club crest watermark between the hog lines.
    g.save();
    g.fillStyle = 'rgba(22, 68, 114, 0.085)';
    g.font = `900 32px ${FONT}`;
    g.textAlign = 'center';
    g.fillText('FROSTHAVEN', SHEET.centerX, 444);
    g.font = `700 10.5px ${FONT}`;
    g.fillStyle = 'rgba(22, 68, 114, 0.19)';
    g.fillText(venue.watermark, SHEET.centerX, 463);
    g.restore();

    // Ruler ticks along both sidelines.
    g.strokeStyle = 'rgba(26, 74, 122, 0.22)';
    g.lineWidth = 1;
    for (let tickY = SHEET.y + 30; tickY < SHEET.y + SHEET.h - 20; tickY += 28) {
      g.beginPath();
      g.moveTo(SHEET.x + 6, tickY);
      g.lineTo(SHEET.x + 14, tickY);
      g.moveTo(SHEET.x + SHEET.w - 6, tickY);
      g.lineTo(SHEET.x + SHEET.w - 14, tickY);
      g.stroke();
    }

    // Dashed centre line.
    g.strokeStyle = 'rgba(26, 74, 122, 0.38)';
    g.lineWidth = 1.6;
    g.setLineDash([8, 6]);
    strokeSegment(g, SHEET.centerX, SHEET.y, SHEET.centerX, SHEET.y + SHEET.h);
    g.setLineDash([]);

    // House: soft halo, then the four painted rings outside-in.
    const buttonX = SHEET.centerX;
    const buttonY = SHEET.teeY;
    g.fillStyle = radialStops(g, buttonX, buttonY, SHEET.r12 - 6, buttonX, buttonY, SHEET.r12 + 24, [
      [0, 'rgba(92, 180, 240, 0.22)'],
      [1, 'rgba(92, 180, 240, 0)'],
    ]);
    fillCircle(g, buttonX, buttonY, SHEET.r12 + 24);

    const paintRing = (ringRadius, fill, stroke, strokeWidth = 1.8) => {
      circlePath(g, buttonX, buttonY, ringRadius);
      g.fillStyle = fill;
      g.fill();
      if (stroke) {
        g.strokeStyle = stroke;
        g.lineWidth = strokeWidth;
        g.stroke();
      }
    };
    paintRing(SHEET.r12, venue.ring12, '#0e2944', 2.2);
    paintRing(SHEET.r8, '#f5f9fc', 'rgba(26, 74, 122, 0.42)', 1.5);
    paintRing(SHEET.r4, venue.ring4, '#7f1a19', 1.7);
    paintRing(SHEET.rButton, '#faf3e0', '#7f1a19', 1.4);

    // Dashed calibration rings halfway between the painted ones.
    g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    g.lineWidth = 0.9;
    g.setLineDash([3, 5]);
    strokeCircle(g, buttonX, buttonY, (SHEET.r12 + SHEET.r8) * 0.5);
    g.strokeStyle = 'rgba(26, 74, 122, 0.18)';
    strokeCircle(g, buttonX, buttonY, (SHEET.r8 + SHEET.r4) * 0.5);
    g.setLineDash([]);

    // Button pin crosshair.
    g.strokeStyle = 'rgba(20, 40, 62, 0.55)';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(buttonX - 9, buttonY);
    g.lineTo(buttonX + 9, buttonY);
    g.moveTo(buttonX, buttonY - 9);
    g.lineTo(buttonX, buttonY + 9);
    g.stroke();

    // Tee line and back line, board to board.
    g.strokeStyle = '#21537c';
    g.lineWidth = 2;
    strokeSegment(g, SHEET.x, buttonY, SHEET.x + SHEET.w, buttonY);

    g.strokeStyle = 'rgba(26, 74, 122, 0.62)';
    g.lineWidth = 2;
    strokeSegment(g, SHEET.x, SHEET.backLineY, SHEET.x + SHEET.w, SHEET.backLineY);

    // Hog line (house end) and release line (delivery end).
    const paintHogLine = (lineY, label) => {
      g.fillStyle = '#c8423b';
      g.globalAlpha = 0.85;
      g.fillRect(SHEET.x, lineY - 3, SHEET.w, 6);
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(130, 32, 32, 0.72)';
      g.font = `700 10px ${FONT}`;
      g.textAlign = 'left';
      g.fillText(label, SHEET.x + 18, lineY - 7);
    };
    paintHogLine(SHEET.hogHouseY, 'HOG LINE');
    paintHogLine(SHEET.hogDeliveryY, 'RELEASE LINE');

    // Ring diameter labels along the centre line below the button.
    g.font = `700 9px ${FONT}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,0.78)';
    g.fillText('12 FT', buttonX, buttonY + SHEET.r12 - 7);
    g.fillStyle = 'rgba(26,74,122,0.62)';
    g.fillText('8 FT', buttonX, buttonY + SHEET.r8 - 7);
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.fillText('4 FT', buttonX, buttonY + SHEET.r4 - 6);

    // Zone labels on the right boards.
    g.fillStyle = 'rgba(26, 74, 122, 0.38)';
    g.font = `700 10px ${FONT}`;
    g.textAlign = 'right';
    g.fillText('HOUSE', SHEET.x + SHEET.w - 18, buttonY - SHEET.r12 + 16);
    g.fillText('FREE GUARD ZONE', SHEET.x + SHEET.w - 18, SHEET.hogHouseY - 12);

    // Hack block with its two footholds.
    g.fillStyle = '#1f2937';
    this.roundRect(g, buttonX - 30, SHEET.hackY - 8, 60, 16, 4);
    g.fill();
    g.fillStyle = venue.trim;
    g.fillRect(buttonX - 24, SHEET.hackY - 4, 18, 8);
    g.fillRect(buttonX + 6, SHEET.hackY - 4, 18, 8);

    // Board shadow / frost vignette on all four ice edges.
    const edgeShade = (x0, y0, x1, y1, stops, rectX, rectY, rectW, rectH) => {
      const shade = g.createLinearGradient(x0, y0, x1, y1);
      for (const [offset, colour] of stops) shade.addColorStop(offset, colour);
      g.fillStyle = shade;
      g.fillRect(rectX, rectY, rectW, rectH);
    };
    edgeShade(0, SHEET.y, 0, SHEET.y + 26,
      [[0, 'rgba(14, 34, 54, 0.3)'], [1, 'rgba(14, 34, 54, 0)']],
      SHEET.x, SHEET.y, SHEET.w, 26);
    edgeShade(0, SHEET.y + SHEET.h - 24, 0, SHEET.y + SHEET.h,
      [[0, 'rgba(14, 34, 54, 0)'], [1, 'rgba(14, 34, 54, 0.24)']],
      SHEET.x, SHEET.y + SHEET.h - 24, SHEET.w, 24);
    edgeShade(SHEET.x, 0, SHEET.x + 22, 0,
      [[0, 'rgba(14, 34, 54, 0.2)'], [1, 'rgba(14, 34, 54, 0)']],
      SHEET.x, SHEET.y, 22, SHEET.h);
    edgeShade(SHEET.x + SHEET.w - 22, 0, SHEET.x + SHEET.w, 0,
      [[0, 'rgba(14, 34, 54, 0)'], [1, 'rgba(14, 34, 54, 0.2)']],
      SHEET.x + SHEET.w - 22, SHEET.y, 22, SHEET.h);

    g.restore();

    // Warm lanterns at the four frame corners.
    const lanterns = [
      { x: frameX + 10, y: frameY + 10 },
      { x: frameX + frameW - 10, y: frameY + 10 },
      { x: frameX + 10, y: frameY + frameH - 10 },
      { x: frameX + frameW - 10, y: frameY + frameH - 10 },
    ];
    for (const lantern of lanterns) {
      g.fillStyle = radialStops(g, lantern.x, lantern.y, 2, lantern.x, lantern.y, 56, [
        [0, 'rgba(255, 228, 152, 0.65)'],
        [0.42, 'rgba(220, 158, 68, 0.2)'],
        [1, 'rgba(220, 158, 68, 0)'],
      ]);
      fillCircle(g, lantern.x, lantern.y, 56);

      g.fillStyle = '#fff0c2';
      fillCircle(g, lantern.x, lantern.y, 4.6);
      g.strokeStyle = venue.trim;
      g.lineWidth = 1.4;
      g.stroke();
    }

    this.iceCache = backdrop;
  }

  // Rounded-rectangle path; caller fills and/or strokes it.
  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // One frame: backdrop, in-sheet action under camera shake, then overlays.
  render(state) {
    if (state.venueId && state.venueId !== this.venueId) {
      this.setVenue(state.venueId);
    }
    const ctx = this.ctx;
    const clock = state.pulseTime || 0;
    ctx.save();

    if (state.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * state.shake * 2, (Math.random() - 0.5) * state.shake * 2);
    }

    ctx.drawImage(this.iceCache, 0, 0);

    // Melt-gloss brush trails under everything else.
    this.drawTrails(ctx, state.trails);

    // Shot-stone measure ring and badge.
    const measure = getHouseMeasure(state.stones);
    this.drawMeasureOverlay(ctx, measure, clock);

    // Predicted curl while the player aims, and as the title showcase.
    if ((state.phase === 'aim' && state.currentTeam === 'red') || state.phase === 'title') {
      this.drawPrediction(ctx, state.prediction, state.predictionSweep, state.aim, clock);
    }

    // Collision shockwaves.
    this.drawShockwaves(ctx, state.shockwaves || []);

    // Skip behind the house, broom on the target line while aiming.
    this.drawSkip(ctx, state.currentTeam || 'red', state.aim, clock, state.phase === 'aim' || state.phase === 'title');

    // Stones still in play, flagged by their scoring status.
    for (const stone of state.stones) {
      if (!stone.removed) {
        const isClosest = measure.closest && measure.closest.stone.id === stone.id;
        const isScoring = measure.scoringIds.has(stone.id);
        this.drawStone(ctx, stone, stone === state.activeStone, isClosest, isScoring, clock);
      }
    }

    // Sweepers flank the travelling stone; pulse ring while sweeping bites.
    if (state.phase === 'sliding' && state.activeStone && !state.activeStone.removed) {
      if ((state.sweepPulse || 0) > 0.05) {
        this.drawSweepPulseRing(ctx, state.activeStone, state.sweepPulse, clock);
      }
      this.drawFlankingSweepers(ctx, state.activeStone, state.sweepPhase || 0, state.isSweeping);
    }

    // At the hack: thrower, ready stone, and the aim arrow.
    if (state.phase === 'aim') {
      this.drawThrower(ctx, SHEET.centerX, SHEET.hackY + 18, state.currentTeam, state.aim.angle);
      this.drawStone(
        ctx,
        {
          team: state.currentTeam,
          x: SHEET.centerX,
          y: SHEET.hackY,
          angle: state.aim.spin * 0.45,
          spin: state.aim.spin,
        },
        true,
        false,
        false,
        clock
      );
      this.drawAimIndicator(ctx, state.aim);
    }

    // Ice spray and collision sparks, then floating callouts on top.
    this.drawParticles(ctx, state.particles);
    this.drawCallouts(ctx, state.callouts);

    ctx.restore();

    // Screen-space overlays (never shaken, never on the title screen):
    // left-wing telemetry card, and House Cam once it has something to show.
    if (state.phase !== 'title') {
      this.drawTelemetryPanel(ctx, state);
    }
    if (state.phase !== 'title' && (measure.inHouse.length > 0 || state.phase === 'sliding')) {
      this.drawHousePiP(ctx, state, measure);
    }
  }

  // Left-wing card: power-curve zones (GUARD / DRAW / TAKEOUT), weight and
  // turn readout, precision-streak pips, mastery score, last-shot rating.
  drawTelemetryPanel(ctx, state) {
    const venue = VENUES[this.venueId] || VENUES.alpine;
    const panelX = 18;
    const panelY = 76;
    const panelW = 224;
    const panelH = 212;
    const aim = state.aim || { speed: 370, spin: 1 };
    const zone = getPowerZone(aim.speed);
    const stats = state.stats || { streak: 0, masteryPoints: 0, lastRating: null };
    const multiplier = getStreakMultiplier(stats.streak || 0);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(11, 18, 30, 0.9)';
    this.roundRect(ctx, panelX, panelY, panelW, panelH, 12);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = venue.trim;
    ctx.lineWidth = 1.4;
    this.roundRect(ctx, panelX, panelY, panelW, panelH, 12);
    ctx.stroke();

    ctx.fillStyle = '#ffe5aa';
    ctx.font = `800 9.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('● DELIVERY & STREAK', panelX + 12, panelY + 19);

    // Power-curve bar: active zone lit, the rest dimmed.
    const barX = panelX + 14;
    const barY = panelY + 36;
    const barW = panelW - 28;
    const barH = 12;

    for (const powerZone of POWER_ZONES) {
      const segmentX = barX + powerZone.min * barW;
      const segmentW = (powerZone.max - powerZone.min) * barW - 1.5;
      ctx.fillStyle = powerZone.color;
      ctx.globalAlpha = zone.id === powerZone.id ? 0.96 : 0.28;
      this.roundRect(ctx, segmentX, barY, Math.max(4, segmentW), barH, 3);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Weight pointer riding the bar.
    const pointerX = barX + zone.ratio * barW;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0c111b';
    ctx.lineWidth = 1.6;
    circlePath(ctx, pointerX, barY + barH / 2, 7.2);
    ctx.fill();
    ctx.stroke();

    // Zone names centred under their segments.
    ctx.font = `800 9px ${FONT}`;
    ctx.textAlign = 'center';
    const labelCentres = [barX + barW * 0.21, barX + barW * 0.56, barX + barW * 0.85];
    POWER_ZONES.forEach((powerZone, index) => {
      ctx.fillStyle = zone.id === powerZone.id ? '#ffffff' : 'rgba(204, 216, 232, 0.56)';
      ctx.fillText(powerZone.label, labelCentres[index], barY + barH + 15);
    });

    // Weight percentage and turn direction pill.
    const weightPct = Math.round(zone.ratio * 100);
    const spinText = aim.spin > 0 ? '↻ OUT-TURN (CW)' : '↺ IN-TURN (CCW)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    this.roundRect(ctx, barX, panelY + 76, barW, 24, 6);
    ctx.fill();
    ctx.font = `700 9.5px ${FONT}`;
    ctx.fillStyle = '#f5e8c8';
    ctx.textAlign = 'left';
    ctx.fillText(`WT ${weightPct}%`, barX + 9, panelY + 91.5);
    ctx.textAlign = 'right';
    ctx.fillStyle = aim.spin > 0 ? '#ffb5ae' : '#9ee5ff';
    ctx.fillText(spinText, barX + barW - 9, panelY + 91.5);

    // Divider between delivery and streak sections.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    strokeSegment(ctx, barX, panelY + 112, barX + barW, panelY + 112);

    // Precision streak heading with its hot-hand multiplier.
    ctx.textAlign = 'left';
    ctx.font = `700 9px ${FONT}`;
    ctx.fillStyle = '#b9c6d8';
    ctx.fillText('PRECISION STREAK', barX, panelY + 130);

    ctx.textAlign = 'right';
    ctx.font = `900 13px ${FONT}`;
    ctx.fillStyle = multiplier > 1 ? '#ffd86b' : '#dfe8f5';
    ctx.fillText(`×${multiplier.toFixed(1)}`, barX + barW, panelY + 131);

    // Four streak pips, warming in colour as the streak grows.
    const pipW = (barW - 12) / 4;
    for (let pip = 0; pip < 4; pip++) {
      const lit = pip < (stats.streak || 0);
      ctx.fillStyle = lit ? (pip >= 2 ? '#ffd166' : '#6ef2d6') : 'rgba(255, 255, 255, 0.11)';
      this.roundRect(ctx, barX + pip * (pipW + 4), panelY + 139, pipW, 8, 3);
      ctx.fill();
    }

    // Mastery score readout.
    ctx.textAlign = 'left';
    ctx.font = `700 9.5px ${FONT}`;
    ctx.fillStyle = '#b9c6d8';
    ctx.fillText('MASTERY SCORE', barX, panelY + 168);
    ctx.textAlign = 'right';
    ctx.font = `900 13.5px ${FONT}`;
    ctx.fillStyle = '#ffe5aa';
    ctx.fillText(String(stats.masteryPoints || 0), barX + barW, panelY + 168.5);

    // Last shot's tactical rating, when there is one.
    if (stats.lastRating && stats.lastRating.label) {
      const scored = stats.lastRating.pts > 0;
      ctx.fillStyle = scored ? 'rgba(110, 242, 214, 0.16)' : 'rgba(255, 255, 255, 0.06)';
      ctx.strokeStyle = scored ? 'rgba(110, 242, 214, 0.55)' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      this.roundRect(ctx, barX, panelY + 178, barW, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.font = `800 9.5px ${FONT}`;
      ctx.fillStyle = scored ? '#99f7df' : '#cbd6e6';
      ctx.textAlign = 'center';
      const pointsSuffix = stats.lastRating.pts > 0 ? `  +${stats.lastRating.pts}` : '';
      ctx.fillText(`LAST: ${stats.lastRating.label}${pointsSuffix}`, barX + barW / 2, panelY + 192.5);
    }

    ctx.restore();
  }

  // Cyan rhythm halo around the stone while sweeping is effective.
  drawSweepPulseRing(ctx, stone, sweepPulse, pulseTime) {
    const wave = pulse01(pulseTime, 14);
    const ringRadius = STONE.radius + 10 + wave * 12;
    ctx.save();
    ctx.strokeStyle = '#7ce4ff';
    ctx.globalAlpha = 0.28 + sweepPulse * 0.42 * (1 - wave * 0.4);
    ctx.lineWidth = 2.6;
    strokeCircle(ctx, stone.x, stone.y, ringRadius);
    ctx.restore();
  }

  // Skip behind the back line; while aiming, shifted toward the target line
  // and tapping the broom on the ice.
  drawSkip(ctx, teamId, aim, pulseTime, showTargetBroom) {
    const team = TEAMS[teamId] || TEAMS.red;
    const targetX = showTargetBroom
      ? clampTo(SHEET.centerX + Math.sin(aim.angle) * 280, SHEET.centerX - 110, SHEET.centerX + 110)
      : SHEET.centerX;
    const skipX = clampTo(targetX * 0.45 + SHEET.centerX * 0.55, SHEET.x + 60, SHEET.x + SHEET.w - 60);
    const skipY = SHEET.backLineY - 2;

    ctx.save();
    ctx.translate(skipX, skipY);

    ctx.fillStyle = 'rgba(10, 22, 38, 0.28)';
    fillEllipse(ctx, 3, 5, 16, 10);

    ctx.fillStyle = team.jacket;
    this.roundRect(ctx, -14, -7, 28, 14, 7);
    ctx.fill();
    ctx.strokeStyle = team.jacketTrim;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (showTargetBroom) {
      const tapBob = Math.sin(pulseTime * 4) * 2;
      ctx.strokeStyle = '#202630';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      strokeSegment(ctx, 10, 2, 14, 24 + tapBob);
      ctx.fillStyle = '#e63946';
      this.roundRect(ctx, 5, 22 + tapBob, 18, 6, 3);
      ctx.fill();
    }

    // Head with a team-colour cap.
    ctx.fillStyle = '#f2d3b8';
    fillCircle(ctx, 0, 1, 7.5);
    ctx.fillStyle = team.rim;
    ctx.beginPath();
    ctx.arc(0, -1, 7.6, Math.PI, TAU);
    ctx.fill();

    ctx.restore();
  }

  // Crouched thrower silhouette behind the hack, leaning into the aim.
  drawThrower(ctx, x, y, teamId, aimAngle) {
    const team = TEAMS[teamId] || TEAMS.red;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(aimAngle * 0.45);

    ctx.fillStyle = 'rgba(10, 22, 38, 0.3)';
    fillEllipse(ctx, 2, 6, 17, 13);

    // Trailing legs.
    ctx.fillStyle = '#1b2430';
    this.roundRect(ctx, -10, 4, 8, 16, 4);
    ctx.fill();
    this.roundRect(ctx, 2, 2, 8, 15, 4);
    ctx.fill();

    // Jacket torso.
    ctx.fillStyle = team.jacket;
    this.roundRect(ctx, -15, -6, 30, 15, 7);
    ctx.fill();
    ctx.strokeStyle = team.jacketTrim;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Head seen from above, accent dot at the crown.
    ctx.fillStyle = '#1e2736';
    fillCircle(ctx, 0, 1, 7.5);
    ctx.fillStyle = team.handleAccent;
    fillCircle(ctx, 0, 1, 3);

    ctx.restore();
  }

  drawFlankingSweepers(ctx, stone, phase, isSweeping) {
    this.drawSweeper(ctx, stone, -1, phase, isSweeping);
    this.drawSweeper(ctx, stone, 1, phase, isSweeping);
  }

  // One overhead sweeper: `side` is -1 (left) or +1 (right) of the stone.
  // Legs stride out of phase with the partner; the broom scrubs across the
  // stone's path only while sweeping.
  drawSweeper(ctx, stone, side, phase, isSweeping) {
    const team = TEAMS[stone.team] || TEAMS.red;
    const stride = Math.sin(phase * 16 + (side > 0 ? Math.PI : 0)) * 6;
    const scrub = isSweeping ? Math.sin(phase * 22 + (side > 0 ? Math.PI * 0.85 : 0)) * 9 : 0;

    const bodyX = stone.x + side * 38;
    const bodyY = stone.y - 12 + stride * 0.5;
    const broomX = isSweeping ? stone.x + side * 8 + scrub : stone.x + side * 28;
    const broomY = isSweeping ? stone.y - STONE.radius - 13 - (side > 0 ? 7 : 0) : stone.y - STONE.radius - 4;
    const handX = bodyX - side * 4;
    const handY = bodyY - 6;

    ctx.save();

    // Melt sheen and body shadow on the ice.
    ctx.fillStyle = 'rgba(18, 42, 68, 0.1)';
    fillEllipse(ctx, bodyX, bodyY + 10, 15, 9);
    ctx.fillStyle = 'rgba(10, 22, 38, 0.3)';
    fillEllipse(ctx, bodyX + 3, bodyY + 5, 14, 10);

    // Broom shaft from hands to head, with a grip wrap partway down.
    ctx.strokeStyle = '#1f252e';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    strokeSegment(ctx, handX, handY, broomX, broomY);

    ctx.strokeStyle = '#e8b962';
    ctx.lineWidth = 2.6;
    strokeSegment(
      ctx,
      handX * 0.72 + broomX * 0.28,
      handY * 0.72 + broomY * 0.28,
      handX * 0.55 + broomX * 0.45,
      handY * 0.55 + broomY * 0.45
    );

    // Broom head; cyan melt glow under it while scrubbing.
    ctx.save();
    ctx.translate(broomX, broomY);
    ctx.rotate(isSweeping ? scrub * 0.025 : side * 0.2);
    if (isSweeping) {
      ctx.fillStyle = 'rgba(128, 224, 255, 0.78)';
      ctx.fillRect(-15, 2, 30, 6);
    }
    ctx.fillStyle = side < 0 ? '#e63946' : '#2b6cb0';
    this.roundRect(ctx, -15, -4.5, 30, 8.5, 3.5);
    ctx.fill();
    ctx.strokeStyle = '#141418';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // Striding legs.
    ctx.fillStyle = '#1b2430';
    fillEllipse(ctx, bodyX - 5, bodyY + 6 + stride * 0.6, 4.2, 6);
    fillEllipse(ctx, bodyX + 5, bodyY + 6 - stride * 0.6, 4.2, 6);

    // Jacket and head, tilted toward the stone.
    ctx.save();
    ctx.translate(bodyX, bodyY);
    ctx.rotate(side * -0.18);
    ctx.fillStyle = team.jacket;
    this.roundRect(ctx, -13, -7, 26, 13, 6.5);
    ctx.fill();
    ctx.strokeStyle = team.jacketTrim;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#f2d3b8';
    fillCircle(ctx, 0, -1, 7);
    ctx.fillStyle = side < 0 ? team.rim : '#1f334a';
    ctx.beginPath();
    ctx.arc(0, 0.5, 6.8, 0, Math.PI);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  // Tapering brush trails; swept stretches glow cyan-white, plain ones fade grey-blue.
  drawTrails(ctx, trails) {
    for (const trail of trails) {
      if (trail.points.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let index = 1; index < trail.points.length; index++) {
        const from = trail.points[index - 1];
        const to = trail.points[index];
        const along = index / trail.points.length;
        const fade = trail.ageAlpha * along;
        if (to.swept) {
          ctx.strokeStyle = `rgba(88, 206, 255, ${0.52 * fade})`;
          ctx.lineWidth = 8 + along * 14;
          strokeSegment(ctx, from.x, from.y, to.x, to.y);

          ctx.strokeStyle = `rgba(255, 255, 255, ${0.88 * fade})`;
          ctx.lineWidth = 3 + along * 5.8;
          strokeSegment(ctx, from.x, from.y, to.x, to.y);
        } else {
          ctx.strokeStyle = `rgba(110, 158, 194, ${0.22 * fade})`;
          ctx.lineWidth = 4 + along * 3;
          strokeSegment(ctx, from.x, from.y, to.x, to.y);
        }
      }
      ctx.restore();
    }
  }

  // Dashed ring at the shot stone's distance, plus its score/margin badge
  // when the badge still fits inside the sheet.
  drawMeasureOverlay(ctx, measure, pulseTime) {
    if (!measure.closest) return;
    const team = TEAMS[measure.closestTeam];
    const pulse = pulse01(pulseTime, 5);

    ctx.save();
    ctx.strokeStyle = team.glow;
    ctx.globalAlpha = 0.58 + pulse * 0.25;
    ctx.lineWidth = 1.9;
    ctx.setLineDash([5, 4]);
    strokeCircle(ctx, SHEET.centerX, SHEET.teeY, measure.closest.dist);
    ctx.setLineDash([]);

    const badgeX = SHEET.centerX + SHEET.r12 + 14;
    const badgeY = SHEET.teeY - 12;
    const label =
      measure.marginPx !== null
        ? `SHOT +${measure.points} · ${measure.marginPx}px`
        : `SHOT +${measure.points}`;
    ctx.globalAlpha = 0.96;
    ctx.font = `800 10px ${FONT}`;
    const badgeW = ctx.measureText(label).width + 14;
    if (badgeX + badgeW < SHEET.x + SHEET.w - 4) {
      ctx.fillStyle = 'rgba(12, 19, 32, 0.9)';
      this.roundRect(ctx, badgeX, badgeY, badgeW, 21, 6);
      ctx.fill();
      ctx.strokeStyle = team.glow;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.fillText(label, badgeX + 7, badgeY + 14);
    }
    ctx.restore();
  }

  // Expanding impact rings, fading and thinning as their life runs out.
  drawShockwaves(ctx, shockwaves) {
    for (const wave of shockwaves) {
      const lifeLeft = Math.max(0, wave.life / wave.maxLife);
      ctx.save();
      ctx.globalAlpha = lifeLeft * 0.88;
      ctx.strokeStyle = wave.color;
      ctx.lineWidth = 2 + lifeLeft * 4.2;
      strokeCircle(ctx, wave.x, wave.y, wave.r);
      ctx.restore();
    }
  }

  // Predicted curl path (red for out-turn, blue for in-turn), the swept
  // variant in cyan, a sweet-spot halo in DRAW/GUARD, and the resting ghost.
  drawPrediction(ctx, prediction, predictionSweep, aim, pulseTime) {
    if (!prediction || prediction.points.length < 2) return;
    const clockwise = aim.spin > 0;
    const lineColor = clockwise ? 'rgba(208, 48, 48, 0.78)' : 'rgba(22, 92, 148, 0.78)';
    const fillColor = clockwise ? 'rgba(208, 48, 48, 0.18)' : 'rgba(28, 96, 152, 0.18)';
    const zone = getPowerZone(aim.speed);
    const pulse = pulse01(pulseTime, 4.5);

    ctx.save();
    if (predictionSweep) {
      ctx.strokeStyle = 'rgba(56, 186, 240, 0.48)';
      ctx.lineWidth = 2.1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(predictionSweep.points[0].x, predictionSweep.points[0].y);
      for (const point of predictionSweep.points) ctx.lineTo(point.x, point.y);
      ctx.stroke();

      strokeCircle(ctx, predictionSweep.endX, predictionSweep.endY, STONE.radius * 0.9);
    }

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.8;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(prediction.points[0].x, prediction.points[0].y);
    for (const point of prediction.points) ctx.lineTo(point.x, point.y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (zone.id === 'draw' || zone.id === 'guard') {
      ctx.strokeStyle = zone.color;
      ctx.globalAlpha = 0.4 + pulse * 0.3;
      ctx.lineWidth = 2.0;
      strokeCircle(ctx, prediction.endX, prediction.endY, STONE.radius + 5 + pulse * 3);
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = fillColor;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.2;
    circlePath(ctx, prediction.endX, prediction.endY, STONE.radius);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // Aim arrow from the hack; length encodes weight, head points along the line.
  drawAimIndicator(ctx, aim) {
    const originX = SHEET.centerX;
    const originY = SHEET.hackY;
    const weightRatio = (aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed);
    const arrowLength = 38 + weightRatio * 64;
    const tipX = originX + Math.sin(aim.angle) * arrowLength;
    const tipY = originY - Math.cos(aim.angle) * arrowLength;

    ctx.save();
    // Faint swing arc behind the stone.
    ctx.strokeStyle = 'rgba(26, 74, 122, 0.28)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(originX, originY, 26, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();

    ctx.strokeStyle = '#182436';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    strokeSegment(ctx, originX, originY, tipX, tipY);

    ctx.translate(tipX, tipY);
    ctx.rotate(Math.atan2(tipY - originY, tipX - originX));
    ctx.fillStyle = '#dfb163';
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // One stone: team-tinted melt patch, contact shadow, status rings
  // (closest / scoring / active), granite sprite, then the rotating handle.
  drawStone(ctx, stone, highlight, isClosest, isScoring, pulseTime) {
    const team = TEAMS[stone.team];
    const radius = STONE.radius;
    const sprite = this.stoneTextures[stone.team];

    ctx.save();
    ctx.translate(stone.x, stone.y);

    ctx.fillStyle = stone.team === 'red' ? 'rgba(180, 48, 48, 0.14)' : 'rgba(210, 155, 25, 0.14)';
    fillEllipse(ctx, 0, 7, radius * 1.05, radius * 0.86);

    ctx.fillStyle = 'rgba(12, 26, 44, 0.38)';
    fillEllipse(ctx, 2.2, 4.4, radius * 1.02, radius * 0.94);

    if (isClosest) {
      const pulse = pulse01(pulseTime, 5);
      ctx.strokeStyle = '#ffd86b';
      ctx.globalAlpha = 0.76 + pulse * 0.24;
      ctx.lineWidth = 3.2;
      strokeCircle(ctx, 0, 0, radius + 4 + pulse * 2.6);
      ctx.globalAlpha = 1;
    } else if (isScoring) {
      ctx.strokeStyle = team.glow;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2.0;
      strokeCircle(ctx, 0, 0, radius + 2.8);
      ctx.globalAlpha = 1;
    }

    if (highlight) {
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 2.1;
      strokeCircle(ctx, 0, 0, radius + 2.2);
      ctx.globalAlpha = 1;
    }

    ctx.drawImage(sprite, -sprite.width / 2, -sprite.height / 2);

    // Handle bar, grip dot toward the turn, and the turn-direction arc.
    ctx.rotate(stone.angle || 0);
    ctx.fillStyle = team.handle;
    this.roundRect(ctx, -radius * 0.44, -radius * 0.17, radius * 0.88, radius * 0.34, 3.5);
    ctx.fill();
    ctx.strokeStyle = team.handleAccent;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    const turnSign = (stone.spin || 1) >= 0 ? 1 : -1;
    ctx.fillStyle = team.handleAccent;
    fillCircle(ctx, turnSign * radius * 0.24, 0, 2.6);

    ctx.strokeStyle = stone.team === 'red' ? 'rgba(255,244,210,0.9)' : 'rgba(20,38,58,0.9)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (turnSign > 0) ctx.arc(0, 0, radius * 0.52, -0.7, 0.7);
    else ctx.arc(0, 0, radius * 0.52, Math.PI - 0.7, Math.PI + 0.7);
    ctx.stroke();

    ctx.restore();
  }

  // House Cam inset, top-right: the house redrawn at zoom with nearby
  // stones, shockwaves, and the shot-stone distance ring.
  drawHousePiP(ctx, state, measure) {
    const insetW = 216;
    const insetH = 216;
    const insetX = VIEW.width - insetW - 22;
    const insetY = 78;
    const zoom = 0.86;
    const venue = VENUES[this.venueId] || VENUES.alpine;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#0e1624';
    this.roundRect(ctx, insetX - 4, insetY - 24, insetW + 8, insetH + 28, 12);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = venue.trim;
    ctx.lineWidth = 1.7;
    this.roundRect(ctx, insetX - 4, insetY - 24, insetW + 8, insetH + 28, 12);
    ctx.stroke();

    ctx.fillStyle = '#ffe5aa';
    ctx.font = `800 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('● HOUSE CAM · LIVE', insetX + 8, insetY - 8);

    ctx.save();
    this.roundRect(ctx, insetX, insetY, insetW, insetH, 8);
    ctx.clip();

    ctx.fillStyle = venue.iceCenter;
    ctx.fillRect(insetX, insetY, insetW, insetH);

    // Map sheet coordinates onto the inset, centred on the button.
    ctx.translate(insetX + insetW / 2, insetY + insetH / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-SHEET.centerX, -SHEET.teeY);

    const buttonX = SHEET.centerX;
    const buttonY = SHEET.teeY;
    const paintRing = (ringRadius, fill, stroke) => {
      circlePath(ctx, buttonX, buttonY, ringRadius);
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    };
    paintRing(SHEET.r12, venue.ring12, '#0e2944');
    paintRing(SHEET.r8, '#f5f9fc', 'rgba(26,74,122,0.4)');
    paintRing(SHEET.r4, venue.ring4, '#7f1a19');
    paintRing(SHEET.rButton, '#faf3e0', '#7f1a19');

    // Tee and centre lines through the button.
    ctx.strokeStyle = '#21537c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(buttonX - 140, buttonY);
    ctx.lineTo(buttonX + 140, buttonY);
    ctx.moveTo(buttonX, buttonY - 140);
    ctx.lineTo(buttonX, buttonY + 140);
    ctx.stroke();

    this.drawShockwaves(ctx, state.shockwaves || []);

    for (const stone of state.stones) {
      if (!stone.removed && Math.abs(stone.y - buttonY) < 165) {
        const isClosest = measure.closest && measure.closest.stone.id === stone.id;
        const isScoring = measure.scoringIds.has(stone.id);
        this.drawStone(ctx, stone, stone === state.activeStone, isClosest, isScoring, state.pulseTime || 0);
      }
    }

    if (measure.closest) {
      ctx.strokeStyle = TEAMS[measure.closestTeam].glow;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 4]);
      strokeCircle(ctx, buttonX, buttonY, measure.closest.dist);
      ctx.setLineDash([]);
    }

    ctx.restore();
    ctx.restore();
  }

  // Ice spray / sparks, fading with remaining life.
  drawParticles(ctx, particles) {
    for (const particle of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      ctx.fillStyle = particle.color;
      fillCircle(ctx, particle.x, particle.y, particle.size);
      ctx.restore();
    }
  }

  // Floating callouts; nearby labels are nudged upward in a few passes so
  // they stack instead of overlapping, then fade out near end of life.
  drawCallouts(ctx, callouts) {
    const placedLabels = [];
    for (const callout of callouts) {
      let labelY = callout.y;
      for (let pass = 0; pass < 3; pass++) {
        for (const placed of placedLabels) {
          if (Math.abs(placed.x - callout.x) < 150 && Math.abs(placed.y - labelY) < 30) {
            labelY = placed.y - 32;
          }
        }
      }
      placedLabels.push({ x: callout.x, y: labelY });

      ctx.save();
      ctx.globalAlpha = Math.min(1, callout.life / 0.42);
      ctx.font = `900 23px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = 'rgba(10, 15, 25, 0.94)';
      ctx.strokeText(callout.text, callout.x, labelY);
      ctx.fillStyle = callout.color;
      ctx.fillText(callout.text, callout.x, labelY);
      ctx.restore();
    }
  }
}
