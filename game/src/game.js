// Match director for Frosthaven Curling.
//
// The director owns everything that is not drawing or raw physics: whose
// turn it is, how many stones each side has left, the hammer, the free
// guard zone, end scoring, extra ends, and the little theatre (callouts,
// ice spray, camera shake) that sells a takeout. It is organised as a
// phase machine — title, aim, sliding, ai_thinking, end_summary,
// match_over — where each phase gets one handler method and transitions
// happen in exactly one place per edge, so the flow can be audited by
// reading the handler list top to bottom.
//
// The player is always Crimson (red). Amber (yellow) is the AI skip.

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

const PLAYER = 'red';
const RIVAL = 'yellow';
const other = (team) => (team === PLAYER ? RIVAL : PLAYER);
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

export class CurlingGame {
  constructor(sound, onUIUpdate) {
    this.sound = sound;
    this.onUIUpdate = onUIUpdate;
    this.difficulty = 'provincial';
    this.totalEnds = MATCH_DEFAULTS.totalEnds;
    this.stonesPerTeam = MATCH_DEFAULTS.stonesPerTeam;
    this.resetMatch(false);
  }

  // -------------------------------------------------------------------------
  // Match setup
  // -------------------------------------------------------------------------

  resetMatch(autoStart = true) {
    this.end = 1;
    this.isExtraEnd = false;
    // Amber holds the hammer first, so the player throws the opening stone
    // and has to build the house rather than react to it.
    this.hammer = RIVAL;
    this.scores = { red: 0, yellow: 0 };
    this.endHistory = [];
    this.aim = { angle: 0.12, speed: 390, spin: -1 };
    this.difficulty = this.difficulty || 'provincial';
    this.shake = 0;
    this.accum = 0;
    this.stoneIdSeq = 1;
    this.lastEndSummary = null;
    this.openEnd();
    this.phase = autoStart ? this.openingPhase() : 'title';
    this.refreshForecast();
    this.emitUI();
  }

  // Fresh sheet for a new end: stones cleared, counts restored, and the
  // side without the hammer delivers first.
  openEnd() {
    // No leftover substep credit may leak across ends.
    this.accum = 0;
    this.stones = [];
    this.trails = [];
    this.particles = [];
    this.callouts = [];
    this.activeStone = null;
    this.activeTrail = null;
    this.isSweeping = false;
    this.sweepPhase = 0;
    this.aiTimer = 0;
    this.endSummaryTimer = 0;
    this.fgzSnapshot = [];
    this.stonesLeft = { red: this.stonesPerTeam, yellow: this.stonesPerTeam };
    this.currentTeam = other(this.hammer);
  }

  openingPhase() {
    if (this.currentTeam === RIVAL) {
      this.aiTimer = 0.85;
      return 'ai_thinking';
    }
    return 'aim';
  }

  startMatch() {
    this.sound.unlock();
    this.resetMatch(true);
    const who = this.currentTeam === PLAYER ? 'YOUR' : 'AI';
    this.addCallout(`END 1 — ${who} FIRST STONE`, SHEET.centerX, 340, '#ffe29a');
  }

  setDifficulty(diff) {
    this.difficulty = diff;
    this.emitUI();
  }

  setEnds(total) {
    this.totalEnds = total;
    if (this.phase === 'title') this.emitUI();
  }

  // -------------------------------------------------------------------------
  // Aiming (player only, and only while the phase allows it)
  // -------------------------------------------------------------------------

  get playerAiming() {
    return this.phase === 'aim' && this.currentTeam === PLAYER;
  }

  adjustAim(deltaAngle, deltaSpeed) {
    if (!this.playerAiming) return;
    this.setAim(this.aim.angle + deltaAngle, this.aim.speed + deltaSpeed);
  }

  setAim(angle, speed) {
    if (!this.playerAiming) return;
    this.aim.angle = clamp(angle, -0.42, 0.42);
    this.aim.speed = clamp(speed, STONE.minSpeed, STONE.maxSpeed);
    this.refreshForecast();
    this.emitUI();
  }

  toggleSpin() {
    if (!this.playerAiming) return;
    this.setSpin(-this.aim.spin);
  }

  setSpin(spin) {
    if (!this.playerAiming) return;
    this.aim.spin = spin >= 0 ? 1 : -1;
    this.refreshForecast();
    this.emitUI();
  }

  setSweeping(active) {
    const canSweep =
      this.phase === 'sliding' && this.activeStone && this.currentTeam === PLAYER;
    this.isSweeping = canSweep ? Boolean(active) : false;
  }

  // Two forecasts: the naked line and the line if the sweepers work the
  // whole way. The gap between their endpoints is the player's margin.
  refreshForecast() {
    this.prediction = predictTrajectory(this.aim.angle, this.aim.speed, this.aim.spin, false, 560);
    this.predictionSweep = predictTrajectory(this.aim.angle, this.aim.speed, this.aim.spin, true, 640);
  }

  // -------------------------------------------------------------------------
  // Delivery
  // -------------------------------------------------------------------------

