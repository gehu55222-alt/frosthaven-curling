// The AI skip.
//
// Rather than scripting replies to board states, the skip thinks the
// way a player does: it lines up a menu of plausible shots — draws to
// a few spots around the button, a freeze on the opponent's shot
// stone, takeouts and hit-and-rolls on their best two, a double when
// two of theirs sit close together, and centre guards early in the
// end — then actually throws every one of them in a headless copy of
// the physics and keeps whichever leaves the best board.
//
// Difficulty is execution error, not intelligence: club curlers miss
// their line and weight by more than championship curlers, and only
// the top tier also considers swept draw variations.

import { PHYSICS, SHEET, STONE } from './constants.js';
import {
  distanceToButton,
  isStoneInHouse,
  isStoneOutOfPlay,
  resolveStoneCollisions,
  scoreEnd,
  stepStoneMotion,
} from './physics.js';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const opponentOf = (team) => (team === 'yellow' ? 'red' : 'yellow');

// A resting copy of the board the simulation can knock around freely.
// Velocities start at zero: between shots everything is stationary.
function snapshotBoard(stones) {
  return stones.map((stone) => ({
    id: stone.id,
    team: stone.team,
    x: stone.x,
    y: stone.y,
    vx: 0,
    vy: 0,
    spin: stone.spin,
    omega: 0,
    angle: stone.angle,
    removed: stone.removed,
  }));
}

/**
 * Throw one candidate shot on a cloned board and let it settle.
 * The delivered stone gets id -1 so it can never be confused with a
 * stone already in play.  Sweeping, when the candidate calls for it,
 * applies only while the stone is in the sweepable stretch, matching
 * what a human delivery would get.
 */
function simulateDelivery(board, team, aimAngle, speed, spin, sweep = false) {
  const stones = snapshotBoard(board);
  const delivered = {
    id: -1,
    team,
    x: SHEET.centerX,
    y: SHEET.hackY,
    vx: Math.sin(aimAngle) * speed,
    vy: -Math.cos(aimAngle) * speed,
    spin,
    omega: 0,
    angle: 0,
    removed: false,
  };
  stones.push(delivered);

  for (let step = 0; step < 620; step += 1) {
    const sweepingNow =
      sweep && !delivered.removed && delivered.y < SHEET.hogDeliveryY && delivered.y > SHEET.teeY - 40;

    for (const stone of stones) {
      if (stone.removed) continue;
      stepStoneMotion(stone, PHYSICS.dt, sweepingNow && stone === delivered);
      if (isStoneOutOfPlay(stone)) stone.removed = true;
    }
    resolveStoneCollisions(stones, null);

    const anythingMoving = stones.some(
      (stone) => !stone.removed && Math.hypot(stone.vx, stone.vy) > STONE.stopSpeed,
    );
    if (!anythingMoving) break;
  }

  return stones;
}

/**
 * Grade a settled board from the AI team's point of view.
 *
 * Counting points dominate the grade, but position matters too:
 * stones near the button are worth a sliding amount (opponent stones
 * slightly discounted, so trading evenly still feels like progress),
 * with bonuses for sitting in the 4-foot, covering the button, or
 * standing as a centre guard in front of a scoring position.  Clean
 * doubles and hit-and-rolls get a small style bonus as a tie-break.
 */
function gradeBoard(stones, aiTeam, shotType) {
  const result = scoreEnd(stones);
  let grade = 0;

  if (result.team === aiTeam) grade += result.points * 125;
  else if (result.team === opponentOf(aiTeam)) grade -= result.points * 140;

  for (const stone of stones) {
    if (stone.removed) continue;
    const dist = distanceToButton(stone);
    const proximity = Math.max(0, 170 - dist) * 0.65;

    if (stone.team !== aiTeam) {
      grade -= proximity * 0.96;
      continue;
    }
    grade += proximity;
    if (dist <= SHEET.r4) grade += 28;
    if (dist <= SHEET.rButton + 4) grade += 16;
    const guardingCentre =
      !isStoneInHouse(stone) &&
      stone.y > SHEET.teeY + 35 &&
      stone.y < SHEET.hogHouseY - 12 &&
      Math.abs(stone.x - SHEET.centerX) < 58;
    if (guardingCentre) grade += 18;
  }

  if (shotType === 'DOUBLE_TAKEOUT' || shotType === 'HIT_AND_ROLL') grade += 4;
  return grade;
}

// Aim line from the hack toward a target point, pre-compensated for
// the sideways drift the chosen spin will add on the way down.
function aimAt(targetX, targetY, spin, curlAllowance) {
  const dx = targetX - SHEET.centerX - spin * curlAllowance;
  const dy = targetY - SHEET.hackY;
  return Math.atan2(dx, -dy);
}

