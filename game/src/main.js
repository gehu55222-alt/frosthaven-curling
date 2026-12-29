// Frosthaven Curling — browser shell.
//
// This module owns everything that touches the page around the canvas:
// the scoreboard DOM, the control widgets, the title / match-over
// overlays, the compact score chip used when the side menus are tucked
// away, and the requestAnimationFrame heartbeat that advances the match
// director in game.js and hands each frame to the renderer.
//
// The match itself knows nothing about element ids.  It pushes a plain
// state snapshot through the callback registered at construction time,
// and this shell paints that snapshot into the DOM.  Keeping the wiring
// one-directional means the whole game can be driven headlessly (the
// Node match simulation does exactly that) without a document.

import { VIEW, SHEET, STONE } from './constants.js';
import { SoundEngine } from './audio.js';
import { CurlingRenderer } from './renderer.js';
import { CurlingGame } from './game.js';
import { bindInputs } from './input.js';

// ---------------------------------------------------------------------
// Element lookup table.  Every id the shell paints into is named once,
// here, so a renamed node in index.html fails loudly in one place
// instead of scattering getElementById calls through the paint code.
// ---------------------------------------------------------------------
const NODE_IDS = {
  sheet: 'sheet-canvas',
  app: 'app',
  endBadge: 'end-badge',
  hammerBadge: 'hammer-badge',
  scoreRed: 'score-red',
  scoreYellow: 'score-yellow',
  pipsRed: 'stones-red',
  pipsYellow: 'stones-yellow',
  endGrid: 'end-grid-body',
  banner: 'turn-indicator',
  standing: 'standing-text',
  weightRange: 'power-slider',
  weightReadout: 'power-value',
  spinCcw: 'spin-ccw',
  spinCw: 'spin-cw',
  deliver: 'btn-throw',
  sweep: 'btn-sweep',
  mute: 'btn-mute',
  restart: 'btn-restart',
  difficulty: 'diff-select',
  titleCard: 'title-overlay',
  play: 'btn-play',
  finalCard: 'match-over-overlay',
  finalHeading: 'winner-heading',
  finalDetail: 'winner-detail',
  playAgain: 'btn-play-again',
  hudToggle: 'btn-toggle-hud',
  chip: 'compact-hud',
  chipEnd: 'compact-end',
  chipRed: 'compact-red',
  chipYellow: 'compact-yel',
  chipHammer: 'compact-hammer',
  rookieHint: 'rookie-hint',
};

function collectNodes() {
  const found = {};
  for (const [key, id] of Object.entries(NODE_IDS)) {
    found[key] = document.getElementById(id);
  }
  return found;
}

const ui = collectNodes();
ui.sheet.width = VIEW.width;
ui.sheet.height = VIEW.height;

const audio = new SoundEngine();
const painter = new CurlingRenderer(ui.sheet);

// ---------------------------------------------------------------------
// Small paint helpers.  Each one writes exactly one widget so the main
// snapshot painter below reads as a checklist rather than a tangle.
// ---------------------------------------------------------------------
const TEAM_LABEL = { red: 'CRIMSON', yellow: 'AMBER' };
const TEAM_SHORT = { red: 'CRIM', yellow: 'AMBR' };

function paintPips(host, remaining, team) {
  const slots = [];
  for (let slot = 0; slot < 6; slot += 1) {
    const stateClass = slot < remaining ? 'full' : 'spent';
    slots.push(`<span class="stone-pip ${team} ${stateClass}"></span>`);
  }
  host.innerHTML = slots.join('');
}

function paintEndGrid(history, totalEnds) {
  const columns = Math.max(totalEnds, history.length);
  const byEnd = new Map(history.map((record) => [record.end, record]));
  const rowFor = (team) => {
    const cells = [`<td class="team-cell ${team}">${TEAM_SHORT[team]}</td>`];
    for (let end = 1; end <= columns; end += 1) {
      const record = byEnd.get(end);
      cells.push(`<td>${record ? record[team] : '·'}</td>`);
    }
    return `<tr>${cells.join('')}</tr>`;
  };
  ui.endGrid.innerHTML = rowFor('red') + rowFor('yellow');
}

