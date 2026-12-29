// Frosthaven Curling entry point: wires DOM scoreboard, controls, audio, renderer, and animation loop.

import { VIEW, SHEET, STONE } from './constants.js';
import { SoundEngine } from './audio.js';
import { CurlingRenderer } from './renderer.js';
import { CurlingGame } from './game.js';
import { bindInputs } from './input.js';

const canvas = document.getElementById('sheet-canvas');
canvas.width = VIEW.width;
canvas.height = VIEW.height;

const sound = new SoundEngine();
const renderer = new CurlingRenderer(canvas);

// DOM elements
const els = {
  endBadge: document.getElementById('end-badge'),
  hammerBadge: document.getElementById('hammer-badge'),
  redScore: document.getElementById('score-red'),
  yellowScore: document.getElementById('score-yellow'),
  redStones: document.getElementById('stones-red'),
  yellowStones: document.getElementById('stones-yellow'),
  endGridBody: document.getElementById('end-grid-body'),
  turnIndicator: document.getElementById('turn-indicator'),
  powerSlider: document.getElementById('power-slider'),
  powerValue: document.getElementById('power-value'),
  spinLeftBtn: document.getElementById('spin-ccw'),
  spinRightBtn: document.getElementById('spin-cw'),
  throwBtn: document.getElementById('btn-throw'),
  sweepBtn: document.getElementById('btn-sweep'),
  muteBtn: document.getElementById('btn-mute'),
  restartBtn: document.getElementById('btn-restart'),
  diffSelect: document.getElementById('diff-select'),
  standingText: document.getElementById('standing-text'),
  titleOverlay: document.getElementById('title-overlay'),
  playBtn: document.getElementById('btn-play'),
  endOverlay: document.getElementById('match-over-overlay'),
  winnerHeading: document.getElementById('winner-heading'),
  winnerDetail: document.getElementById('winner-detail'),
  playAgainBtn: document.getElementById('btn-play-again'),
  appRoot: document.getElementById('app'),
  toggleHudBtn: document.getElementById('btn-toggle-hud'),
  compactHud: document.getElementById('compact-hud'),
  compactEnd: document.getElementById('compact-end'),
  compactRed: document.getElementById('compact-red'),
  compactYel: document.getElementById('compact-yel'),
  compactHammer: document.getElementById('compact-hammer'),
  rookieHint: document.getElementById('rookie-hint'),
};

let hudHidden = false;
let hasThrownFirstStone = false;

function setHudHidden(hidden) {
  hudHidden = Boolean(hidden);
  els.appRoot.classList.toggle('hud-hidden', hudHidden);
  els.compactHud.classList.toggle('hidden', !hudHidden);
  els.toggleHudBtn.textContent = hudHidden ? 'MENU (H)' : 'HIDE MENU (H)';
}

function toggleHud() {
  setHudHidden(!hudHidden);
}

function renderStonePips(container, count, colorClass) {
  let html = '';
  for (let i = 0; i < 6; i++) {
    html += `<span class="stone-pip ${colorClass} ${i < count ? 'full' : 'spent'}"></span>`;
  }
  container.innerHTML = html;
}

