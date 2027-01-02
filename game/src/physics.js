// Frosthaven Curling v4.1 — stone physics and house measurement.
// A small deterministic engine: pebbled-ice friction that grows with speed,
// late-breaking curl (stronger as the stone slows), sweeping that both
// extends the slide and holds the line, equal-mass granite collisions, and
// the scoring helpers the game and renderer share. No rendering here.

import { SHEET, STONE, PHYSICS } from './constants.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Venue ice personality, defaulting to neutral reference ice.
function venueScales(venueMods) {
  return {
    friction: venueMods ? venueMods.frictionMult : 1.0,
    curl: venueMods ? venueMods.curlMult : 1.0,
  };
}

/**
 * Advance one stone by dt seconds.
 * Returns true while the stone is still travelling after the step.
 */
export function stepStoneMotion(stone, dt, isSweeping, venueMods = null) {
  const speed = Math.hypot(stone.vx, stone.vy);
  if (speed <= STONE.stopSpeed || stone.removed) {
    stone.vx = 0;
    stone.vy = 0;
    stone.omega = 0;
    return false;
  }

  // Heading unit vector, plus the perpendicular curl acts along.
  const headingX = stone.vx / speed;
  const headingY = stone.vy / speed;
  const sideX = -headingY;
  const sideY = headingX;

  const venue = venueScales(venueMods);
  const frictionScale = (isSweeping ? PHYSICS.sweepFrictionMult : 1.0) * venue.friction;
  const curlScale = (isSweeping ? PHYSICS.sweepCurlMult : 1.0) * venue.curl;

  // Friction first: a constant pebble term plus speed-proportional drag.
  const deceleration = (PHYSICS.baseFriction + speed * PHYSICS.speedDrag) * frictionScale;
  const slowedSpeed = Math.max(0, speed - deceleration * dt);

  // Curl bites harder late in the slide, when the stone is travelling slowly.
  const slowBoost = clamp(Math.sqrt(185 / Math.max(speed, 28)), 0.35, 2.1);
  const curlAccel = stone.spin * PHYSICS.curlStrength * slowBoost * curlScale;

  // Bend the velocity sideways, then renormalise so curl only steers the
  // stone — it never adds or removes energy on its own.
  let nextVx = headingX * slowedSpeed + sideX * curlAccel * dt;
  let nextVy = headingY * slowedSpeed + sideY * curlAccel * dt;
  const bentSpeed = Math.hypot(nextVx, nextVy);
  if (bentSpeed > 0.001) {
    const rescale = slowedSpeed / bentSpeed;
    nextVx *= rescale;
    nextVy *= rescale;
  }

  stone.vx = nextVx;
  stone.vy = nextVy;
  stone.x += nextVx * dt;
  stone.y += nextVy * dt;

  // Handle rotation follows the remaining pace of the slide.
  stone.angle += stone.omega * dt;
  stone.omega = stone.spin * (1.2 + 2.4 * (slowedSpeed / STONE.maxSpeed));

  return slowedSpeed > STONE.stopSpeed;
}

/**
 * Resolve every overlapping pair of live stones for one tick.
 * Equal masses, so the impulse splits evenly; onImpact(cx, cy, strength, a, b)
 * fires for sound/particles when the caller supplies it.
 */
