// Core Frosthaven Curling state machine: ends, hammer, free guard zone, AI turns, sweeping, and scoring.

import { SHEET, STONE, PHYSICS, MATCH_DEFAULTS } from './constants.js';
import {
  stepStoneMotion,
  resolveStoneCollisions,
  isStoneOutOfPlay,
  isInFreeGuardZone,
  predictTrajectory,
  scoreEnd,
} from './physics.js';
import { chooseAIShot } from './ai.js';

export class CurlingGame {
  constructor(sound, onUIUpdate) {
    this.sound = sound;
    this.onUIUpdate = onUIUpdate;
    this.difficulty = 'provincial';
    this.totalEnds = MATCH_DEFAULTS.totalEnds;
    this.stonesPerTeam = MATCH_DEFAULTS.stonesPerTeam;
    this.resetMatch(false);
  }

  resetMatch(autoStart = true) {
    this.end = 1;
    this.isExtraEnd = false;
    this.hammer = 'yellow'; // Player starts without hammer in End 1 (classic alternating advantage)
    this.currentTeam = this.hammer === 'yellow' ? 'red' : 'yellow';
    this.scores = { red: 0, yellow: 0 };
    this.endHistory = []; // Array of { end, red, yellow }
    this.stonesLeft = { red: this.stonesPerTeam, yellow: this.stonesPerTeam };
    this.stones = [];
    this.trails = [];
    this.particles = [];
    this.callouts = [];
    this.activeStone = null;
    this.activeTrail = null;
    this.phase = autoStart ? 'aim' : 'title';
    this.aim = { angle: 0.12, speed: 390, spin: -1 };
    this.isSweeping = false;
    this.sweepPhase = 0;
    this.aiTimer = 0;
    this.endSummaryTimer = 0;
    this.lastEndSummary = null;
    this.fgzSnapshot = [];
    this.shake = 0;
    this.accum = 0;
    this.stoneIdSeq = 1;
    this.updatePredictions();
    this.emitUI();
  }

  startMatch() {
    this.sound.unlock();
    this.resetMatch(true);
    this.addCallout(`END 1 — ${this.currentTeam === 'red' ? 'YOUR' : 'AI'} FIRST STONE`, SHEET.centerX, 340, '#ffe29a');
  }

  setDifficulty(diff) {
    this.difficulty = diff;
    this.emitUI();
  }

  setEnds(total) {
    this.totalEnds = total;
    if (this.phase === 'title') this.emitUI();
  }

  adjustAim(deltaAngle, deltaSpeed) {
    if (this.phase !== 'aim' || this.currentTeam !== 'red') return;
    this.aim.angle = Math.max(-0.42, Math.min(0.42, this.aim.angle + deltaAngle));
    this.aim.speed = Math.max(STONE.minSpeed, Math.min(STONE.maxSpeed, this.aim.speed + deltaSpeed));
    this.updatePredictions();
    this.emitUI();
  }

  setAim(angle, speed) {
    if (this.phase !== 'aim' || this.currentTeam !== 'red') return;
    this.aim.angle = Math.max(-0.42, Math.min(0.42, angle));
    this.aim.speed = Math.max(STONE.minSpeed, Math.min(STONE.maxSpeed, speed));
    this.updatePredictions();
    this.emitUI();
  }

  toggleSpin() {
    if (this.phase !== 'aim' || this.currentTeam !== 'red') return;
    this.aim.spin = -this.aim.spin;
    this.updatePredictions();
    this.emitUI();
  }

  setSpin(spin) {
    if (this.phase !== 'aim' || this.currentTeam !== 'red') return;
    this.aim.spin = spin >= 0 ? 1 : -1;
    this.updatePredictions();
    this.emitUI();
  }

  setSweeping(active) {
    if (this.phase !== 'sliding' || !this.activeStone) {
      this.isSweeping = false;
      return;
    }
    if (this.currentTeam === 'red') {
      this.isSweeping = Boolean(active);
    }
  }

  updatePredictions() {
    this.prediction = predictTrajectory(this.aim.angle, this.aim.speed, this.aim.spin, false, 560);
    this.predictionSweep = predictTrajectory(this.aim.angle, this.aim.speed, this.aim.spin, true, 640);
  }

  stonesThrownInEnd() {
    return (this.stonesPerTeam - this.stonesLeft.red) + (this.stonesPerTeam - this.stonesLeft.yellow);
  }

