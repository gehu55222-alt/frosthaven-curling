// Frosthaven Curling v4.1 — shared tuning table for the whole game.
// Everything visual or physical that more than one module needs lives here:
// canvas size, sheet geometry (scaled from real curling proportions), stone
// and ice behaviour, team colours, three rink venues and six skill drills.
// Values are the single source of truth; other modules only read them.

/* ------------------------------------------------------------------ */
/* Canvas + sheet geometry (logical pixels, 1280x720 stage)            */
/* ------------------------------------------------------------------ */

export const VIEW = { width: 1280, height: 720 };

// The sheet is centred horizontally; y grows downward, so the house sits
// near the top (teeY) and the delivery hack near the bottom (hackY).
export const SHEET = {
  x: 290, // left edge of the ice
  y: 56, // top edge of the ice
  w: 700,
  h: 616,
  centerX: 640, // centre line
  hackY: 632, // delivery point
  hogDeliveryY: 540, // near hog line (release must happen before it)
  hogHouseY: 348, // far hog line, front edge of the free-guard zone
  teeY: 192, // centre of the house / button
  backLineY: 74, // stones fully past this line are removed
  r12: 112, // 12-foot ring radius
  r8: 75, // 8-foot ring radius
  r4: 39, // 4-foot ring radius
  rButton: 13, // button radius
  fgzTopY: 74,
  fgzBottomY: 348,
  wallPad: 14, // boards inset used by the renderer
};

/* ------------------------------------------------------------------ */
/* Stone + ice physics tuning                                          */
/* ------------------------------------------------------------------ */

export const STONE = {
  radius: 15.5,
  mass: 1.0,
  maxSpeed: 590, // hardest takeout weight, px/s at release
  minSpeed: 130, // softest guard weight
  stopSpeed: 3.5, // below this a stone is treated as at rest
  restitution: 0.91, // granite-on-granite bounciness
};

// Delivery-weight bands, expressed as a 0..1 fraction of the usable speed
// range: ratio = (speed - minSpeed) / (maxSpeed - minSpeed).
export const POWER_ZONES = [
  { id: 'guard', label: 'GUARD', min: 0.0, max: 0.40, color: '#5ec9f2' },
  { id: 'draw', label: 'DRAW', min: 0.40, max: 0.64, color: '#f0c76e' },
  { id: 'takeout', label: 'TAKEOUT', min: 0.64, max: 1.0, color: '#f26a63' },
];

export const PHYSICS = {
  baseFriction: 118, // constant pebble drag, px/s^2
  speedDrag: 0.14, // extra drag proportional to speed
  sweepFrictionMult: 0.77, // sweeping polishes the path: less friction
  curlStrength: 38, // lateral curl acceleration at reference speed
  sweepCurlMult: 0.28, // sweeping also holds the stone straighter
  spinDecay: 0.28,
  dt: 1 / 120, // fixed physics timestep (120 Hz substeps)
  maxSubsteps: 12,
  maxTrailPoints: 200,
};

/* ------------------------------------------------------------------ */
/* Teams + base palette                                                */
/* ------------------------------------------------------------------ */

export const TEAMS = {
  red: {
    id: 'red',
    name: 'CRIMSON',
    label: 'Crimson',
    short: 'CRIM',
    body: '#c92e2e',
    bodyLight: '#f06060',
    rim: '#6c1414',
    glow: '#ff7070',
    jacket: '#b82929',
    jacketTrim: '#f5efe1',
    handle: '#f6efe0',
    handleAccent: '#ffd166',
  },
  yellow: {
    id: 'yellow',
    name: 'AMBER',
    label: 'Amber',
    short: 'AMBR',
    body: '#d99a1e',
    bodyLight: '#f8cb56',
    rim: '#7a4f07',
    glow: '#ffda6d',
    jacket: '#cf8e17',
    jacketTrim: '#142438',
    handle: '#152538',
    handleAccent: '#7ce0ff',
  },
};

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

/* ------------------------------------------------------------------ */
/* Venues: same sheet, three arena moods and slightly different ice    */
/* ------------------------------------------------------------------ */

