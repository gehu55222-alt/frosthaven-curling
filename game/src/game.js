// Frosthaven Curling — match/drill state machine.
//
// Two play modes share one sheet simulation:
//   * "match"  — ends, hammer rotation, blank ends, extra end on a tie.
//   * "drills" — a preset layout, one red stone, pass/star judgement.
// The renderer only reads fields off this object; the HUD only receives the
// plain snapshot built by emitUI(). Keep both surfaces stable.

import { SHEET, STONE, PHYSICS, MATCH_DEFAULTS, VENUES, DRILLS } from './constants.js';
import {
  stepStoneMotion,
  resolveStoneCollisions,
  isStoneOutOfPlay,
  isInFreeGuardZone,
  predictTrajectory,
  scoreEnd,
  distanceToButton,
  getHouseMeasure,
} from './physics.js';
import { chooseAIShot } from './ai.js';

const AIM_ANGLE_LIMIT = 0.42;
const TRAIL_HISTORY = 4;
const TAKEOUT_IMPACT = 180;

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
const rivalOf = (team) => (team === 'red' ? 'yellow' : 'red');
const speedOf = (stone) => Math.hypot(stone.vx, stone.vy);

// Palette for the floating announcements, keyed by who/what they celebrate.
const CALLOUT_INK = {
  banner: '#ffe29a',
  drill: '#7ce0ff',
  ai: '#ffd86b',
  red: '#ff9b98',
  yellow: '#ffd86b',
  blank: '#cfe8f8',
  pass: '#8ef5c2',
  retry: '#ffab9e',
  fgz: '#90e0ef',
  takeout: '#ffefc2',
};

export class CurlingGame {
  constructor(sound, onUIUpdate) {
    this.sound = sound;
    this.onUIUpdate = onUIUpdate;
    // Settings that survive a match reset.
    this.difficulty = 'provincial';
    this.venueId = 'alpine';
    this.mode = 'match';
    this.drillIndex = 0;
    this.drillResult = null;
    this.totalEnds = MATCH_DEFAULTS.totalEnds;
    this.stonesPerTeam = MATCH_DEFAULTS.stonesPerTeam;
    this.pulseTime = 0;
    this.resetMatch(false);
  }

  /* ---------------------------------------------------------- settings */

  getVenue() {
    return VENUES[this.venueId] ?? VENUES.alpine;
  }

  setVenue(venueId) {
    if (!(venueId in VENUES)) return;
    this.venueId = venueId;
    this.refreshForecast();
    this.emitUI();
  }

  setMode(mode) {
    if (mode === 'drills') {
      this.mode = 'drills';
      this.startDrill(this.drillIndex);
    } else {
      this.mode = 'match';
      this.startMatch();
    }
  }

  setDifficulty(diff) {
    this.difficulty = diff;
    this.emitUI();
  }

  setEnds(total) {
    this.totalEnds = total;
    if (this.phase === 'title') this.emitUI();
  }

  /* ------------------------------------------------------------- setup */

  createFreshStats() {
    return {
      shotsTaken: 0,
      goodShots: 0,
      totalDistToTee: 0,
      distSamples: 0,
      takeouts: 0,
      sweptPx: 0,
      drillsPassed: 0,
    };
  }

  // Wipe every visual effect layer in one place.
  _clearEffects() {
    this.trails = [];
    this.particles = [];
    this.shockwaves = [];
    this.callouts = [];
    this.activeStone = null;
    this.activeTrail = null;
  }

  resetMatch(autoStart = true) {
    this.mode = 'match';
    this.drillResult = null;
    this.end = 1;
    this.isExtraEnd = false;
    // Yellow holds the hammer first, so red throws the opening stone.
    this.hammer = 'yellow';
    this.currentTeam = rivalOf(this.hammer);
    this.scores = { red: 0, yellow: 0 };
    this.endHistory = [];
    this.stonesLeft = { red: this.stonesPerTeam, yellow: this.stonesPerTeam };
    this.stones = [];
    this._clearEffects();
    this.phase = autoStart ? 'aim' : 'title';
    this.aim = { angle: 0.125, speed: 370, spin: -1 };
    this.isSweeping = false;
    this.sweepPhase = 0;
    this.takeoutCalledThisShot = false;
    this.aiTimer = 0;
    this.endSummaryTimer = 0;
    this.lastEndSummary = null;
    this.lastAIShotType = null;
    this.fgzSnapshot = [];
    this.shake = 0;
    this.accum = 0;
    this.stoneIdSeq = 1;
    this.stats = this.createFreshStats();
    this.refreshForecast();
    this.emitUI();
  }

