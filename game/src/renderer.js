// 2.5D Broadcast-Grade Canvas Renderer for Frosthaven Curling v3.0.
// Features: overhead animated curling athletes (dual flanking sweepers with stride & broom scrub,
// opposite-end Skip holding target broom, crouched Thrower at hack), 3 venue palettes,
// beveled timber/slate boards with corner pads, photoreal granite stones with spin arrows & reflections,
// tapering melt-gloss ribbon trail, radial shockwaves, Shot Stone badge, and live House Cam PiP.

import { VIEW, SHEET, STONE, TEAMS, VENUES } from './constants.js';
import { getHouseMeasure } from './physics.js';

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

  makeRand(seedInit) {
    let seed = seedInit;
    return () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  }

  buildStoneTexture(teamId) {
    const r = STONE.radius;
    const size = Math.ceil(r * 2 + 12);
    const half = size / 2;
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const c = off.getContext('2d');
    const t = TEAMS[teamId];
    const rand = this.makeRand(teamId === 'red' ? 913 : 2771);

    c.save();
    c.translate(half, half);

    // Outer granite ring with stronger 2.5D bevel
    const bodyGrad = c.createRadialGradient(-r * 0.36, -r * 0.36, r * 0.1, 0, 0, r);
    bodyGrad.addColorStop(0, '#bdc8d4');
    bodyGrad.addColorStop(0.45, '#687584');
    bodyGrad.addColorStop(0.82, '#323c46');
    bodyGrad.addColorStop(1, '#191f27');
    c.fillStyle = bodyGrad;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();

    // High-contrast mineral speckles
    c.save();
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.clip();
    for (let i = 0; i < 82; i++) {
      const a = rand() * Math.PI * 2;
      const dist = rand() * r;
      c.fillStyle = rand() > 0.44 ? 'rgba(245, 252, 255, 0.34)' : 'rgba(15, 22, 30, 0.42)';
      c.beginPath();
      c.arc(Math.cos(a) * dist, Math.sin(a) * dist, 0.65 + rand() * 1.15, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();

    // Dual brushed-chrome striking band highlight
    c.strokeStyle = 'rgba(235, 244, 252, 0.56)';
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(0, 0, r * 0.89, 0, Math.PI * 2);
    c.stroke();

    // Glossy recessed team-color top cap
    const capGrad = c.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.08, 0, 0, r * 0.72);
    capGrad.addColorStop(0, t.bodyLight);
    capGrad.addColorStop(0.55, t.body);
    capGrad.addColorStop(1, t.rim);
    c.fillStyle = capGrad;
    c.beginPath();
    c.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    c.fill();

    // Inner glass bevel highlight
    c.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(0, 0, r * 0.63, -Math.PI * 0.92, Math.PI * 0.08);
    c.stroke();

    // Dual specular rim glints
    c.fillStyle = 'rgba(255, 255, 255, 0.4)';
    c.beginPath();
    c.ellipse(-r * 0.28, -r * 0.3, r * 0.34, r * 0.16, -0.68, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255, 255, 255, 0.18)';
    c.beginPath();
    c.ellipse(r * 0.28, r * 0.36, r * 0.2, r * 0.09, -0.65, 0, Math.PI * 2);
    c.fill();

    c.restore();
    this.stoneTextures[teamId] = off;
  }

  buildIceCache(venueId = 'alpine') {
    const v = VENUES[venueId] || VENUES.alpine;
    const off = document.createElement('canvas');
    off.width = VIEW.width;
    off.height = VIEW.height;
    const c = off.getContext('2d');
    const rand = this.makeRand(4219);

    // 1. Deep stadium arena atmosphere
    const bgGrad = c.createRadialGradient(VIEW.width / 2, VIEW.height * 0.44, 175, VIEW.width / 2, VIEW.height / 2, 795);
    bgGrad.addColorStop(0, v.bgCenter);
    bgGrad.addColorStop(0.55, v.bgMid);
    bgGrad.addColorStop(1, v.bgEdge);
    c.fillStyle = bgGrad;
    c.fillRect(0, 0, VIEW.width, VIEW.height);

    // Tiered stadium crowd silhouettes on both wings
    for (let side = 0; side < 2; side++) {
      const startX = side === 0 ? 0 : SHEET.x + SHEET.w + 26;
      const endX = side === 0 ? SHEET.x - 26 : VIEW.width;
      const width = endX - startX;
      for (let row = 0; row < 12; row++) {
        const rx = startX + (side === 0 ? row * 12 : width - row * 12 - 10);
        c.fillStyle = row % 2 === 0 ? 'rgba(28, 42, 66, 0.42)' : 'rgba(12, 20, 34, 0.56)';
        c.fillRect(rx, 0, 12, VIEW.height);
        for (let k = 0; k < 24; k++) {
          const sy = rand() * VIEW.height;
          const sr = 2.6 + rand() * 3.8;
          const pick = rand();
          if (pick < 0.14) c.fillStyle = 'rgba(220, 95, 88, 0.24)';
          else if (pick < 0.28) c.fillStyle = 'rgba(244, 198, 102, 0.22)';
          else if (pick < 0.46) c.fillStyle = 'rgba(140, 195, 240, 0.18)';
          else c.fillStyle = 'rgba(65, 88, 118, 0.26)';
          c.beginPath();
          c.arc(rx + 6 + (rand() - 0.5) * 6, sy, sr, 0, Math.PI * 2);
          c.fill();
        }
      }
    }

    // Soft stadium spotlight bokeh
    const bokehSpots = [
      { x: 110, y: 120, r: 98, col: v.bokehA },
      { x: 190, y: 390, r: 112, col: v.bokehB },
      { x: 96, y: 610, r: 88, col: v.bokehA },
      { x: 1170, y: 130, r: 98, col: v.bokehA },
      { x: 1090, y: 395, r: 118, col: v.bokehB },
      { x: 1184, y: 605, r: 88, col: v.bokehA },
    ];
    for (const b of bokehSpots) {
      const g = c.createRadialGradient(b.x, b.y, 4, b.x, b.y, b.r);
      g.addColorStop(0, b.col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      c.fill();
    }

    // Subtle club crest medallions on outer walls (original, no real brands)
    c.save();
    c.fillStyle = 'rgba(255, 242, 214, 0.07)';
    c.font = '800 17px system-ui, sans-serif';
    c.textAlign = 'center';
    c.translate(132, 360);
    c.rotate(-Math.PI / 2);
    c.fillText(`${v.name.toUpperCase()}  ·  FROSTHAVEN CLASSIC`, 0, 0);
    c.restore();

    c.save();
    c.fillStyle = 'rgba(255, 242, 214, 0.07)';
    c.font = '800 17px system-ui, sans-serif';
    c.textAlign = 'center';
    c.translate(1148, 360);
    c.rotate(Math.PI / 2);
    c.fillText('CHAMPIONSHIP SHEET A  ·  PEBBLED ICE', 0, 0);
    c.restore();

    // 2. Raised beveled wood & slate rink frame with corner pads
    const fx = SHEET.x - 22;
    const fy = SHEET.y - 12;
    const fw = SHEET.w + 44;
    const fh = SHEET.h + 24;

    c.save();
    c.shadowColor = 'rgba(0, 0, 0, 0.78)';
    c.shadowBlur = 38;
    c.shadowOffsetY = 12;
    this.roundRect(c, fx, fy, fw, fh, 16);
    const frameGrad = c.createLinearGradient(fx, fy, fx + fw, fy + fh);
    frameGrad.addColorStop(0, v.boardLight);
    frameGrad.addColorStop(0.28, v.boardMid);
    frameGrad.addColorStop(0.72, v.boardDark);
    frameGrad.addColorStop(1, v.boardMid);
    c.fillStyle = frameGrad;
    c.fill();
    c.restore();

    // Brushed-slate inner bevel & metallic accent trim
    this.roundRect(c, SHEET.x - 7, SHEET.y - 7, SHEET.w + 14, SHEET.h + 14, 11);
    c.strokeStyle = '#182434';
    c.lineWidth = 4.5;
    c.stroke();

    this.roundRect(c, SHEET.x - 3.5, SHEET.y - 3.5, SHEET.w + 7, SHEET.h + 7, 10);
    c.strokeStyle = v.trim;
    c.lineWidth = 1.9;
    c.stroke();

    // 3. Clip to actual pebbled ice sheet
    c.save();
    this.roundRect(c, SHEET.x, SHEET.y, SHEET.w, SHEET.h, 8);
    c.clip();

    const iceGrad = c.createLinearGradient(SHEET.x, SHEET.y, SHEET.x + SHEET.w, SHEET.y);
    iceGrad.addColorStop(0, v.iceEdge);
    iceGrad.addColorStop(0.08, v.iceMid);
    iceGrad.addColorStop(0.5, v.iceCenter);
    iceGrad.addColorStop(0.92, v.iceMid);
    iceGrad.addColorStop(1, v.iceEdge);
    c.fillStyle = iceGrad;
    c.fillRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h);

    // Overhead spotlight pools
    const pools = [
      { x: SHEET.centerX, y: SHEET.teeY, r: 235, a: 0.25 },
      { x: SHEET.centerX, y: 430, r: 255, a: 0.14 },
      { x: SHEET.centerX - 180, y: 260, r: 155, a: 0.11 },
      { x: SHEET.centerX + 180, y: 260, r: 155, a: 0.11 },
    ];
    for (const p of pools) {
      const pg = c.createRadialGradient(p.x, p.y, 12, p.x, p.y, p.r);
      pg.addColorStop(0, `rgba(255, 255, 255, ${p.a})`);
      pg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      c.fillStyle = pg;
      c.beginPath();
      c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      c.fill();
    }

    // Refined pebble frost dots
    for (let i = 0; i < 3400; i++) {
      const px = SHEET.x + rand() * SHEET.w;
      const py = SHEET.y + rand() * SHEET.h;
      const r = 0.55 + rand() * 1.15;
      c.fillStyle = rand() > 0.48 ? 'rgba(255,255,255,0.62)' : 'rgba(115,162,198,0.14)';
      c.beginPath();
      c.arc(px, py, r, 0, Math.PI * 2);
      c.fill();
    }

    // Diagonal glossy reflection sheen
    const sheen = c.createLinearGradient(SHEET.x, SHEET.y + 80, SHEET.x + SHEET.w, SHEET.y + 420);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0.17)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.03)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sheen;
    c.fillRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h);

    // Subtle club crest watermark between hog lines
    c.save();
    c.fillStyle = 'rgba(26, 74, 122, 0.08)';
    c.font = '900 30px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('FROSTHAVEN', SHEET.centerX, 444);
    c.font = '700 10.5px system-ui, sans-serif';
    c.fillStyle = 'rgba(26, 74, 122, 0.16)';
    c.fillText(v.watermark, SHEET.centerX, 463);
    c.restore();

    // Center line
    c.strokeStyle = 'rgba(26, 74, 122, 0.36)';
    c.lineWidth = 1.6;
    c.setLineDash([8, 6]);
    c.beginPath();
    c.moveTo(SHEET.centerX, SHEET.y);
    c.lineTo(SHEET.centerX, SHEET.y + SHEET.h);
    c.stroke();
    c.setLineDash([]);

    // Inlaid House rings with crisp depth
    const cx = SHEET.centerX;
    const ty = SHEET.teeY;
    const drawRing = (r, fill, stroke, lw = 1.7) => {
      c.beginPath();
      c.arc(cx, ty, r, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
      if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = lw;
        c.stroke();
      }
    };
    drawRing(SHEET.r12, v.ring12, '#0e2944', 2);
    drawRing(SHEET.r8, '#f5f9fc', 'rgba(26, 74, 122, 0.4)', 1.5);
    drawRing(SHEET.r4, v.ring4, '#7f1a19', 1.6);
    drawRing(SHEET.rButton, '#faf3e0', '#7f1a19', 1.4);

    // Subtle 6ft & 10ft dashed calibration rings
    c.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    c.lineWidth = 0.9;
    c.setLineDash([3, 5]);
    c.beginPath();
    c.arc(cx, ty, (SHEET.r12 + SHEET.r8) * 0.5, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = 'rgba(26, 74, 122, 0.18)';
    c.beginPath();
    c.arc(cx, ty, (SHEET.r8 + SHEET.r4) * 0.5, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);

    // Button pin crosshair
    c.strokeStyle = 'rgba(20, 40, 62, 0.55)';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(cx - 9, ty);
    c.lineTo(cx + 9, ty);
    c.moveTo(cx, ty - 9);
    c.lineTo(cx, ty + 9);
    c.stroke();

    // Tee line & Back line
    c.strokeStyle = '#21537c';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(SHEET.x, ty);
    c.lineTo(SHEET.x + SHEET.w, ty);
    c.stroke();

    c.strokeStyle = 'rgba(26, 74, 122, 0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(SHEET.x, SHEET.backLineY);
    c.lineTo(SHEET.x + SHEET.w, SHEET.backLineY);
    c.stroke();

    // Far & Near hog lines
    const drawHog = (hy, label) => {
      c.fillStyle = '#c8423b';
      c.globalAlpha = 0.82;
      c.fillRect(SHEET.x, hy - 3, SHEET.w, 6);
      c.globalAlpha = 1;
      c.fillStyle = 'rgba(130, 32, 32, 0.65)';
      c.font = '700 10px system-ui, sans-serif';
      c.textAlign = 'left';
      c.fillText(label, SHEET.x + 14, hy - 7);
    };
    drawHog(SHEET.hogHouseY, 'HOG LINE');
    drawHog(SHEET.hogDeliveryY, 'RELEASE LINE');

    // Ring distance marks
    c.font = '700 9px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillStyle = 'rgba(255,255,255,0.72)';
    c.fillText('12 FT', cx, ty + SHEET.r12 - 7);
    c.fillStyle = 'rgba(26,74,122,0.58)';
    c.fillText('8 FT', cx, ty + SHEET.r8 - 7);
    c.fillStyle = 'rgba(255,255,255,0.88)';
    c.fillText('4 FT', cx, ty + SHEET.r4 - 6);

    // Zone labels
    c.fillStyle = 'rgba(26, 74, 122, 0.34)';
    c.font = '700 10px system-ui, sans-serif';
    c.textAlign = 'right';
    c.fillText('HOUSE', SHEET.x + SHEET.w - 14, ty - SHEET.r12 + 16);
    c.fillText('FREE GUARD ZONE', SHEET.x + SHEET.w - 14, SHEET.hogHouseY - 12);

    // Hack block
    c.fillStyle = '#1f2937';
    this.roundRect(c, cx - 30, SHEET.hackY - 8, 60, 16, 4);
    c.fill();
    c.fillStyle = v.trim;
    c.fillRect(cx - 24, SHEET.hackY - 4, 18, 8);
    c.fillRect(cx + 6, SHEET.hackY - 4, 18, 8);

    // Raised board shadow & frost crystal edge vignette
    const topSh = c.createLinearGradient(0, SHEET.y, 0, SHEET.y + 24);
    topSh.addColorStop(0, 'rgba(14, 34, 54, 0.28)');
    topSh.addColorStop(1, 'rgba(14, 34, 54, 0)');
    c.fillStyle = topSh;
    c.fillRect(SHEET.x, SHEET.y, SHEET.w, 24);

    const botSh = c.createLinearGradient(0, SHEET.y + SHEET.h - 24, 0, SHEET.y + SHEET.h);
    botSh.addColorStop(0, 'rgba(14, 34, 54, 0)');
    botSh.addColorStop(1, 'rgba(14, 34, 54, 0.22)');
    c.fillStyle = botSh;
    c.fillRect(SHEET.x, SHEET.y + SHEET.h - 24, SHEET.w, 24);

    const leftSh = c.createLinearGradient(SHEET.x, 0, SHEET.x + 20, 0);
    leftSh.addColorStop(0, 'rgba(14, 34, 54, 0.18)');
    leftSh.addColorStop(1, 'rgba(14, 34, 54, 0)');
    c.fillStyle = leftSh;
    c.fillRect(SHEET.x, SHEET.y, 20, SHEET.h);

    const rightSh = c.createLinearGradient(SHEET.x + SHEET.w - 20, 0, SHEET.x + SHEET.w, 0);
    rightSh.addColorStop(0, 'rgba(14, 34, 54, 0)');
    rightSh.addColorStop(1, 'rgba(14, 34, 54, 0.18)');
    c.fillStyle = rightSh;
    c.fillRect(SHEET.x + SHEET.w - 20, SHEET.y, 20, SHEET.h);

    c.restore();

    // Warm corner lanterns on timber rails
    const lanterns = [
      { x: fx + 10, y: fy + 10 },
      { x: fx + fw - 10, y: fy + 10 },
      { x: fx + 10, y: fy + fh - 10 },
      { x: fx + fw - 10, y: fy + fh - 10 },
    ];
    for (const l of lanterns) {
      const g = c.createRadialGradient(l.x, l.y, 2, l.x, l.y, 52);
      g.addColorStop(0, 'rgba(255, 224, 146, 0.58)');
      g.addColorStop(0.42, 'rgba(220, 158, 68, 0.18)');
      g.addColorStop(1, 'rgba(220, 158, 68, 0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(l.x, l.y, 52, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#ffebb2';
      c.beginPath();
      c.arc(l.x, l.y, 4.4, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = v.trim;
      c.lineWidth = 1.4;
      c.stroke();
    }

    this.iceCache = off;
  }

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  render(state) {
    if (state.venueId && state.venueId !== this.venueId) {
      this.setVenue(state.venueId);
    }
    const ctx = this.ctx;
    ctx.save();

    if (state.shake > 0.2) {
      const sx = (Math.random() - 0.5) * state.shake * 2;
      const sy = (Math.random() - 0.5) * state.shake * 2;
      ctx.translate(sx, sy);
    }

    ctx.drawImage(this.iceCache, 0, 0);

    // 1. Tapering melt-gloss brush trails
    this.drawTrails(ctx, state.trails);

    // 2. Tactical Shot Stone & Measure overlay
    const measure = getHouseMeasure(state.stones);
    this.drawMeasureOverlay(ctx, measure, state.pulseTime || 0);

    // 3. Trajectory prediction during player's aim
    if (state.phase === 'aim' && state.currentTeam === 'red') {
      this.drawPrediction(ctx, state.prediction, state.predictionSweep, state.aim);
    }

    // 4. Radial shockwaves
    this.drawShockwaves(ctx, state.shockwaves || []);

    // 5. Opposite-end Skip standing behind the house holding target broom
    if (state.phase !== 'title') {
      this.drawSkip(ctx, state.currentTeam, state.aim, state.pulseTime || 0, state.phase === 'aim');
    }

    // 6. Photoreal granite stones
    for (const s of state.stones) {
      if (!s.removed) {
        const isClosest = measure.closest && measure.closest.stone.id === s.id;
        const isScoring = measure.scoringIds.has(s.id);
        this.drawStone(ctx, s, s === state.activeStone, isClosest, isScoring, state.pulseTime || 0);
      }
    }

    // 7. Flanking overhead animated curling athletes (sweepers) during sliding!
    if (state.phase === 'sliding' && state.activeStone && !state.activeStone.removed) {
      this.drawFlankingSweepers(ctx, state.activeStone, state.sweepPhase || 0, state.isSweeping);
    }

    // 8. Ready stone + crouched Thrower at hack during aiming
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
        state.pulseTime || 0
      );
      this.drawAimIndicator(ctx, state.aim);
    }

    // 9. Ice spray & collision sparks
    this.drawParticles(ctx, state.particles);

    // 10. Floating callouts with multi-pass vertical stacking
    this.drawCallouts(ctx, state.callouts);

    ctx.restore();

    // 11. Live Picture-in-Picture House Zoom Inset
    if (state.phase !== 'title' && (measure.inHouse.length > 0 || state.phase === 'sliding')) {
      this.drawHousePiP(ctx, state, measure);
    }
  }

  // Opposite-end Skip standing calmly behind the back line, tapping target broom on ice
  drawSkip(ctx, teamId, aim, pulseTime, showTargetBroom) {
    const t = TEAMS[teamId] || TEAMS.red;
    const targetX = showTargetBroom
      ? Math.max(SHEET.centerX - 110, Math.min(SHEET.centerX + 110, SHEET.centerX + Math.sin(aim.angle) * 280))
      : SHEET.centerX;
    const sx = Math.max(SHEET.x + 60, Math.min(SHEET.x + SHEET.w - 60, targetX * 0.45 + SHEET.centerX * 0.55));
    const sy = SHEET.backLineY - 2;

    ctx.save();
    ctx.translate(sx, sy);

    // Grounded soft shadow
    ctx.fillStyle = 'rgba(10, 22, 38, 0.28)';
    ctx.beginPath();
    ctx.ellipse(3, 5, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shoulders & athletic jacket (facing down-sheet toward thrower)
    ctx.fillStyle = t.jacket;
    this.roundRect(ctx, -14, -7, 28, 14, 7);
    ctx.fill();
    ctx.strokeStyle = t.jacketTrim;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Skip's target broom extending slightly toward the house
    if (showTargetBroom) {
      const bob = Math.sin(pulseTime * 4) * 2;
      ctx.strokeStyle = '#202630';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(10, 2);
      ctx.lineTo(14, 24 + bob);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      this.roundRect(ctx, 5, 22 + bob, 18, 6, 3);
      ctx.fill();
    }

    // Head / winter beanie
    ctx.fillStyle = '#f2d3b8';
    ctx.beginPath();
    ctx.arc(0, 1, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.rim;
    ctx.beginPath();
    ctx.arc(0, -1, 7.6, Math.PI, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // Subtle crouched thrower silhouette behind the hack during aiming
  drawThrower(ctx, x, y, teamId, aimAngle) {
    const t = TEAMS[teamId] || TEAMS.red;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(aimAngle * 0.45);

    ctx.fillStyle = 'rgba(10, 22, 38, 0.3)';
    ctx.beginPath();
    ctx.ellipse(2, 6, 17, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Extended crouching legs
    ctx.fillStyle = '#1b2430';
    this.roundRect(ctx, -10, 4, 8, 16, 4);
    ctx.fill();
    this.roundRect(ctx, 2, 2, 8, 15, 4);
    ctx.fill();

    // Shoulders & jacket leaning forward over the stone
    ctx.fillStyle = t.jacket;
    this.roundRect(ctx, -15, -6, 30, 15, 7);
    ctx.fill();
    ctx.strokeStyle = t.jacketTrim;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Head / beanie
    ctx.fillStyle = '#1e2736';
    ctx.beginPath();
    ctx.arc(0, 1, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.handleAccent;
    ctx.beginPath();
    ctx.arc(0, 1, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // Two overhead animated curling sweepers running alongside the sliding stone
  drawFlankingSweepers(ctx, stone, phase, isSweeping) {
    this.drawSweeper(ctx, stone, -1, phase, isSweeping);
    this.drawSweeper(ctx, stone, 1, phase, isSweeping);
  }

  drawSweeper(ctx, stone, side, phase, isSweeping) {
    const t = TEAMS[stone.team] || TEAMS.red;
    const stride = Math.sin(phase * 16 + (side > 0 ? Math.PI : 0)) * 6;
    const scrub = isSweeping ? Math.sin(phase * 22 + (side > 0 ? Math.PI * 0.85 : 0)) * 9 : 0;

    // Position flanking athletes beside the stone, slightly behind the broom contact line
    const ax = stone.x + side * 38;
    const ay = stone.y - 12 + stride * 0.5;

    // Broom head position directly ahead of the stone when sweeping
    const broomX = isSweeping ? stone.x + side * 8 + scrub : stone.x + side * 28;
    const broomY = isSweeping ? stone.y - STONE.radius - 13 - (side > 0 ? 7 : 0) : stone.y - STONE.radius - 4;

    ctx.save();

    // 1. Subtle ice reflection of athlete
    ctx.fillStyle = 'rgba(18, 42, 68, 0.1)';
    ctx.beginPath();
    ctx.ellipse(ax, ay + 10, 15, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Grounded directional drop shadow
    ctx.fillStyle = 'rgba(10, 22, 38, 0.3)';
    ctx.beginPath();
    ctx.ellipse(ax + 3, ay + 5, 14, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. Carbon-fiber broom shaft from athlete's hands to scrubbing pad
    ctx.strokeStyle = '#1f252e';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax - side * 4, ay - 6);
    ctx.lineTo(broomX, broomY);
    ctx.stroke();

    // Accent grip stripe
    const gx = (ax - side * 4) * 0.72 + broomX * 0.28;
    const gy = (ay - 6) * 0.72 + broomY * 0.28;
    ctx.strokeStyle = '#e8b962';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo((ax - side * 4) * 0.55 + broomX * 0.45, (ay - 6) * 0.55 + broomY * 0.45);
    ctx.stroke();

    // 4. Broom head pad with frost glow when actively sweeping
    ctx.save();
    ctx.translate(broomX, broomY);
    ctx.rotate(isSweeping ? scrub * 0.025 : side * 0.2);
    if (isSweeping) {
      ctx.fillStyle = 'rgba(128, 224, 255, 0.72)';
      ctx.fillRect(-15, 2, 30, 6);
    }
    ctx.fillStyle = side < 0 ? '#e63946' : '#2b6cb0';
    this.roundRect(ctx, -15, -4.5, 30, 8.5, 3.5);
    ctx.fill();
    ctx.strokeStyle = '#141418';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // 5. Athlete feet (stride cycle)
    ctx.fillStyle = '#1b2430';
    ctx.beginPath();
    ctx.ellipse(ax - 5, ay + 6 + stride * 0.6, 4.2, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(ax + 5, ay + 6 - stride * 0.6, 4.2, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // 6. Athlete torso / athletic team jacket & hood detail
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(side * -0.18);

    ctx.fillStyle = t.jacket;
    this.roundRect(ctx, -13, -7, 26, 13, 6.5);
    ctx.fill();
    ctx.strokeStyle = t.jacketTrim;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Head / winter beanie
    ctx.fillStyle = '#f2d3b8';
    ctx.beginPath();
    ctx.arc(0, -1, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = side < 0 ? t.rim : '#1f334a';
    ctx.beginPath();
    ctx.arc(0, 0.5, 6.8, 0, Math.PI);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  drawTrails(ctx, trails) {
    for (const trail of trails) {
      if (trail.points.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let i = 1; i < trail.points.length; i++) {
        const p0 = trail.points[i - 1];
        const p1 = trail.points[i];
        const t = i / trail.points.length;
        const alphaBase = trail.ageAlpha * t;
        if (p1.swept) {
          ctx.strokeStyle = `rgba(88, 198, 248, ${0.48 * alphaBase})`;
          ctx.lineWidth = 8 + t * 14;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${0.84 * alphaBase})`;
          ctx.lineWidth = 3 + t * 5.8;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        } else {
          ctx.strokeStyle = `rgba(110, 158, 194, ${0.2 * alphaBase})`;
          ctx.lineWidth = 4 + t * 3;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  drawMeasureOverlay(ctx, measure, pulseTime) {
    if (!measure.closest) return;
    const team = TEAMS[measure.closestTeam];
    const pulse = 0.5 + 0.5 * Math.sin(pulseTime * 5);

    ctx.save();
    ctx.strokeStyle = team.glow;
    ctx.globalAlpha = 0.55 + pulse * 0.25;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(SHEET.centerX, SHEET.teeY, measure.closest.dist, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const bx = SHEET.centerX + SHEET.r12 + 12;
    const by = SHEET.teeY - 12;
    const label =
      measure.marginPx !== null
        ? `SHOT +${measure.points} · ${measure.marginPx}px`
        : `SHOT +${measure.points}`;
    ctx.globalAlpha = 0.94;
    ctx.font = '800 10px system-ui, sans-serif';
    const tw = ctx.measureText(label).width + 14;
    if (bx + tw < SHEET.x + SHEET.w - 4) {
      ctx.fillStyle = 'rgba(12, 19, 32, 0.88)';
      this.roundRect(ctx, bx, by, tw, 20, 6);
      ctx.fill();
      ctx.strokeStyle = team.glow;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 7, by + 13.5);
    }
    ctx.restore();
  }

  drawShockwaves(ctx, shockwaves) {
    for (const w of shockwaves) {
      const alpha = Math.max(0, w.life / w.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.88;
      ctx.strokeStyle = w.color;
      ctx.lineWidth = 2 + alpha * 4.2;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawPrediction(ctx, prediction, predictionSweep, aim) {
    if (!prediction || prediction.points.length < 2) return;
    const isCW = aim.spin > 0;
    const lineColor = isCW ? 'rgba(201, 46, 46, 0.72)' : 'rgba(26, 74, 122, 0.72)';
    const fillColor = isCW ? 'rgba(201, 46, 46, 0.16)' : 'rgba(31, 78, 121, 0.16)';

    ctx.save();
    if (predictionSweep) {
      ctx.strokeStyle = 'rgba(56, 178, 232, 0.44)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(predictionSweep.points[0].x, predictionSweep.points[0].y);
      for (const p of predictionSweep.points) ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(predictionSweep.endX, predictionSweep.endY, STONE.radius * 0.9, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(prediction.points[0].x, prediction.points[0].y);
    for (const p of prediction.points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = fillColor;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(prediction.endX, prediction.endY, STONE.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  drawAimIndicator(ctx, aim) {
    const x = SHEET.centerX;
    const y = SHEET.hackY;
    const ratio = (aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed);
    const len = 38 + ratio * 64;
    const tx = x + Math.sin(aim.angle) * len;
    const ty = y - Math.cos(aim.angle) * len;

    ctx.save();
    ctx.strokeStyle = 'rgba(26, 74, 122, 0.25)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(x, y, 26, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();

    ctx.strokeStyle = '#182436';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    const ang = Math.atan2(ty - y, tx - x);
    ctx.translate(tx, ty);
    ctx.rotate(ang);
    ctx.fillStyle = '#dfb163';
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawStone(ctx, stone, highlight, isClosest, isScoring, pulseTime) {
    const t = TEAMS[stone.team];
    const r = STONE.radius;
    const tex = this.stoneTextures[stone.team];

    ctx.save();
    ctx.translate(stone.x, stone.y);

    // Subtle ice mirror reflection
    ctx.fillStyle = stone.team === 'red' ? 'rgba(180, 48, 48, 0.14)' : 'rgba(210, 155, 25, 0.14)';
    ctx.beginPath();
    ctx.ellipse(0, 7, r * 1.05, r * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft grounded contact shadow
    ctx.fillStyle = 'rgba(12, 26, 44, 0.38)';
    ctx.beginPath();
    ctx.ellipse(2.2, 4.4, r * 1.02, r * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();

    if (isClosest) {
      const pulse = 0.5 + 0.5 * Math.sin(pulseTime * 5);
      ctx.strokeStyle = '#ffd86b';
      ctx.globalAlpha = 0.74 + pulse * 0.26;
      ctx.lineWidth = 3.1;
      ctx.beginPath();
      ctx.arc(0, 0, r + 4 + pulse * 2.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (isScoring) {
      ctx.strokeStyle = t.glow;
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (highlight) {
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.88;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.drawImage(tex, -tex.width / 2, -tex.height / 2);

    ctx.rotate(stone.angle || 0);
    ctx.fillStyle = t.handle;
    this.roundRect(ctx, -r * 0.44, -r * 0.17, r * 0.88, r * 0.34, 3.5);
    ctx.fill();
    ctx.strokeStyle = t.handleAccent;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    const dir = (stone.spin || 1) >= 0 ? 1 : -1;
    ctx.fillStyle = t.handleAccent;
    ctx.beginPath();
    ctx.arc(dir * r * 0.24, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = stone.team === 'red' ? 'rgba(255,244,210,0.88)' : 'rgba(20,38,58,0.88)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (dir > 0) ctx.arc(0, 0, r * 0.52, -0.7, 0.7);
    else ctx.arc(0, 0, r * 0.52, Math.PI - 0.7, Math.PI + 0.7);
    ctx.stroke();

    ctx.restore();
  }

  drawHousePiP(ctx, state, measure) {
    const pw = 216;
    const ph = 216;
    const px = VIEW.width - pw - 22;
    const py = 78;
    const zoom = 0.86;
    const v = VENUES[this.venueId] || VENUES.alpine;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#0e1624';
    this.roundRect(ctx, px - 4, py - 24, pw + 8, ph + 28, 12);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = v.trim;
    ctx.lineWidth = 1.7;
    this.roundRect(ctx, px - 4, py - 24, pw + 8, ph + 28, 12);
    ctx.stroke();

    ctx.fillStyle = '#ffe5aa';
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('● HOUSE CAM · LIVE', px + 8, py - 8);

    ctx.save();
    this.roundRect(ctx, px, py, pw, ph, 8);
    ctx.clip();

    ctx.fillStyle = v.iceCenter;
    ctx.fillRect(px, py, pw, ph);

    ctx.translate(px + pw / 2, py + ph / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-SHEET.centerX, -SHEET.teeY);

    const cx = SHEET.centerX;
    const ty = SHEET.teeY;
    const ring = (r, fill, stroke) => {
      ctx.beginPath();
      ctx.arc(cx, ty, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    };
    ring(SHEET.r12, v.ring12, '#0e2944');
    ring(SHEET.r8, '#f5f9fc', 'rgba(26,74,122,0.4)');
    ring(SHEET.r4, v.ring4, '#7f1a19');
    ring(SHEET.rButton, '#faf3e0', '#7f1a19');

    ctx.strokeStyle = '#21537c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 140, ty);
    ctx.lineTo(cx + 140, ty);
    ctx.moveTo(cx, ty - 140);
    ctx.lineTo(cx, ty + 140);
    ctx.stroke();

    this.drawShockwaves(ctx, state.shockwaves || []);

    for (const s of state.stones) {
      if (!s.removed && Math.abs(s.y - ty) < 165) {
        const isClosest = measure.closest && measure.closest.stone.id === s.id;
        const isScoring = measure.scoringIds.has(s.id);
        this.drawStone(ctx, s, s === state.activeStone, isClosest, isScoring, state.pulseTime || 0);
      }
    }

    if (measure.closest) {
      ctx.strokeStyle = TEAMS[measure.closestTeam].glow;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, ty, measure.closest.dist, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
    ctx.restore();
  }

  drawParticles(ctx, particles) {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawCallouts(ctx, callouts) {
    const placed = [];
    for (const c of callouts) {
      let y = c.y;
      for (let pass = 0; pass < 3; pass++) {
        for (const p of placed) {
          if (Math.abs(p.x - c.x) < 150 && Math.abs(p.y - y) < 30) {
            y = p.y - 32;
          }
        }
      }
      placed.push({ x: c.x, y });

      const alpha = Math.min(1, c.life / 0.42);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = 'rgba(12, 17, 27, 0.92)';
      ctx.strokeText(c.text, c.x, y);
      ctx.fillStyle = c.color || '#ffe29a';
      ctx.fillText(c.text, c.x, y);
      ctx.restore();
    }
  }
}
