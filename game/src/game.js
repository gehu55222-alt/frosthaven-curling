// Frosthaven Curling v4.1 — match state machine.
// One class owns the whole loop: Classic Match ends, the six Skill Drills,
// Precision Release power zones, the Precision Streak / hot-hand multiplier,
// tactical shot ratings (Draw, Guard, Takeout, Hammer Clutch), venue ice
// personalities, free-guard-zone restoration, and end/match settlement.
// Rendering and DOM live elsewhere; this module only advances state and
// broadcasts a plain snapshot through the onUIUpdate callback.

import { SHEET, STONE, PHYSICS, MATCH_DEFAULTS, VENUES, DRILLS, POWER_ZONES } from './constants.js';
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

// ---------------------------------------------------------------------------
// Small shared helpers
// ---------------------------------------------------------------------------

const AIM_ANGLE_LIMIT = 0.42;
const CALLOUT_LIFE = 1.45;
const TAKEOUT_IMPACT_SPEED = 180;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function opponentOf(team) {
  return team === 'red' ? 'yellow' : 'red';
}

function stoneSpeed(stone) {
  return Math.hypot(stone.vx, stone.vy);
}

function isStillMoving(stone) {
  return !stone.removed && stoneSpeed(stone) > STONE.stopSpeed;
}

function blankStats() {
  return {
    shotsTaken: 0,
    goodShots: 0,
    totalDistToTee: 0,
    distSamples: 0,
    takeouts: 0,
    sweptPx: 0,
    drillsPassed: 0,
    streak: 0,
    bestStreak: 0,
    masteryPoints: 0,
    lastRating: null,
    ratings: { draw: 0, guard: 0, takeout: 0, hammerClutch: 0 },
    shotLog: [],
  };
}

function restingStone(id, team, offsetX, offsetY, spin, angle) {
  return {
    id,
    team,
    x: SHEET.centerX + offsetX,
    y: SHEET.teeY + offsetY,
    vx: 0,
    vy: 0,
    spin,
    omega: 0,
    angle,
    removed: false,
  };
}

// ---------------------------------------------------------------------------
// Precision Release / Streak / Mastery tables (also read by the renderer)
// ---------------------------------------------------------------------------

/** Which power band a delivery speed falls in, with its 0..1 position. */
export function getPowerZone(speed) {
  const span = STONE.maxSpeed - STONE.minSpeed;
  const ratio = clamp((speed - STONE.minSpeed) / span, 0, 1);
  const zone = POWER_ZONES.find((band) => ratio >= band.min && ratio <= band.max);
  return { ...(zone ?? POWER_ZONES[1]), ratio };
}

/** Hot-hand multiplier earned by consecutive rated shots. */
export function getStreakMultiplier(streak) {
  if (streak >= 4) return 2.5;
  if (streak === 3) return 2.0;
  if (streak === 2) return 1.5;
  return 1.0;
}

/** Letter grade shown on the settlement / REMATCH screen. */
export function getMasteryGrade(masteryPoints) {
  if (masteryPoints >= 950) return 'S';
  if (masteryPoints >= 650) return 'A';
  if (masteryPoints >= 350) return 'B';
  return 'C';
}

// ---------------------------------------------------------------------------
// Game
// ---------------------------------------------------------------------------

export class CurlingGame {
  constructor(sound, onUIUpdate) {
    this.sound = sound;
    this.onUIUpdate = onUIUpdate;
    this.difficulty = 'provincial';
    this.venueId = 'alpine';
    this.mode = 'match'; // 'match' | 'drills'
    this.drillIndex = 0;
    this.drillResult = null;
    this.totalEnds = MATCH_DEFAULTS.totalEnds;
    this.stonesPerTeam = MATCH_DEFAULTS.stonesPerTeam;
    this.pulseTime = 0;
    // Build a clean match first, then dress the sheet for the title hero.
    this.resetMatch(false);
    this.populateHeroShowcase();
  }

  // -- Configuration -------------------------------------------------------

  getVenue() {
    return VENUES[this.venueId] || VENUES.alpine;
  }

  setVenue(venueId) {
    if (!VENUES[venueId]) return;
    this.venueId = venueId;
    this.refreshForecast();
    this.emitUI();
  }

  setMode(mode) {
    this.mode = mode === 'drills' ? 'drills' : 'match';
    if (this.mode === 'drills') this.startDrill(this.drillIndex);
    else this.startMatch();
  }

  setDifficulty(diff) {
    this.difficulty = diff;
    this.emitUI();
  }

