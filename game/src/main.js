// Frosthaven Curling v4.1 — browser entry point.
// Wires the broadcast HUD (scorebug, end pills/grid, Precision Streak and
// Mastery settlement panel, tactical rating tallies), the three rink venues,
// Classic Match + Skill Drills controls, BGM/SFX toggles, the REMATCH flow,
// and the deterministic ?view= showcase scenes used for cover captures.

import { VIEW, SHEET, STONE, VENUES } from './constants.js';
import { SoundEngine } from './audio.js';
import { CurlingRenderer } from './renderer.js';
import { CurlingGame } from './game.js';
import { bindInputs } from './input.js';
import { classifyDelivery, streakLabel } from './precision-coach.js';
// Precision coach (v4.1) is wired in above:
// - classifyDelivery names each release as guard, draw, or
//   takeout weight and explains the turn the player chose.
// - streakLabel turns a scoring run into its score multiplier
//   and a short label the HUD can show next to the streak.
// Both helpers are pure functions with no DOM or game-state
// access, so importing them here cannot disturb the existing
// input, rendering, or physics setup. The debug mount lives
// in precision-coach.js itself, guarded by a window check.

// ---------------------------------------------------------------------------
// Boot: canvas, sound, renderer, DOM handles
// ---------------------------------------------------------------------------

const canvas = document.getElementById('sheet-canvas');
canvas.width = VIEW.width;
canvas.height = VIEW.height;

const sound = new SoundEngine();
const renderer = new CurlingRenderer(canvas);

const ELEMENT_IDS = {
  venueKicker: 'venue-kicker',
  endBadge: 'end-badge',
  hammerBadge: 'hammer-badge',
  redScore: 'score-red',
  yellowScore: 'score-yellow',
  redStones: 'stones-red',
  yellowStones: 'stones-yellow',
  endPills: 'end-pills',
  endGridBody: 'end-grid-body',
  turnIndicator: 'turn-indicator',
  powerSlider: 'power-slider',
  powerValue: 'power-value',
  spinLeftBtn: 'spin-ccw',
  spinRightBtn: 'spin-cw',
  throwBtn: 'btn-throw',
  sweepBtn: 'btn-sweep',
  bgmBtn: 'btn-bgm',
  muteBtn: 'btn-mute',
  restartBtn: 'btn-restart',
  venueSelect: 'venue-select',
  modeSelect: 'mode-select',
  diffSelect: 'diff-select',
  standingText: 'standing-text',
  titleOverlay: 'title-overlay',
  playBtn: 'btn-play',
  drillsStartBtn: 'btn-drills-start',
  drillOverlay: 'drill-overlay',
  drillKicker: 'drill-kicker',
  drillStars: 'drill-stars',
  drillMsg: 'drill-msg',
  drillRetryBtn: 'btn-drill-retry',
  drillNextBtn: 'btn-drill-next',
  endOverlay: 'match-over-overlay',
  winnerHeading: 'winner-heading',
  winnerDetail: 'winner-detail',
  playAgainBtn: 'btn-play-again',
  drillsEndBtn: 'btn-drills-end',
  statGrade: 'stat-grade',
  statMastery: 'stat-mastery',
  statStreak: 'stat-streak',
  statAcc: 'stat-acc',
  statDist: 'stat-dist',
  rateDraw: 'rate-draw',
  rateGuard: 'rate-guard',
  rateTakeout: 'rate-takeout',
  rateClutch: 'rate-clutch',
  appRoot: 'app',
  toggleHudBtn: 'btn-toggle-hud',
  rookieHint: 'rookie-hint',
};

const els = Object.fromEntries(
  Object.entries(ELEMENT_IDS).map(([key, id]) => [key, document.getElementById(id)])
);

let hudHidden = false;
let hasThrownFirstStone = false;

