// Frosthaven Curling v4.1 — the AI skip.
// Rather than scripted replies, the skip thinks like a curler: it lists the
// sensible shot classes for the current house (draw, guard, freeze, takeout,
// hit-and-roll, double takeout), plays each one out in the real physics
// engine, grades the resulting board, and calls the best. Difficulty does
// not change the thinking — it changes how cleanly the called shot is thrown.

import { SHEET, STONE, PHYSICS } from './constants.js';
import {
  stepStoneMotion,
  resolveStoneCollisions,
  isStoneOutOfPlay,
  distanceToButton,
  isStoneInHouse,
  scoreEnd,
} from './physics.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const otherTeam = (team) => (team === 'yellow' ? 'red' : 'yellow');

// A resting copy of the board, so candidate shots never disturb the real one.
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

// Play one candidate delivery to rest on the snapshot and return the board.
function playOutCandidate(existingStones, team, aimAngle, speed, spin, sweep = false) {
  const board = snapshotBoard(existingStones);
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
  board.push(delivered);

  for (let tick = 0; tick < 620; tick++) {
    // Model the sweepers working the delivered stone through the same
    // window the player gets: after the hog line, before the house.
    const sweepingNow =
      sweep && !delivered.removed && delivered.y < SHEET.hogDeliveryY && delivered.y > SHEET.teeY - 40;
    for (const stone of board) {
      if (stone.removed) continue;
      stepStoneMotion(stone, PHYSICS.dt, sweepingNow && stone === delivered);
      if (isStoneOutOfPlay(stone)) stone.removed = true;
    }
    resolveStoneCollisions(board, null);
    const anythingMoving = board.some(
      (stone) => !stone.removed && Math.hypot(stone.vx, stone.vy) > STONE.stopSpeed,
    );
    if (!anythingMoving) break;
  }
  return board;
}

// How much the AI likes a finished board. Actual points dominate, then
// proximity to the button for both sides, with small bonuses for sitting
// deep in the rings or guarding the centre channel.
function gradeBoard(stones, aiTeam, shotType) {
  const opponent = otherTeam(aiTeam);
  const counted = scoreEnd(stones);
  let grade = 0;

  if (counted.team === aiTeam) grade += counted.points * 125;
  else if (counted.team === opponent) grade -= counted.points * 140;

  for (const stone of stones) {
    if (stone.removed) continue;
    const dist = distanceToButton(stone);
    const proximityValue = Math.max(0, 170 - dist) * 0.65;
    if (stone.team === aiTeam) {
      grade += proximityValue;
      if (dist <= SHEET.r4) grade += 28;
      if (dist <= SHEET.rButton + 4) grade += 16;
      const guardingCentre =
        !isStoneInHouse(stone) &&
        stone.y > SHEET.teeY + 35 &&
        stone.y < SHEET.hogHouseY - 12 &&
        Math.abs(stone.x - SHEET.centerX) < 58;
      if (guardingCentre) grade += 18;
    } else {
      grade -= proximityValue * 0.96;
    }
  }

  // A whisper of preference for the fancier call when boards tie.
  if (shotType === 'DOUBLE_TAKEOUT' || shotType === 'HIT_AND_ROLL') grade += 4;
  return grade;
}

// Aim angle that lands a curling stone on (targetX, targetY): start the
// stone up-ice of the target by roughly the amount its curl will bring it
// back, then point from the hack at that offset line.
function angleToward(targetX, targetY, spin, curlAllowance) {
  const offsetX = targetX - SHEET.centerX - spin * curlAllowance;
  const upIce = targetY - SHEET.hackY;
  return Math.atan2(offsetX, -upIce);
}