function updateHUD(state) {
  els.endBadge.textContent = state.isExtraEnd ? `EXTRA END ${state.end}` : `END ${state.end} / ${state.totalEnds}`;
  els.hammerBadge.textContent = state.hammer === 'red' ? 'H: CRIMSON' : 'H: AMBER';
  els.hammerBadge.className = `badge hammer ${state.hammer}`;

  els.redScore.textContent = String(state.scores.red);
  els.yellowScore.textContent = String(state.scores.yellow);

  // Sync compact floating score chip (shown when side menus are hidden)
  els.compactEnd.textContent = state.isExtraEnd ? `EX E${state.end}` : `E${state.end}/${state.totalEnds}`;
  els.compactRed.textContent = String(state.scores.red);
  els.compactYel.textContent = String(state.scores.yellow);
  els.compactHammer.textContent = state.hammer === 'red' ? 'H:R' : 'H:A';

  // Mark player as having thrown once they spend a stone in End 1+
  if (state.end > 1 || state.stonesLeft.red < 6) {
    hasThrownFirstStone = true;
  }
  const showRookieHint = !hasThrownFirstStone && state.phase === 'aim' && state.currentTeam === 'red';
  els.rookieHint.classList.toggle('hidden', !showRookieHint);

  renderStonePips(els.redStones, state.stonesLeft.red, 'red');
  renderStonePips(els.yellowStones, state.stonesLeft.yellow, 'yellow');

  // Per-end scoreboard grid
  let redRow = '<td class="team-cell red">CRIM</td>';
  let yelRow = '<td class="team-cell yellow">AMBR</td>';
  for (let e = 1; e <= Math.max(state.totalEnds, state.endHistory.length); e++) {
    const rec = state.endHistory.find((h) => h.end === e);
    redRow += `<td>${rec ? rec.red : '·'}</td>`;
    yelRow += `<td>${rec ? rec.yellow : '·'}</td>`;
  }
  els.endGridBody.innerHTML = `<tr>${redRow}</tr><tr>${yelRow}</tr>`;

  // Live standing readout
  if (state.liveStanding && state.liveStanding.team) {
    const who = state.liveStanding.team === 'red' ? 'CRIMSON' : 'AMBER';
    els.standingText.textContent = `${who} sitting ${state.liveStanding.points}`;
  } else {
    els.standingText.textContent = 'House open';
  }

  // Turn banner
  if (state.phase === 'aim') {
    els.turnIndicator.textContent = 'YOUR SHOT — AIM & DELIVER';
    els.turnIndicator.className = 'turn-banner red';
  } else if (state.phase === 'sliding') {
    els.turnIndicator.textContent =
      state.currentTeam === 'red' ? 'HOLD SPACE / SWEEP TO BEND & EXTEND' : 'OPPONENT STONE IN PLAY';
    els.turnIndicator.className = `turn-banner ${state.currentTeam}`;
  } else if (state.phase === 'ai_thinking') {
    els.turnIndicator.textContent = 'AMBER SKIP READING THE ICE…';
    els.turnIndicator.className = 'turn-banner yellow';
  } else if (state.phase === 'end_summary') {
    els.turnIndicator.textContent = 'MEASURING THE HOUSE…';
    els.turnIndicator.className = 'turn-banner neutral';
  } else {
    els.turnIndicator.textContent = 'FROSTHAVEN CLASSIC';
    els.turnIndicator.className = 'turn-banner neutral';
  }

  // Sync weight slider & spin toggle
  const weightPct = Math.round(((state.aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed)) * 100);
  els.powerSlider.value = String(weightPct);
  els.powerValue.textContent = `${weightPct}%`;
  els.spinLeftBtn.classList.toggle('active', state.aim.spin < 0);
  els.spinRightBtn.classList.toggle('active', state.aim.spin > 0);

  els.throwBtn.disabled = state.phase !== 'aim' || state.currentTeam !== 'red';
  els.sweepBtn.disabled = state.phase !== 'sliding' || state.currentTeam !== 'red';

  // Overlays
  els.titleOverlay.classList.toggle('hidden', state.phase !== 'title');
  els.endOverlay.classList.toggle('hidden', state.phase !== 'match_over');

  if (state.phase === 'match_over') {
    const won = state.scores.red > state.scores.yellow;
    els.winnerHeading.textContent = won ? 'CRIMSON WINS THE BONSPIEL!' : 'AMBER TAKES THE MATCH';
    els.winnerDetail.textContent = `Final Score: Crimson ${state.scores.red} — ${state.scores.yellow} Amber`;
  }
}

const game = new CurlingGame(sound, updateHUD);
bindInputs(canvas, game, toggleHud);
els.toggleHudBtn.addEventListener('click', toggleHud);

// UI Button hooks
function startFreshMatch() {
  // A new match re-arms the one-line rookie hint for the opening stone.
  hasThrownFirstStone = false;
  game.startMatch();
}
els.playBtn.addEventListener('click', startFreshMatch);
els.playAgainBtn.addEventListener('click', startFreshMatch);
els.restartBtn.addEventListener('click', startFreshMatch);
els.throwBtn.addEventListener('click', () => game.playerShoot());
els.spinLeftBtn.addEventListener('click', () => game.setSpin(-1));
els.spinRightBtn.addEventListener('click', () => game.setSpin(1));

els.powerSlider.addEventListener('input', () => {
  const pct = Number(els.powerSlider.value) / 100;
  const speed = STONE.minSpeed + pct * (STONE.maxSpeed - STONE.minSpeed);
  game.setAim(game.aim.angle, speed);
});

els.sweepBtn.addEventListener('pointerdown', () => game.setSweeping(true));
window.addEventListener('pointerup', () => game.setSweeping(false));

