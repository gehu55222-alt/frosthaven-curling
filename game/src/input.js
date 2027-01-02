// Frosthaven Curling v4.1 — pointer and keyboard controls.
// Dragging on the ice aims (direction from the hack, distance as weight),
// pressing while your stone slides sweeps, and the keyboard mirrors both:
// arrows/WASD trim the aim, Q/E pick the turn, Space delivers and sweeps.
// Only the human team (red) is ever driven from here; the AI throws itself.

import { VIEW, SHEET, STONE } from './constants.js';

const clamp01 = (value) => Math.max(0, Math.min(1, value));

// Keys the page must not scroll or activate buttons with.
const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']);

export function bindInputs(canvas, game, onToggleHUD) {
  let draggingAim = false;
  let holdingSweep = false;

  const humanAiming = () => game.phase === 'aim' && game.currentTeam === 'red';
  const humanSliding = () => game.phase === 'sliding' && game.currentTeam === 'red';

  // Browser pixels -> the fixed 1280x720 logical stage, whatever the
  // canvas is currently scaled to on screen.
  const toStagePoint = (evt) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((evt.clientX - rect.left) / rect.width) * VIEW.width,
      y: ((evt.clientY - rect.top) / rect.height) * VIEW.height,
    };
  };

  // Aim from a stage point: angle is the line from the hack through the
  // pointer, weight grows with how far up the ice the pointer sits.
  const aimAtPoint = (point) => {
    const sideways = point.x - SHEET.centerX;
    const upIce = SHEET.hackY - point.y;
    if (upIce < 30) return; // too close to the hack to mean anything
    const angle = Math.atan2(sideways, upIce);
    const reach = Math.hypot(sideways, upIce);
    const weightRatio = clamp01((reach - 120) / 410);
    const speed = STONE.minSpeed + weightRatio * (STONE.maxSpeed - STONE.minSpeed);
    game.setAim(angle, speed);
  };

  canvas.addEventListener('pointerdown', (evt) => {
    game.sound.unlock(); // first gesture is our chance to start audio
    if (humanSliding()) {
      holdingSweep = true;
      game.setSweeping(true);
      return;
    }
    if (humanAiming()) {
      draggingAim = true;
      aimAtPoint(toStagePoint(evt));
    }
  });

  canvas.addEventListener('pointermove', (evt) => {
    if (draggingAim && humanAiming()) {
      aimAtPoint(toStagePoint(evt));
    }
  });

  const releasePointer = () => {
    draggingAim = false;
    if (holdingSweep) {
      holdingSweep = false;
      game.setSweeping(false);
    }
  };
  window.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointerleave', releasePointer);

  window.addEventListener('keydown', (evt) => {
    // The dock toggle works in every phase.
    if (evt.code === 'KeyH' || evt.code === 'KeyM') {
      if (onToggleHUD) onToggleHUD();
      return;
    }
    if (GAME_KEYS.has(evt.code)) evt.preventDefault();

    if (humanAiming()) {
      switch (evt.code) {
        case 'ArrowLeft':
        case 'KeyA':
          game.adjustAim(-0.015, 0);
          break;
        case 'ArrowRight':
        case 'KeyD':
          game.adjustAim(0.015, 0);
          break;
        case 'ArrowUp':
        case 'KeyW':
          game.adjustAim(0, 12);
          break;
        case 'ArrowDown':
        case 'KeyS':
          game.adjustAim(0, -12);
          break;
        case 'KeyQ':
          game.setSpin(-1);
          break;
        case 'KeyE':
          game.setSpin(1);
          break;
        case 'Space':
        case 'Enter':
          game.playerShoot();
          break;
        default:
          break;
      }
    } else if (humanSliding()) {
      if (evt.code === 'Space') game.setSweeping(true);
    } else if (game.phase === 'title' || game.phase === 'match_over') {
      if (evt.code === 'Enter' || evt.code === 'Space') game.startMatch();
    }
  });

  window.addEventListener('keyup', (evt) => {
    if (evt.code === 'Space') {
      game.setSweeping(false);
    }
  });
}