  startMatch() {
    this.sound.unlock();
    this.resetMatch(true);
    const opener = this.currentTeam === 'red' ? 'YOUR' : 'AI';
    this.addCallout(`END 1 — ${opener} FIRST STONE`, SHEET.centerX, 370, CALLOUT_INK.banner);
  }

  startDrill(idx = 0) {
    this.sound.unlock();
    this.mode = 'drills';
    const count = DRILLS.length;
    this.drillIndex = ((idx % count) + count) % count;
    const drill = DRILLS[this.drillIndex];
    this.drillResult = null;
    this.accum = 0;
    this.stones = drill.preset.map((preset) => ({ ...preset }));
    this._clearEffects();
    this.currentTeam = 'red';
    this.stonesLeft = { red: 1, yellow: 0 };
    this.aim = { ...drill.recommendedAim };
    this.phase = 'aim';
    this.isSweeping = false;
    this.takeoutCalledThisShot = false;
    this.refreshForecast();
    this.addCallout(
      `DRILL ${this.drillIndex + 1}: ${drill.title.toUpperCase()}`,
      SHEET.centerX,
      370,
      CALLOUT_INK.drill,
    );
    this.emitUI();
  }

  nextDrill() {
    this.startDrill(this.drillIndex + 1);
  }

  /* --------------------------------------------------------------- aim */

  _playerAiming() {
    return this.phase === 'aim' && this.currentTeam === 'red';
  }

  _applyAim(angle, speed) {
    this.aim.angle = clamp(angle, -AIM_ANGLE_LIMIT, AIM_ANGLE_LIMIT);
    this.aim.speed = clamp(speed, STONE.minSpeed, STONE.maxSpeed);
    this.refreshForecast();
    this.emitUI();
  }

  adjustAim(deltaAngle, deltaSpeed) {
    if (!this._playerAiming()) return;
    this._applyAim(this.aim.angle + deltaAngle, this.aim.speed + deltaSpeed);
  }

  setAim(angle, speed) {
    if (!this._playerAiming()) return;
    this._applyAim(angle, speed);
  }

  toggleSpin() {
    if (!this._playerAiming()) return;
    this.aim.spin = -this.aim.spin;
    this.refreshForecast();
    this.emitUI();
  }

  setSpin(spin) {
    if (!this._playerAiming()) return;
    this.aim.spin = spin >= 0 ? 1 : -1;
    this.refreshForecast();
    this.emitUI();
  }

  setSweeping(active) {
    // Sweeping only exists while a stone travels; the AI's own sweep
    // decision is not the player's to override.
    if (this.phase !== 'sliding' || !this.activeStone) {
      this.isSweeping = false;
    } else if (this.currentTeam === 'red') {
      this.isSweeping = Boolean(active);
    }
  }

  refreshForecast() {
    const venue = this.getVenue();
    const { angle, speed, spin } = this.aim;
    this.prediction = predictTrajectory(angle, speed, spin, false, 560, venue);
    this.predictionSweep = predictTrajectory(angle, speed, spin, true, 640, venue);
  }

  /* ---------------------------------------------------------- delivery */

  stonesThrownInEnd() {
    const thrown = (team) => this.stonesPerTeam - this.stonesLeft[team];
    return thrown('red') + thrown('yellow');
  }

  // Free-guard-zone protection applies only to the first three stones of an
  // end: remember where the opponent's guards sat so they can be restored.
  _snapshotGuards() {
    const protected_ =
      this.mode === 'match' && MATCH_DEFAULTS.freeGuardZone && this.stonesThrownInEnd() < 3;
    if (!protected_) {
      this.fgzSnapshot = [];
      return;
    }
    this.fgzSnapshot = this.stones
      .filter((s) => !s.removed && s.team !== this.currentTeam && isInFreeGuardZone(s))
      .map((s) => ({ stone: s, x: s.x, y: s.y }));
  }