  setEnds(total) {
    this.totalEnds = total;
    if (this.phase === 'title') this.emitUI();
  }

  createFreshStats() {
    return blankStats();
  }

  // -- Scene setup ---------------------------------------------------------

  // Decorative mid-end sheet sitting behind the non-blocking title banner.
  populateHeroShowcase() {
    this.stones = [
      restingStone(101, 'yellow', -28, 26, 1, 0.55),
      restingStone(102, 'red', 16, 4, -1, -0.62),
      restingStone(103, 'yellow', -62, -22, 1, 1.05),
      restingStone(104, 'red', 52, -38, -1, -0.35),
      restingStone(105, 'red', 2, 134, 1, 0.25),
    ];
    this.trails = [
      {
        ageAlpha: 0.9,
        points: Array.from({ length: 34 }, (_, i) => ({
          x: SHEET.centerX + Math.sin(i * 0.13) * 32 - 14,
          y: SHEET.hackY - 58 - i * 13.5,
          swept: i >= 8 && i <= 26,
        })),
      },
    ];
    this.end = 2;
    this.scores = { red: 2, yellow: 0 };
    this.hammer = 'red';
    this.endHistory = [{ end: 1, red: 2, yellow: 0 }];
    this.stonesLeft = { red: 4, yellow: 3 };
    this.aim = { angle: -0.12, speed: 372, spin: 1 };
    this.refreshForecast();
    this.emitUI();
  }

  resetMatch(autoStart = true) {
    this.mode = 'match';
    this.drillResult = null;
    this.end = 1;
    this.isExtraEnd = false;
    this.hammer = 'yellow';
    this.currentTeam = opponentOf(this.hammer);
    this.scores = { red: 0, yellow: 0 };
    this.endHistory = [];
    this.stonesLeft = { red: this.stonesPerTeam, yellow: this.stonesPerTeam };
    this.stones = [];
    this.trails = [];
    this.particles = [];
    this.shockwaves = [];
    this.callouts = [];
    this.activeStone = null;
    this.activeTrail = null;
    this.phase = autoStart ? 'aim' : 'title';
    this.aim = { angle: 0.125, speed: 370, spin: -1 };
    this.isSweeping = false;
    this.sweepPhase = 0;
    this.sweepPulse = 0;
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
    const first = this.currentTeam === 'red' ? 'YOUR' : 'AI';
    this.addCallout(`END 1 — ${first} FIRST STONE`, SHEET.centerX, 370, '#ffe29a');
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
    this.trails = [];
    this.particles = [];
    this.shockwaves = [];
    this.callouts = [];
    this.activeStone = null;
    this.activeTrail = null;
    this.currentTeam = 'red';
    this.stonesLeft = { red: 1, yellow: 0 };
    this.aim = { ...drill.recommendedAim };
    this.phase = 'aim';
    this.isSweeping = false;
    this.sweepPulse = 0;
    this.takeoutCalledThisShot = false;

    this.refreshForecast();
    this.addCallout(
      `DRILL ${this.drillIndex + 1}: ${drill.title.toUpperCase()}`,
      SHEET.centerX,
      370,
      '#7ce0ff'
    );
    this.emitUI();
  }

  nextDrill() {
    this.startDrill(this.drillIndex + 1);
  }

  // -- Aiming --------------------------------------------------------------