function paintStanding(standing) {
  if (standing && standing.team) {
    ui.standing.textContent = `${TEAM_LABEL[standing.team]} sitting ${standing.points}`;
  } else {
    ui.standing.textContent = 'House open';
  }
}

// Banner copy keyed by phase; the sliding line depends on whose stone
// is travelling, so that one entry is a function of the snapshot.
const BANNER_BY_PHASE = {
  aim: () => ['YOUR SHOT — AIM & DELIVER', 'red'],
  sliding: (s) =>
    s.currentTeam === 'red'
      ? ['HOLD SPACE / SWEEP TO BEND & EXTEND', 'red']
      : ['OPPONENT STONE IN PLAY', 'yellow'],
  ai_thinking: () => ['AMBER SKIP READING THE ICE…', 'yellow'],
  end_summary: () => ['MEASURING THE HOUSE…', 'neutral'],
};

function paintBanner(snapshot) {
  const describe = BANNER_BY_PHASE[snapshot.phase];
  const [copy, tone] = describe ? describe(snapshot) : ['FROSTHAVEN CLASSIC', 'neutral'];
  ui.banner.textContent = copy;
  ui.banner.className = `turn-banner ${tone}`;
}

function paintWeightAndSpin(aim) {
  const span = STONE.maxSpeed - STONE.minSpeed;
  const percent = Math.round(((aim.speed - STONE.minSpeed) / span) * 100);
  ui.weightRange.value = String(percent);
  ui.weightReadout.textContent = `${percent}%`;
  ui.spinCcw.classList.toggle('active', aim.spin < 0);
  ui.spinCw.classList.toggle('active', aim.spin > 0);
}

function paintFinalCard(snapshot) {
  if (snapshot.phase !== 'match_over') return;
  const crimsonWon = snapshot.scores.red > snapshot.scores.yellow;
  ui.finalHeading.textContent = crimsonWon
    ? 'CRIMSON WINS THE BONSPIEL!'
    : 'AMBER TAKES THE MATCH';
  ui.finalDetail.textContent =
    `Final Score: Crimson ${snapshot.scores.red} — ${snapshot.scores.yellow} Amber`;
}

// ---------------------------------------------------------------------
// Shell state that lives outside the match: whether the side menus are
// tucked away, whether the rookie hint has been spent, and the mute
// latch.  None of it affects scoring, so none of it lives in game.js.
// ---------------------------------------------------------------------
const shell = {
  menusTucked: false,
  rookieHintSpent: false,
  muted: false,
};

function applyMenuVisibility() {
  ui.app.classList.toggle('hud-hidden', shell.menusTucked);
  ui.chip.classList.toggle('hidden', !shell.menusTucked);
  ui.hudToggle.textContent = shell.menusTucked ? 'MENU (H)' : 'HIDE MENU (H)';
}

function setHudHidden(hidden) {
  shell.menusTucked = Boolean(hidden);
  applyMenuVisibility();
}

function flipMenus() {
  setHudHidden(!shell.menusTucked);
}