els.diffSelect.addEventListener('change', () => {
  game.setDifficulty(els.diffSelect.value);
});

let muted = false;
els.muteBtn.addEventListener('click', () => {
  muted = !muted;
  sound.setMuted(muted);
  els.muteBtn.textContent = muted ? 'AUDIO OFF' : 'AUDIO ON';
});

// Expose a deterministic snapshot helper strictly for automated local screenshot QA
window.__FROSTHAVEN_DEMO__ = {
  setupMidEndShowcase() {
    game.startMatch();
    game.stones = [
      { id: 1, team: 'yellow', x: SHEET.centerX - 18, y: SHEET.teeY + 26, vx: 0, vy: 0, spin: 1, omega: 0, angle: 0.4, removed: false },
      { id: 2, team: 'red', x: SHEET.centerX + 24, y: SHEET.teeY + 12, vx: 0, vy: 0, spin: -1, omega: 0, angle: -0.6, removed: false },
      { id: 3, team: 'yellow', x: SHEET.centerX - 58, y: SHEET.teeY - 14, vx: 0, vy: 0, spin: 1, omega: 0, angle: 1.1, removed: false },
      { id: 4, team: 'red', x: SHEET.centerX + 8, y: SHEET.teeY + 96, vx: 0, vy: 0, spin: -1, omega: 0, angle: 0.2, removed: false },
    ];
    game.stonesLeft = { red: 4, yellow: 4 };
    game.end = 2;
    // Curling scoring: only one side can score in an end, so the demo
    // history shows Crimson taking End 1 by two, Amber blanked.
    game.scores = { red: 2, yellow: 0 };
    game.hammer = 'red';
    game.endHistory = [{ end: 1, red: 2, yellow: 0 }];
    game.currentTeam = 'red';
    game.phase = 'aim';
    game.aim = { angle: -0.11, speed: 390, spin: 1 };
    game.trails = [
      {
        ageAlpha: 0.92,
        points: Array.from({ length: 28 }, (_, i) => ({
          x: SHEET.centerX + Math.sin(i * 0.14) * 26 - 18,
          y: SHEET.hackY - 80 - i * 16,
          swept: i >= 8 && i <= 22,
        })),
      },
    ];
    game.refreshForecast();
    // Drop the "END 1 — YOUR FIRST STONE" banner startMatch() queued, so
    // the End 2 showcase frame carries no stale callout.
    game.callouts = [];
    game.emitUI();
  },
  triggerSweepFrame() {
    this.setupMidEndShowcase();
    game.deliverStone(-0.04, 385, 1);
    for (let i = 0; i < 185; i++) {
      game.isSweeping = i > 45;
      game.step(1 / 120);
    }
    game.isSweeping = true;
    game.sweepPhase = 0.85;
    game.addCallout('HURRY HARD!', game.activeStone.x, game.activeStone.y - 54, '#bfeaff');
    renderer.render(game);
  },
  finishDemoMatch() {
    game.startMatch();
    game.end = 4;
    // One scoring side per end: 2-0, 0-2, 2-0, 1-0 for a 5-2 final.
    game.scores = { red: 5, yellow: 2 };
    game.endHistory = [
      { end: 1, red: 2, yellow: 0 },
      { end: 2, red: 0, yellow: 2 },
      { end: 3, red: 2, yellow: 0 },
      { end: 4, red: 1, yellow: 0 },
    ];
    game.phase = 'match_over';
    game.emitUI();
  },
};

// Fixed-cap animation loop
let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  game.step(dt);
  renderer.render(game);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Optional read-only QA view selector via URL query (?view=cover|sweep|takeout|end)
const qaView = new URLSearchParams(window.location.search).get('view');
if (qaView === 'cover') {
  window.__FROSTHAVEN_DEMO__.setupMidEndShowcase();
  setHudHidden(false);
} else if (qaView === 'sweep') {
  window.__FROSTHAVEN_DEMO__.triggerSweepFrame();
  setHudHidden(true);
} else if (qaView === 'takeout') {
  window.__FROSTHAVEN_DEMO__.setupMidEndShowcase();
  game.aim = { angle: -0.025, speed: 495, spin: 1 };
  game.deliverStone(-0.025, 495, 1);
  for (let i = 0; i < 168; i++) game.step(1 / 120);
  renderer.render(game);
} else if (qaView === 'end') {
  window.__FROSTHAVEN_DEMO__.finishDemoMatch();
}