/**
 * Pick the AI's next shot.
 *
 * Returns the shot class plus the delivery parameters the game loop
 * needs: aimAngle (radians off centre), speed, spin direction, and
 * whether the sweepers should work the stone.  The chosen line and
 * weight are then blurred by the difficulty tier's execution error.
 */
export function chooseAIShot(stones, aiTeam, difficulty = 'provincial') {
  const oppTeam = opponentOf(aiTeam);
  const oppInHouse = stones
    .filter((stone) => !stone.removed && stone.team === oppTeam && isStoneInHouse(stone))
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  const stonesInPlay = stones.filter((stone) => !stone.removed).length;

  const menu = [];
  const addShot = (type, angle, speed, spin, sweep = false) => {
    menu.push({ type, angle, speed, spin, sweep });
  };

  // Draws: the button itself and three nearby landing spots, each
  // tried with both turns.  Championship skips also weigh a lighter,
  // swept version of every draw.
  const drawSpots = [
    { x: SHEET.centerX, y: SHEET.teeY },
    { x: SHEET.centerX - 28, y: SHEET.teeY + 12 },
    { x: SHEET.centerX + 28, y: SHEET.teeY + 12 },
    { x: SHEET.centerX, y: SHEET.teeY - 22 },
  ];
  for (const spot of drawSpots) {
    for (const spin of [-1, 1]) {
      const angle = aimAt(spot.x, spot.y, spin, 57);
      addShot('DRAW', angle, 370, spin);
      if (difficulty === 'championship') {
        addShot('DRAW', angle + spin * 0.014, 344, spin, true);
      }
    }
  }

  // Freeze: come to rest touching the front of their shot stone.
  if (oppInHouse.length > 0) {
    const shotStone = oppInHouse[0];
    for (const spin of [-1, 1]) {
      const angle = aimAt(shotStone.x, shotStone.y + STONE.radius * 2.15, spin, 48);
      addShot('FREEZE', angle, 358, spin);
    }
  }

  // Weight shots at their two best stones: a firm takeout, a heavier
  // one, and an offset hit meant to roll into the 4-foot afterwards.
  for (const target of oppInHouse.slice(0, 2)) {
    for (const spin of [-1, 1]) {
      const angle = aimAt(target.x, target.y, spin, 18);
      addShot('TAKEOUT', angle, 495, spin);
      addShot('TAKEOUT', angle - spin * 0.012, 520, spin);
      const rollOffset = target.x < SHEET.centerX ? -0.022 : 0.022;
      addShot('HIT_AND_ROLL', angle + rollOffset, 455, spin);
    }
  }

  // Double: only worth lining up when their best two are close
  // enough that one stone can plausibly clear both.
  if (oppInHouse.length >= 2) {
    const [near, next] = oppInHouse;
    if (Math.hypot(near.x - next.x, near.y - next.y) < STONE.radius * 4.5) {
      const midX = (near.x + next.x) * 0.5;
      const midY = (near.y + next.y) * 0.5;
      for (const spin of [-1, 1]) {
        addShot('DOUBLE_TAKEOUT', aimAt(midX, midY, spin, 14), 530, spin);
      }
    }
  }

  // Early in the end, a centre guard is a real option; late, the
  // house is usually too busy for it to grade well anyway.
  if (stonesInPlay < 4) {
    addShot('GUARD', -0.048, 308, 1);
    addShot('GUARD', 0.048, 308, -1);
  }

  // Throw the whole menu in simulation and keep the best outcome.
  // Lines and weights are clamped to what a delivery can legally be
  // before simulating, so the winner is always directly playable.
  let chosen = menu[0];
  let chosenGrade = -Infinity;
  for (const candidate of menu) {
    const angle = clamp(candidate.angle, -0.42, 0.42);
    const speed = clamp(candidate.speed, STONE.minSpeed, STONE.maxSpeed);
    const settled = simulateDelivery(stones, aiTeam, angle, speed, candidate.spin, candidate.sweep);
    const grade = gradeBoard(settled, aiTeam, candidate.type);
    if (grade > chosenGrade) {
      chosenGrade = grade;
      chosen = { ...candidate, angle, speed };
    }
  }

  // Execution error by tier; unknown tiers play at provincial level.
  const errorByTier = {
    club: { angle: 0.032, speed: 26 },
    provincial: { angle: 0.015, speed: 12 },
    championship: { angle: 0.006, speed: 4.5 },
  };
  const error = errorByTier[difficulty] || errorByTier.provincial;
  const blur = (amount) => (Math.random() * 2 - 1) * amount;

  return {
    type: chosen.type,
    aimAngle: clamp(chosen.angle + blur(error.angle), -0.42, 0.42),
    speed: clamp(chosen.speed + blur(error.speed), STONE.minSpeed, STONE.maxSpeed),
    spin: chosen.spin,
    sweep: Boolean(chosen.sweep),
  };
}