  deliverStone(angle, speed, spin, aiSweep = false) {
    this.sound.unlock();
    this._snapshotGuards();

    const stone = {
      id: this.stoneIdSeq++,
      team: this.currentTeam,
      x: SHEET.centerX,
      y: SHEET.hackY,
      vx: Math.sin(angle) * speed,
      vy: -Math.cos(angle) * speed,
      spin,
      omega: spin * 2.8,
      angle: spin > 0 ? 0.45 : -0.45,
      removed: false,
    };

    if (stone.team === 'red') this.stats.shotsTaken += 1;
    this.stonesLeft[stone.team] = Math.max(0, this.stonesLeft[stone.team] - 1);
    this.stones.push(stone);
    this.activeStone = stone;

    this.activeTrail = { points: [{ x: stone.x, y: stone.y, swept: false }], ageAlpha: 1 };
    this.trails.push(this.activeTrail);
    while (this.trails.length > TRAIL_HISTORY) this.trails.shift();

    this.isSweeping = stone.team === 'yellow' ? aiSweep : false;
    this.takeoutCalledThisShot = false;
    this.phase = 'sliding';
    this.sound.playRelease();
    this.emitUI();
  }

  playerShoot() {
    if (!this._playerAiming()) return;
    this.deliverStone(this.aim.angle, this.aim.speed, this.aim.spin);
  }

  /* ------------------------------------------------------------ effects */

  addCallout(text, x, y, color = CALLOUT_INK.banner) {
    // One floating shout per text at a time: a repeat replaces the older
    // copy instead of stacking on top of it.
    this.callouts = this.callouts.filter((c) => c.text !== text);
    this.callouts.push({ text, x, y, color, life: 1.45, maxLife: 1.45, vy: -18 });
  }

  spawnShockwave(x, y, maxR = 64, color = '#ffe6a3') {
    this.shockwaves.push({ x, y, r: 10, maxR, life: 0.42, maxLife: 0.42, color });
  }