export function resolveStoneCollisions(stones, onImpact) {
  const touchingDist = STONE.radius * 2;
  const touchingDistSq = touchingDist * touchingDist;
  const leftWall = SHEET.x + STONE.radius;
  const rightWall = SHEET.x + SHEET.w - STONE.radius;
  const backWall = SHEET.backLineY - STONE.radius;

  for (let i = 0; i < stones.length; i++) {
    const first = stones[i];
    if (first.removed) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const second = stones[j];
      if (second.removed) continue;

      const deltaX = second.x - first.x;
      const deltaY = second.y - first.y;
      const distSq = deltaX * deltaX + deltaY * deltaY;
      if (distSq >= touchingDistSq || distSq < 0.0001) continue;

      const dist = Math.sqrt(distSq);
      const normalX = deltaX / dist;
      const normalY = deltaY / dist;

      // Push the pair apart symmetrically (a hair past touching), then keep
      // the separated stones inside the boards and in front of the back line.
      const separation = (touchingDist - dist) * 0.505;
      first.x -= normalX * separation;
      first.y -= normalY * separation;
      second.x += normalX * separation;
      second.y += normalY * separation;
      first.x = clamp(first.x, leftWall, rightWall);
      second.x = clamp(second.x, leftWall, rightWall);
      first.y = Math.max(backWall, first.y);
      second.y = Math.max(backWall, second.y);

      // Only exchange momentum while the stones are actually closing.
      const relVx = second.vx - first.vx;
      const relVy = second.vy - first.vy;
      const closingSpeed = relVx * normalX + relVy * normalY;
      if (closingSpeed > 0) continue;

      const impulse = (-(1 + STONE.restitution) * closingSpeed) * 0.5;
      first.vx -= impulse * normalX;
      first.vy -= impulse * normalY;
      second.vx += impulse * normalX;
      second.vy += impulse * normalY;

      // A glancing hit also trades a little rotation between the handles.
      const tangentX = -normalY;
      const tangentY = normalX;
      const tangentialSlide = relVx * tangentX + relVy * tangentY;
      const spinShift = clamp(tangentialSlide * 0.002, -0.4, 0.4);
      first.spin = clamp(first.spin + spinShift * 0.4, -1.2, 1.2);
      second.spin = clamp(second.spin - spinShift * 0.6, -1.2, 1.2);

      if (onImpact) {
        onImpact(
          (first.x + second.x) * 0.5,
          (first.y + second.y) * 0.5,
          Math.abs(closingSpeed),
          first,
          second,
        );
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Sheet queries                                                       */
/* ------------------------------------------------------------------ */

// Out of play: across a side line, fully past the back line, or back
// behind the hack end of the sheet.
export function isStoneOutOfPlay(stone) {
  const leftLine = SHEET.x + STONE.radius;
  const rightLine = SHEET.x + SHEET.w - STONE.radius;
  if (stone.x < leftLine || stone.x > rightLine) return true;
  if (stone.y + STONE.radius < SHEET.backLineY) return true;
  if (stone.y > SHEET.hackY + 40) return true;
  return false;
}

export function distanceToButton(stone) {
  return Math.hypot(stone.x - SHEET.centerX, stone.y - SHEET.teeY);
}

// Counting stones only need to bite the 12-foot ring, hence + radius.
export function isStoneInHouse(stone) {
  if (stone.removed) return false;
  return distanceToButton(stone) <= SHEET.r12 + STONE.radius;
}

// Free-guard zone: between the tee line and the far hog line, outside the house.
export function isInFreeGuardZone(stone) {
  if (stone.removed) return false;
  if (stone.y > SHEET.fgzBottomY || stone.y < SHEET.teeY) return false;
  return !isStoneInHouse(stone);
}

/* ------------------------------------------------------------------ */
/* Trajectory preview (same integrator, ghost stone, no collisions)    */
/* ------------------------------------------------------------------ */

export function predictTrajectory(aimAngle, speed, spin, sweep = false, maxSteps = 560, venueMods = null) {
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
  for (let step = 0; step < maxSteps; step++) {
    // Sweeping only helps once past the delivery hog line and before the house.
    const sweepWindow = sweep && ghost.y < SHEET.hogDeliveryY && ghost.y > SHEET.teeY - 40;
    const stillMoving = stepStoneMotion(ghost, PHYSICS.dt, sweepWindow, venueMods);
    if (step % 5 === 0) points.push({ x: ghost.x, y: ghost.y });
    if (isStoneOutOfPlay(ghost) || !stillMoving) {
      points.push({ x: ghost.x, y: ghost.y });
      break;
    }
  }
  return { points, endX: ghost.x, endY: ghost.y };
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

// Live house stones paired with their distance, closest first.
function rankedHouseStones(stones) {
  return stones
    .filter((stone) => !stone.removed && isStoneInHouse(stone))
    .map((stone) => ({ stone, dist: distanceToButton(stone) }))
    .sort((a, b) => a.dist - b.dist);
}

// Standard curling count: the closest stone's team scores one per stone
// sitting closer than the opponent's best.
export function scoreEnd(stones) {
  const ranked = rankedHouseStones(stones);
  if (ranked.length === 0) {
    return { team: null, points: 0, scoringStones: [] };
  }

  const winningTeam = ranked[0].stone.team;
  const scoringStones = [];
  for (const entry of ranked) {
    if (entry.stone.team !== winningTeam) break;
    scoringStones.push(entry.stone);
  }
  return { team: winningTeam, points: scoringStones.length, scoringStones };
}

// Richer readout for the broadcast HUD: who is shot, by how many pixels,
// and exactly which stones are currently counting.
export function getHouseMeasure(stones) {
  const ranked = rankedHouseStones(stones);
  if (ranked.length === 0) {
    return { inHouse: [], closest: null, closestTeam: null, points: 0, marginPx: null, scoringIds: new Set() };
  }

  const closest = ranked[0];
  const closestTeam = closest.stone.team;
  const scoringIds = new Set();
  let opponentBestDist = null;
  let points = 0;

  for (const entry of ranked) {
    if (entry.stone.team === closestTeam && opponentBestDist === null) {
      scoringIds.add(entry.stone.id);
      points++;
    } else if (entry.stone.team !== closestTeam && opponentBestDist === null) {
      opponentBestDist = entry.dist;
    }
  }

  const marginPx = opponentBestDist !== null
    ? Math.max(0, Math.round(opponentBestDist - closest.dist))
    : null;

  return { inHouse: ranked, closest, closestTeam, points, marginPx, scoringIds };
}
