// Frosthaven Curling — browser shell.
//
// This module owns everything that touches the page: it sizes the canvas,
// grabs the broadcast-bar / control-dock / overlay elements declared in
// index.html, paints HUD state pushed from the game core, forwards button
// and slider events back into the game, runs the render loop, and exposes
// the ?view= showcase scenes used for cover/screenshot captures.
//
// Game rules, physics and drawing live in game.js / renderer.js; the only
// contract here is the state snapshot handed to paintHud() on every change.

import { VIEW, SHEET, STONE, VENUES } from './constants.js';
import { SoundEngine } from './audio.js';
import { CurlingRenderer } from './renderer.js';
import { CurlingGame } from './game.js';
import { bindInputs } from './input.js';

// --- Page elements -----------------------------------------------------------
// Local shorthand -> element id in index.html. Keeping the table in one place
// makes it obvious which ids this shell depends on.
const ELEMENT_IDS = {
  appRoot: 'app',
  venueKicker: 'venue-kicker',
  endBadge: 'end-badge',
  hammerBadge: 'hammer-badge',
  redScore: 'score-red',
  yellowScore: 'score-yellow',
  redStones: 'stones-red',
  yellowStones: 'stones-yellow',
  endPills: 'end-pills',
  endGridBody: 'end-grid-body',
  standingText: 'standing-text',
  turnIndicator: 'turn-indicator',
  rookieHint: 'rookie-hint',
  toggleHudBtn: 'btn-toggle-hud',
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
  statAcc: 'stat-acc',
  statDist: 'stat-dist',
  statTakeouts: 'stat-takeouts',
  statSwept: 'stat-swept',
};

const dom = {};
for (const [key, id] of Object.entries(ELEMENT_IDS)) {
  dom[key] = document.getElementById(id);
}

const canvas = document.getElementById('sheet-canvas');
canvas.width = VIEW.width;
canvas.height = VIEW.height;

const sound = new SoundEngine();
const renderer = new CurlingRenderer(canvas);

// --- HUD visibility ----------------------------------------------------------
// Hiding the dock leaves a clean broadcast frame; the toggle button (and the
// H/M keys wired in input.js) flips it. Showcase views force a known state.
let hudHidden = false;

function setHudHidden(hidden) {
  hudHidden = Boolean(hidden);
  dom.appRoot.classList.toggle('hud-hidden', hudHidden);
  dom.toggleHudBtn.textContent = hudHidden ? 'MENU (H)' : 'HIDE MENU (H)';
}

const toggleHud = () => setHudHidden(!hudHidden);

// --- HUD painting ------------------------------------------------------------
// The one-line rookie hint shows only until the first stone of a match has
// been thrown; after that it would just be clutter over the ice.
let firstStoneThrown = false;

const inDrills = (state) => state.mode === 'drills' && Boolean(state.drill);

// Six pips per team, filled for stones still to come, hollow once spent.
function stonePipsHtml(remaining, teamClass) {
  let html = '';
  for (let i = 0; i < 6; i++) {
    html += `<span class="stone-pip ${teamClass} ${i < remaining ? 'full' : 'spent'}"></span>`;
  }
  return html;
}

function paintHeader(state) {
  const venue = VENUES[state.venueId] ?? VENUES.alpine;
  dom.venueKicker.textContent = venue.name.toUpperCase();
  // Keep the dock selects mirroring the game, e.g. after a showcase jump.
  dom.venueSelect.value = state.venueId;
  dom.modeSelect.value = state.mode;

  if (inDrills(state)) {
    dom.endBadge.textContent = `DRILL ${state.drillIndex + 1}/6`;
    dom.hammerBadge.textContent = state.drill.title.toUpperCase();
    dom.hammerBadge.className = 'badge hammer red';
  } else {
    dom.endBadge.textContent = state.isExtraEnd
      ? `EX ${state.end}`
      : `END ${state.end}/${state.totalEnds}`;
    dom.hammerBadge.textContent = state.hammer === 'red' ? 'H: CRIM' : 'H: AMBR';
    dom.hammerBadge.className = `badge hammer ${state.hammer}`;
  }

  dom.redScore.textContent = String(state.scores.red);
  dom.yellowScore.textContent = String(state.scores.yellow);
  dom.redStones.innerHTML = stonePipsHtml(state.stonesLeft.red, 'red');
  dom.yellowStones.innerHTML = stonePipsHtml(state.stonesLeft.yellow, 'yellow');
}