  deliverStone(angle, speed, spin, aiSweep = false) {
    this.sound.unlock();
    const thrownBefore = this.stonesThrownInEnd();
    // Free guard zone snapshot applies to the first 3 stones of the end (simplified competitive rule)
    if (MATCH_DEFAULTS.freeGuardZone && thrownBefore < 3) {
      this.fgzSnapshot = this.stones
        .filter((s) => !s.removed && s.team !== this.currentTeam && isInFreeGuardZone(s))
        .map((s) => ({ stone: s, x: s.x, y: s.y }));
    } else {
      this.fgzSnapshot = [];
    }

    const stone = {
      id: this.stoneIdSeq++,
      team: this.currentTeam,
      x: SHEET.centerX,
      y: SHEET.hackY,
      vx: Math.sin(angle) * speed,
      vy: -Math.cos(angle) * speed,
      spin,
      omega: spin * 2.8,
      angle: 0,
      removed: false,
    };

    this.stonesLeft[this.currentTeam] = Math.max(0, this.stonesLeft[this.currentTeam] - 1);
    this.stones.push(stone);
    this.activeStone = stone;
    this.activeTrail = { points: [{ x: stone.x, y: stone.y, swept: false }], ageAlpha: 1 };
    this.trails.push(this.activeTrail);
    if (this.trails.length > 4) this.trails.shift();

    this.isSweeping = this.currentTeam === 'yellow' ? aiSweep : false;
    this.phase = 'sliding';
    this.sound.playRelease();
    this.emitUI();
  }

  playerShoot() {
    if (this.phase !== 'aim' || this.currentTeam !== 'red') return;
    this.deliverStone(this.aim.angle, this.aim.speed, this.aim.spin);
  }

  addCallout(text, x, y, color = '#ffe29a') {
    this.callouts.push({ text, x, y, color, life: 1.35, vy: -22 });
  }