function setHudHidden(hidden) {
  hudHidden = Boolean(hidden);
  els.appRoot.classList.toggle('hud-hidden', hudHidden);
  els.toggleHudBtn.textContent = hudHidden ? 'MENU (H)' : 'HIDE MENU (H)';
}

function toggleHud() {
  setHudHidden(!hudHidden);
}

// ---------------------------------------------------------------------------
// HUD rendering (called by the game on every state broadcast)
// ---------------------------------------------------------------------------

function stonePipsHtml(count, colorClass) {
  let html = '';
  for (let i = 0; i < 6; i++) {
    html += `<span class="stone-pip ${colorClass} ${i < count ? 'full' : 'spent'}"></span>`;
  }
  return html;
}

function renderBadges(state) {
  const venue = VENUES[state.venueId] || VENUES.alpine;
  els.venueKicker.textContent = venue.name.toUpperCase();
  els.venueSelect.value = state.venueId;
  els.modeSelect.value = state.mode;
  els.appRoot.classList.toggle('title-mode', state.phase === 'title');

  if (state.mode === 'drills' && state.drill) {
    els.endBadge.textContent = `DRILL ${state.drillIndex + 1}/6`;
    els.hammerBadge.textContent = state.drill.title.toUpperCase();
    els.hammerBadge.className = 'badge hammer red';
  } else {
    els.endBadge.textContent = state.isExtraEnd
      ? `EX ${state.end}`
      : `END ${state.end}/${state.totalEnds}`;
    els.hammerBadge.textContent = state.hammer === 'red' ? 'H: CRIM' : 'H: AMBR';
    els.hammerBadge.className = `badge hammer ${state.hammer}`;
  }
}

function renderScoreboard(state) {
  els.redScore.textContent = String(state.scores.red);
  els.yellowScore.textContent = String(state.scores.yellow);
  els.redStones.innerHTML = stonePipsHtml(state.stonesLeft.red, 'red');
  els.yellowStones.innerHTML = stonePipsHtml(state.stonesLeft.yellow, 'yellow');

  const totalSlots = Math.max(state.totalEnds, state.endHistory.length);
  const recordFor = (endNumber) => state.endHistory.find((entry) => entry.end === endNumber);

  if (state.mode === 'drills' && state.drill) {
    els.endPills.innerHTML = '<span class="end-pill">TRY TO LAND ★★★</span>';
  } else {
    let pillsHtml = '';
    for (let endNumber = 1; endNumber <= totalSlots; endNumber++) {
      const record = recordFor(endNumber);
      if (!record) {
        pillsHtml += `<span class="end-pill">E${endNumber}</span>`;
        continue;
      }
      const winner = record.red > record.yellow ? 'red' : record.yellow > record.red ? 'yellow' : '';
      pillsHtml += `<span class="end-pill ${winner}">E${endNumber}: ${record.red}-${record.yellow}</span>`;
    }
    els.endPills.innerHTML = pillsHtml;
  }

  const rowFor = (team, label) => {
    let row = `<td class="team-cell ${team}">${label}</td>`;
    for (let endNumber = 1; endNumber <= totalSlots; endNumber++) {
      const record = recordFor(endNumber);
      row += `<td>${record ? record[team] : '·'}</td>`;
    }
    return `<tr>${row}</tr>`;
  };
  els.endGridBody.innerHTML = rowFor('red', 'CRIMSON') + rowFor('yellow', 'AMBER');

  if (state.liveStanding && state.liveStanding.team) {
    const who = state.liveStanding.team === 'red' ? 'CRIMSON' : 'AMBER';
    const margin =
      state.liveStanding.marginPx !== null ? ` · ${state.liveStanding.marginPx}px` : '';
    els.standingText.textContent = `${who} +${state.liveStanding.points}${margin}`;
  } else {
    els.standingText.textContent = 'House open';
  }
}