// Per-end pills in the broadcast bar plus the full grid on the final stat
// sheet. Extra ends stretch both beyond the regulation end count.
function paintEndHistory(state) {
  const slots = Math.max(state.totalEnds, state.endHistory.length);
  const recordFor = (end) => state.endHistory.find((h) => h.end === end);

  if (inDrills(state)) {
    dom.endPills.innerHTML = `<span class="end-pill">${state.drill.goal}</span>`;
  } else {
    let pills = '';
    for (let end = 1; end <= slots; end++) {
      const rec = recordFor(end);
      if (!rec) {
        pills += `<span class="end-pill">E${end}</span>`;
      } else {
        const winner = rec.red > rec.yellow ? 'red' : rec.yellow > rec.red ? 'yellow' : '';
        pills += `<span class="end-pill ${winner}">E${end}: ${rec.red}-${rec.yellow}</span>`;
      }
    }
    dom.endPills.innerHTML = pills;
  }

  const rowFor = (teamClass, label, key) => {
    let row = `<td class="team-cell ${teamClass}">${label}</td>`;
    for (let end = 1; end <= slots; end++) {
      const rec = recordFor(end);
      row += `<td>${rec ? rec[key] : '·'}</td>`;
    }
    return `<tr>${row}</tr>`;
  };
  dom.endGridBody.innerHTML =
    rowFor('red', 'CRIMSON', 'red') + rowFor('yellow', 'AMBER', 'yellow');
}

// Who is counting right now, and by how much room to the nearest rival.
function paintStanding(state) {
  const { team, points, marginPx } = state.liveStanding ?? {};
  if (!team) {
    dom.standingText.textContent = 'House open';
    return;
  }
  const who = team === 'red' ? 'CRIMSON' : 'AMBER';
  const margin = marginPx !== null ? ` · ${marginPx}px` : '';
  dom.standingText.textContent = `${who} +${points}${margin}`;
}

// The floating pill over the ice: one line telling the player what is
// happening or what to do next, tinted by whose stone it is.
function paintTurnPill(state) {
  let text;
  let tone;
  switch (state.phase) {
    case 'aim':
      text = inDrills(state) ? state.drill.goal.toUpperCase() : 'YOUR SHOT — AIM & DELIVER';
      tone = 'red';
      break;
    case 'sliding':
      text = state.currentTeam === 'red' ? 'HOLD SPACE / SWEEP TO EXTEND' : 'OPPONENT STONE IN PLAY';
      tone = state.currentTeam;
      break;
    case 'ai_thinking':
      text = 'AMBER SKIP READING THE ICE…';
      tone = 'yellow';
      break;
    case 'end_summary':
      text = 'MEASURING THE HOUSE…';
      tone = 'neutral';
      break;
    default:
      text = 'FROSTHAVEN CLASSIC';
      tone = 'neutral';
  }
  dom.turnIndicator.textContent = text;
  dom.turnIndicator.className = `turn-pill ${tone}`;
}

// Weight slider, spin chips and the two action buttons mirror the aim state;
// DELIVER/SWEEP are only live on the player's own turn in the right phase.
function paintControls(state) {
  const weightPct = Math.round(
    ((state.aim.speed - STONE.minSpeed) / (STONE.maxSpeed - STONE.minSpeed)) * 100,
  );
  dom.powerSlider.value = String(weightPct);
  dom.powerValue.textContent = `${weightPct}%`;
  dom.spinLeftBtn.classList.toggle('active', state.aim.spin < 0);
  dom.spinRightBtn.classList.toggle('active', state.aim.spin > 0);

  const myTurn = state.currentTeam === 'red';
  dom.throwBtn.disabled = !(myTurn && state.phase === 'aim');
  dom.sweepBtn.disabled = !(myTurn && state.phase === 'sliding');
}