export const VENUES = {
  alpine: {
    id: 'alpine',
    name: 'Alpine Midnight',
    short: 'ALPINE',
    frictionMult: 1.0, // reference ice
    curlMult: 1.0,
    bgCenter: '#203657',
    bgMid: '#0f1c30',
    bgEdge: '#060a12',
    boardLight: '#7b533c',
    boardMid: '#493022',
    boardDark: '#221610',
    trim: '#e5b867',
    ledStrip: '#6cc8ff',
    iceEdge: '#b8d7eb',
    iceMid: '#e0f1fb',
    iceCenter: '#f9fdff',
    ring12: '#174b82',
    ring4: '#c62e2e',
    watermark: 'ALPINE MIDNIGHT · SHEET A',
    bokehA: 'rgba(110, 195, 255, 0.16)',
    bokehB: 'rgba(255, 210, 126, 0.12)',
  },
  fjord: {
    id: 'fjord',
    name: 'Fjord Classic',
    short: 'FJORD',
    frictionMult: 0.96, // keener ice: stones run a touch farther
    curlMult: 1.1, // and swing a touch more
    bgCenter: '#184247',
    bgMid: '#0b252a',
    bgEdge: '#051114',
    boardLight: '#8a6d48',
    boardMid: '#56412a',
    boardDark: '#281e13',
    trim: '#7cead6',
    ledStrip: '#6ef2d6',
    iceEdge: '#b5e1e0',
    iceMid: '#e0f4f4',
    iceCenter: '#f5fcfc',
    ring12: '#0f6269',
    ring4: '#cf4338',
    watermark: 'FJORD CLASSIC · KEEN ICE',
    bokehA: 'rgba(92, 238, 215, 0.15)',
    bokehB: 'rgba(240, 222, 168, 0.1)',
  },
  championship: {
    id: 'championship',
    name: 'Championship Hall',
    short: 'CHAMP',
    frictionMult: 1.03, // heavier arena ice: weight must be firmer
    curlMult: 0.94,
    bgCenter: '#3c1e34',
    bgMid: '#1d0f1b',
    bgEdge: '#0a0509',
    boardLight: '#6b4d63',
    boardMid: '#3d2a39',
    boardDark: '#1c121a',
    trim: '#f5cd70',
    ledStrip: '#f5b858',
    iceEdge: '#c8d6ec',
    iceMid: '#e7effb',
    iceCenter: '#fbfcff',
    ring12: '#203a82',
    ring4: '#be2143',
    watermark: 'CHAMPIONSHIP HALL · FINAL',
    bokehA: 'rgba(248, 200, 102, 0.16)',
    bokehB: 'rgba(182, 142, 255, 0.13)',
  },
};

/* ------------------------------------------------------------------ */
/* Skill drills                                                        */
/*                                                                     */
/* Each drill pre-places preset stones, suggests a starting aim, and   */
/* grades the finished position with check(stones) -> {pass, stars,    */
/* msg}. The helpers below keep those graders short and consistent.    */
/* ------------------------------------------------------------------ */

// Distance from a stone's centre to the button.
const distToTee = (stone) => Math.hypot(stone.x - SHEET.centerX, stone.y - SHEET.teeY);

// The stone the player just threw (first live red stone that is not a preset).
const thrownStone = (stones, presetId) =>
  stones.find((s) => s.id !== presetId && !s.removed && s.team === 'red');

// True when a preset stone no longer counts: gone, removed, or knocked
// clear of the 12-foot ring.
const presetCleared = (stones, presetId) => {
  const preset = stones.find((s) => s.id === presetId);
  return !preset || preset.removed || distToTee(preset) > SHEET.r12 + STONE.radius;
};

// A stationary preset stone description, with per-drill overrides.
const presetStone = (fields) => ({
  vx: 0,
  vy: 0,
  spin: 1,
  omega: 0,
  removed: false,
  ...fields,
});

