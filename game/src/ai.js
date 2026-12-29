// The Amber skip: a small search over shot families, judged by simulation.
//
// The skip thinks the way a club curler calls a shot. First it names the
// families worth considering given the house as it stands — draws to the
// button, takeouts on the opponent's counters, a guard when the front is
// empty, a freeze when a friendly stone already sits shot. Each family
// proposes a handful of concrete deliveries (line, weight, handle). Every
// proposal is then played out on a cloned sheet with the real physics, and
// the resting position is graded by a positional evaluator. The best grade
// wins, and difficulty only enters at the very end as execution error: a
// club skip calls the same shot as a champion, just throws it worse.

import { SHEET, STONE, PHYSICS } from './constants.js';
import {
  stepStoneMotion,
  resolveStoneCollisions,
  isStoneOutOfPlay,
  distanceToButton,
  isStoneInHouse,
  scoreEnd,
} from './physics.js';

// ---------------------------------------------------------------------------
// Board cloning and forward simulation.
// ---------------------------------------------------------------------------

function snapshot(stones) {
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

function playOut(existing, team, angle, speed, spin) {
  const stones = snapshot(existing);
  stones.push({
    id: -1,
    team,
    x: SHEET.centerX,
    y: SHEET.hackY,
    vx: Math.sin(angle) * speed,
    vy: -Math.cos(angle) * speed,
    spin,
    omega: 0,
    angle: 0,
    removed: false,
  });

  // 620 substeps at 120 Hz is a little over five seconds of slide, longer
  // than any legal delivery needs to come to rest.
  for (let tick = 0; tick < 620; tick += 1) {
    let moving = false;
    for (const stone of stones) {
      if (stone.removed) continue;
      if (stepStoneMotion(stone, PHYSICS.dt, false)) moving = true;
      if (isStoneOutOfPlay(stone)) stone.removed = true;
    }
    resolveStoneCollisions(stones, null);
    if (!moving) break;
  }
  return stones;
}

// ---------------------------------------------------------------------------
// Positional evaluation, in arbitrary "skip points". Scoring stones dominate,
// then proximity value decays with distance from the button, then shape
// bonuses for the stones that make the next shot easier: a centre guard in
// front of a counter, a stone buried on the button, an opponent stone left
// frozen where it cannot be removed cleanly.
// ---------------------------------------------------------------------------

function gradePosition(stones, aiTeam) {
  const foe = aiTeam === 'yellow' ? 'red' : 'yellow';
  const standing = scoreEnd(stones);
  let grade = 0;

  if (standing.team === aiTeam) grade += standing.points * 130;
  if (standing.team === foe) grade -= standing.points * 145;

  for (const stone of stones) {
    if (stone.removed) continue;
    const dist = distanceToButton(stone);
    const proximity = Math.max(0, 175 - dist) * 0.62;

    if (stone.team === aiTeam) {
      grade += proximity;
      if (dist <= SHEET.rButton + STONE.radius) grade += 34;
      else if (dist <= SHEET.r4) grade += 24;
      const guarding =
        !isStoneInHouse(stone) &&
        stone.y > SHEET.teeY + 40 &&
        stone.y < SHEET.hogHouseY - 10 &&
        Math.abs(stone.x - SHEET.centerX) < 54;
      if (guarding) grade += 17;
      // A stone behind the tee is hard to remove without giving up the
      // back of the house, so it earns a small shelter premium.
      if (isStoneInHouse(stone) && stone.y < SHEET.teeY - 18) grade += 9;
    } else {
      grade -= proximity * 0.96;
      if (dist <= SHEET.r4) grade -= 20;
    }
  }
  return grade;
}

// ---------------------------------------------------------------------------
// Shot families. Each generator yields { type, angle, speed, spin } rows.
// Angles are solved from geometry: aim at a target point, then offset the
// line against the handle so the curl brings the stone back onto it.
// ---------------------------------------------------------------------------

function lineTo(targetX, targetY, spin, curlAllowance) {
  const dx = targetX - SHEET.centerX - spin * curlAllowance;
  const dy = SHEET.hackY - targetY;
  return Math.atan2(dx, dy);
}

function* drawFamily() {
  const targets = [
    [SHEET.centerX, SHEET.teeY],
    [SHEET.centerX - 30, SHEET.teeY + 14],
    [SHEET.centerX + 30, SHEET.teeY + 14],
    [SHEET.centerX - 12, SHEET.teeY - 26],
    [SHEET.centerX + 12, SHEET.teeY - 26],
  ];
  for (const [tx, ty] of targets) {
    for (const spin of [-1, 1]) {
      const angle = lineTo(tx, ty, spin, 54);
      yield { type: 'DRAW', angle, speed: 392, spin };
      yield { type: 'DRAW', angle: angle + spin * 0.014, speed: 379, spin };
      yield { type: 'DRAW', angle: angle - spin * 0.01, speed: 404, spin };
    }
  }
}

function* takeoutFamily(stones, foe) {
  const counters = stones
    .filter((s) => !s.removed && s.team === foe && isStoneInHouse(s))
    .sort((a, b) => distanceToButton(a) - distanceToButton(b))
    .slice(0, 3);
  for (const target of counters) {
    for (const spin of [-1, 1]) {
      const angle = lineTo(target.x, target.y, spin, 16);
      yield { type: 'TAKEOUT', angle, speed: 488, spin };
      yield { type: 'TAKEOUT', angle: angle - spin * 0.011, speed: 518, spin };
      // Peel weight: clear the stone and roll out, conceding nothing.
      yield { type: 'TAKEOUT', angle: angle + spin * 0.008, speed: 536, spin };
    }
  }
}

function* guardFamily(stones) {
  const live = stones.filter((s) => !s.removed).length;
  if (live >= 5) return;
  yield { type: 'GUARD', angle: -0.05, speed: 330, spin: 1 };
  yield { type: 'GUARD', angle: 0.05, speed: 330, spin: -1 };
  yield { type: 'GUARD', angle: -0.018, speed: 344, spin: 1 };
  yield { type: 'GUARD', angle: 0.018, speed: 344, spin: -1 };
}

function* freezeFamily(stones, aiTeam) {
  const friendly = stones
    .filter((s) => !s.removed && s.team === aiTeam && isStoneInHouse(s))
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  if (friendly.length === 0) return;
  const anchor = friendly[0];
  for (const spin of [-1, 1]) {
    const angle = lineTo(anchor.x, anchor.y + STONE.radius * 2, spin, 40);
    yield { type: 'FREEZE', angle, speed: 384, spin };
  }
}

// ---------------------------------------------------------------------------
// Difficulty is execution error, applied after the search: the same called
// shot, thrown with a shakier hand at club level.
// ---------------------------------------------------------------------------

const EXECUTION_ERROR = {
  club: { angle: 0.033, speed: 27 },
  provincial: { angle: 0.016, speed: 12 },
  championship: { angle: 0.007, speed: 5 },
};

function clampShot(shot) {
  return {
    ...shot,
    angle: Math.max(-0.42, Math.min(0.42, shot.angle)),
    speed: Math.max(STONE.minSpeed, Math.min(STONE.maxSpeed, shot.speed)),
  };
}

export function chooseAIShot(stones, aiTeam, difficulty = 'provincial') {
  const foe = aiTeam === 'yellow' ? 'red' : 'yellow';

  const proposals = [
    ...drawFamily(),
    ...takeoutFamily(stones, foe),
    ...guardFamily(stones),
    ...freezeFamily(stones, aiTeam),
  ];

  let called = clampShot(proposals[0]);
  let calledGrade = -Infinity;
  for (const raw of proposals) {
    const shot = clampShot(raw);
    const resting = playOut(stones, aiTeam, shot.angle, shot.speed, shot.spin);
    const grade = gradePosition(resting, aiTeam);
    if (grade > calledGrade) {
      calledGrade = grade;
      called = shot;
    }
  }

  const error = EXECUTION_ERROR[difficulty] || EXECUTION_ERROR.provincial;
  const wobble = (span) => (Math.random() * 2 - 1) * span;

  return {
    type: called.type,
    aimAngle: Math.max(-0.42, Math.min(0.42, called.angle + wobble(error.angle))),
    speed: Math.max(
      STONE.minSpeed,
      Math.min(STONE.maxSpeed, called.speed + wobble(error.speed)),
    ),
    spin: called.spin,
    // playOut() simulates every proposal unswept, so execution must match
    // the simulation that graded the shot: no sweeping, at any difficulty.
    // (Sweeping a championship draw here would carry it past the resting
    // place the skip actually chose.)
    sweep: false,
  };
}