function renderRookieHint(state) {
  if (state.end > 1 || state.stonesLeft.red < 6 || state.mode === 'drills') {
    hasThrownFirstStone = true;
  }
  const showHint =
    !hasThrownFirstStone &&
    state.mode === 'match' &&
    state.phase === 'aim' &&
    state.currentTeam === 'red';
  els.rookieHint.classList.toggle('hidden', !showHint);
}

function renderTurnPill(state) {
  const pill = els.turnIndicator;
  switch (state.phase) {
    case 'aim':
      pill.textContent =
        state.mode === 'drills' && state.drill
          ? state.drill.goal.toUpperCase()
          : 'YOUR SHOT — AIM & DELIVER';
      pill.className = 'turn-pill red';
      break;
    case 'sliding':
      pill.textContent =
        state.currentTeam === 'red' ? 'HOLD SPACE / SWEEP TO EXTEND' : 'OPPONENT STONE IN PLAY';
      pill.className = `turn-pill ${state.currentTeam}`;
      break;
    case 'ai_thinking':
      pill.textContent = 'AMBER SKIP READING THE ICE…';
      pill.className = 'turn-pill yellow';
      break;
    case 'end_summary':
      pill.textContent = 'MEASURING THE HOUSE…';
      pill.className = 'turn-pill neutral';
      break;
    default:
      pill.textContent = 'FROSTHAVEN CLASSIC';
      pill.className = 'turn-pill neutral';
  }
}

function renderControls(state) {
  const weightPct = Math.round(
    ((state.aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed)) * 100
  );
  els.powerSlider.value = String(weightPct);
  els.powerValue.textContent = `${weightPct}%`;
  els.spinLeftBtn.classList.toggle('active', state.aim.spin < 0);
  els.spinRightBtn.classList.toggle('active', state.aim.spin > 0);

  els.throwBtn.disabled = state.phase !== 'aim' || state.currentTeam !== 'red';
  els.sweepBtn.disabled = state.phase !== 'sliding' || state.currentTeam !== 'red';
}

function bestStreakMultiplier(bestStreak) {
  if (bestStreak >= 4) return 2.5;
  if (bestStreak === 3) return 2.0;
  if (bestStreak === 2) return 1.5;
  return 1.0;
}

function renderOverlays(state) {
  els.titleOverlay.classList.toggle('hidden', state.phase !== 'title');
  els.endOverlay.classList.toggle('hidden', state.phase !== 'match_over');
  els.drillOverlay.classList.toggle('hidden', state.phase !== 'drill_result');

  if (state.phase === 'drill_result' && state.drillResult && state.drill) {
    els.drillKicker.textContent = `DRILL ${state.drillIndex + 1} · ${state.drill.title.toUpperCase()}`;
    const filled = '★'.repeat(state.drillResult.stars);
    const empty = '☆'.repeat(Math.max(0, 3 - state.drillResult.stars));
    els.drillStars.textContent = `${filled}${empty}`;
    els.drillMsg.textContent = state.drillResult.msg;
  }

  if (state.phase !== 'match_over') return;

  const playerWon = state.scores.red > state.scores.yellow;
  els.winnerHeading.textContent = playerWon
    ? 'CRIMSON WINS THE BONSPIEL!'
    : 'AMBER TAKES THE MATCH';
  els.winnerDetail.textContent =
    `Final Score: Crimson ${state.scores.red} — ${state.scores.yellow} Amber`;

  if (!state.stats) return;
  els.statGrade.textContent = state.stats.grade || 'A';
  els.statMastery.textContent = String(state.stats.masteryPoints || 0);
  els.statStreak.textContent = `×${bestStreakMultiplier(state.stats.bestStreak).toFixed(1)}`;
  els.statAcc.textContent = `${state.stats.accuracy}%`;
  els.statDist.textContent = `${state.stats.avgDist}px`;

  const ratings = state.stats.ratings || { draw: 0, guard: 0, takeout: 0, hammerClutch: 0 };
  els.rateDraw.textContent = String(ratings.draw);
  els.rateGuard.textContent = String(ratings.guard);
  els.rateTakeout.textContent = String(ratings.takeout);
  els.rateClutch.textContent = String(ratings.hammerClutch);
}