  stonesThrownInEnd() {
    const thrown = (team) => this.stonesPerTeam - this.stonesLeft[team];
    return thrown(PLAYER) + thrown(RIVAL);
  }

  // The free guard zone protects opponent guards only while the end is
  // young. Snapshot their resting places before the delivery so an early
  // removal can be undone exactly, stone for stone.
  snapshotGuards() {
    const early = MATCH_DEFAULTS.freeGuardZone && this.stonesThrownInEnd() < 3;
    this.fgzSnapshot = early
      ? this.stones
          .filter((s) => !s.removed && s.team !== this.currentTeam && isInFreeGuardZone(s))
          .map((s) => ({ stone: s, x: s.x, y: s.y }))
      : [];
  }

  deliverStone(angle, speed, spin, aiSweep = false) {
    this.sound.unlock();
    this.snapshotGuards();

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

    this.isSweeping = this.currentTeam === RIVAL ? aiSweep : false;
    // One TAKEOUT! banner per delivery, however many stones it rattles.
    this.takeoutCalledThisShot = false;
    this.phase = 'sliding';
    this.sound.playRelease();
    this.emitUI();
  }

  playerShoot() {
    if (!this.playerAiming) return;
    this.deliverStone(this.aim.angle, this.aim.speed, this.aim.spin);
  }

  // -------------------------------------------------------------------------
  // Theatre: callouts, particles, shake
  // -------------------------------------------------------------------------

  addCallout(text, x, y, color = '#ffe29a') {
    this.callouts.push({ text, x, y, color, life: 1.35, vy: -22 });
  }

