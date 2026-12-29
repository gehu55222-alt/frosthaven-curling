// High-DPI Canvas renderer for Frosthaven Curling — Midnight Classic.
// Aesthetic: warm Nordic cedar timber boards & brass corner lanterns framing a crisp pebbled ice sheet.

import { VIEW, SHEET, STONE, TEAMS, PALETTE } from './constants.js';
import { isStoneInHouse, distanceToButton } from './physics.js';

export class CurlingRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.iceCache = null;
    this.pebbleReady = false;
    this.buildIceCache();
  }

  // Pre-render the pebbled ice sheet, rings, lines, and timber frame once for silky 60fps
  buildIceCache() {
    const off = document.createElement('canvas');
    off.width = VIEW.width;
    off.height = VIEW.height;
    const c = off.getContext('2d');

    // Deep warm lodge backdrop
    const bgGrad = c.createRadialGradient(VIEW.width / 2, VIEW.height / 2, 160, VIEW.width / 2, VIEW.height / 2, 760);
    bgGrad.addColorStop(0, '#2c2019');
    bgGrad.addColorStop(0.65, '#1d1511');
    bgGrad.addColorStop(1, '#120d0b');
    c.fillStyle = bgGrad;
    c.fillRect(0, 0, VIEW.width, VIEW.height);

    // Subtle vertical wood planking in lodge background
    c.strokeStyle = 'rgba(255, 224, 185, 0.03)';
    c.lineWidth = 1;
    for (let x = 0; x < VIEW.width; x += 48) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, VIEW.height);
      c.stroke();
    }

    // Outer cedar rink frame
    const fx = SHEET.x - 22;
    const fy = SHEET.y - 16;
    const fw = SHEET.w + 44;
    const fh = SHEET.h + 32;

    c.save();
    c.shadowColor = 'rgba(0, 0, 0, 0.65)';
    c.shadowBlur = 32;
    c.shadowOffsetY = 10;
    this.roundRect(c, fx, fy, fw, fh, 18);
    const frameGrad = c.createLinearGradient(fx, fy, fx + fw, fy + fh);
    frameGrad.addColorStop(0, PALETTE.timberHighlight);
    frameGrad.addColorStop(0.25, PALETTE.timberMid);
    frameGrad.addColorStop(0.75, PALETTE.timberDark);
    frameGrad.addColorStop(1, '#3b281f');
    c.fillStyle = frameGrad;
    c.fill();
    c.restore();

    // Brass trim inlay around rink opening
    this.roundRect(c, SHEET.x - 5, SHEET.y - 5, SHEET.w + 10, SHEET.h + 10, 12);
    c.strokeStyle = PALETTE.brass;
    c.lineWidth = 2.2;
    c.stroke();

    // Clip to actual ice sheet
    c.save();
    this.roundRect(c, SHEET.x, SHEET.y, SHEET.w, SHEET.h, 8);
    c.clip();

    // Ice base gradient (slight cool depth toward outer boards)
    const iceGrad = c.createLinearGradient(SHEET.x, SHEET.y, SHEET.x + SHEET.w, SHEET.y);
    iceGrad.addColorStop(0, '#c8dfed');
    iceGrad.addColorStop(0.08, '#e3f0f8');
    iceGrad.addColorStop(0.5, '#f4fafe');
    iceGrad.addColorStop(0.92, '#e3f0f8');
    iceGrad.addColorStop(1, '#c8dfed');
    c.fillStyle = iceGrad;
    c.fillRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h);

    // Subtle procedural pebble frost dots (deterministic pattern)
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 2400; i++) {
      const px = SHEET.x + rand() * SHEET.w;
      const py = SHEET.y + rand() * SHEET.h;
      const r = 0.6 + rand() * 1.1;
      c.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.58)' : 'rgba(130,175,205,0.13)';
      c.beginPath();
      c.arc(px, py, r, 0, Math.PI * 2);
      c.fill();
    }

    // Center line
    c.strokeStyle = PALETTE.lineCenter;
    c.lineWidth = 1.6;
    c.setLineDash([8, 6]);
    c.beginPath();
    c.moveTo(SHEET.centerX, SHEET.y);
    c.lineTo(SHEET.centerX, SHEET.y + SHEET.h);
    c.stroke();
    c.setLineDash([]);

    // Far house rings (12ft -> 8ft -> 4ft -> button)
    const cx = SHEET.centerX;
    const ty = SHEET.teeY;

    const drawRing = (r, fill, stroke) => {
      c.beginPath();
      c.arc(cx, ty, r, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
      if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = 1.5;
        c.stroke();
      }
    };
    drawRing(SHEET.r12, PALETTE.ring12, '#163858');
    drawRing(SHEET.r8, PALETTE.ring8, 'rgba(31,78,121,0.35)');
    drawRing(SHEET.r4, PALETTE.ring4, '#8d2b27');
    drawRing(SHEET.rButton, PALETTE.ringButton, '#8d2b27');

    // Subtle brass pin crosshair at exact button tee
    c.strokeStyle = 'rgba(20, 40, 60, 0.45)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(cx - 8, ty);
    c.lineTo(cx + 8, ty);
    c.moveTo(cx, ty - 8);
    c.lineTo(cx, ty + 8);
    c.stroke();

    // Tee line & Back line
    c.strokeStyle = PALETTE.lineTee;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(SHEET.x, ty);
    c.lineTo(SHEET.x + SHEET.w, ty);
    c.stroke();

    c.strokeStyle = 'rgba(31,78,121,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(SHEET.x, SHEET.backLineY);
    c.lineTo(SHEET.x + SHEET.w, SHEET.backLineY);
    c.stroke();

    // Hog lines (far + near)
    const drawHog = (hy, label) => {
      c.fillStyle = PALETTE.lineHog;
      c.globalAlpha = 0.78;
      c.fillRect(SHEET.x, hy - 3, SHEET.w, 6);
      c.globalAlpha = 1;
      c.fillStyle = 'rgba(130, 35, 35, 0.55)';
      c.font = '600 10px system-ui, sans-serif';
      c.textAlign = 'left';
      c.fillText(label, SHEET.x + 12, hy - 7);
    };
    drawHog(SHEET.hogHouseY, 'HOG LINE');
    drawHog(SHEET.hogDeliveryY, 'RELEASE LINE');

    // Free Guard Zone subtle label
    c.fillStyle = 'rgba(31, 78, 121, 0.28)';
    c.font = '600 11px system-ui, sans-serif';
    c.textAlign = 'right';
    c.fillText('HOUSE', SHEET.x + SHEET.w - 14, ty - SHEET.r12 + 16);
    c.fillText('FREE GUARD ZONE', SHEET.x + SHEET.w - 14, SHEET.hogHouseY - 12);

    // Hack block at bottom center
    c.fillStyle = '#2d3748';
    this.roundRect(c, cx - 28, SHEET.hackY - 8, 56, 16, 4);
    c.fill();
    c.fillStyle = '#d4a359';
    c.fillRect(cx - 22, SHEET.hackY - 4, 16, 8);
    c.fillRect(cx + 6, SHEET.hackY - 4, 16, 8);

    // Side shadow inside rink rails
    const topSh = c.createLinearGradient(0, SHEET.y, 0, SHEET.y + 18);
    topSh.addColorStop(0, 'rgba(18, 42, 62, 0.22)');
    topSh.addColorStop(1, 'rgba(18, 42, 62, 0)');
    c.fillStyle = topSh;
    c.fillRect(SHEET.x, SHEET.y, SHEET.w, 18);

    const botSh = c.createLinearGradient(0, SHEET.y + SHEET.h - 18, 0, SHEET.y + SHEET.h);
    botSh.addColorStop(0, 'rgba(18, 42, 62, 0)');
    botSh.addColorStop(1, 'rgba(18, 42, 62, 0.16)');
    c.fillStyle = botSh;
    c.fillRect(SHEET.x, SHEET.y + SHEET.h - 18, SHEET.w, 18);

    c.restore();

    // Warm brass corner lanterns casting radial glow on timber frame
    const lanterns = [
      { x: fx + 10, y: fy + 10 },
      { x: fx + fw - 10, y: fy + 10 },
      { x: fx + 10, y: fy + fh - 10 },
      { x: fx + fw - 10, y: fy + fh - 10 },
    ];
    for (const l of lanterns) {
      const g = c.createRadialGradient(l.x, l.y, 2, l.x, l.y, 58);
      g.addColorStop(0, 'rgba(255, 212, 128, 0.45)');
      g.addColorStop(0.35, 'rgba(220, 155, 68, 0.16)');
      g.addColorStop(1, 'rgba(220, 155, 68, 0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(l.x, l.y, 58, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#ffe29a';
      c.beginPath();
      c.arc(l.x, l.y, 4.5, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = PALETTE.brass;
      c.lineWidth = 1.6;
      c.stroke();
    }

    // Ring distance marks
    c.fillStyle = 'rgba(255,255,255,0.4)';
    c.font = '600 9px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('12 FT', cx, ty + SHEET.r12 - 6);
    c.fillStyle = 'rgba(31,78,121,0.5)';
    c.fillText('8 FT', cx, ty + SHEET.r8 - 6);
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.fillText('4 FT', cx, ty + SHEET.r4 - 6);

    this.iceCache = off;
    this.pebbleReady = true;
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
    const ctx = this.ctx;
    ctx.save();

    // Micro camera shake on hard granite impacts
    if (state.shake > 0.2) {
      const sx = (Math.random() - 0.5) * state.shake * 2;
      const sy = (Math.random() - 0.5) * state.shake * 2;
      ctx.translate(sx, sy);
    }

    // Blit pre-rendered sheet
    ctx.drawImage(this.iceCache, 0, 0);

    // Draw persistent brush trails on the ice
    this.drawTrails(ctx, state.trails);

    // Draw closest-stone distance ring highlight if stones are in house
    this.drawClosestMarker(ctx, state.stones);

    // Draw trajectory prediction arc during aiming
    if (state.phase === 'aim' && state.currentTeam === 'red') {
      this.drawPrediction(ctx, state.prediction, state.predictionSweep, state.aim);
    }

    // Draw active broom animation behind sweeping stone
    if (state.phase === 'sliding' && state.isSweeping && state.activeStone && !state.activeStone.removed) {
      this.drawBroom(ctx, state.activeStone, state.sweepPhase);
    }

    // Draw all resting & moving stones
    for (const s of state.stones) {
      if (!s.removed) this.drawStone(ctx, s, s === state.activeStone);
    }

    // Draw ready stone in hack during aiming
    if (state.phase === 'aim') {
      this.drawStone(
        ctx,
        {
          team: state.currentTeam,
          x: SHEET.centerX,
          y: SHEET.hackY,
          angle: state.aim.spin * 0.45,
          spin: state.aim.spin,
        },
        true
      );
      this.drawAimIndicator(ctx, state.aim);
    }

    // Draw particles (ice spray & impact sparks)
    this.drawParticles(ctx, state.particles);

    // Draw floating callouts (e.g. "NICE DRAW!", "TAKEOUT!", "HURRY HARD!")
    this.drawCallouts(ctx, state.callouts);

    ctx.restore();
  }

  drawTrails(ctx, trails) {
    for (const trail of trails) {
      if (trail.points.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Soft wide frosted path
      for (let i = 1; i < trail.points.length; i++) {
        const p0 = trail.points[i - 1];
        const p1 = trail.points[i];
        const alphaBase = trail.ageAlpha * (i / trail.points.length);
        if (p1.swept) {
          // Bright polished melted ice lane when swept
          ctx.strokeStyle = `rgba(110, 200, 245, ${0.42 * alphaBase})`;
          ctx.lineWidth = 17;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${0.72 * alphaBase})`;
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        } else {
          ctx.strokeStyle = `rgba(118, 165, 198, ${0.18 * alphaBase})`;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  drawClosestMarker(ctx, stones) {
    const inHouse = stones
      .filter((s) => !s.removed && isStoneInHouse(s))
      .map((s) => ({ s, d: distanceToButton(s) }))
      .sort((a, b) => a.d - b.d);

    if (inHouse.length === 0) return;
    const closest = inHouse[0];
    const team = TEAMS[closest.s.team];

    ctx.save();
    ctx.strokeStyle = team.glow;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(SHEET.centerX, SHEET.teeY, closest.d, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  drawPrediction(ctx, prediction, predictionSweep, aim) {
    if (!prediction || prediction.points.length < 2) return;
    ctx.save();

    // Faint sweep-extended landing indicator
    if (predictionSweep) {
      ctx.strokeStyle = 'rgba(72, 180, 232, 0.35)';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(predictionSweep.points[0].x, predictionSweep.points[0].y);
      for (const p of predictionSweep.points) ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(predictionSweep.endX, predictionSweep.endY, STONE.radius * 0.9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Primary predicted path (dashed golden/cream)
    ctx.strokeStyle = aim.spin > 0 ? 'rgba(184, 50, 47, 0.65)' : 'rgba(31, 78, 121, 0.65)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(prediction.points[0].x, prediction.points[0].y);
    for (const p of prediction.points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ghost stone ring at predicted rest spot
    ctx.fillStyle = 'rgba(184, 50, 47, 0.16)';
    ctx.strokeStyle = 'rgba(184, 50, 47, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(prediction.endX, prediction.endY, STONE.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  drawAimIndicator(ctx, aim) {
    const x = SHEET.centerX;
    const y = SHEET.hackY;
    const len = 36 + ((aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed)) * 62;
    const tx = x + Math.sin(aim.angle) * len;
    const ty = y - Math.cos(aim.angle) * len;

    ctx.save();
    ctx.strokeStyle = 'rgba(20, 28, 38, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    ctx.fillStyle = PALETTE.brass;
    ctx.beginPath();
    ctx.arc(tx, ty, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawBroom(ctx, stone, phase) {
    const swing = Math.sin(phase * 18) * 14;
    const bx = stone.x + swing;
    const by = stone.y - STONE.radius - 13;

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(Math.sin(phase * 18) * 0.25);

    // Broom head pad
    ctx.fillStyle = '#e63946';
    this.roundRect(ctx, -18, -5, 36, 10, 4);
    ctx.fill();
    ctx.strokeStyle = '#1d1511';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Bristle glow
    ctx.fillStyle = 'rgba(130, 215, 255, 0.55)';
    ctx.fillRect(-16, 4, 32, 4);

    // Broom handle shaft
    ctx.strokeStyle = '#3d281c';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(22, -36);
    ctx.stroke();

    ctx.restore();
  }

  drawStone(ctx, stone, highlight) {
    const t = TEAMS[stone.team];
    const r = STONE.radius;

    ctx.save();
    ctx.translate(stone.x, stone.y);

    // Contact shadow on ice
    ctx.fillStyle = 'rgba(14, 32, 48, 0.34)';
    ctx.beginPath();
    ctx.ellipse(2, 4, r * 1.02, r * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer granite ring
    const bodyGrad = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.15, 0, 0, r);
    bodyGrad.addColorStop(0, '#8d99a6');
    bodyGrad.addColorStop(0.55, '#596572');
    bodyGrad.addColorStop(1, '#313942');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Highlight halo on active stone
    if (highlight) {
      ctx.strokeStyle = t.glow;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Colored team running collar
    ctx.fillStyle = t.body;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = t.rim;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Specular glint on granite rim
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.3, -r * 0.32, r * 0.34, r * 0.18, -0.65, 0, Math.PI * 2);
    ctx.fill();

    // Rotating curling handle
    ctx.rotate(stone.angle || 0);
    ctx.fillStyle = t.handle;
    this.roundRect(ctx, -r * 0.42, -r * 0.17, r * 0.84, r * 0.34, 3);
    ctx.fill();
    ctx.strokeStyle = t.handleAccent;
    ctx.lineWidth = 1.2;
    ctx.stroke();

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
    for (const c of callouts) {
      const alpha = Math.min(1, c.life / 0.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(18, 13, 11, 0.85)';
      ctx.strokeText(c.text, c.x, c.y);
      ctx.fillStyle = c.color || '#ffe29a';
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    }
  }
}