  spawnParticles(x, y, count, color, speedMin, speedMax, sizeMin = 1.6, sizeMax = 3.8) {
    for (let n = 0; n < count; n += 1) {
      const heading = Math.random() * Math.PI * 2;
      const pace = speedMin + Math.random() * (speedMax - speedMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(heading) * pace,
        vy: Math.sin(heading) * pace,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        color,
        life: 0.28 + Math.random() * 0.34,
        maxLife: 0.62,
      });
    }
  }

  // Age the cosmetic layers; they tick in every phase.
  _ageEffects(dt) {
    // Older trails fade, the live one stays bright.
    this.trails.forEach((trail, i) => {
      if (i < this.trails.length - 1) {
        trail.ageAlpha = Math.max(0.16, trail.ageAlpha - dt * 0.08);
      }
    });
    this.shake = Math.max(0, this.shake - dt * 20);

    this.shockwaves = this.shockwaves.filter((wave) => {
      wave.life -= dt;
      const progress = 1 - Math.max(0, wave.life / wave.maxLife);
      wave.r = 10 + (wave.maxR - 10) * (1 - (1 - progress) ** 2);
      return wave.life > 0;
    });

    this.particles = this.particles.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.93;
      p.vy *= 0.93;
      p.life -= dt;
      return p.life > 0;
    });

    this.callouts = this.callouts.filter((c) => {
      c.y += c.vy * dt;
      c.life -= dt;
      return c.life > 0;
    });
  }

  /* -------------------------------------------------------------- loop */

  step(frameDt) {
    const dt = Math.min(0.05, frameDt);
    this.pulseTime += dt;
    this._ageEffects(dt);

    switch (this.phase) {
      case 'ai_thinking':
        this.aiTimer -= dt;
        if (this.aiTimer <= 0) this._deliverAIShot();
        return;
      case 'end_summary':
        this.endSummaryTimer -= dt;
        if (this.endSummaryTimer <= 0) this.advanceAfterEnd();
        return;
      case 'sliding':
        break;
      default:
        this.sound.updateSlide(0, false, 0);
        return;
    }

    const moving = this._simulateSlide(dt);
    const active = this.activeStone;
    const audibleSpeed = active && !active.removed ? speedOf(active) : 0;
    this.sound.updateSlide(audibleSpeed / STONE.maxSpeed, this.isSweeping, this.sweepPhase);
    if (!moving) this.finishTurn();
  }

  _deliverAIShot() {
    const shot = chooseAIShot(this.stones, 'yellow', this.difficulty);
    this.lastAIShotType = shot.type;
    this.addCallout(`AI: ${shot.type.replaceAll('_', ' ')}`, SHEET.centerX, 368, CALLOUT_INK.ai);
    this.deliverStone(shot.aimAngle, shot.speed, shot.spin, shot.sweep);
  }

  // Fixed-step physics. Returns whether anything is still moving afterwards.
  _simulateSlide(dt) {
    const venue = this.getVenue();
    this.accum += dt;
    let budget = PHYSICS.maxSubsteps;
    let anyMoving = false;

    while (this.accum >= PHYSICS.dt && budget > 0) {
      this.accum -= PHYSICS.dt;
      budget -= 1;

      const sweeping = this._sweepApplies();
      if (sweeping) {
        this.sweepPhase += PHYSICS.dt;
        if (this.currentTeam === 'red') {
          this.stats.sweptPx += speedOf(this.activeStone) * PHYSICS.dt * 0.22;
        }
      }

      for (const stone of this.stones) {
        if (stone.removed) continue;
        stepStoneMotion(stone, PHYSICS.dt, sweeping && stone === this.activeStone, venue);
        if (isStoneOutOfPlay(stone)) stone.removed = true;
      }

      resolveStoneCollisions(this.stones, (cx, cy, impact) => this._onImpact(cx, cy, impact));

      // Movement is judged after collisions, which may restart a stone.
      anyMoving = this.stones.some((s) => !s.removed && speedOf(s) > STONE.stopSpeed);
      this._extendTrail(sweeping);
    }
    return anyMoving;
  }

  // Brushes only help between the hog line and just past the tee.
  _sweepApplies() {
    const stone = this.activeStone;
    return Boolean(
      this.isSweeping &&
        stone &&
        !stone.removed &&
        stone.y < SHEET.hogDeliveryY &&
        stone.y > SHEET.teeY - 40,
    );
  }

  _onImpact(cx, cy, impactSpeed) {
    this.sound.playClack(impactSpeed);
    this.shake = Math.min(8.5, this.shake + impactSpeed / 52);
    this.spawnShockwave(
      cx,
      cy,
      Math.min(96, 44 + impactSpeed * 0.13),
      impactSpeed > TAKEOUT_IMPACT ? '#ffe194' : '#cceeff',
    );
    // Ice spray: white core, warm and cool flecks around it.
    const spray = [
      [16, '#ffffff', 55, 200, 1.8, 3.8],
      [8, '#ffd166', 40, 140, 1.4, 3.0],
      [8, '#a8e4ff', 35, 155, 1.5, 3.2],
    ];
    for (const [count, color, lo, hi, sizeLo, sizeHi] of spray) {
      this.spawnParticles(cx, cy, count, color, lo, hi, sizeLo, sizeHi);
    }
    if (impactSpeed > TAKEOUT_IMPACT && !this.takeoutCalledThisShot) {
      this.takeoutCalledThisShot = true;
      if (this.currentTeam === 'red') this.stats.takeouts += 1;
      this.addCallout('TAKEOUT!', cx, cy - 30, CALLOUT_INK.takeout);
    }
  }

  _extendTrail(sweeping) {
    const stone = this.activeStone;
    if (!stone || stone.removed || !this.activeTrail) return;
    const points = this.activeTrail.points;
    const last = points[points.length - 1];
    if (last && Math.hypot(stone.x - last.x, stone.y - last.y) <= 6.5) return;

    points.push({ x: stone.x, y: stone.y, swept: sweeping });
    if (points.length > PHYSICS.maxTrailPoints) points.shift();

    if (!sweeping) return;
    // Snow kicked up either side of the brushes.
    for (const side of [-14, 14]) {
      this.spawnParticles(
        stone.x + side + (Math.random() - 0.5) * 10,
        stone.y - STONE.radius - 10,
        2,
        side < 0 ? '#d8f5ff' : '#ffffff',
        22,
        side < 0 ? 80 : 75,
        1.4,
        side < 0 ? 2.9 : 2.7,
      );
    }
  }

  /* -------------------------------------------------------- turn / end */

  finishTurn() {
    this.sound.updateSlide(0, false, 0);
    this.isSweeping = false;
    this._recordPlayerShot();

    if (this.mode === 'drills') {
      this._judgeDrill();
      return;
    }

    this._restoreGuards();
    this.activeStone = null;

    if (this.stonesLeft.red === 0 && this.stonesLeft.yellow === 0) {
      this.finishEnd();
      return;
    }
    this.currentTeam = rivalOf(this.currentTeam);
    if (this.currentTeam === 'yellow') {
      this.phase = 'ai_thinking';
      this.aiTimer = 0.65;
    } else {
      this.phase = 'aim';
      this.refreshForecast();
    }
    this.emitUI();
  }

  // Club stat sheet: how close the player's stone finished, and whether the
  // shot counted as a good one (in the house, or a called takeout).
  _recordPlayerShot() {
    const stone = this.activeStone;
    if (!stone || stone.team !== 'red' || stone.removed) return;
    const distance = distanceToButton(stone);
    this.stats.totalDistToTee += distance;
    this.stats.distSamples += 1;
    if (distance <= SHEET.r8 || this.takeoutCalledThisShot) this.stats.goodShots += 1;
  }

  _judgeDrill() {
    const result = DRILLS[this.drillIndex].check(this.stones);
    this.drillResult = result;
    if (result.pass) {
      this.stats.drillsPassed += 1;
      this.sound.playScoreChime(result.stars);
    }
    this.addCallout(
      `${result.pass ? 'PASS' : 'RETRY'} · ${'★'.repeat(result.stars)}`,
      SHEET.centerX,
      SHEET.teeY + 18,
      result.pass ? CALLOUT_INK.pass : CALLOUT_INK.retry,
    );
    this.activeStone = null;
    this.phase = 'drill_result';
    this.emitUI();
  }

  _restoreGuards() {
    for (const snap of this.fgzSnapshot) {
      if (!snap.stone.removed) continue;
      Object.assign(snap.stone, { removed: false, x: snap.x, y: snap.y, vx: 0, vy: 0 });
      this.addCallout('FGZ RESTORED', snap.x, snap.y - 26, CALLOUT_INK.fgz);
    }
    this.fgzSnapshot = [];
  }

  finishEnd() {
    const result = scoreEnd(this.stones);
    const entry = { end: this.end, red: 0, yellow: 0 };

    if (result.team) {
      entry[result.team] = result.points;
      this.scores[result.team] += result.points;
      // The team that scored gives up the hammer for the next end.
      this.hammer = rivalOf(result.team);
      this.sound.playScoreChime(result.team === 'red' ? result.points : 0);
      this.addCallout(
        `${result.team === 'red' ? 'CRIMSON' : 'AMBER'} +${result.points}!`,
        SHEET.centerX,
        SHEET.teeY + 14,
        CALLOUT_INK[result.team],
      );
    } else {
      // Blank end: nobody scores and the hammer stays put.
      this.addCallout('BLANK END', SHEET.centerX, SHEET.teeY + 14, CALLOUT_INK.blank);
    }

    this.endHistory.push(entry);
    this.lastEndSummary = result;
    this.phase = 'end_summary';
    this.endSummaryTimer = 2.6;
    this.emitUI();
  }

  advanceAfterEnd() {
    const regulationDone = this.end >= this.totalEnds;
    if (regulationDone && this.scores.red !== this.scores.yellow) {
      this.phase = 'match_over';
      this.emitUI();
      return;
    }
    this.end += 1;
    if (regulationDone) this.isExtraEnd = true;
    this.openEnd();
    if (regulationDone) {
      this.addCallout('EXTRA END — SUDDEN DEATH', SHEET.centerX, 368, CALLOUT_INK.ai);
    }
  }

  openEnd() {
    this.accum = 0;
    this.stones = [];
    this.trails = [];
    this.shockwaves = [];
    this.stonesLeft = { red: this.stonesPerTeam, yellow: this.stonesPerTeam };
    // Non-hammer team throws first.
    this.currentTeam = rivalOf(this.hammer);
    if (this.currentTeam === 'yellow') {
      this.phase = 'ai_thinking';
      this.aiTimer = 0.85;
    } else {
      this.phase = 'aim';
      this.refreshForecast();
    }
    this.emitUI();
  }

  /* ---------------------------------------------------------------- HUD */

  getComputedStats() {
    const { shotsTaken, goodShots, totalDistToTee, distSamples, takeouts, sweptPx } = this.stats;
    return {
      accuracy: shotsTaken > 0 ? Math.round((goodShots / shotsTaken) * 100) : 0,
      avgDist: distSamples > 0 ? Math.round(totalDistToTee / distSamples) : 0,
      takeouts,
      sweptPx: Math.round(sweptPx),
      shotsTaken,
    };
  }

  emitUI() {
    if (!this.onUIUpdate) return;
    const measure = getHouseMeasure(this.stones);
    this.onUIUpdate({
      phase: this.phase,
      mode: this.mode,
      venueId: this.venueId,
      drillIndex: this.drillIndex,
      drill: this.mode === 'drills' ? DRILLS[this.drillIndex] : null,
      drillResult: this.drillResult,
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
      lastAIShotType: this.lastAIShotType,
      stats: this.getComputedStats(),
      liveStanding: {
        team: measure.closestTeam,
        points: measure.points,
        marginPx: measure.marginPx,
      },
    });
  }
}