  spawnParticles(x, y, count, color, speedMin, speedMax) {
    for (let i = 0; i < count; i += 1) {
      const heading = Math.random() * Math.PI * 2;
      const pace = speedMin + Math.random() * (speedMax - speedMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(heading) * pace,
        vy: Math.sin(heading) * pace,
        size: 1.6 + Math.random() * 2.6,
        color,
        life: 0.28 + Math.random() * 0.28,
        maxLife: 0.56,
      });
    }
  }

  ageTheatre(dt) {
    for (let i = 0; i < this.trails.length - 1; i += 1) {
      const trail = this.trails[i];
      trail.ageAlpha = Math.max(0.18, trail.ageAlpha - dt * 0.08);
    }
    this.shake = Math.max(0, this.shake - dt * 18);

    this.particles = this.particles.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt;
      return p.life > 0;
    });

    this.callouts = this.callouts.filter((c) => {
      c.y += c.vy * dt;
      c.life -= dt;
      return c.life > 0;
    });
  }

  // -------------------------------------------------------------------------
  // Frame step: dispatch on phase
  // -------------------------------------------------------------------------

  step(frameDt) {
    const dt = Math.min(0.05, frameDt);
    this.ageTheatre(dt);

    switch (this.phase) {
      case 'ai_thinking':
        this.stepAiThinking(dt);
        break;
      case 'end_summary':
        this.stepEndSummary(dt);
        break;
      case 'sliding':
        this.stepSliding(dt);
        break;
      default:
        this.sound.updateSlide(0, false, 0);
        break;
    }
  }

  stepAiThinking(dt) {
    this.aiTimer -= dt;
    if (this.aiTimer > 0) return;
    const shot = chooseAIShot(this.stones, RIVAL, this.difficulty);
    this.addCallout(`AI: ${shot.type}`, SHEET.centerX, 340, '#f4c55b');
    this.deliverStone(shot.aimAngle, shot.speed, shot.spin, shot.sweep);
  }

  stepEndSummary(dt) {
    this.endSummaryTimer -= dt;
    if (this.endSummaryTimer <= 0) this.advanceAfterEnd();
  }

  // Fixed-step physics under a variable frame rate: accumulate real time,
  // spend it in 120 Hz slices, cap the slices so a stalled tab cannot
  // spiral. The turn ends when a whole slice passes with nothing moving.
  stepSliding(dt) {
    this.accum += dt;
    let slices = 0;
    let anyMoving = true;

    while (this.accum >= PHYSICS.dt && slices < PHYSICS.maxSubsteps) {
      this.accum -= PHYSICS.dt;
      slices += 1;
      anyMoving = this.physicsSlice();
    }

    const active = this.activeStone;
    const pace = active && !active.removed ? Math.hypot(active.vx, active.vy) : 0;
    this.sound.updateSlide(pace / STONE.maxSpeed, this.isSweeping, this.sweepPhase);

    if (!anyMoving) this.finishTurn();
  }

  physicsSlice() {
    const stone = this.activeStone;
    // Sweeping only counts between the release line and the house approach:
    // before that the stone is still in the thrower's hand, after it the
    // sweepers would be standing in the rings.
    const sweeping =
      this.isSweeping &&
      stone &&
      !stone.removed &&
      stone.y < SHEET.hogDeliveryY &&
      stone.y > SHEET.teeY - 40;
    if (sweeping) this.sweepPhase += PHYSICS.dt;

    for (const s of this.stones) {
      if (s.removed) continue;
      stepStoneMotion(s, PHYSICS.dt, sweeping && s === stone);
      if (isStoneOutOfPlay(s)) s.removed = true;
    }

    resolveStoneCollisions(this.stones, (cx, cy, impact) => this.onStoneImpact(cx, cy, impact));

    // Judge motion only after collisions have had their say: a dying stone
    // that knocks a resting stone loose this slice must not let the turn
    // end while the struck stone is still travelling.
    let anyMoving = false;
    for (const s of this.stones) {
      if (s.removed) continue;
      if (Math.hypot(s.vx, s.vy) > STONE.stopSpeed) anyMoving = true;
    }
    this.recordTrail(sweeping);
    return anyMoving;
  }

  onStoneImpact(cx, cy, impact) {
    this.sound.playClack(impact);
    this.shake = Math.min(7, this.shake + impact / 58);
    this.spawnParticles(cx, cy, 10, '#ffffff', 45, 160);
    this.spawnParticles(cx, cy, 5, '#ffd166', 35, 120);
    if (impact > 180 && !this.takeoutCalledThisShot) {
      this.takeoutCalledThisShot = true;
      this.addCallout('TAKEOUT!', cx, cy - 22, '#ffefc2');
    }
  }

  recordTrail(sweeping) {
    const stone = this.activeStone;
    if (!stone || stone.removed || !this.activeTrail) return;
    const points = this.activeTrail.points;
    const last = points[points.length - 1];
    if (last && Math.hypot(stone.x - last.x, stone.y - last.y) <= 7) return;

    points.push({ x: stone.x, y: stone.y, swept: sweeping });
    if (points.length > PHYSICS.maxTrailPoints) points.shift();

    if (sweeping) {
      this.spawnParticles(
        stone.x + (Math.random() - 0.5) * 18,
        stone.y - STONE.radius - 8,
        2,
        '#bfeaff',
        18,
        55,
      );
    }
  }

  // -------------------------------------------------------------------------
  // Turn and end resolution
  // -------------------------------------------------------------------------

  finishTurn() {
    this.sound.updateSlide(0, false, 0);
    this.isSweeping = false;
    this.restoreGuards();
    this.activeStone = null;

    if (this.stonesLeft[PLAYER] === 0 && this.stonesLeft[RIVAL] === 0) {
      this.finishEnd();
      return;
    }

    this.currentTeam = other(this.currentTeam);
    this.phase = this.openingPhase();
    if (this.phase === 'aim') this.refreshForecast();
    this.emitUI();
  }

  restoreGuards() {
    for (const snap of this.fgzSnapshot) {
      if (!snap.stone.removed) continue;
      snap.stone.removed = false;
      snap.stone.x = snap.x;
      snap.stone.y = snap.y;
      snap.stone.vx = 0;
      snap.stone.vy = 0;
      this.addCallout('FGZ RESTORED', snap.x, snap.y - 24, '#90e0ef');
    }
    this.fgzSnapshot = [];
  }

  finishEnd() {
    const result = scoreEnd(this.stones);
    const entry = { end: this.end, red: 0, yellow: 0 };

    if (result.team) {
      entry[result.team] = result.points;
      this.scores[result.team] += result.points;
      // The side that did not score takes the hammer into the next end.
      this.hammer = other(result.team);
      this.sound.playScoreChime(result.team === PLAYER ? result.points : 0);
      const name = result.team === PLAYER ? 'CRIMSON' : 'AMBER';
      const colour = result.team === PLAYER ? '#ff9b98' : '#ffd166';
      this.addCallout(`${name} +${result.points}!`, SHEET.centerX, SHEET.teeY + 12, colour);
    } else {
      // Blank end: nobody scores, hammer unchanged.
      this.addCallout('BLANK END', SHEET.centerX, SHEET.teeY + 12, '#cfe8f8');
    }

    this.endHistory.push(entry);
    this.lastEndSummary = result;
    this.phase = 'end_summary';
    this.endSummaryTimer = 2.6;
    this.emitUI();
  }

  advanceAfterEnd() {
    const tied = this.scores[PLAYER] === this.scores[RIVAL];
    if (this.end >= this.totalEnds && !tied) {
      this.phase = 'match_over';
      this.emitUI();
      return;
    }
    if (this.end >= this.totalEnds && tied) {
      this.isExtraEnd = true;
      this.end += 1;
      this.openEnd();
      this.phase = this.openingPhase();
      this.addCallout('EXTRA END — SUDDEN DEATH', SHEET.centerX, 340, '#ffd166');
      this.refreshForecast();
      this.emitUI();
      return;
    }
    this.end += 1;
    this.openEnd();
    this.phase = this.openingPhase();
    this.refreshForecast();
    this.emitUI();
  }

  // -------------------------------------------------------------------------
  // HUD snapshot: a plain object the DOM layer can render without reaching
  // into director internals.
  // -------------------------------------------------------------------------

  emitUI() {
    if (!this.onUIUpdate) return;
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