function updateHUD(state) {
  renderBadges(state);
  renderScoreboard(state);
  renderRookieHint(state);
  renderTurnPill(state);
  renderControls(state);
  renderOverlays(state);
}

// ---------------------------------------------------------------------------
// Game instance and control bindings
// ---------------------------------------------------------------------------

const game = new CurlingGame(sound, updateHUD);

function startFreshMatch() {
  hasThrownFirstStone = false;
  game.startMatch();
}

bindInputs(canvas, game, toggleHud);
els.toggleHudBtn.addEventListener('click', toggleHud);

// Title screen, settlement REMATCH, and drill entry points.
els.playBtn.addEventListener('click', startFreshMatch);
els.playAgainBtn.addEventListener('click', startFreshMatch);
els.drillsStartBtn.addEventListener('click', () => game.startDrill(0));
els.drillsEndBtn.addEventListener('click', () => game.startDrill(0));
els.drillRetryBtn.addEventListener('click', () => game.startDrill(game.drillIndex));
els.drillNextBtn.addEventListener('click', () => game.nextDrill());
els.restartBtn.addEventListener('click', () => {
  if (game.mode === 'drills') game.startDrill(game.drillIndex);
  else startFreshMatch();
});

// Delivery controls.
els.throwBtn.addEventListener('click', () => game.playerShoot());
els.spinLeftBtn.addEventListener('click', () => game.setSpin(-1));
els.spinRightBtn.addEventListener('click', () => game.setSpin(1));
els.powerSlider.addEventListener('input', () => {
  const fraction = Number(els.powerSlider.value) / 100;
  const speed = STONE.minSpeed + fraction * (STONE.maxSpeed - STONE.minSpeed);
  game.setAim(game.aim.angle, speed);
});
els.sweepBtn.addEventListener('pointerdown', () => game.setSweeping(true));
window.addEventListener('pointerup', () => game.setSweeping(false));

// Venue / mode / difficulty selectors.
els.venueSelect.addEventListener('change', () => {
  game.setVenue(els.venueSelect.value);
  renderer.setVenue(els.venueSelect.value);
});
els.modeSelect.addEventListener('change', () => game.setMode(els.modeSelect.value));
els.diffSelect.addEventListener('change', () => game.setDifficulty(els.diffSelect.value));

// Audio toggles.
let bgmOn = true;
els.bgmBtn.addEventListener('click', () => {
  bgmOn = !bgmOn;
  sound.setBgmEnabled(bgmOn);
  els.bgmBtn.classList.toggle('active', bgmOn);
});

let muted = false;
els.muteBtn.addEventListener('click', () => {
  muted = !muted;
  sound.setMuted(muted);
  els.muteBtn.textContent = muted ? 'OFF' : 'SFX';
});

// ---------------------------------------------------------------------------
// Deterministic showcase scenes (?view=title|house|cover|sweep|end)
// ---------------------------------------------------------------------------