// ---------------------------------------------------------------------
// Snapshot painter: the single callback the match director invokes
// whenever anything visible changes.
// ---------------------------------------------------------------------
function paintSnapshot(snapshot) {
  ui.endBadge.textContent = snapshot.isExtraEnd
    ? `EXTRA END ${snapshot.end}`
    : `END ${snapshot.end} / ${snapshot.totalEnds}`;
  ui.hammerBadge.textContent = `H: ${TEAM_LABEL[snapshot.hammer]}`;
  ui.hammerBadge.className = `badge hammer ${snapshot.hammer}`;
  ui.scoreRed.textContent = String(snapshot.scores.red);
  ui.scoreYellow.textContent = String(snapshot.scores.yellow);

  // The compact chip mirrors the scoreboard for the tucked-menu layout.
  ui.chipEnd.textContent = snapshot.isExtraEnd
    ? `EX E${snapshot.end}`
    : `E${snapshot.end}/${snapshot.totalEnds}`;
  ui.chipRed.textContent = String(snapshot.scores.red);
  ui.chipYellow.textContent = String(snapshot.scores.yellow);
  ui.chipHammer.textContent = snapshot.hammer === 'red' ? 'H:R' : 'H:A';

  // The one-line rookie hint survives only until Crimson's first stone
  // of the match has actually been delivered.
  if (snapshot.end > 1 || snapshot.stonesLeft.red < 6) {
    shell.rookieHintSpent = true;
  }
  const hintVisible =
    !shell.rookieHintSpent && snapshot.phase === 'aim' && snapshot.currentTeam === 'red';
  ui.rookieHint.classList.toggle('hidden', !hintVisible);

  paintPips(ui.pipsRed, snapshot.stonesLeft.red, 'red');
  paintPips(ui.pipsYellow, snapshot.stonesLeft.yellow, 'yellow');
  paintEndGrid(snapshot.endHistory, snapshot.totalEnds);
  paintStanding(snapshot.liveStanding);
  paintBanner(snapshot);
  paintWeightAndSpin(snapshot.aim);

  const crimsonToAct = snapshot.currentTeam === 'red';
  ui.deliver.disabled = !(snapshot.phase === 'aim' && crimsonToAct);
  ui.sweep.disabled = !(snapshot.phase === 'sliding' && crimsonToAct);

  ui.titleCard.classList.toggle('hidden', snapshot.phase !== 'title');
  ui.finalCard.classList.toggle('hidden', snapshot.phase !== 'match_over');
  paintFinalCard(snapshot);
}

const match = new CurlingGame(audio, paintSnapshot);
bindInputs(ui.sheet, match, flipMenus);

// ---------------------------------------------------------------------
// Control wiring.  Buttons are bound through a table so the mapping
// from widget to match verb is auditable at a glance.
// ---------------------------------------------------------------------
function beginFreshMatch() {
  // A new match re-arms the rookie hint for the opening stone.
  shell.rookieHintSpent = false;
  match.startMatch();
}

const CLICK_ACTIONS = [
  [ui.hudToggle, flipMenus],
  [ui.play, beginFreshMatch],
  [ui.playAgain, beginFreshMatch],
  [ui.restart, beginFreshMatch],
  [ui.deliver, () => match.playerShoot()],
  [ui.spinCcw, () => match.setSpin(-1)],
  [ui.spinCw, () => match.setSpin(1)],
];
for (const [node, action] of CLICK_ACTIONS) {
  node.addEventListener('click', action);
}

ui.weightRange.addEventListener('input', () => {
  const fraction = Number(ui.weightRange.value) / 100;
  const speed = STONE.minSpeed + fraction * (STONE.maxSpeed - STONE.minSpeed);
  match.setAim(match.aim.angle, speed);
});

// Sweep is a hold-to-apply control: press starts the brushes, any
// pointer release anywhere stops them.
ui.sweep.addEventListener('pointerdown', () => match.setSweeping(true));
window.addEventListener('pointerup', () => match.setSweeping(false));

ui.difficulty.addEventListener('change', () => {
  match.setDifficulty(ui.difficulty.value);
});

ui.mute.addEventListener('click', () => {
  shell.muted = !shell.muted;
  audio.setMuted(shell.muted);
  ui.mute.textContent = shell.muted ? 'AUDIO OFF' : 'AUDIO ON';
});

