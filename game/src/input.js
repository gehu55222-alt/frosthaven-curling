// Input controller: mouse aiming/dragging/sweeping + crisp keyboard controls.

import { VIEW, SHEET, STONE } from './constants.js';

export function bindInputs(canvas, game, onToggleHUD) {
  let isDragging = false;
  let pointerDownOnSlide = false;

  const toLogical = (evt) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((evt.clientX - rect.left) / rect.width) * VIEW.width,
      y: ((evt.clientY - rect.top) / rect.height) * VIEW.height,
    };
  };

  const updateAimFromPoint = (pt) => {
    const dx = pt.x - SHEET.centerX;
    const dy = SHEET.hackY - pt.y;
    if (dy < 30) return;
    const angle = Math.atan2(dx, dy);
    // Map cursor distance up the ice directly to comfortable delivery speed
    const dist = Math.hypot(dx, dy);
    const ratio = Math.max(0, Math.min(1, (dist - 120) / 410));
    const speed = STONE.minSpeed + ratio * (STONE.maxSpeed - STONE.minSpeed);
    game.setAim(angle, speed);
  };

  canvas.addEventListener('pointerdown', (evt) => {
    game.sound.unlock();
    if (game.phase === 'sliding' && game.currentTeam === 'red') {
      pointerDownOnSlide = true;
      game.setSweeping(true);
      return;
    }
    if (game.phase === 'aim' && game.currentTeam === 'red') {
      isDragging = true;
      updateAimFromPoint(toLogical(evt));
    }
  });

  canvas.addEventListener('pointermove', (evt) => {
    if (isDragging && game.phase === 'aim' && game.currentTeam === 'red') {
      updateAimFromPoint(toLogical(evt));
    }
  });

  const endPointer = () => {
    isDragging = false;
    if (pointerDownOnSlide) {
      pointerDownOnSlide = false;
      game.setSweeping(false);
    }
  };
  window.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointerleave', endPointer);

  window.addEventListener('keydown', (evt) => {
    if (evt.code === 'KeyH' || evt.code === 'KeyM') {
      if (onToggleHUD) onToggleHUD();
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(evt.code)) {
      evt.preventDefault();
    }

    if (game.phase === 'aim' && game.currentTeam === 'red') {
      if (evt.code === 'ArrowLeft' || evt.code === 'KeyA') game.adjustAim(-0.015, 0);
      if (evt.code === 'ArrowRight' || evt.code === 'KeyD') game.adjustAim(0.015, 0);
      if (evt.code === 'ArrowUp' || evt.code === 'KeyW') game.adjustAim(0, 12);
      if (evt.code === 'ArrowDown' || evt.code === 'KeyS') game.adjustAim(0, -12);
      if (evt.code === 'KeyQ') game.setSpin(-1);
      if (evt.code === 'KeyE') game.setSpin(1);
      if (evt.code === 'Space' || evt.code === 'Enter') game.playerShoot();
    } else if (game.phase === 'sliding' && game.currentTeam === 'red') {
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