  #playerIsAiming() {
    return this.phase === 'aim' && this.currentTeam === 'red';
  }

  adjustAim(deltaAngle, deltaSpeed) {
    if (!this.#playerIsAiming()) return;
    this.setAim(this.aim.angle + deltaAngle, this.aim.speed + deltaSpeed);
  }

  setAim(angle, speed) {
    if (!this.#playerIsAiming()) return;
    this.aim.angle = clamp(angle, -AIM_ANGLE_LIMIT, AIM_ANGLE_LIMIT);
    this.aim.speed = clamp(speed, STONE.minSpeed, STONE.maxSpeed);
    this.refreshForecast();
    this.emitUI();
  }

  toggleSpin() {
    if (!this.#playerIsAiming()) return;
    this.aim.spin = -this.aim.spin;
    this.refreshForecast();
    this.emitUI();
  }

  setSpin(spin) {
    if (!this.#playerIsAiming()) return;
    this.aim.spin = spin >= 0 ? 1 : -1;
    this.refreshForecast();
    this.emitUI();
  }

  setSweeping(active) {
    if (this.phase !== 'sliding' || !this.activeStone) {
      this.isSweeping = false;
      return;
    }
    // The AI decides its own sweeping; only the player's broom is manual.
    if (this.currentTeam === 'red') this.isSweeping = Boolean(active);
  }

  refreshForecast() {
    const venue = this.getVenue();
    const { angle, speed, spin } = this.aim;
    this.prediction = predictTrajectory(angle, speed, spin, false, 560, venue);
    this.predictionSweep = predictTrajectory(angle, speed, spin, true, 640, venue);
  }

  // -- Delivery ------------------------------------------------------------

  stonesThrownInEnd() {
    const thrownRed = this.stonesPerTeam - this.stonesLeft.red;
    const thrownYellow = this.stonesPerTeam - this.stonesLeft.yellow;
    return thrownRed + thrownYellow;
  }

  // Remember protected guards before an early-end delivery so a knocked-out
  // guard can be put back once the shot settles (free guard zone rule).
  #snapshotProtectedGuards() {
    const earlyEnd = this.mode === 'match' && MATCH_DEFAULTS.freeGuardZone && this.stonesThrownInEnd() < 3;
    if (!earlyEnd) {
      this.fgzSnapshot = [];
      return;
    }
    this.fgzSnapshot = this.stones
      .filter((stone) => !stone.removed && stone.team !== this.currentTeam && isInFreeGuardZone(stone))
      .map((stone) => ({ stone, x: stone.x, y: stone.y }));
  }

  deliverStone(angle, speed, spin, aiSweep = false) {
    this.sound.unlock();
    this.#snapshotProtectedGuards();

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

    if (this.currentTeam === 'red') this.stats.shotsTaken++;
    this.stonesLeft[this.currentTeam] = Math.max(0, this.stonesLeft[this.currentTeam] - 1);
    this.stones.push(stone);
    this.activeStone = stone;

    this.activeTrail = { points: [{ x: stone.x, y: stone.y, swept: false }], ageAlpha: 1 };
    this.trails.push(this.activeTrail);
    if (this.trails.length > 4) this.trails.shift();

    this.isSweeping = this.currentTeam === 'yellow' ? aiSweep : false;
    this.takeoutCalledThisShot = false;
    this.sweepPulse = 0;
    this.phase = 'sliding';
    this.sound.playRelease();
    this.emitUI();
  }

  playerShoot() {
    if (!this.#playerIsAiming()) return;
    this.deliverStone(this.aim.angle, this.aim.speed, this.aim.spin);
  }

  // -- Feedback effects ----------------------------------------------------

  addCallout(text, x, y, color = '#ffe29a') {
    // One copy of any message at a time, so repeats never stack as ghosts.
    this.callouts = this.callouts.filter((callout) => callout.text !== text);
    this.callouts.push({ text, x, y, color, life: CALLOUT_LIFE, maxLife: CALLOUT_LIFE, vy: -18 });
  }

  spawnShockwave(x, y, maxR = 64, color = '#ffe6a3') {
    this.shockwaves.push({ x, y, r: 10, maxR, life: 0.42, maxLife: 0.42, color });
  }

  spawnParticles(x, y, count, color, speedMin, speedMax, sizeMin = 1.6, sizeMax = 3.8) {
    for (let i = 0; i < count; i++) {
      const direction = Math.random() * Math.PI * 2;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(direction) * speed,
        vy: Math.sin(direction) * speed,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        color,
        life: 0.28 + Math.random() * 0.34,
        maxLife: 0.62,
      });
    }
  }

  #ageEffects(dt) {
    // Older trails fade; the newest keeps full strength.
    for (let i = 0; i < this.trails.length - 1; i++) {
      const trail = this.trails[i];
      trail.ageAlpha = Math.max(0.16, trail.ageAlpha - dt * 0.08);
    }

    this.shake = Math.max(0, this.shake - dt * 20);

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const wave = this.shockwaves[i];
      wave.life -= dt;
      const progress = 1 - Math.max(0, wave.life / wave.maxLife);
      wave.r = 10 + (wave.maxR - 10) * (1 - (1 - progress) * (1 - progress));
      if (wave.life <= 0) this.shockwaves.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i];
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 0.93;
      particle.vy *= 0.93;
      particle.life -= dt;
      if (particle.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const callout = this.callouts[i];
      callout.y += callout.vy * dt;
      callout.life -= dt;
      if (callout.life <= 0) this.callouts.splice(i, 1);
    }
  }

  // -- Tactical rating -----------------------------------------------------

  // Classify the player's just-finished shot. Priority: hammer clutch on the
  // last stone, then a called takeout, a tight draw, a centre guard, and
  // finally any stone resting in the house. Points scale with the streak.
  evaluatePlayerShotRating() {
    const stone = this.activeStone;
    if (!stone || stone.team !== 'red') return null;

    const isLastStoneOfEnd = this.stonesLeft.red === 0 && this.stonesLeft.yellow === 0;
    const hammerClutchShot = this.hammer === 'red' && isLastStoneOfEnd;
    const dist = stone.removed ? 999 : distanceToButton(stone);
    const centredGuard =
      !stone.removed && isInFreeGuardZone(stone) && Math.abs(stone.x - SHEET.centerX) <= 68;
    const restingInHouse = !stone.removed && dist <= SHEET.r12;
    const tightDraw = !stone.removed && dist <= SHEET.r8;

    let ratingKey = 'adjust';
    let label = 'ADJUST';
    let basePoints = 0;

    if (hammerClutchShot && (dist <= SHEET.r4 || this.takeoutCalledThisShot)) {
      ratingKey = 'hammerClutch';
      label = 'HAMMER CLUTCH';
      basePoints = 220;
    } else if (this.takeoutCalledThisShot) {
      ratingKey = 'takeout';
      label = 'TAKEOUT';
      basePoints = 150;
    } else if (tightDraw) {
      ratingKey = 'draw';
      label = 'DRAW';
      basePoints = dist <= SHEET.rButton + 6 ? 180 : dist <= SHEET.r4 ? 140 : 105;
    } else if (centredGuard) {
      ratingKey = 'guard';
      label = 'GUARD';
      basePoints = 95;
    } else if (restingInHouse) {
      ratingKey = 'draw';
      label = 'DRAW';
      basePoints = 75;
    }

    if (basePoints === 0) {
      this.stats.streak = 0;
      this.stats.lastRating = { label, pts: 0, mult: 1.0 };
      return { label, pts: 0, mult: 1.0 };
    }

    this.stats.goodShots++;
    this.stats.streak++;
    this.stats.bestStreak = Math.max(this.stats.bestStreak, this.stats.streak);
    const mult = getStreakMultiplier(this.stats.streak);
    const earned = Math.round(basePoints * mult);
    this.stats.masteryPoints += earned;
    if (this.stats.ratings[ratingKey] !== undefined) this.stats.ratings[ratingKey]++;
    this.stats.lastRating = { label, pts: earned, mult };
    this.stats.shotLog.push({
      label,
      pts: earned,
      mult,
      dist: stone.removed ? null : Math.round(dist),
    });
    return { label, pts: earned, mult };
  }

  // -- Frame step ----------------------------------------------------------

  step(frameDt) {
    const dt = Math.min(0.05, frameDt);
    this.pulseTime += dt;
    this.#ageEffects(dt);

    if (this.phase === 'ai_thinking') {
      this.aiTimer -= dt;
      if (this.aiTimer <= 0) {
        const shot = chooseAIShot(this.stones, 'yellow', this.difficulty);
        this.lastAIShotType = shot.type;
        this.addCallout(`AI: ${shot.type.replaceAll('_', ' ')}`, SHEET.centerX, 368, '#ffd86b');
        this.deliverStone(shot.aimAngle, shot.speed, shot.spin, shot.sweep);
      }
      return;
    }

    if (this.phase === 'end_summary') {
      this.endSummaryTimer -= dt;
      if (this.endSummaryTimer <= 0) this.advanceAfterEnd();
      return;
    }

    if (this.phase !== 'sliding') {
      this.sound.updateSlide(0, false, 0);
      this.sweepPulse = Math.max(0, this.sweepPulse - dt * 2.5);
      return;
    }

    const anyMoving = this.#advanceSliding(dt);

    const activeSpeed =
      this.activeStone && !this.activeStone.removed ? stoneSpeed(this.activeStone) : 0;
    this.sound.updateSlide(activeSpeed / STONE.maxSpeed, this.isSweeping, this.sweepPhase);

    if (!anyMoving) this.finishTurn();
  }

  // Fixed-step physics while a stone is in play. Returns whether anything is
  // still moving once the accumulated frame time has been consumed.
  #advanceSliding(dt) {
    const venue = this.getVenue();
    this.accum += dt;
    let substeps = 0;
    let anyMoving = this.stones.some(isStillMoving);

    while (this.accum >= PHYSICS.dt && substeps < PHYSICS.maxSubsteps) {
      this.accum -= PHYSICS.dt;
      substeps++;

      const sweepingNow = this.#sweepIsEffective();
      this.#updateSweepFeedback(sweepingNow);

      for (const stone of this.stones) {
        if (stone.removed) continue;
        stepStoneMotion(stone, PHYSICS.dt, sweepingNow && stone === this.activeStone, venue);
        if (isStoneOutOfPlay(stone)) stone.removed = true;
      }

      resolveStoneCollisions(this.stones, (cx, cy, impactSpeed) =>
        this.#onStoneImpact(cx, cy, impactSpeed)
      );

      // Movement is judged after collisions, which may restart a stone.
      anyMoving = this.stones.some(isStillMoving);
      this.#extendActiveTrail(sweepingNow);
    }

    return anyMoving;
  }

  // Sweeping only bites between the delivery hog line and just past the tee.
  #sweepIsEffective() {
    const stone = this.activeStone;
    return Boolean(
      this.isSweeping &&
        stone &&
        !stone.removed &&
        stone.y < SHEET.hogDeliveryY &&
        stone.y > SHEET.teeY - 40
    );
  }

  #updateSweepFeedback(sweepingNow) {
    if (!sweepingNow) {
      this.sweepPulse = Math.max(0, this.sweepPulse - PHYSICS.dt * 2.4);
      return;
    }
    this.sweepPhase += PHYSICS.dt;
    this.sweepPulse = Math.min(1, this.sweepPulse + PHYSICS.dt * 3.8);
    if (this.currentTeam === 'red') {
      this.stats.sweptPx += stoneSpeed(this.activeStone) * PHYSICS.dt * 0.22;
    }
  }

  #onStoneImpact(cx, cy, impactSpeed) {
    this.sound.playClack(impactSpeed);
    this.shake = Math.min(8.5, this.shake + impactSpeed / 52);
    this.spawnShockwave(
      cx,
      cy,
      Math.min(96, 44 + impactSpeed * 0.13),
      impactSpeed > TAKEOUT_IMPACT_SPEED ? '#ffe194' : '#cceeff'
    );
    this.spawnParticles(cx, cy, 16, '#ffffff', 55, 200, 1.8, 3.8);
    this.spawnParticles(cx, cy, 8, '#ffd166', 40, 140, 1.4, 3.0);
    this.spawnParticles(cx, cy, 8, '#a8e4ff', 35, 155, 1.5, 3.2);

    if (impactSpeed > TAKEOUT_IMPACT_SPEED && !this.takeoutCalledThisShot) {
      this.takeoutCalledThisShot = true;
      if (this.currentTeam === 'red') this.stats.takeouts++;
      this.addCallout('TAKEOUT!', cx, cy - 30, '#ffefc2');
    }
  }

  #extendActiveTrail(sweepingNow) {
    const stone = this.activeStone;
    if (!stone || stone.removed || !this.activeTrail) return;

    const points = this.activeTrail.points;
    const last = points[points.length - 1];
    if (last && Math.hypot(stone.x - last.x, stone.y - last.y) <= 6.5) return;

    points.push({ x: stone.x, y: stone.y, swept: sweepingNow });
    if (points.length > PHYSICS.maxTrailPoints) points.shift();
    if (!sweepingNow) return;

    // Twin broom spray either side of the running stone.
    const sprayY = stone.y - STONE.radius - 10;
    this.spawnParticles(
      stone.x - 14 + (Math.random() - 0.5) * 10,
      sprayY,
      2,
      '#d8f5ff',
      22,
      80,
      1.4,
      2.9
    );
    this.spawnParticles(
      stone.x + 14 + (Math.random() - 0.5) * 10,
      sprayY,
      2,
      '#ffffff',
      22,
      75,
      1.4,
      2.7
    );
  }

  // -- Turn / end settlement -----------------------------------------------

  finishTurn() {
    this.sound.updateSlide(0, false, 0);
    this.isSweeping = false;
    this.sweepPulse = 0;

    this.#recordPlayerShot();

    if (this.mode === 'drills') {
      this.#settleDrill();
      return;
    }

    this.#restoreProtectedGuards();
    this.activeStone = null;

    if (this.stonesLeft.red === 0 && this.stonesLeft.yellow === 0) {
      this.finishEnd();
      return;
    }

    this.currentTeam = opponentOf(this.currentTeam);
    if (this.currentTeam === 'yellow') {
      this.phase = 'ai_thinking';
      this.aiTimer = 0.65;
    } else {
      this.phase = 'aim';
      this.refreshForecast();
    }
    this.emitUI();
  }

  #recordPlayerShot() {
    const stone = this.activeStone;
    if (!stone || stone.team !== 'red') return;

    if (!stone.removed) {
      this.stats.totalDistToTee += distanceToButton(stone);
      this.stats.distSamples++;
    }

    const rating = this.evaluatePlayerShotRating();
    if (this.mode !== 'match' || !rating || rating.pts <= 0) return;

    const multText = rating.mult > 1 ? ` ×${rating.mult.toFixed(1)}` : '';
    const anchorX = stone.removed ? SHEET.centerX : stone.x;
    const anchorY = Math.max(115, (stone.removed ? SHEET.teeY : stone.y) - 34);
    this.addCallout(
      `${rating.label}${multText} (+${rating.pts})`,
      anchorX,
      anchorY,
      rating.label === 'HAMMER CLUTCH' ? '#ffd166' : '#95f5d1'
    );
  }

  #settleDrill() {
    const drill = DRILLS[this.drillIndex];
    const result = drill.check(this.stones);
    this.drillResult = result;
    if (result.pass) {
      this.stats.drillsPassed++;
      this.sound.playScoreChime(result.stars);
    }
    // Nothing may float behind the centred drill-result modal.
    this.callouts = [];
    this.activeStone = null;
    this.phase = 'drill_result';
    this.emitUI();
  }

  #restoreProtectedGuards() {
    for (const snapshot of this.fgzSnapshot) {
      if (!snapshot.stone.removed) continue;
      snapshot.stone.removed = false;
      snapshot.stone.x = snapshot.x;
      snapshot.stone.y = snapshot.y;
      snapshot.stone.vx = 0;
      snapshot.stone.vy = 0;
      this.addCallout('FGZ RESTORED', snapshot.x, snapshot.y - 26, '#90e0ef');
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
      this.hammer = opponentOf(result.team);
      this.sound.playScoreChime(result.team === 'red' ? result.points : 0);
      this.addCallout(
        `${result.team === 'red' ? 'CRIMSON' : 'AMBER'} +${result.points}!`,
        SHEET.centerX,
        SHEET.teeY + 14,
        result.team === 'red' ? '#ff9b98' : '#ffd86b'
      );
    } else {
      this.addCallout('BLANK END', SHEET.centerX, SHEET.teeY + 14, '#cfe8f8');
    }

    this.endHistory.push(entry);
    this.lastEndSummary = result;
    this.phase = 'end_summary';
    this.endSummaryTimer = 2.6;
    this.emitUI();
  }

  advanceAfterEnd() {
    if (this.end < this.totalEnds) {
      this.end += 1;
      this.openEnd();
      return;
    }
    // Level after the last scheduled end: one sudden-death extra end.
    if (this.scores.red === this.scores.yellow) {
      this.end += 1;
      this.isExtraEnd = true;
      this.openEnd();
      this.addCallout('EXTRA END — SUDDEN DEATH', SHEET.centerX, 368, '#ffd86b');
      return;
    }
    this.phase = 'match_over';
    this.emitUI();
  }

  openEnd() {
    this.accum = 0;
    this.stones = [];
    this.trails = [];
    this.shockwaves = [];
    this.stonesLeft = { red: this.stonesPerTeam, yellow: this.stonesPerTeam };
    this.currentTeam = opponentOf(this.hammer);
    if (this.currentTeam === 'yellow') {
      this.phase = 'ai_thinking';
      this.aiTimer = 0.85;
    } else {
      this.phase = 'aim';
      this.refreshForecast();
    }
    this.emitUI();
  }

  // -- Reporting -----------------------------------------------------------

  getComputedStats() {
    const stats = this.stats;
    return {
      accuracy: stats.shotsTaken > 0 ? Math.round((stats.goodShots / stats.shotsTaken) * 100) : 0,
      avgDist: stats.distSamples > 0 ? Math.round(stats.totalDistToTee / stats.distSamples) : 0,
      takeouts: stats.takeouts,
      sweptPx: Math.round(stats.sweptPx),
      shotsTaken: stats.shotsTaken,
      streak: stats.streak,
      bestStreak: stats.bestStreak,
      streakMult: getStreakMultiplier(stats.streak),
      masteryPoints: stats.masteryPoints,
      grade: getMasteryGrade(stats.masteryPoints),
      ratings: { ...stats.ratings },
      lastRating: stats.lastRating,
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
      powerZone: getPowerZone(this.aim.speed),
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
