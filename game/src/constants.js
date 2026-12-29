// Sheet geometry, official curling proportions, physics tuning, and Nordic club palette.
// Logical coordinate system runs horizontally or vertically? Vertical sheet (hack bottom -> house top)
// framed inside a crisp 1280x720 desktop viewport gives maximum clarity for house, broom trail, and aim.

export const VIEW = {
  width: 1280,
  height: 720,
};

// Logical ice sheet bounds inside the 1280x720 canvas (leaving generous room for side scoreboards/controls)
export const SHEET = {
  x: 330,
  y: 26,
  w: 620,
  h: 668,
  centerX: 640,
  // Delivery area (bottom) to House (top)
  hackY: 642,
  hogDeliveryY: 548,
  hogHouseY: 288,
  teeY: 162,
  backLineY: 66,
  // Official house radii scaled proportionally to sheet width
  r12: 118, // 12-foot ring (outer navy)
  r8: 79,   // 8-foot ring (white)
  r4: 41,   // 4-foot ring (crimson)
  rButton: 13, // button (cream/gold center)
  // Free guard zone: between far hog line and tee line, outside house
  fgzTopY: 66,
  fgzBottomY: 288,
  // Margins
  wallPad: 16,
};

export const STONE = {
  radius: 14.5,
  mass: 1.0,
  maxSpeed: 540,
  minSpeed: 135,
  stopSpeed: 3.6,
  restitution: 0.91,
};

export const PHYSICS = {
  // Base ice deceleration (px/s^2) — slightly speed-dependent like pebbled ice
  baseFriction: 118,
  speedDrag: 0.14,
  // When sweeping actively, friction drops significantly so stone travels farther
  sweepFrictionMult: 0.78,
  // Lateral curl acceleration strength (real curling curls opposite or with handle;
  // here CW (+1) curls right, CCW (-1) curls left, peaking as the stone slows down)
  curlStrength: 38,
  // Sweeping melts the pebble film and straightens the line
  sweepCurlMult: 0.28,
  // Spin decay
  spinDecay: 0.28,
  // Fixed simulation timestep for deterministic behavior
  dt: 1 / 120,
  maxSubsteps: 12,
  // Max trail points recorded per active stone
  maxTrailPoints: 180,
};

export const TEAMS = {
  red: {
    id: 'red',
    name: 'CRIMSON',
    label: 'Red',
    body: '#b8322f',
    rim: '#7a1f1d',
    glow: '#e45c58',
    handle: '#f2e8cf',
    handleAccent: '#ffd166',
  },
  yellow: {
    id: 'yellow',
    name: 'AMBER',
    label: 'Amber',
    body: '#d89b2b',
    rim: '#8a5d10',
    glow: '#f4c55b',
    handle: '#1d2d44',
    handleAccent: '#90e0ef',
  },
};

export const PALETTE = {
  bgDeep: '#1a1412',
  timberDark: '#2b1e18',
  timberMid: '#432f24',
  timberHighlight: '#694835',
  brass: '#d4a359',
  brassDim: '#8e6b35',
  iceBase: '#eaf4fa',
  iceHighlight: '#f7fcff',
  iceEdge: '#c5dceb',
  ring12: '#1f4e79',
  ring8: '#f4f8fb',
  ring4: '#b83b36',
  ringButton: '#f5efe1',
  lineHog: '#c84b44',
  lineTee: '#2c5b82',
  lineCenter: 'rgba(31, 78, 121, 0.38)',
  textCream: '#f6efe2',
  textMuted: '#c2b4a1',
};

export const MATCH_DEFAULTS = {
  totalEnds: 4,
  stonesPerTeam: 6, // 6 red + 6 yellow = 12 stones/end for rich house play in quick matches
  freeGuardZone: true,
};