// Exactly one overlay can be up at a time, driven purely by phase.
function paintOverlays(state) {
  dom.titleOverlay.classList.toggle('hidden', state.phase !== 'title');
  dom.endOverlay.classList.toggle('hidden', state.phase !== 'match_over');
  dom.drillOverlay.classList.toggle('hidden', state.phase !== 'drill_result');

  if (state.phase === 'drill_result' && state.drillResult && state.drill) {
    dom.drillKicker.textContent =
      `DRILL ${state.drillIndex + 1} · ${state.drill.title.toUpperCase()}`;
    dom.drillStars.textContent =
      '★'.repeat(state.drillResult.stars) +
      '☆'.repeat(Math.max(0, 3 - state.drillResult.stars));
    dom.drillMsg.textContent = state.drillResult.msg;
  }

  if (state.phase === 'match_over') {
    const crimsonWon = state.scores.red > state.scores.yellow;
    dom.winnerHeading.textContent = crimsonWon
      ? 'CRIMSON WINS THE BONSPIEL!'
      : 'AMBER TAKES THE MATCH';
    dom.winnerDetail.textContent =
      `Final Score: Crimson ${state.scores.red} — ${state.scores.yellow} Amber`;
    if (state.stats) {
      dom.statAcc.textContent = `${state.stats.accuracy}%`;
      dom.statDist.textContent = `${state.stats.avgDist}px`;
      dom.statTakeouts.textContent = String(state.stats.takeouts);
      dom.statSwept.textContent = `${state.stats.sweptPx}px`;
    }
  }
}

// Entry point the game core calls whenever anything visible changes.
function paintHud(state) {
  if (state.end > 1 || state.stonesLeft.red < 6 || state.mode === 'drills') {
    firstStoneThrown = true;
  }
  const showHint =
    !firstStoneThrown &&
    state.mode === 'match' &&
    state.phase === 'aim' &&
    state.currentTeam === 'red';
  dom.rookieHint.classList.toggle('hidden', !showHint);

  paintHeader(state);
  paintEndHistory(state);
  paintStanding(state);
  paintTurnPill(state);
  paintControls(state);
  paintOverlays(state);
}

// --- Wiring ------------------------------------------------------------------
const game = new CurlingGame(sound, paintHud);
bindInputs(canvas, game, toggleHud);
dom.toggleHudBtn.addEventListener('click', toggleHud);

function startFreshMatch() {
  firstStoneThrown = false;
  game.startMatch();
}

const onClick = (el, handler) => el.addEventListener('click', handler);
onClick(dom.playBtn, startFreshMatch);
onClick(dom.playAgainBtn, startFreshMatch);
onClick(dom.drillsStartBtn, () => game.startDrill(0));
onClick(dom.drillsEndBtn, () => game.startDrill(0));
onClick(dom.drillRetryBtn, () => game.startDrill(game.drillIndex));
onClick(dom.drillNextBtn, () => game.nextDrill());
onClick(dom.restartBtn, () =>
  game.mode === 'drills' ? game.startDrill(game.drillIndex) : startFreshMatch(),
);
onClick(dom.throwBtn, () => game.playerShoot());
onClick(dom.spinLeftBtn, () => game.setSpin(-1));
onClick(dom.spinRightBtn, () => game.setSpin(1));

// The slider speaks percent; the game speaks delivery speed. Angle is left
// untouched so dragging weight never disturbs an aim already lined up.
dom.powerSlider.addEventListener('input', () => {
  const fraction = Number(dom.powerSlider.value) / 100;
  game.setAim(game.aim.angle, STONE.minSpeed + fraction * (STONE.maxSpeed - STONE.minSpeed));
});

// Sweeping is a hold, not a toggle: press to scrub, release anywhere to stop.
dom.sweepBtn.addEventListener('pointerdown', () => game.setSweeping(true));
window.addEventListener('pointerup', () => game.setSweeping(false));

dom.venueSelect.addEventListener('change', () => {
  game.setVenue(dom.venueSelect.value);
  renderer.setVenue(dom.venueSelect.value);
});
dom.modeSelect.addEventListener('change', () => game.setMode(dom.modeSelect.value));
dom.diffSelect.addEventListener('change', () => game.setDifficulty(dom.diffSelect.value));

// Ambient pad starts on; the button's active chip tracks it.
let bgmOn = true;
onClick(dom.bgmBtn, () => {
  bgmOn = !bgmOn;
  sound.setBgmEnabled(bgmOn);
  dom.bgmBtn.classList.toggle('active', bgmOn);
});

// SFX button doubles as its own state label: SFX = audible, OFF = muted.
let muted = false;
onClick(dom.muteBtn, () => {
  muted = !muted;
  sound.setMuted(muted);
  dom.muteBtn.textContent = muted ? 'OFF' : 'SFX';
});

// --- Showcase scenes ---------------------------------------------------------
// Deterministic staged frames for cover art and screenshots, reached via
// ?view=cover|sweep|takeout|end. Each one builds a believable mid-match
// position directly on the game object, then lets the normal loop draw it.
function stagedStone(id, team, dx, dy, spin, angle) {
  return {
    id,
    team,
    x: SHEET.centerX + dx,
    y: SHEET.teeY + dy,
    vx: 0,
    vy: 0,
    spin,
    omega: 0,
    angle,
    removed: false,
  };
}