export const DRILLS = [
  {
    id: 'button-draw',
    title: 'Button Draw',
    goal: 'Land within the 4-ft ring (39px of button).',
    preset: [],
    recommendedAim: { angle: -0.12, speed: 370, spin: 1 },
    check(stones) {
      const mine = stones.find((s) => !s.removed && s.team === 'red');
      if (!mine) return { pass: false, stars: 0, msg: 'Stone left play' };
      const dist = distToTee(mine);
      const shown = Math.round(dist);
      if (dist <= SHEET.rButton + 4) return { pass: true, stars: 3, msg: `Pinpoint! ${shown}px from tee` };
      if (dist <= SHEET.r4) return { pass: true, stars: 2, msg: `Great draw (${shown}px)` };
      if (dist <= SHEET.r8) return { pass: false, stars: 1, msg: `Close (${shown}px) — aim tighter` };
      if (mine.y > SHEET.teeY + SHEET.r8) return { pass: false, stars: 0, msg: `Too short (${shown}px)` };
      if (mine.y < SHEET.teeY - SHEET.r8) return { pass: false, stars: 0, msg: `Overshot (${shown}px)` };
      return { pass: false, stars: 0, msg: `Off line (${shown}px)` };
    },
  },
  {
    id: 'centre-guard',
    title: 'Centre Guard',
    goal: 'Park a guard right in front of the house (FGZ).',
    preset: [presetStone({ id: 901, team: 'red', x: SHEET.centerX, y: SHEET.teeY + 14, angle: 0.2 })],
    recommendedAim: { angle: -0.05, speed: 308, spin: 1 },
    check(stones) {
      const guard = thrownStone(stones, 901);
      if (!guard) return { pass: false, stars: 0, msg: 'Guard missed play' };
      // A useful guard rests between the front of the house and the hog line.
      const inFrontZone = guard.y > SHEET.teeY + SHEET.r12 && guard.y < SHEET.hogHouseY;
      const offCentre = Math.abs(guard.x - SHEET.centerX);
      if (inFrontZone && offCentre <= 26) return { pass: true, stars: 3, msg: 'Perfect tight center guard!' };
      if (inFrontZone && offCentre <= 55) return { pass: true, stars: 2, msg: 'Solid guard protecting button' };
      return { pass: false, stars: 0, msg: 'Rest between house front & hog line' };
    },
  },
  {
    id: 'clean-takeout',
    title: 'Clean Takeout',
    goal: 'Remove the Amber stone from the house.',
    preset: [presetStone({ id: 902, team: 'yellow', x: SHEET.centerX + 4, y: SHEET.teeY + 18, angle: 0.4 })],
    recommendedAim: { angle: -0.03, speed: 505, spin: 1 },
    check(stones) {
      const mine = thrownStone(stones, 902);
      const amberGone = presetCleared(stones, 902);
      const stuckInHouse = Boolean(mine) && distToTee(mine) <= SHEET.r12 + STONE.radius;
      if (amberGone && stuckInHouse) return { pass: true, stars: 3, msg: 'Hit and stick! Textbook takeout!' };
      if (amberGone) return { pass: true, stars: 2, msg: 'Amber cleared cleanly' };
      return { pass: false, stars: 0, msg: 'Amber still counts in the house' };
    },
  },
  {
    id: 'double-takeout',
    title: 'Double Takeout',
    goal: 'Clear both Amber stones with one shot.',
    preset: [
      presetStone({ id: 903, team: 'yellow', x: SHEET.centerX - 18, y: SHEET.teeY + 16, angle: 0.5 }),
      presetStone({ id: 904, team: 'yellow', x: SHEET.centerX + 20, y: SHEET.teeY + 14, spin: -1, angle: -0.4 }),
    ],
    recommendedAim: { angle: -0.025, speed: 535, spin: 1 },
    check(stones) {
      const clearedCount = [903, 904].filter((id) => presetCleared(stones, id)).length;
      if (clearedCount === 2) return { pass: true, stars: 3, msg: 'DOUBLE! Both stones cleared!' };
      if (clearedCount === 1) return { pass: true, stars: 1, msg: 'One cleared — aim tighter center' };
      return { pass: false, stars: 0, msg: 'Both Amber stones remain' };
    },
  },
  {
    id: 'freeze-shot',
    title: 'Freeze Shot',
    goal: 'Nestle gently right in front of the Amber stone.',
    preset: [presetStone({ id: 905, team: 'yellow', x: SHEET.centerX, y: SHEET.teeY - 6, angle: 0.2 })],
    recommendedAim: { angle: -0.115, speed: 358, spin: 1 },
    check(stones) {
      const amber = stones.find((s) => s.id === 905);
      const mine = thrownStone(stones, 905);
      if (!mine || !amber || amber.removed) return { pass: false, stars: 0, msg: 'Keep the freeze gentle!' };
      // Gap between the two stone surfaces; a freeze rests just in front.
      const surfaceGap = Math.hypot(mine.x - amber.x, mine.y - amber.y) - STONE.radius * 2;
      const inFront = mine.y > amber.y;
      if (surfaceGap <= 14 && inFront) {
        return { pass: true, stars: 3, msg: `Frozen tight! (${Math.max(0, Math.round(surfaceGap))}px gap)` };
      }
      if (surfaceGap <= 32 && inFront) return { pass: true, stars: 2, msg: 'Nice freeze position' };
      return { pass: false, stars: 0, msg: 'Stop gently right in front' };
    },
  },
  {
    id: 'tight-measure',
    title: 'Tight Measure',
    goal: 'Beat Amber sitting 26px from the button.',
    preset: [presetStone({ id: 906, team: 'yellow', x: SHEET.centerX - 22, y: SHEET.teeY + 14, angle: 0.8 })],
    recommendedAim: { angle: 0.125, speed: 372, spin: -1 },
    check(stones) {
      const amber = stones.find((s) => s.id === 906);
      const mine = thrownStone(stones, 906);
      if (!mine) return { pass: false, stars: 0, msg: 'Stone missed house' };
      const myDist = distToTee(mine);
      const amberDist = amber && !amber.removed ? distToTee(amber) : 999;
      if (myDist < amberDist && myDist <= SHEET.rButton + 4) {
        return { pass: true, stars: 3, msg: `Cold button winner! (${Math.round(myDist)}px)` };
      }
      if (myDist < amberDist) {
        return { pass: true, stars: 2, msg: `Shot stone! Won by ${Math.round(amberDist - myDist)}px` };
      }
      return { pass: false, stars: 0, msg: `Short of Amber by ${Math.round(myDist - amberDist)}px` };
    },
  },
];

/* ------------------------------------------------------------------ */
/* Match format                                                        */
/* ------------------------------------------------------------------ */

export const MATCH_DEFAULTS = {
  totalEnds: 4,
  stonesPerTeam: 6,
  freeGuardZone: true,
};