// ---------------------------------------------------------------------
// Deterministic showcase frames for screenshot QA.  Each builder puts
// the match into a fixed, rules-legal position (one scoring side per
// end) so the captured frames never contradict the scoreboard.
// ---------------------------------------------------------------------
function showcaseStone(id, team, dx, dy, spin, angle) {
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

function brushTrail() {
  const points = [];
  for (let i = 0; i < 28; i += 1) {
    points.push({
      x: SHEET.centerX + Math.sin(i * 0.14) * 26 - 18,
      y: SHEET.hackY - 80 - i * 16,
      swept: i >= 8 && i <= 22,
    });
  }
  return [{ ageAlpha: 0.92, points }];
}

window.__FROSTHAVEN_DEMO__ = {
  setupMidEndShowcase() {
    match.startMatch();
    match.stones = [
      showcaseStone(1, 'yellow', -18, 26, 1, 0.4),
      showcaseStone(2, 'red', 24, 12, -1, -0.6),
      showcaseStone(3, 'yellow', -58, -14, 1, 1.1),
      showcaseStone(4, 'red', 8, 96, -1, 0.2),
    ];
    match.stonesLeft = { red: 4, yellow: 4 };
    match.end = 2;
    // End 1 went to Crimson by two; Amber was blanked, as the rules
    // allow only one side to score in an end.  Running total 2-0.
    match.scores = { red: 2, yellow: 0 };
    match.hammer = 'red';
    match.endHistory = [{ end: 1, red: 2, yellow: 0 }];
    match.currentTeam = 'red';
    match.phase = 'aim';
    match.aim = { angle: -0.11, speed: 390, spin: 1 };
    match.trails = brushTrail();
    match.refreshForecast();
    // startMatch queued an "END 1 — YOUR FIRST STONE" banner; the
    // showcase is an End 2 frame, so the stale callout is dropped.
    match.callouts = [];
    match.emitUI();
  },

  triggerSweepFrame() {
    this.setupMidEndShowcase();
    match.deliverStone(-0.04, 385, 1);
    for (let tick = 0; tick < 185; tick += 1) {
      match.isSweeping = tick > 45;
      match.step(1 / 120);
    }
    match.isSweeping = true;
    match.sweepPhase = 0.85;
    match.addCallout('HURRY HARD!', match.activeStone.x, match.activeStone.y - 54, '#bfeaff');
    painter.render(match);
  },

  finishDemoMatch() {
    match.startMatch();
    match.end = 4;
    // One scoring side per end: 2-0, 0-2, 2-0, 1-0 — a 5-2 final.
    match.scores = { red: 5, yellow: 2 };
    match.endHistory = [
      { end: 1, red: 2, yellow: 0 },
      { end: 2, red: 0, yellow: 2 },
      { end: 3, red: 2, yellow: 0 },
      { end: 4, red: 1, yellow: 0 },
    ];
    match.phase = 'match_over';
    match.emitUI();
  },
};

// ---------------------------------------------------------------------
// Heartbeat: advance the simulation by the real elapsed time, then
// paint.  The director clamps oversized steps internally, so a tab
// that was backgrounded does not fast-forward the match on return.
// ---------------------------------------------------------------------
let previousStamp = performance.now();
function heartbeat(stamp) {
  const elapsedSeconds = (stamp - previousStamp) / 1000;
  previousStamp = stamp;
  match.step(elapsedSeconds);
  painter.render(match);
  requestAnimationFrame(heartbeat);
}
requestAnimationFrame(heartbeat);

// ---------------------------------------------------------------------
// Read-only QA view selector: ?view=cover|sweep|takeout|end drops the
// page straight into one of the showcase frames above.
// ---------------------------------------------------------------------
const requestedView = new URLSearchParams(window.location.search).get('view');
const demo = window.__FROSTHAVEN_DEMO__;

if (requestedView === 'cover') {
  demo.setupMidEndShowcase();
  setHudHidden(false);
} else if (requestedView === 'sweep') {
  demo.triggerSweepFrame();
  setHudHidden(true);
} else if (requestedView === 'takeout') {
  demo.setupMidEndShowcase();
  match.aim = { angle: -0.025, speed: 495, spin: 1 };
  match.deliverStone(-0.025, 495, 1);
  for (let tick = 0; tick < 168; tick += 1) match.step(1 / 120);
  painter.render(match);
} else if (requestedView === 'end') {
  demo.finishDemoMatch();
}
