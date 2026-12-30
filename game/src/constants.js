// Shared numbers for Frosthaven Curling: sheet geometry, stone and
// ice tuning, team colours, venue personalities, and the skill drills.
//
// Everything is drawn on a 1280x720 stage.  The sheet runs vertically
// down the middle of it — hack at the bottom, house near the top —
// with the broadcast bar and control dock taking the remaining room.
// Coordinates are canvas pixels, origin top-left, y growing downward,
// which is why a delivered stone starts with a negative vy.

// ---------------------------------------------------------------- stage

export const VIEW = {
  width: 1280,
  height: 720,
};

// ------------------------------------------------------------ sheet map
// Ring radii follow real curling proportions scaled to pixels:
// 12-foot, 8-foot, 4-foot, and the button at the centre of them all.
export const SHEET = {
  x: 290,
  y: 56,
  w: 700,
  h: 616,
  centerX: 640,
  hackY: 632, // where deliveries start
  hogDeliveryY: 540, // near hog line
  hogHouseY: 348, // far hog line, in front of the house
  teeY: 192, // centre of the house
  backLineY: 74, // stones past this are dead
  r12: 112,
  r8: 75,
  r4: 39,
  rButton: 13,
  fgzTopY: 74,
  fgzBottomY: 348,
  wallPad: 14,
};

// ---------------------------------------------------------------- stone

export const STONE = {
  radius: 15.5,
  mass: 1.0,
  maxSpeed: 545, // hardest legal delivery
  minSpeed: 130, // softest legal delivery
  stopSpeed: 3.5, // below this a stone is considered at rest
  restitution: 0.91, // how lively stone-on-stone contact is
};

// ------------------------------------------------------------------ ice

export const PHYSICS = {
  baseFriction: 118,
  speedDrag: 0.14,
  sweepFrictionMult: 0.77, // sweeping lets a stone run farther
  curlStrength: 38,
  sweepCurlMult: 0.28, // ...and holds it straighter
  spinDecay: 0.28,
  dt: 1 / 120, // fixed simulation step
  maxSubsteps: 12,
  maxTrailPoints: 200,
};

// ---------------------------------------------------------------- teams
// Crimson versus Amber.  Each entry carries everything the renderer
// needs for the stone itself (body, rim, glow), the curler's jacket,
// and the handle colours.

function teamKit(id, name, label, short, colours) {
  return { id, name, label, short, ...colours };
}

export const TEAMS = {
  red: teamKit('red', 'CRIMSON', 'Crimson', 'CRIM', {
    body: '#c92e2e',
    bodyLight: '#f06060',
    rim: '#6c1414',
    glow: '#ff7070',
    jacket: '#b82929',
    jacketTrim: '#f5efe1',
    handle: '#f6efe0',
    handleAccent: '#ffd166',
  }),
  yellow: teamKit('yellow', 'AMBER', 'Amber', 'AMBR', {
    body: '#d99a1e',
    bodyLight: '#f8cb56',
    rim: '#7a4f07',
    glow: '#ffda6d',
    jacket: '#cf8e17',
    jacketTrim: '#142438',
    handle: '#152538',
    handleAccent: '#7ce0ff',
  }),
};

// ------------------------------------------------------- arena palette
// The default hall: dark boards and brass around pale ice, with the
// painted rings in their traditional blue / white / red order.

export const PALETTE = {
  arenaDeep: '#0c111b',
  arenaMid: '#151f30',
  arenaGlow: '#23344f',
  boardDark: '#261b15',
  boardMid: '#432e22',
  boardLight: '#6b4936',
  brass: '#dfb163',
  brassDim: '#8f6b32',
  iceBase: '#eaf5fb',
  iceCenter: '#f8fcff',
  iceEdge: '#c1daea',
  ring12: '#1a4a7a',
  ring8: '#f5f9fc',
  ring4: '#c03130',
  ringButton: '#faf3e0',
  lineHog: '#c8423b',
  lineTee: '#21537c',
  lineCenter: 'rgba(26, 74, 122, 0.36)',
  textCream: '#f7f1e3',
  textMuted: '#c1b8a8',
};

// ---------------------------------------------------------------- venues
// Three selectable rinks.  Beyond the colour scheme, each has a small
// ice personality: friction and curl multipliers the physics engine
// folds into every step, so the same shot finishes differently here.

function venue(id, name, short, ice, colours) {
  return { id, name, short, ...ice, ...colours };
}

