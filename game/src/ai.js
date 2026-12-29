// Strategic AI Skip that simulates candidate shots (Draws, Guards, Takeouts)
// and picks the strongest shot weighted by difficulty tier.

import { SHEET, STONE, PHYSICS } from './constants.js';
import {
  stepStoneMotion,
  resolveStoneCollisions,
  isStoneOutOfPlay,
  distanceToButton,
  isStoneInHouse,
  scoreEnd,
} from './physics.js';

function cloneStones(stones) {
  return stones.map((s) => ({
    id: s.id,
    team: s.team,
    x: s.x,
    y: s.y,
    vx: 0,
    vy: 0,
    spin: s.spin,
    omega: 0,
    angle: s.angle,
    removed: s.removed,
  }));
}

function simulateShot(existingStones, team, aimAngle, speed, spin) {
  const stones = cloneStones(existingStones);
  const shooter = {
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
  stones.push(shooter);

  const dt = PHYSICS.dt;
  for (let step = 0; step < 620; step++) {
    let anyMoving = false;
    for (const s of stones) {
      if (s.removed) continue;
      if (stepStoneMotion(s, dt, false)) anyMoving = true;
      if (isStoneOutOfPlay(s)) s.removed = true;
    }
    resolveStoneCollisions(stones, null);
    if (!anyMoving) break;
  }

  return stones;
}

function evaluateBoard(stones, aiTeam) {
  const oppTeam = aiTeam === 'yellow' ? 'red' : 'yellow';
  const result = scoreEnd(stones);
  let score = 0;

  if (result.team === aiTeam) {
    score += result.points * 120;
  } else if (result.team === oppTeam) {
    score -= result.points * 135;
  }

  for (const s of stones) {
    if (s.removed) continue;
    const d = distanceToButton(s);
    const value = Math.max(0, 165 - d) * 0.65;
    if (s.team === aiTeam) {
      score += value;
      // Reward stones resting cleanly in the button / 4-foot ring
      if (d <= SHEET.r4) score += 26;
      // Reward center guard when protecting a scoring stone
      if (!isStoneInHouse(s) && s.y > SHEET.teeY + 35 && s.y < SHEET.hogHouseY - 12 && Math.abs(s.x - SHEET.centerX) < 58) {
        score += 18;
      }
    } else {
      score -= value * 0.95;
    }
  }
  return score;
}

export function chooseAIShot(stones, aiTeam, difficulty = 'provincial') {
  const oppTeam = aiTeam === 'yellow' ? 'red' : 'yellow';
  const oppInHouse = stones
    .filter((s) => !s.removed && s.team === oppTeam && isStoneInHouse(s))
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));

  const candidates = [];

  // 1) Draw candidates targeting button and slight offsets around it
  const drawTargets = [
    { x: SHEET.centerX, y: SHEET.teeY },
    { x: SHEET.centerX - 28, y: SHEET.teeY + 12 },
    { x: SHEET.centerX + 28, y: SHEET.teeY + 12 },
    { x: SHEET.centerX, y: SHEET.teeY - 22 },
  ];
  for (const tgt of drawTargets) {
    for (const spin of [-1, 1]) {
      const dx = tgt.x - SHEET.centerX - spin * 56;
      const dy = tgt.y - SHEET.hackY;
      const angle = Math.atan2(dx, -dy);
      candidates.push({ type: 'DRAW', angle, speed: 390, spin });
      candidates.push({ type: 'DRAW', angle: angle + spin * 0.015, speed: 378, spin });
    }
  }

  // 2) Takeout candidates against opponent's closest stones in house
  for (const target of oppInHouse.slice(0, 2)) {
    for (const spin of [-1, 1]) {
      const dx = target.x - SHEET.centerX - spin * 18;
      const dy = target.y - SHEET.hackY;
      const angle = Math.atan2(dx, -dy);
      candidates.push({ type: 'TAKEOUT', angle, speed: 485, spin });
      candidates.push({ type: 'TAKEOUT', angle: angle - spin * 0.012, speed: 515, spin });
    }
  }

  // 3) Strategic guard candidate when we have few stones
  if (stones.filter((s) => !s.removed).length < 4) {
    candidates.push({ type: 'GUARD', angle: -0.045, speed: 332, spin: 1 });
    candidates.push({ type: 'GUARD', angle: 0.045, speed: 332, spin: -1 });
  }

  // Score every candidate via deterministic forward simulation
  let best = candidates[0];
  let bestScore = -Infinity;

  for (const c of candidates) {
    const clampedAngle = Math.max(-0.42, Math.min(0.42, c.angle));
    const clampedSpeed = Math.max(STONE.minSpeed, Math.min(STONE.maxSpeed, c.speed));
    const simResult = simulateShot(stones, aiTeam, clampedAngle, clampedSpeed, c.spin);
    const val = evaluateBoard(simResult, aiTeam);
    if (val > bestScore) {
      bestScore = val;
      best = { ...c, angle: clampedAngle, speed: clampedSpeed };
    }
  }

  // Apply realistic human-like execution jitter according to difficulty tier
  const jitterMap = {
    club: { angle: 0.032, speed: 26 },
    provincial: { angle: 0.016, speed: 12 },
    championship: { angle: 0.007, speed: 5 },
  };
  const j = jitterMap[difficulty] || jitterMap.provincial;

  return {
    type: best.type,
    aimAngle: Math.max(-0.42, Math.min(0.42, best.angle + (Math.random() * 2 - 1) * j.angle)),
    speed: Math.max(STONE.minSpeed, Math.min(STONE.maxSpeed, best.speed + (Math.random() * 2 - 1) * j.speed)),
    spin: best.spin,
    sweep: best.type === 'DRAW' && difficulty === 'championship',
  };
}