function showcaseStone(id, team, offsetX, offsetY, spin, angle) {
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

function useAlpineVenue() {
  game.setVenue('alpine');
  renderer.setVenue('alpine');
}

window.__FROSTHAVEN_DEMO__ = {
  setupTitleHero() {
    game.resetMatch(false);
    useAlpineVenue();
    game.populateHeroShowcase();
    game.callouts = [];
    game.phase = 'title';
    game.emitUI();
    renderer.render(game);
  },

  setupHouseDrama() {
    startFreshMatch();
    useAlpineVenue();
    game.callouts = [];
    game.shockwaves = [];
    game.stones = [
      showcaseStone(1, 'red', 12, 6, -1, -0.62),
      showcaseStone(2, 'yellow', -24, 24, 1, 0.52),
      showcaseStone(3, 'red', 38, -26, 1, 0.3),
      showcaseStone(4, 'yellow', -58, -18, -1, 1.05),
      showcaseStone(5, 'red', -6, 132, 1, 0.15),
      showcaseStone(6, 'yellow', 66, 46, 1, -0.32),
    ];
    game.stonesLeft = { red: 3, yellow: 3 };
    game.end = 3;
    game.scores = { red: 2, yellow: 1 };
    game.hammer = 'red';
    game.endHistory = [
      { end: 1, red: 2, yellow: 0 },
      { end: 2, red: 0, yellow: 1 },
    ];
    game.stats.streak = 3;
    game.stats.bestStreak = 3;
    game.stats.masteryPoints = 540;
    game.stats.lastRating = { label: 'DRAW', pts: 210, mult: 1.5 };
    game.currentTeam = 'red';
    game.phase = 'aim';
    game.aim = { angle: -0.115, speed: 372, spin: 1 };
    game.trails = [
      {
        ageAlpha: 0.88,
        points: Array.from({ length: 30 }, (_, i) => ({
          x: SHEET.centerX + Math.sin(i * 0.14) * 28 - 18,
          y: SHEET.hackY - 64 - i * 14.5,
          swept: i >= 7 && i <= 23,
        })),
      },
    ];
    game.refreshForecast();
    game.emitUI();
    renderer.render(game);
  },

  triggerSweepFrame() {
    this.setupHouseDrama();
    game.callouts = [];
    game.stats.streak = 2;
    game.stats.masteryPoints = 320;
    game.stats.lastRating = { label: 'GUARD', pts: 143, mult: 1.5 };
    game.deliverStone(-0.04, 378, 1);
    for (let i = 0; i < 185; i++) {
      game.isSweeping = i > 42;
      game.step(1 / 120);
    }
    game.callouts = [];
    game.isSweeping = true;
    game.sweepPhase = 0.85;
    game.sweepPulse = 0.92;
    game.addCallout('HURRY HARD!', game.activeStone.x, game.activeStone.y - 62, '#bfeaff');
    game.emitUI();
    renderer.render(game);
  },

  finishDemoMatch() {
    startFreshMatch();
    game.callouts = [];
    game.end = 4;
    game.scores = { red: 5, yellow: 2 };
    game.endHistory = [
      { end: 1, red: 2, yellow: 0 },
      { end: 2, red: 0, yellow: 2 },
      { end: 3, red: 2, yellow: 0 },
      { end: 4, red: 1, yellow: 0 },
    ];
    game.stats = {
      shotsTaken: 24,
      goodShots: 20,
      totalDistToTee: 672,
      distSamples: 24,
      takeouts: 4,
      sweptPx: 318,
      drillsPassed: 0,
      streak: 3,
      bestStreak: 3,
      masteryPoints: 890,
      lastRating: { label: 'HAMMER CLUTCH', pts: 440, mult: 2.0 },
      ratings: { draw: 6, guard: 3, takeout: 4, hammerClutch: 2 },
      shotLog: [],
    };
    game.phase = 'match_over';
    game.emitUI();
    renderer.render(game);
  },
};

// ---------------------------------------------------------------------------
// Frame loop and showcase routing
// ---------------------------------------------------------------------------

let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  game.step(dt);
  renderer.render(game);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

const qaView = new URLSearchParams(window.location.search).get('view');
if (qaView) els.appRoot.classList.add('no-transition');

switch (qaView) {
  case 'title':
    window.__FROSTHAVEN_DEMO__.setupTitleHero();
    break;
  case 'sweep':
    window.__FROSTHAVEN_DEMO__.triggerSweepFrame();
    setHudHidden(true);
    break;
  case 'house':
  case 'cover':
    window.__FROSTHAVEN_DEMO__.setupHouseDrama();
    setHudHidden(false);
    break;
  case 'end':
    window.__FROSTHAVEN_DEMO__.finishDemoMatch();
    break;
  default:
    break;
}
