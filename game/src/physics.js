// Ice physics for Frosthaven Curling, rewritten around three ideas:
//
// 1. Friction comes from a small lookup table keyed by speed band instead of a
//    closed-form formula. Pebbled ice grips a fast stone differently from a
//    dying one, and a table lets the tuning read like a rink report: each row
//    is "at this pace, the sheet takes this much speed away per second".
// 2. Curl is applied as a rotation of the velocity vector, not as an added
//    sideways push. Rotating keeps the speed budget honest by construction:
//    the stone can bend its line but can never gain energy from bending.
// 3. Collisions use the classic equal-mass elastic exchange along the line of
//    centres, with restitution folded into a single impulse scalar, plus a
//    tangential rub term that trades a little spin between the two stones.

import { SHEET, STONE, PHYSICS } from './constants.js';

// ---------------------------------------------------------------------------
// Small vector helpers (plain objects, no allocation in the hot loop beyond
// the pair the caller already owns).
// ---------------------------------------------------------------------------

function speedOf(stone) {
  return Math.sqrt(stone.vx * stone.vx + stone.vy * stone.vy);
}

function clamp(value, lo, hi) {
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

// ---------------------------------------------------------------------------
// Friction table. Rows are [upper speed bound, deceleration px/s^2] for an
// unswept stone. The values were tuned so a 390 px/s draw weight dies close
// to the tee and a 500 px/s takeout weight still carries through the house.
// Sweeping scales the whole column down: warm ice, longer slide.
// ---------------------------------------------------------------------------

const FRICTION_BANDS = [
  [70, 124],
  [140, 140],
  [220, 154],
  [320, 168],
  [430, 182],
  [Infinity, 198],
];

function sheetDeceleration(speed, sweeping) {
  let decel = FRICTION_BANDS[FRICTION_BANDS.length - 1][1];
  for (const [bound, value] of FRICTION_BANDS) {
    if (speed <= bound) {
      decel = value;
      break;
    }
  }
  // Blend the table with the constants file so difficulty tuning in one
  // place still moves the whole sheet: PHYSICS.baseFriction is the anchor
  // the table was built around (118), so scale relative to it.
  const anchored = decel * (PHYSICS.baseFriction / 118);
  return sweeping ? anchored * PHYSICS.sweepFrictionMult : anchored;
}

// Curl rate in radians of heading change per second. A fresh stone barely
// bends; as it bleeds pace the handle takes over and the line curls late,
// which is the whole drama of the sport. The profile below rises as speed
// falls, then flattens so a dying stone does not hook sideways absurdly.
function curlRate(speed, spin, sweeping) {
  const grip = clamp(210 / Math.max(speed, 46), 0.32, 2.35);
  const rate = spin * 0.021 * PHYSICS.curlStrength * grip * 0.09;
  return sweeping ? rate * PHYSICS.sweepCurlMult : rate;
}

// Advance one stone by dt. Returns true while the stone is still travelling
// fast enough to matter. Stones at or below the stop threshold are parked:
// velocity and handle rotation zeroed so nothing creeps after the call.
export function stepStoneMotion(stone, dt, isSweeping) {
  if (stone.removed) return false;

  const speed = speedOf(stone);
  if (speed <= STONE.stopSpeed) {
    stone.vx = 0;
    stone.vy = 0;
    stone.omega = 0;
    return false;
  }

  // Bleed speed first, then bend the heading of what remains.
  const decel = sheetDeceleration(speed, isSweeping);
  const nextSpeed = Math.max(0, speed - decel * dt);

  const heading = Math.atan2(stone.vy, stone.vx);
  // Screen coordinates: y grows downward and deliveries travel up-sheet.
  // A clockwise handle (+1) must bend the stone toward screen right, which
  // is a positive heading change when travelling up (heading near -PI/2).
  const bent = heading + curlRate(speed, stone.spin, isSweeping) * dt;

  stone.vx = Math.cos(bent) * nextSpeed;
  stone.vy = Math.sin(bent) * nextSpeed;
  stone.x += stone.vx * dt;
  stone.y += stone.vy * dt;

  // Handle spin visual: fast stones turn lazily, slow stones show the grip.
  stone.omega = stone.spin * (0.9 + 2.9 * (1 - nextSpeed / STONE.maxSpeed));
  stone.angle += stone.omega * dt;

  if (nextSpeed <= STONE.stopSpeed) {
    stone.vx = 0;
    stone.vy = 0;
    stone.omega = 0;
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Collisions. Every pair is tested; with at most twelve stones on the sheet
// the quadratic loop is cheaper than any spatial index bookkeeping.
// ---------------------------------------------------------------------------

export function resolveStoneCollisions(stones, onImpact) {
  const diameter = STONE.radius * 2;
  const diameterSq = diameter * diameter;

  for (let i = 0; i < stones.length; i += 1) {
    const a = stones[i];
    if (a.removed) continue;
    for (let j = i + 1; j < stones.length; j += 1) {
      const b = stones[j];
      if (b.removed) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      if (distSq >= diameterSq || distSq < 1e-6) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;

      // Positional correction: split the overlap evenly so neither stone
      // appears to shove the other through the ice. A hair over half keeps
      // resting contacts from re-triggering every substep.
      const push = ((diameter - dist) / 2) * 1.01;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;

      // Overlap correction alone must never shove a stone that was resting
      // in play across a sideline or the back line: clamp both stones back
      // inside the playing bounds after separating them. (A stone struck
      // hard enough to leave still leaves under its own velocity next
      // slice; this only stops the positional fix from doing it for free.)
      for (const s of [a, b]) {
        s.x = clamp(s.x, SHEET.x + STONE.radius, SHEET.x + SHEET.w - STONE.radius);
        s.y = Math.max(s.y, SHEET.backLineY - STONE.radius);
      }

      // Closing speed along the line of centres. Separating pairs keep
      // their velocities; only the overlap correction above applies.
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing <= 0) continue;

      // Equal masses: each stone trades (1 + e) / 2 of the closing speed.
      const exchange = (closing * (1 + STONE.restitution)) / 2;
      a.vx -= exchange * nx;
      a.vy -= exchange * ny;
      b.vx += exchange * nx;
      b.vy += exchange * ny;

      // Granite rub: tangential relative motion twists both handles a
      // little, the struck stone taking the larger share.
      const tx = -ny;
      const ty = nx;
      const rub = clamp(((a.vx - b.vx) * tx + (a.vy - b.vy) * ty) * 0.0016, -0.35, 0.35);
      a.spin = clamp(a.spin - rub * 0.45, -1.25, 1.25);
      b.spin = clamp(b.spin + rub * 0.7, -1.25, 1.25);

      if (onImpact) {
        onImpact((a.x + b.x) / 2, (a.y + b.y) / 2, closing, a, b);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Sheet geography predicates.
// ---------------------------------------------------------------------------

export function isStoneOutOfPlay(stone) {
  const margin = STONE.radius;
  if (stone.x < SHEET.x + margin) return true;
  if (stone.x > SHEET.x + SHEET.w - margin) return true;
  if (stone.y + margin < SHEET.backLineY) return true;
  if (stone.y > SHEET.hackY + 44) return true;
  return false;
}

export function distanceToButton(stone) {
  const dx = stone.x - SHEET.centerX;
  const dy = stone.y - SHEET.teeY;
  return Math.sqrt(dx * dx + dy * dy);
}

export function isStoneInHouse(stone) {
  if (stone.removed) return false;
  // A stone counts when any part of it touches the twelve-foot ring.
  return distanceToButton(stone) <= SHEET.r12 + STONE.radius;
}

export function isInFreeGuardZone(stone) {
  if (stone.removed) return false;
  const betweenLines = stone.y <= SHEET.fgzBottomY && stone.y >= SHEET.teeY;
  return betweenLines && !isStoneInHouse(stone);
}

// ---------------------------------------------------------------------------
// Trajectory forecast for the aim guide. Runs the very same integrator the
// live stone uses, on a ghost stone, so the dotted line cannot promise a
// resting place the physics would not deliver. Points are sampled sparsely
// for the dashed rendering; the endpoint is always exact.
// ---------------------------------------------------------------------------

export function predictTrajectory(aimAngle, speed, spin, sweep = false, maxSteps = 560) {
  const ghost = {
    x: SHEET.centerX,
    y: SHEET.hackY,
    vx: Math.sin(aimAngle) * speed,
    vy: -Math.cos(aimAngle) * speed,
    spin,
    omega: 0,
    angle: 0,
    removed: false,
  };

  const points = [{ x: ghost.x, y: ghost.y }];
  for (let step = 0; step < maxSteps; step += 1) {
    // Same sweeping window the live stone gets in game.js: after the
    // delivery hog line, and only until the house approach at teeY - 40.
    const sweepingNow = sweep && ghost.y < SHEET.hogDeliveryY && ghost.y > SHEET.teeY - 40;
    const travelling = stepStoneMotion(ghost, PHYSICS.dt, sweepingNow);
    if (step % 5 === 4) points.push({ x: ghost.x, y: ghost.y });
    if (!travelling || isStoneOutOfPlay(ghost)) break;
  }
  points.push({ x: ghost.x, y: ghost.y });
  return { points, endX: ghost.x, endY: ghost.y };
}

// ---------------------------------------------------------------------------
// Scoring: the team owning the stone nearest the button scores one for each
// of its stones that sits closer than the opponent's best. A blank house
// scores nobody and the hammer stays put (handled by the match logic).
// ---------------------------------------------------------------------------

export function scoreEnd(stones) {
  const ranked = stones
    .filter((stone) => isStoneInHouse(stone))
    .map((stone) => ({ stone, dist: distanceToButton(stone) }))
    .sort((p, q) => p.dist - q.dist);

  if (ranked.length === 0) {
    return { team: null, points: 0, scoringStones: [] };
  }

  const holder = ranked[0].stone.team;
  const scoringStones = [];
  for (const entry of ranked) {
    if (entry.stone.team !== holder) break;
    scoringStones.push(entry.stone);
  }
  return { team: holder, points: scoringStones.length, scoringStones };
}
