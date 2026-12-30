// Ice physics for Frosthaven Curling.
//
// A thrown stone is advanced in small fixed steps.  Two effects fight
// each other the whole way down the sheet: pebbled-ice friction, which
// bleeds speed (faster stones also pay a little extra drag), and the
// sideways curl that grows as the stone slows, which is what makes a
// real curling rock bend late instead of early.  Sweeping temporarily
// softens both effects, and each venue can scale them a touch, so the
// same delivery does not finish in quite the same place everywhere.
//
// Collisions are equal-mass elastic-ish impacts between discs, kept
// inside the side boards and in front of the back line.  The rest of
// the module answers the questions the scoreboard cares about: is a
// stone still live, is it counting in the house, who is shot stone,
// and by how much.

import { PHYSICS, SHEET, STONE } from './constants.js';

// Keep a number inside a closed interval.
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// Distance from a stone's centre to the button (the tee).
export function distanceToButton(stone) {
  return Math.hypot(stone.x - SHEET.centerX, stone.y - SHEET.teeY);
}

// A stone counts in the house when any part of it touches the 12-foot
// ring, so the test is centre distance against ring radius + stone radius.
export function isStoneInHouse(stone) {
  if (stone.removed) return false;
  return distanceToButton(stone) <= SHEET.r12 + STONE.radius;
}

// Live stones must stay between the boards, in front of the back line,
// and not drift back past the hack end of the sheet.
export function isStoneOutOfPlay(stone) {
  const leftEdge = SHEET.x + STONE.radius;
  const rightEdge = SHEET.x + SHEET.w - STONE.radius;
  if (stone.x < leftEdge || stone.x > rightEdge) return true;
  if (stone.y + STONE.radius < SHEET.backLineY) return true;
  return stone.y > SHEET.hackY + 40;
}

// The free guard zone is the strip between the tee line and the far
// hog line, excluding anything already sitting in the house.
export function isInFreeGuardZone(stone) {
  if (stone.removed) return false;
  if (stone.y > SHEET.fgzBottomY || stone.y < SHEET.teeY) return false;
  return !isStoneInHouse(stone);
}

/**
 * Advance one stone by dt seconds.
 *
 * Returns true while the stone is still travelling fast enough to be
 * worth simulating.  Removed stones and stones at (or below) the stop
 * speed are parked: velocity and spin rate are zeroed so callers can
 * treat "not moving" as a stable state.
 */
export function stepStoneMotion(stone, dt, isSweeping, venueMods = null) {
  const speed = Math.hypot(stone.vx, stone.vy);
  if (stone.removed || speed <= STONE.stopSpeed) {
    stone.vx = 0;
    stone.vy = 0;
    stone.omega = 0;
    return false;
  }

  // Unit vectors: along the current heading, and 90 degrees to its left.
  // Curl acts along the second one, signed by the stone's spin.
  const headingX = stone.vx / speed;
  const headingY = stone.vy / speed;
  const sideX = -headingY;
  const sideY = headingX;

  // Venue personality defaults to neutral ice when not supplied.
  const venueFriction = venueMods ? venueMods.frictionMult : 1.0;
  const venueCurl = venueMods ? venueMods.curlMult : 1.0;
  const frictionScale = (isSweeping ? PHYSICS.sweepFrictionMult : 1.0) * venueFriction;
  const curlScale = (isSweeping ? PHYSICS.sweepCurlMult : 1.0) * venueCurl;

  // Friction first: a constant term plus a speed-proportional drag.
  const deceleration = (PHYSICS.baseFriction + speed * PHYSICS.speedDrag) * frictionScale;
  const slowedSpeed = Math.max(0, speed - deceleration * dt);

  // Curl bites harder as the stone dies.  The square-root factor is
  // clamped so a near-stopped stone bends sharply without exploding,
  // and a hard takeout still runs almost straight.
  const lateBreak = clamp(Math.sqrt(185 / Math.max(speed, 28)), 0.35, 2.1);
  const curlAccel = stone.spin * PHYSICS.curlStrength * lateBreak * curlScale;

  let nextVx = headingX * slowedSpeed + sideX * curlAccel * dt;
  let nextVy = headingY * slowedSpeed + sideY * curlAccel * dt;

  // Curl may only redirect the stone, never add energy: rescale the
  // new velocity back to the post-friction speed.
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

  // Handle rotation follows the spin, easing off as the stone slows.
  stone.angle += stone.omega * dt;
  stone.omega = stone.spin * (1.2 + 2.4 * (slowedSpeed / STONE.maxSpeed));

  return slowedSpeed > STONE.stopSpeed;
}

/**
 * Resolve every overlapping pair of stones once.
 *
 * Pairs are pushed apart symmetrically (slightly more than half the
 * overlap each, so resting stones do not keep re-triggering), clamped
 * back inside the boards/back line, then given an equal-mass impulse
 * along the line of centres with the stone restitution.  A glancing
 * hit also trades a little spin between the two stones.  onImpact, if
 * given, fires per real impact with the contact point and closing speed.
 */
