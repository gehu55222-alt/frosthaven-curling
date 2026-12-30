// Pointer + keyboard controls.
//
// Pointer: drag on the sheet to aim, press-and-hold while your stone slides
// to sweep. Keyboard mirrors both, plus H/M for the HUD. All game rules
// (whose turn, which phase) are enforced by the game object itself; this
// module only translates events into game calls.

import { VIEW, SHEET, STONE } from './constants.js';

// Aim nudges per key press.
const ANGLE_STEP = 0.015;
const SPEED_STEP = 12;
// Drag geometry: how far up the sheet the cursor sits maps onto throw weight.
const DRAG_FLOOR = 120;
const DRAG_RANGE = 410;
const MIN_DRAG_RISE = 30;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

// Keys the page must not scroll / activate buttons for.
const SWALLOWED_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']);

// While aiming: code -> action. Throwing is handled separately because it
// shares Space with sweeping and match-start.
const AIM_KEYS = {
  ArrowLeft: (game) => game.adjustAim(-ANGLE_STEP, 0),
  KeyA: (game) => game.adjustAim(-ANGLE_STEP, 0),
  ArrowRight: (game) => game.adjustAim(ANGLE_STEP, 0),
  KeyD: (game) => game.adjustAim(ANGLE_STEP, 0),
  ArrowUp: (game) => game.adjustAim(0, SPEED_STEP),
  KeyW: (game) => game.adjustAim(0, SPEED_STEP),
  ArrowDown: (game) => game.adjustAim(0, -SPEED_STEP),
  KeyS: (game) => game.adjustAim(0, -SPEED_STEP),
  KeyQ: (game) => game.setSpin(-1),
  KeyE: (game) => game.setSpin(1),
};

export function bindInputs(canvas, game, onToggleHUD) {
  // Two distinct press gestures share the pointer: aiming drags, and
  // hold-to-sweep during a slide. Track them separately so releasing one
  // never cancels the other.
  let aiming = false;
  let sweepHeld = false;

  const playerTurn = () => game.currentTeam === 'red';

  function toLogical(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((evt.clientX - rect.left) / rect.width) * VIEW.width,
      y: ((evt.clientY - rect.top) / rect.height) * VIEW.height,
    };
  }

  function aimAt(point) {
    const dx = point.x - SHEET.centerX;
    const rise = SHEET.hackY - point.y;
    if (rise < MIN_DRAG_RISE) return; // too close to the hack to read intent
    const angle = Math.atan2(dx, rise);
    const weight = clamp01((Math.hypot(dx, rise) - DRAG_FLOOR) / DRAG_RANGE);
    game.setAim(angle, STONE.minSpeed + weight * (STONE.maxSpeed - STONE.minSpeed));
  }

  canvas.addEventListener('pointerdown', (evt) => {
    game.sound.unlock();
    if (!playerTurn()) return;
    if (game.phase === 'sliding') {
      sweepHeld = true;
      game.setSweeping(true);
    } else if (game.phase === 'aim') {
      aiming = true;
      aimAt(toLogical(evt));
    }
  });

  canvas.addEventListener('pointermove', (evt) => {
    if (aiming && playerTurn() && game.phase === 'aim') aimAt(toLogical(evt));
  });

  function releasePointer() {
    aiming = false;
    if (sweepHeld) {
      sweepHeld = false;
      game.setSweeping(false);
    }
  }
  window.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointerleave', releasePointer);

  window.addEventListener('keydown', (evt) => {
    if (evt.code === 'KeyH' || evt.code === 'KeyM') {
      onToggleHUD?.();
      return;
    }
    if (SWALLOWED_KEYS.has(evt.code)) evt.preventDefault();

    const throwKey = evt.code === 'Space' || evt.code === 'Enter';
    if (game.phase === 'aim' && playerTurn()) {
      if (throwKey) game.playerShoot();
      else AIM_KEYS[evt.code]?.(game);
    } else if (game.phase === 'sliding' && playerTurn()) {
      if (evt.code === 'Space') game.setSweeping(true);
    } else if (game.phase === 'title' || game.phase === 'match_over') {
      if (throwKey) game.startMatch();
    }
  });

  window.addEventListener('keyup', (evt) => {
    if (evt.code === 'Space') game.setSweeping(false);
  });
}