window.__FROSTHAVEN_DEMO__ = {
  // End 2, Crimson up 2-0 with hammer, five stones already in/around the
  // house and a swept trail curling in — the classic cover composition.
  setupMidEndShowcase() {
    startFreshMatch();
    game.callouts = [];
    game.shockwaves = [];
    game.stones = [
      stagedStone(1, 'yellow', -24, 28, 1, 0.5),
      stagedStone(2, 'red', 18, 8, -1, -0.65),
      stagedStone(3, 'yellow', -58, -20, 1, 1.15),
      stagedStone(4, 'red', 4, 132, -1, 0.2),
      stagedStone(5, 'yellow', 54, -40, -1, -0.3),
    ];
    game.stonesLeft = { red: 4, yellow: 3 };
    game.end = 2;
    game.scores = { red: 2, yellow: 0 };
    game.hammer = 'red';
    game.endHistory = [{ end: 1, red: 2, yellow: 0 }];
    game.currentTeam = 'red';
    game.phase = 'aim';
    game.aim = { angle: -0.125, speed: 370, spin: 1 };
    game.trails = [
      {
        ageAlpha: 0.92,
        points: Array.from({ length: 30 }, (_, i) => ({
          x: SHEET.centerX + Math.sin(i * 0.14) * 28 - 18,
          y: SHEET.hackY - 64 - i * 14.5,
          swept: i >= 7 && i <= 23,
        })),
      },
    ];
    game.refreshForecast();
    game.emitUI();
  },

  // Fast-forward a draw with the brooms down so the frame lands mid-sweep,
  // sweepers flanking the stone and the callout still on screen.
  triggerSweepFrame() {
    this.setupMidEndShowcase();
    game.deliverStone(-0.04, 378, 1);
    for (let step = 0; step < 185; step++) {
      game.isSweeping = step > 42;
      game.step(1 / 120);
    }
    game.isSweeping = true;
    game.sweepPhase = 0.85;
    // Clear callouts the fast-forward produced (e.g. a fading TAKEOUT!);
    // the renderer's sweeping shout is the single HURRY HARD! on frame.
    game.callouts = [];
    renderer.render(game);
  },

  // Same staging, but a heavy takeout weight; if the simulated hit somehow
  // produced no impact effects, stage them so the frame still reads.
  triggerTakeoutFrame() {
    this.setupMidEndShowcase();
    game.aim = { angle: -0.025, speed: 505, spin: 1 };
    game.deliverStone(-0.025, 505, 1);
    for (let step = 0; step < 158; step++) game.step(1 / 120);
    if (game.shockwaves.length === 0) {
      game.spawnShockwave(SHEET.centerX - 18, SHEET.teeY + 24, 72, '#ffe194');
    }
    if (!game.takeoutCalledThisShot) {
      game.takeoutCalledThisShot = true;
      game.addCallout('TAKEOUT!', SHEET.centerX - 18, SHEET.teeY - 22, '#ffefc2');
    }
    renderer.render(game);
  },

  // A finished 5-2 match so the stat sheet overlay can be captured as-is.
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
    };
    game.phase = 'match_over';
    game.emitUI();
  },
};

// --- Main loop ---------------------------------------------------------------
let previousFrameAt = performance.now();
function frame(now) {
  const dtSeconds = (now - previousFrameAt) / 1000;
  previousFrameAt = now;
  game.step(dtSeconds);
  renderer.render(game);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Showcase routing: cover keeps the broadcast bar visible, the two action
// frames hide the dock for a clean ice shot, end shows the stat sheet.
const showcaseView = new URLSearchParams(window.location.search).get('view');
if (showcaseView) dom.appRoot.classList.add('no-transition');
if (showcaseView === 'cover') {
  window.__FROSTHAVEN_DEMO__.setupMidEndShowcase();
  setHudHidden(false);
} else if (showcaseView === 'sweep') {
  window.__FROSTHAVEN_DEMO__.triggerSweepFrame();
  setHudHidden(true);
} else if (showcaseView === 'takeout') {
  window.__FROSTHAVEN_DEMO__.triggerTakeoutFrame();
  setHudHidden(true);
} else if (showcaseView === 'end') {
  window.__FROSTHAVEN_DEMO__.finishDemoMatch();
}
