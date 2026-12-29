// Curling physics engine: velocity-dependent pebbled-ice friction, realistic late-breaking curl,
// sweep friction/curl modulation, elastic granite collisions, and trajectory prediction.

import { SHEET, STONE, PHYSICS } from './constants.js';

export function stepStoneMotion(stone, dt, isSweeping) {
  const speed = Math.hypot(stone.vx, stone.vy);
  if (speed <= STONE.stopSpeed || stone.removed) {
    stone.vx = 0;
    stone.vy = 0;
    stone.omega = 0;
    return false;
  }

  const nx = stone.vx / speed;
  const ny = stone.vy / speed;
  // Right-hand perpendicular vector relative to velocity direction
  const rx = -ny;
  const ry = nx;

  // Sweeping melts the frost pebbles: reduces friction & straightens lateral curl
  const frictionMult = isSweeping ? PHYSICS.sweepFrictionMult : 1.0;
  const curlMult = isSweeping ? PHYSICS.sweepCurlMult : 1.0;

  const decel = (PHYSICS.baseFriction + speed * PHYSICS.speedDrag) * frictionMult;
  const newSpeed = Math.max(0, speed - decel * dt);

  // Real curling curl peaks as the stone slows down (roughly inverse-root speed profile)
  const slowFactor = Math.min(2.1, Math.max(0.35, Math.sqrt(185 / Math.max(speed, 28))));
  const curlAccel = stone.spin * PHYSICS.curlStrength * slowFactor * curlMult;

  // Note: Screen Y points down, stone travels UP (ny < 0).
  // When heading up (nx=0, ny=-1), right-hand vector (-ny, nx) = (+1, 0) = screen RIGHT.
  // Positive spin (+1, CW) bends RIGHT (+x); Negative spin (-1, CCW) bends LEFT (-x).
  let vx = nx * newSpeed + rx * curlAccel * dt;
  let vy = ny * newSpeed + ry * curlAccel * dt;

  // Keep speed strictly bounded by the decelerated speed so curl curves the path without adding energy
  const postSpeed = Math.hypot(vx, vy);
  if (postSpeed > 0.001) {
    const scale = newSpeed / postSpeed;
    vx *= scale;
    vy *= scale;
  }

  stone.vx = vx;
  stone.vy = vy;
  stone.x += vx * dt;
  stone.y += vy * dt;

  // Visual handle rotation
  stone.angle += stone.omega * dt;
  stone.omega = stone.spin * (1.2 + 2.4 * (newSpeed / STONE.maxSpeed));

  return newSpeed > STONE.stopSpeed;
}

export function resolveStoneCollisions(stones, onImpact) {
  const minDist = STONE.radius * 2;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < stones.length; i++) {
    const a = stones[i];
    if (a.removed) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j];
      if (b.removed) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      if (distSq >= minDistSq || distSq < 0.0001) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;

      // Separate overlap symmetrically
      const overlap = (minDist - dist) * 0.505;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      // Relative velocity along collision normal
      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const velAlongNormal = rvx * nx + rvy * ny;
      if (velAlongNormal > 0) continue;

      const impulse = (-(1 + STONE.restitution) * velAlongNormal) * 0.5;
      a.vx -= impulse * nx;
      a.vy -= impulse * ny;
      b.vx += impulse * nx;
      b.vy += impulse * ny;

      // Slight tangential spin transfer
      const tx = -ny;
      const ty = nx;
      const relTan = rvx * tx + rvy * ty;
      const spinShift = Math.max(-0.4, Math.min(0.4, relTan * 0.002));
      a.spin = Math.max(-1.2, Math.min(1.2, a.spin + spinShift * 0.4));
      b.spin = Math.max(-1.2, Math.min(1.2, b.spin - spinShift * 0.6));

      if (onImpact) {
        const cx = (a.x + b.x) * 0.5;
        const cy = (a.y + b.y) * 0.5;
        onImpact(cx, cy, Math.abs(velAlongNormal), a, b);
      }
    }
  }
}

export function isStoneOutOfPlay(stone) {
  const left = SHEET.x + STONE.radius;
  const right = SHEET.x + SHEET.w - STONE.radius;
  if (stone.x < left || stone.x > right) return true;
  // Past the back line (stone entirely clear behind backLineY)
  if (stone.y + STONE.radius < SHEET.backLineY) return true;
  // Well behind hack (should not occur on normal throws)
  if (stone.y > SHEET.hackY + 40) return true;
  return false;
}

export function isStoneInHouse(stone) {
  if (stone.removed) return false;
  const dist = Math.hypot(stone.x - SHEET.centerX, stone.y - SHEET.teeY);
  return dist <= SHEET.r12 + STONE.radius;
}

export function distanceToButton(stone) {
  return Math.hypot(stone.x - SHEET.centerX, stone.y - SHEET.teeY);
}

export function isInFreeGuardZone(stone) {
  if (stone.removed) return false;
  if (stone.y > SHEET.fgzBottomY || stone.y < SHEET.teeY) return false;
  return !isStoneInHouse(stone);
}

// Predict the path of a delivery from the hack given aim angle (radians from straight up),
// speed, spin (+1 CW / -1 CCW), and whether the sweep is held continuously.
export function predictTrajectory(aimAngle, speed, spin, sweep = false, maxSteps = 560) {
  const sim = {
    x: SHEET.centerX,
    y: SHEET.hackY,
    vx: Math.sin(aimAngle) * speed,
    vy: -Math.cos(aimAngle) * speed,
    spin,
    omega: 0,
    angle: 0,
    removed: false,
  };

  const pts = [{ x: sim.x, y: sim.y }];
  const dt = PHYSICS.dt;
  for (let i = 0; i < maxSteps; i++) {
    const moving = stepStoneMotion(sim, dt, sweep && sim.y < SHEET.hogDeliveryY);
    if (i % 5 === 0) pts.push({ x: sim.x, y: sim.y });
    if (isStoneOutOfPlay(sim) || !moving) {
      pts.push({ x: sim.x, y: sim.y });
      break;
    }
  }
  return { points: pts, endX: sim.x, endY: sim.y };
}

// Calculate official curling end score from stones at rest.
// Returns { team: 'red'|'yellow'|null, points: number, scoringStones: Stone[] }
export function scoreEnd(stones) {
  const inHouse = stones
    .filter((s) => !s.removed && isStoneInHouse(s))
    .map((s) => ({ stone: s, dist: distanceToButton(s) }))
    .sort((a, b) => a.dist - b.dist);

  if (inHouse.length === 0) {
    return { team: null, points: 0, scoringStones: [] };
  }

  const winningTeam = inHouse[0].stone.team;
  const scoringStones = [];
  for (const item of inHouse) {
    if (item.stone.team === winningTeam) {
      scoringStones.push(item.stone);
    } else {
      break;
    }
  }
  return {
    team: winningTeam,
    points: scoringStones.length,
    scoringStones,
  };
}