  spawnParticles(x, y, count, color, speedMin, speedMax) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speedMin + Math.random() * (speedMax - speedMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 1.6 + Math.random() * 2.6,
        color,
        life: 0.28 + Math.random() * 0.28,
        maxLife: 0.56,
      });
    }
  }

  step(frameDt) {
    const dtClamped = Math.min(0.05, frameDt);

    // Fade previous stone trails gently so the newest brush lane stands out vividly
    for (let i = 0; i < this.trails.length - 1; i++) {
      this.trails[i].ageAlpha = Math.max(0.18, this.trails[i].ageAlpha - dtClamped * 0.08);
    }

    // Camera shake decay
    this.shake = Math.max(0, this.shake - dtClamped * 18);

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dtClamped;
      p.y += p.vy * dtClamped;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dtClamped;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // Update callouts
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.y += c.vy * dtClamped;
      c.life -= dtClamped;
      if (c.life <= 0) this.callouts.splice(i, 1);
    }

    if (this.phase === 'ai_thinking') {
      this.aiTimer -= dtClamped;
      if (this.aiTimer <= 0) {
        const shot = chooseAIShot(this.stones, 'yellow', this.difficulty);
        this.addCallout(`AI: ${shot.type}`, SHEET.centerX, 340, '#f4c55b');
        this.deliverStone(shot.aimAngle, shot.speed, shot.spin, shot.sweep);
      }
      return;
    }

    if (this.phase === 'end_summary') {
      this.endSummaryTimer -= dtClamped;
      if (this.endSummaryTimer <= 0) {
        this.advanceAfterEnd();
      }
      return;
    }

    if (this.phase !== 'sliding') {
      this.sound.updateSlide(0, false, 0);
      return;
    }

    this.accum += dtClamped;
    let substeps = 0;
    let anyMoving = false;

    while (this.accum >= PHYSICS.dt && substeps < PHYSICS.maxSubsteps) {
      this.accum -= PHYSICS.dt;
      substeps++;

      // Sweeping only takes effect after passing the release hog line
      const effectiveSweep =
        this.isSweeping &&
        this.activeStone &&
        !this.activeStone.removed &&
        this.activeStone.y < SHEET.hogDeliveryY &&
        this.activeStone.y > SHEET.teeY - 40;

      if (effectiveSweep) {
        this.sweepPhase += PHYSICS.dt;
      }

      anyMoving = false;
      for (const s of this.stones) {
        if (s.removed) continue;
        const moving = stepStoneMotion(s, PHYSICS.dt, effectiveSweep && s === this.activeStone);
        if (moving) anyMoving = true;
        if (isStoneOutOfPlay(s)) s.removed = true;
      }

      resolveStoneCollisions(this.stones, (cx, cy, impactSpeed) => {
        this.sound.playClack(impactSpeed);
        this.shake = Math.min(7, this.shake + impactSpeed / 58);
        this.spawnParticles(cx, cy, 10, '#ffffff', 45, 160);
        this.spawnParticles(cx, cy, 5, '#ffd166', 35, 120);
        if (impactSpeed > 180) {
          this.addCallout('TAKEOUT!', cx, cy - 22, '#ffefc2');
        }
      });

      // Record trail points & ice spray when sweeping
      if (this.activeStone && !this.activeStone.removed && this.activeTrail) {
        const last = this.activeTrail.points[this.activeTrail.points.length - 1];
        if (!last || Math.hypot(this.activeStone.x - last.x, this.activeStone.y - last.y) > 7) {
          this.activeTrail.points.push({
            x: this.activeStone.x,
            y: this.activeStone.y,
            swept: effectiveSweep,
          });
          if (this.activeTrail.points.length > PHYSICS.maxTrailPoints) {
            this.activeTrail.points.shift();
          }
          if (effectiveSweep) {
            this.spawnParticles(
              this.activeStone.x + (Math.random() - 0.5) * 18,
              this.activeStone.y - STONE.radius - 8,
              2,
              '#bfeaff',
              18,
              55
            );
          }
        }
      }
    }

    const activeSpeed =
      this.activeStone && !this.activeStone.removed
        ? Math.hypot(this.activeStone.vx, this.activeStone.vy)
        : 0;
    this.sound.updateSlide(activeSpeed / STONE.maxSpeed, this.isSweeping, this.sweepPhase);

    if (!anyMoving) {
      this.finishTurn();
    }
  }

  finishTurn() {
    this.sound.updateSlide(0, false, 0);
    this.isSweeping = false;

    // Enforce Free Guard Zone restoration if opponent guard was knocked out early
    if (this.fgzSnapshot.length > 0) {
      for (const snap of this.fgzSnapshot) {
        if (snap.stone.removed) {
          snap.stone.removed = false;
          snap.stone.x = snap.x;
          snap.stone.y = snap.y;
          snap.stone.vx = 0;
          snap.stone.vy = 0;
          this.addCallout('FGZ RESTORED', snap.x, snap.y - 24, '#90e0ef');
        }
      }
      this.fgzSnapshot = [];
    }

    this.activeStone = null;

    if (this.stonesLeft.red === 0 && this.stonesLeft.yellow === 0) {
      this.finishEnd();
      return;
    }

    // Alternate turn
    this.currentTeam = this.currentTeam === 'red' ? 'yellow' : 'red';
    if (this.currentTeam === 'yellow') {
      this.phase = 'ai_thinking';
      this.aiTimer = 0.65;
    } else {
      this.phase = 'aim';
      this.updatePredictions();
    }
    this.emitUI();
  }

  finishEnd() {
    const result = scoreEnd(this.stones);
    const entry = { end: this.end, red: 0, yellow: 0 };

    if (result.team) {
      entry[result.team] = result.points;
      this.scores[result.team] += result.points;
      // Non-scoring team receives the hammer for the next end
      this.hammer = result.team === 'red' ? 'yellow' : 'red';
      this.sound.playScoreChime(result.team === 'red' ? result.points : 0);
      this.addCallout(
        `${result.team === 'red' ? 'CRIMSON' : 'AMBER'} +${result.points}!`,
        SHEET.centerX,
        SHEET.teeY + 12,
        result.team === 'red' ? '#ff9b98' : '#ffd166'
      );
    } else {
      // Blank end: hammer remains unchanged
      this.addCallout('BLANK END', SHEET.centerX, SHEET.teeY + 12, '#cfe8f8');
    }

    this.endHistory.push(entry);
    this.lastEndSummary = result;
    this.phase = 'end_summary';
    this.endSummaryTimer = 2.6;
    this.emitUI();
  }

  advanceAfterEnd() {
    if (this.end >= this.totalEnds) {
      if (this.scores.red === this.scores.yellow) {
        this.end += 1;
        this.isExtraEnd = true;
        this.startNextEnd();
        this.addCallout('EXTRA END — SUDDEN DEATH', SHEET.centerX, 340, '#ffd166');
        return;
      }
      this.phase = 'match_over';
      this.emitUI();
      return;
    }
    this.end += 1;
    this.startNextEnd();
  }

  startNextEnd() {
    this.stones = [];
    this.trails = [];
    this.stonesLeft = { red: this.stonesPerTeam, yellow: this.stonesPerTeam };
    // Team WITHOUT hammer throws first
    this.currentTeam = this.hammer === 'yellow' ? 'red' : 'yellow';
    if (this.currentTeam === 'yellow') {
      this.phase = 'ai_thinking';
      this.aiTimer = 0.85;
    } else {
      this.phase = 'aim';
      this.updatePredictions();
    }
    this.emitUI();
  }

  emitUI() {
    if (this.onUIUpdate) {
      this.onUIUpdate({
        phase: this.phase,
        end: this.end,
        totalEnds: this.totalEnds,
        isExtraEnd: this.isExtraEnd,
        hammer: this.hammer,
        currentTeam: this.currentTeam,
        scores: { ...this.scores },
        stonesLeft: { ...this.stonesLeft },
        endHistory: [...this.endHistory],
        aim: { ...this.aim },
        difficulty: this.difficulty,
        lastEndSummary: this.lastEndSummary,
        liveStanding: scoreEnd(this.stones),
      });
    }
  }
}