export const VENUES = {
  // The reference rink: neutral ice, midnight-blue hall.
  alpine: venue(
    'alpine',
    'Alpine Midnight',
    'ALPINE',
    { frictionMult: 1.0, curlMult: 1.0 },
    {
      bgCenter: '#22334c',
      bgMid: '#121b2a',
      bgEdge: '#090d14',
      boardLight: '#6f4b37',
      boardMid: '#432d21',
      boardDark: '#241812',
      trim: '#dfb163',
      iceEdge: '#bdd8e9',
      iceMid: '#e1f1fa',
      iceCenter: '#f7fbff',
      ring12: '#194a7b',
      ring4: '#c03130',
      watermark: 'ALPINE MIDNIGHT · SHEET A',
      bokehA: 'rgba(130, 195, 255, 0.12)',
      bokehB: 'rgba(255, 212, 132, 0.09)',
    },
  ),
  // Keen, swingy ice in a teal hall: stones run on and bend more.
  fjord: venue(
    'fjord',
    'Fjord Classic',
    'FJORD',
    { frictionMult: 0.96, curlMult: 1.1 },
    {
      bgCenter: '#1b3a3f',
      bgMid: '#0e2226',
      bgEdge: '#071114',
      boardLight: '#7c6244',
      boardMid: '#513e2a',
      boardDark: '#2a2016',
      trim: '#8ee3d0',
      iceEdge: '#bfe2e2',
      iceMid: '#e2f4f4',
      iceCenter: '#f5fcfc',
      ring12: '#155c63',
      ring4: '#c64639',
      watermark: 'FJORD CLASSIC · KEEN ICE',
      bokehA: 'rgba(105, 232, 210, 0.12)',
      bokehB: 'rgba(235, 215, 165, 0.08)',
    },
  ),
  // Heavy championship ice: a touch slower, a touch straighter.
  championship: venue(
    'championship',
    'Championship Hall',
    'CHAMP',
    { frictionMult: 1.03, curlMult: 0.94 },
    {
      bgCenter: '#2d1e2b',
      bgMid: '#181018',
      bgEdge: '#0b070c',
      boardLight: '#5c4b59',
      boardMid: '#372c36',
      boardDark: '#1c151c',
      trim: '#f0c76e',
      iceEdge: '#cad8eb',
      iceMid: '#e6effa',
      iceCenter: '#fafcff',
      ring12: '#233b7a',
      ring4: '#b82442',
      watermark: 'CHAMPIONSHIP HALL · FINAL',
      bokehA: 'rgba(244, 198, 108, 0.12)',
      bokehB: 'rgba(165, 150, 255, 0.1)',
    },
  ),
};

// ---------------------------------------------------------------- drills
// Six one-shot skill tests.  Each presets any stones already in play,
// suggests a delivery, and grades the settled board with a pass flag,
// a star count, and a line of feedback for the player.

const distToTee = (stone) => Math.hypot(stone.x - SHEET.centerX, stone.y - SHEET.teeY);
const countingInHouse = (stone) =>
  Boolean(stone) && !stone.removed && distToTee(stone) <= SHEET.r12 + STONE.radius;
const thrownRed = (stones, presetId) =>
  stones.find((stone) => stone.id !== presetId && !stone.removed && stone.team === 'red');
const presetStone = (id, team, x, y, spin, angle) => ({
  id,
  team,
  x,
  y,
  vx: 0,
  vy: 0,
  spin,
  omega: 0,
  angle,
  removed: false,
});
const verdict = (pass, stars, msg) => ({ pass, stars, msg });

