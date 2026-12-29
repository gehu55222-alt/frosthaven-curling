// Pointer and keyboard controls for the sheet.
//
// Two input styles share one aim model in game.js:
//   * Dragging on the ice points the delivery line and stretches the
//     weight with distance from the hack; releasing keeps the aim.
//   * Arrow keys / WASD nudge line and weight in fixed steps, Q and E
//     choose the handle, Space or Enter delivers.
// While Crimson's stone is travelling, holding the pointer (or Space)
// works the brushes.  H or M tucks the side menus away at any time.
//
// Everything here is a thin translation layer: no game rule lives in
// this file, it only turns gestures into verbs on the match object.

import { VIEW, SHEET, STONE } from './constants.js';

// Aim geometry: a cursor closer than this to the hack is treated as
// "not aiming yet" so a stray click near the delivery end cannot
// yank the line sideways.
const MIN_AIM_RISE = 30;
// Cursor travel (logical pixels up the sheet) mapped onto the full
// weight range, after a dead zone at the bottom of the drag.
const WEIGHT_DEAD_ZONE = 120;
const WEIGHT_TRAVEL = 410;

// Keyboard aim steps.
const LINE_STEP = 0.015; // radians per tap
const WEIGHT_STEP = 12; // speed units per tap

const clamp01 = (value) => Math.max(0, Math.min(1, value));

export function bindInputs(canvas, game, onToggleHUD) {
  // Gesture latches.  `dragging` tracks an aim drag in progress;
  // `brushing` tracks a pointer held down to sweep a travelling stone.
  const gesture = { dragging: false, brushing: false };

  function logicalPoint(event) {
    const box = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * VIEW.width,
      y: ((event.clientY - box.top) / box.height) * VIEW.height,
    };
  }

  function aimAt(point) {
    const sideways = point.x - SHEET.centerX;
    const upSheet = SHEET.hackY - point.y;
    if (upSheet < MIN_AIM_RISE) return;
    const line = Math.atan2(sideways, upSheet);
    const reach = Math.hypot(sideways, upSheet);
    const weightFraction = clamp01((reach - WEIGHT_DEAD_ZONE) / WEIGHT_TRAVEL);
    const speed = STONE.minSpeed + weightFraction * (STONE.maxSpeed - STONE.minSpeed);
    game.setAim(line, speed);
  }

  const crimsonAiming = () => game.phase === 'aim' && game.currentTeam === 'red';
  const crimsonSliding = () => game.phase === 'sliding' && game.currentTeam === 'red';

  canvas.addEventListener('pointerdown', (event) => {
    game.sound.unlock();
    if (crimsonSliding()) {
      gesture.brushing = true;
      game.setSweeping(true);
    } else if (crimsonAiming()) {
      gesture.dragging = true;
      aimAt(logicalPoint(event));
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (gesture.dragging && crimsonAiming()) {
      aimAt(logicalPoint(event));
    }
  });

  function releasePointer() {
    gesture.dragging = false;
    if (gesture.brushing) {
      gesture.brushing = false;
      game.setSweeping(false);
    }
  }
  window.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointerleave', releasePointer);

  // Aim-phase key verbs, keyed by KeyboardEvent.code so layout and
  // caps-lock state never change what a key does.
  const AIM_KEYS = {
    ArrowLeft: () => game.adjustAim(-LINE_STEP, 0),
    KeyA: () => game.adjustAim(-LINE_STEP, 0),
    ArrowRight: () => game.adjustAim(LINE_STEP, 0),
    KeyD: () => game.adjustAim(LINE_STEP, 0),
    ArrowUp: () => game.adjustAim(0, WEIGHT_STEP),
    KeyW: () => game.adjustAim(0, WEIGHT_STEP),
    ArrowDown: () => game.adjustAim(0, -WEIGHT_STEP),
    KeyS: () => game.adjustAim(0, -WEIGHT_STEP),
    KeyQ: () => game.setSpin(-1),
    KeyE: () => game.setSpin(1),
    Space: () => game.playerShoot(),
    Enter: () => game.playerShoot(),
  };

  // Keys the page itself would otherwise scroll or activate with.
  const PAGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']);

  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyH' || event.code === 'KeyM') {
      if (onToggleHUD) onToggleHUD();
      return;
    }
    if (PAGE_KEYS.has(event.code)) event.preventDefault();

    if (crimsonAiming()) {
      const verb = AIM_KEYS[event.code];
      if (verb) verb();
    } else if (crimsonSliding()) {
      if (event.code === 'Space') game.setSweeping(true);
    } else if (game.phase === 'title' || game.phase === 'match_over') {
      if (event.code === 'Enter' || event.code === 'Space') game.startMatch();
    }
  });

  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') game.setSweeping(false);
  });
}