export function resolveStoneCollisions(stones, onImpact) {
  const contactDist = STONE.radius * 2;
  const contactDistSq = contactDist * contactDist;
  const leftWall = SHEET.x + STONE.radius;
  const rightWall = SHEET.x + SHEET.w - STONE.radius;
  const backWall = SHEET.backLineY - STONE.radius;

  for (let i = 0; i < stones.length; i += 1) {
    const first = stones[i];
    if (first.removed) continue;

    for (let j = i + 1; j < stones.length; j += 1) {
      const second = stones[j];
      if (second.removed) continue;

      const gapX = second.x - first.x;
      const gapY = second.y - first.y;
      const gapSq = gapX * gapX + gapY * gapY;
      // Too far apart to touch, or so exactly on top of each other
      // that no contact direction exists: nothing sensible to do.
      if (gapSq >= contactDistSq || gapSq < 0.0001) continue;

      const gap = Math.sqrt(gapSq);
      const normalX = gapX / gap;
      const normalY = gapY / gap;

      const push = (contactDist - gap) * 0.505;
      first.x -= normalX * push;
      first.y -= normalY * push;
      second.x += normalX * push;
      second.y += normalY * push;

      // Separation must never shove a stone through a board.
      first.x = clamp(first.x, leftWall, rightWall);
      second.x = clamp(second.x, leftWall, rightWall);
      first.y = Math.max(backWall, first.y);
      second.y = Math.max(backWall, second.y);

      const relVx = second.vx - first.vx;
      const relVy = second.vy - first.vy;
      const closing = relVx * normalX + relVy * normalY;
      if (closing > 0) continue; // already travelling apart

      const impulse = (-(1 + STONE.restitution) * closing) * 0.5;
      first.vx -= impulse * normalX;
      first.vy -= impulse * normalY;
      second.vx += impulse * normalX;
      second.vy += impulse * normalY;

      // Tangential rub: the struck stone picks up spin, the striker
      // sheds a little, both kept inside the playable spin range.
      const tangentX = -normalY;
      const tangentY = normalX;
      const relTangent = relVx * tangentX + relVy * tangentY;
      const spinKick = clamp(relTangent * 0.002, -0.4, 0.4);
      first.spin = clamp(first.spin + spinKick * 0.4, -1.2, 1.2);
      second.spin = clamp(second.spin - spinKick * 0.6, -1.2, 1.2);

      if (onImpact) {
        onImpact(
          (first.x + second.x) * 0.5,
          (first.y + second.y) * 0.5,
          Math.abs(closing),
          first,
          second,
        );
      }
    }
  }
}

/**
 * Dry-run a delivery from the hack and collect the path it would take.
 * Used for the aim preview: same integrator as live play, sampled
 * every few steps, ending when the stone stops or leaves play.
 * Sweeping is only modelled over the stretch where sweepers could
 * actually be working on the stone.
 */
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
  for (let step = 0; step < maxSteps; step += 1) {
    const sweepable = sweep && ghost.y < SHEET.hogDeliveryY && ghost.y > SHEET.teeY - 40;
    const stillMoving = stepStoneMotion(ghost, PHYSICS.dt, sweepable, venueMods);
    if (step % 5 === 0) points.push({ x: ghost.x, y: ghost.y });
    if (isStoneOutOfPlay(ghost) || !stillMoving) {
      points.push({ x: ghost.x, y: ghost.y });
      break;
    }
  }
  return { points, endX: ghost.x, endY: ghost.y };
}

// House stones ranked closest-first, each paired with its measure.
function rankedHouseStones(stones) {
  return stones
    .filter((stone) => !stone.removed && isStoneInHouse(stone))
    .map((stone) => ({ stone, dist: distanceToButton(stone) }))
    .sort((a, b) => a.dist - b.dist);
}

/**
 * Score a finished end: the team owning shot stone counts one point
 * for every one of its stones closer than the opponent's best.
 */
export function scoreEnd(stones) {
  const ranked = rankedHouseStones(stones);
  if (ranked.length === 0) {
    return { team: null, points: 0, scoringStones: [] };
  }

  const winner = ranked[0].stone.team;
  const scoringStones = [];
  for (const entry of ranked) {
    if (entry.stone.team !== winner) break;
    scoringStones.push(entry.stone);
  }
  return { team: winner, points: scoringStones.length, scoringStones };
}

/**
 * Everything the house-measure overlay needs: the ranked house, the
 * shot stone and its team, how many points are currently counting,
 * the pixel margin over the opponent's closest, and the ids of the
 * stones that are scoring (for highlighting).
 */
export function getHouseMeasure(stones) {
  const ranked = rankedHouseStones(stones);
  if (ranked.length === 0) {
    return {
      inHouse: [],
      closest: null,
      closestTeam: null,
      points: 0,
      marginPx: null,
      scoringIds: new Set(),
    };
  }

  const shot = ranked[0];
  const scoringIds = new Set();
  let points = 0;
  let opponentBest = null;

  for (const entry of ranked) {
    if (entry.stone.team === shot.stone.team) {
      // Only stones ahead of the opponent's best are counting; once
      // that stone has been seen, later ones no longer score.
      if (opponentBest === null) {
        scoringIds.add(entry.stone.id);
        points += 1;
      }
    } else if (opponentBest === null) {
      opponentBest = entry.dist;
    }
  }

  return {
    inHouse: ranked,
    closest: shot,
    closestTeam: shot.stone.team,
    points,
    marginPx: opponentBest === null ? null : Math.max(0, Math.round(opponentBest - shot.dist)),
    scoringIds,
  };
}