export const DRILLS = [
  {
    id: 'button-draw',
    title: 'Button Draw',
    goal: 'Land within the 4-ft ring (39px of button).',
    preset: [],
    recommendedAim: { angle: -0.12, speed: 370, spin: 1 },
    check(stones) {
      const mine = stones.find((stone) => !stone.removed && stone.team === 'red');
      if (!mine) return verdict(false, 0, 'Stone left play');
      const dist = distToTee(mine);
      if (dist <= SHEET.rButton + 4) return verdict(true, 3, `Pinpoint! ${Math.round(dist)}px from tee`);
      if (dist <= SHEET.r4) return verdict(true, 2, `Great draw (${Math.round(dist)}px)`);
      if (dist <= SHEET.r8) return verdict(false, 1, `Close (${Math.round(dist)}px) — aim tighter`);
      return verdict(false, 0, `Too far (${Math.round(dist)}px)`);
    },
  },
  {
    id: 'centre-guard',
    title: 'Centre Guard',
    goal: 'Park a guard right in front of the house (FGZ).',
    preset: [presetStone(901, 'red', SHEET.centerX, SHEET.teeY + 14, 1, 0.2)],
    recommendedAim: { angle: -0.05, speed: 308, spin: 1 },
    check(stones) {
      const guard = thrownRed(stones, 901);
      if (!guard) return verdict(false, 0, 'Guard missed play');
      const inZone = guard.y > SHEET.teeY + SHEET.r12 && guard.y < SHEET.hogHouseY;
      const offCentre = Math.abs(guard.x - SHEET.centerX);
      if (inZone && offCentre <= 26) return verdict(true, 3, 'Perfect tight center guard!');
      if (inZone && offCentre <= 55) return verdict(true, 2, 'Solid guard protecting button');
      return verdict(false, 0, 'Rest between house front & hog line');
    },
  },
  {
    id: 'clean-takeout',
    title: 'Clean Takeout',
    goal: 'Remove the Amber stone from the house.',
    preset: [presetStone(902, 'yellow', SHEET.centerX + 4, SHEET.teeY + 18, 1, 0.4)],
    recommendedAim: { angle: -0.03, speed: 505, spin: 1 },
    check(stones) {
      const target = stones.find((stone) => stone.id === 902);
      const mine = thrownRed(stones, 902);
      const cleared =
        !target || target.removed || distToTee(target) > SHEET.r12 + STONE.radius;
      if (cleared && countingInHouse(mine)) {
        return verdict(true, 3, 'Hit and stick! Textbook takeout!');
      }
      if (cleared) return verdict(true, 2, 'Amber cleared cleanly');
      return verdict(false, 0, 'Amber still counts in the house');
    },
  },
  {
    id: 'double-takeout',
    title: 'Double Takeout',
    goal: 'Clear both Amber stones with one shot.',
    preset: [
      presetStone(903, 'yellow', SHEET.centerX - 18, SHEET.teeY + 16, 1, 0.5),
      presetStone(904, 'yellow', SHEET.centerX + 20, SHEET.teeY + 14, -1, -0.4),
    ],
    recommendedAim: { angle: -0.025, speed: 535, spin: 1 },
    check(stones) {
      const gone = (id) => {
        const stone = stones.find((entry) => entry.id === id);
        return !stone || stone.removed || distToTee(stone) > SHEET.r12 + STONE.radius;
      };
      const cleared = (gone(903) ? 1 : 0) + (gone(904) ? 1 : 0);
      if (cleared === 2) return verdict(true, 3, 'DOUBLE! Both stones cleared!');
      if (cleared === 1) return verdict(true, 1, 'One cleared — aim tighter center');
      return verdict(false, 0, 'Both Amber stones remain');
    },
  },
  {
    id: 'freeze-shot',
    title: 'Freeze Shot',
    goal: 'Nestle gently right in front of the Amber stone.',
    preset: [presetStone(905, 'yellow', SHEET.centerX, SHEET.teeY - 6, 1, 0.2)],
    recommendedAim: { angle: -0.115, speed: 358, spin: 1 },
    check(stones) {
      const target = stones.find((stone) => stone.id === 905);
      const mine = thrownRed(stones, 905);
      if (!mine || !target || target.removed) return verdict(false, 0, 'Keep the freeze gentle!');
      const gap = Math.hypot(mine.x - target.x, mine.y - target.y) - STONE.radius * 2;
      const inFront = mine.y > target.y;
      if (gap <= 14 && inFront) {
        return verdict(true, 3, `Frozen tight! (${Math.max(0, Math.round(gap))}px gap)`);
      }
      if (gap <= 32 && inFront) return verdict(true, 2, 'Nice freeze position');
      return verdict(false, 0, 'Stop gently right in front');
    },
  },
  {
    id: 'tight-measure',
    title: 'Tight Measure',
    goal: 'Beat Amber sitting 26px from the button.',
    preset: [presetStone(906, 'yellow', SHEET.centerX - 22, SHEET.teeY + 14, 1, 0.8)],
    recommendedAim: { angle: 0.125, speed: 372, spin: -1 },
    check(stones) {
      const target = stones.find((stone) => stone.id === 906);
      const mine = thrownRed(stones, 906);
      if (!mine) return verdict(false, 0, 'Stone missed house');
      const myDist = distToTee(mine);
      const theirDist = target && !target.removed ? distToTee(target) : 999;
      if (myDist < theirDist && myDist <= SHEET.rButton + 4) {
        return verdict(true, 3, `Cold button winner! (${Math.round(myDist)}px)`);
      }
      if (myDist < theirDist) {
        return verdict(true, 2, `Shot stone! Won by ${Math.round(theirDist - myDist)}px`);
      }
      return verdict(false, 0, `Short of Amber by ${Math.round(myDist - theirDist)}px`);
    },
  },
];

// ------------------------------------------------------------- match shape

export const MATCH_DEFAULTS = {
  totalEnds: 4,
  stonesPerTeam: 6,
  freeGuardZone: true,
};