// Build the shortlist of shots worth simulating for this house.
function shortlistShots(stones, aiTeam, difficulty) {
  const opponent = otherTeam(aiTeam);
  const opponentInHouse = stones
    .filter((stone) => !stone.removed && stone.team === opponent && isStoneInHouse(stone))
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  const stonesInPlay = stones.filter((stone) => !stone.removed).length;
  const candidates = [];
  const add = (type, angle, speed, spin, sweep = false) =>
    candidates.push({ type, angle, speed, spin, sweep });

  // Draws: the button itself and three nearby resting spots, both turns.
  // Championship skips also try a swept, softer-weight version.
  const drawSpots = [
    { x: SHEET.centerX, y: SHEET.teeY },
    { x: SHEET.centerX - 28, y: SHEET.teeY + 12 },
    { x: SHEET.centerX + 28, y: SHEET.teeY + 12 },
    { x: SHEET.centerX, y: SHEET.teeY - 22 },
  ];
  for (const spot of drawSpots) {
    for (const spin of [-1, 1]) {
      const angle = angleToward(spot.x, spot.y, spin, 57);
      add('DRAW', angle, 370, spin);
      if (difficulty === 'championship') {
        add('DRAW', angle + spin * 0.014, 344, spin, true);
      }
    }
  }

  // Freeze: nestle softly right in front of the opponent's shot stone.
  if (opponentInHouse.length > 0) {
    const shotStone = opponentInHouse[0];
    for (const spin of [-1, 1]) {
      const angle = angleToward(shotStone.x, shotStone.y + STONE.radius * 2.15, spin, 48);
      add('FREEZE', angle, 358, spin);
    }
  }

  // Takeouts at the two most dangerous opponent stones, at two weights,
  // plus a hit-and-roll that clips the stone and rolls toward the four-foot.
  for (const target of opponentInHouse.slice(0, 2)) {
    for (const spin of [-1, 1]) {
      const angle = angleToward(target.x, target.y, spin, 18);
      add('TAKEOUT', angle, 495, spin);
      add('TAKEOUT', angle - spin * 0.012, 520, spin);
      const rollOffset = target.x < SHEET.centerX ? -0.022 : 0.022;
      add('HIT_AND_ROLL', angle + rollOffset, 455, spin);
    }
  }

  // Double takeout, only when two opponent stones sit close enough that
  // one hit through their midpoint can clear both.
  if (opponentInHouse.length >= 2) {
    const [nearer, farther] = opponentInHouse;
    const pairGap = Math.hypot(nearer.x - farther.x, nearer.y - farther.y);
    if (pairGap < STONE.radius * 4.5) {
      const midX = (nearer.x + farther.x) * 0.5;
      const midY = (nearer.y + farther.y) * 0.5;
      for (const spin of [-1, 1]) {
        add('DOUBLE_TAKEOUT', angleToward(midX, midY, spin, 14), 530, spin);
      }
    }
  }

  // Early in an end, a centre guard is always on the table.
  if (stonesInPlay < 4) {
    add('GUARD', -0.048, 308, 1);
    add('GUARD', 0.048, 308, -1);
  }

  return candidates;
}

// Execution error by tier: club curlers wobble, champions barely do.
const EXECUTION_JITTER = {
  club: { angle: 0.032, speed: 26 },
  provincial: { angle: 0.015, speed: 12 },
  championship: { angle: 0.006, speed: 4.5 },
};

/**
 * Choose the AI's next delivery.
 * Returns { type, aimAngle, speed, spin, sweep } ready for the game loop.
 */
export function chooseAIShot(stones, aiTeam, difficulty = 'provincial') {
  let bestCall = null;
  let bestGrade = -Infinity;

  for (const candidate of shortlistShots(stones, aiTeam, difficulty)) {
    const angle = clamp(candidate.angle, -0.42, 0.42);
    const speed = clamp(candidate.speed, STONE.minSpeed, STONE.maxSpeed);
    const finishedBoard = playOutCandidate(stones, aiTeam, angle, speed, candidate.spin, candidate.sweep);
    const grade = gradeBoard(finishedBoard, aiTeam, candidate.type);
    if (grade > bestGrade) {
      bestGrade = grade;
      bestCall = { ...candidate, angle, speed };
    }
  }

  // The call is perfect; the throw carries the tier's human error.
  const jitter = EXECUTION_JITTER[difficulty] || EXECUTION_JITTER.provincial;
  const wobble = (amount) => (Math.random() * 2 - 1) * amount;
  return {
    type: bestCall.type,
    aimAngle: clamp(bestCall.angle + wobble(jitter.angle), -0.42, 0.42),
    speed: clamp(bestCall.speed + wobble(jitter.speed), STONE.minSpeed, STONE.maxSpeed),
    spin: bestCall.spin,
    sweep: Boolean(bestCall.sweep),
  };
}
