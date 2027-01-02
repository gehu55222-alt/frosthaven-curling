// precision-coach.js — v4.1
// Curling delivery coach: pure analysis helpers for shot feedback.
// No imports, no DOM access except the optional debug mount added later.
// Every helper tolerates odd input (NaN, negatives, missing values)
// and always returns a plain, display-ready result instead of throwing.

/**
 * clamp01 — squeeze any number into the closed interval [0, 1].
 * Non-finite input collapses to 0 so callers never propagate NaN
 * into gauges, opacity values, or progress bars.
 */
export function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  if (n <= 0) return 0;
  if (n >= 1) return 1;
  return n;
}

/**
 * lerp — linear interpolation between a and b by t.
 * t is clamped so the result never overshoots either endpoint,
 * which keeps animation and scoring blends predictable.
 */
export function lerp(a, b, t) {
  const start = Number.isFinite(Number(a)) ? Number(a) : 0;
  const end = Number.isFinite(Number(b)) ? Number(b) : start;
  return start + (end - start) * clamp01(t);
}

/**
 * smoothstep — classic ease-in-out curve over [edge0, edge1].
 * Returns 0 below edge0, 1 above edge1, and a smooth S-curve
 * between them. Degenerate edges fall back to a hard step.
 */
export function smoothstep(edge0, edge1, x) {
  const lo = Number(edge0);
  const hi = Number(edge1);
  const v = Number(x);
  if (!Number.isFinite(v)) return 0;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
    return v >= hi ? 1 : 0;
  }
  const t = clamp01((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

/**
 * classifyDelivery — name the shot the player actually threw.
 * speedRatio is release speed relative to a full takeout weight:
 *   below 0.40  -> guard   (short, sits in front of the house)
 *   below 0.64  -> draw    (house weight, meant to stop inside)
 *   otherwise   -> takeout (hit weight, meant to remove a stone)
 * spin sign picks the turn: positive curls one way (in-turn),
 * negative the other (out-turn), near-zero is a straight release
 * that risks picking up debris and wandering off line.
 */
export function classifyDelivery(speedRatio, spin) {
  const ratio = Number.isFinite(Number(speedRatio))
    ? Math.max(0, Number(speedRatio))
    : 0;
  const turn = Number.isFinite(Number(spin)) ? Number(spin) : 0;

  let zone;
  let label;
  if (ratio < 0.4) {
    zone = 'guard';
    label = 'Guard weight';
  } else if (ratio < 0.64) {
    zone = 'draw';
    label = 'Draw weight';
  } else {
    zone = 'takeout';
    label = 'Takeout weight';
  }

  let turnAdvice;
  if (turn > 0.08) {
    turnAdvice = 'In-turn release: expect the stone to curl left late.';
  } else if (turn < -0.08) {
    turnAdvice = 'Out-turn release: expect the stone to curl right late.';
  } else {
    turnAdvice = 'Almost no turn: add gentle rotation so the line holds.';
  }

  let weightAdvice;
  if (zone === 'guard') {
    weightAdvice = ratio < 0.28
      ? 'Very light — it may stop before the hog line and come off.'
      : 'Soft and short: good for sitting in front of the house.';
  } else if (zone === 'draw') {
    weightAdvice = ratio < 0.52
      ? 'Light draw: sweepers should be ready from the hog line.'
      : 'Firm draw: it should reach the back of the house unaided.';
  } else {
    weightAdvice = ratio > 0.92
      ? 'Heavy hit: watch the shooter rolling out after contact.'
      : 'Controlled hit weight: firm enough to clear the target.';
  }

  return {
    zone,
    label,
    advice: `${weightAdvice} ${turnAdvice}`,
    speedRatio: ratio,
    spin: turn,
  };
}

/**
 * streakLabel — describe a run of consecutive scoring shots.
 * The multiplier grows in half steps and caps at x2.5 so a hot
 * streak feels rewarding without breaking score balance.
 */
export function streakLabel(streak) {
  const count = Number.isFinite(Number(streak))
    ? Math.max(0, Math.floor(Number(streak)))
    : 0;
  if (count >= 6) {
    return { multiplier: 2.5, text: '×2.5', tier: 'blazing', label: 'Blazing streak' };
  }
  if (count >= 4) {
    return { multiplier: 2.0, text: '×2.0', tier: 'hot', label: 'Hot streak' };
  }
  if (count >= 2) {
    return { multiplier: 1.5, text: '×1.5', tier: 'warm', label: 'Warming up' };
  }
  return { multiplier: 1.0, text: '×1.0', tier: 'cold', label: 'No streak yet' };
}

/**
 * shotGrade — grade a finished shot from S down to C.
 * Distance to the button sets the base grade; landing in a
 * different zone than intended drops it one step, because the
 * plan mattered as much as the final resting place.
 */
export function shotGrade(distanceToButton, intendedZone, actualZone) {
  const distance = Number.isFinite(Number(distanceToButton))
    ? Math.max(0, Number(distanceToButton))
    : Infinity;

  let score;
  if (distance <= 0.25) score = 4;
  else if (distance <= 0.7) score = 3;
  else if (distance <= 1.4) score = 2;
  else if (distance <= 2.2) score = 1;
  else score = 0;

  const intended = typeof intendedZone === 'string' ? intendedZone : '';
  const actual = typeof actualZone === 'string' ? actualZone : '';
  const onPlan = intended !== '' && intended === actual;
  if (intended !== '' && !onPlan && score > 0) score -= 1;

  const grades = ['C', 'C', 'B', 'A', 'S'];
  const grade = grades[score];
  const comments = {
    S: 'Frozen on the button — textbook delivery.',
    A: 'Excellent weight and line, very close to perfect.',
    B: 'Solid shot; a touch more precision earns the A.',
    C: 'Off the mark — check weight first, then the line.',
  };
  return {
    grade,
    score,
    onPlan,
    comment: onPlan
      ? comments[grade]
      : `${comments[grade]} It also missed the called zone.`,
  };
}

/**
 * endSummary — one-glance state of the match between ends.
 * Reports who leads, by how much, how many ends remain, and a
 * plain-language read on whether the game is tight or decided.
 */
export function endSummary(redScore, yellowScore, endsPlayed, totalEnds) {
  const red = Math.max(0, Math.floor(Number(redScore) || 0));
  const yellow = Math.max(0, Math.floor(Number(yellowScore) || 0));
  const total = Math.max(1, Math.floor(Number(totalEnds) || 8));
  const played = Math.min(total, Math.max(0, Math.floor(Number(endsPlayed) || 0)));
  const remaining = total - played;
  const diff = Math.abs(red - yellow);
  const leader = red === yellow ? 'tied' : red > yellow ? 'red' : 'yellow';

  let situation;
  if (remaining === 0) {
    situation = leader === 'tied'
      ? 'All square after the final end — extra end decides it.'
      : `Final: ${leader} wins by ${diff}.`;
  } else if (diff === 0) {
    situation = `Level with ${remaining} end(s) to play — hammer matters.`;
  } else if (diff > remaining * 3) {
    situation = `${leader} is cruising; the comeback needs big ends.`;
  } else if (diff >= 3) {
    situation = `${leader} leads comfortably but cannot relax yet.`;
  } else {
    situation = `One good end flips this — ${leader} leads by ${diff}.`;
  }

  return { leader, diff, remaining, played, total, situation };
}

/**
 * sweepAdvice — should the sweepers work right now?
 * Sweeping only helps a stone that is both slow enough to need
 * the extra carry and close enough to the hog line that the
 * call still changes where it stops.
 */
export function sweepAdvice(stoneSpeed, distanceToHog) {
  const speed = Number.isFinite(Number(stoneSpeed))
    ? Math.max(0, Number(stoneSpeed))
    : 0;
  const distance = Number.isFinite(Number(distanceToHog))
    ? Number(distanceToHog)
    : Infinity;

  if (speed <= 0.05) {
    return { sweep: false, reason: 'Stone is nearly stopped; sweeping cannot save it.' };
  }
  if (distance < 0) {
    return { sweep: false, reason: 'Already past the hog line — hold off and judge the line.' };
  }
  if (speed < 0.45 && distance <= 6) {
    return { sweep: true, reason: 'Light weight near the hog line: sweep to carry it in.' };
  }
  if (speed < 0.45) {
    return { sweep: false, reason: 'Light but far out — wait, early sweeping wastes energy.' };
  }
  if (speed > 0.85) {
    return { sweep: false, reason: 'Plenty of weight already; sweeping only adds risk.' };
  }
  return { sweep: false, reason: 'Weight looks right — sweep only to hold the line.' };
}

/**
 * masteryTier — map lifetime coach points to a named tier.
 * Thresholds widen as tiers rise, and the result always says
 * how many points the next tier needs (0 at the top).
 */
export function masteryTier(points) {
  const total = Number.isFinite(Number(points))
    ? Math.max(0, Math.floor(Number(points)))
    : 0;
  const tiers = [
    { name: 'Rookie', at: 0 },
    { name: 'Club Curler', at: 100 },
    { name: 'Skip in Training', at: 300 },
    { name: 'Bonspiel Regular', at: 700 },
    { name: 'Ice Reader', at: 1500 },
    { name: 'Grand Master', at: 3000 },
  ];
  let index = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    if (total >= tiers[i].at) index = i;
  }
  const current = tiers[index];
  const next = tiers[index + 1] || null;
  return {
    tier: current.name,
    level: index + 1,
    points: total,
    nextTier: next ? next.name : null,
    pointsToNext: next ? next.at - total : 0,
    progress: next
      ? clamp01((total - current.at) / (next.at - current.at))
      : 1,
  };
}

/**
 * formatClock — render a duration as mm:ss for timers.
 * Minutes may exceed 59 for long matches; seconds are always
 * two digits. Negative or invalid input reads as 00:00.
 */
export function formatClock(seconds) {
  const total = Number.isFinite(Number(seconds))
    ? Math.max(0, Math.floor(Number(seconds)))
    : 0;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(rest).padStart(2, '0');
  return `${mm}:${ss}`;
}

/**
 * drillHint — one coaching cue per practice drill (v4.1).
 * Six drills rotate through weight, line, turn, sweeping,
 * takeouts, and end-game thinking. Unknown indexes get a
 * general cue instead of an error, so menus can probe freely.
 */
export function drillHint(drillIndex) {
  const index = Number.isFinite(Number(drillIndex))
    ? Math.floor(Number(drillIndex))
    : -1;
  const hints = [
    'Weight drill: throw three draws and call the stopping zone before release.',
    'Line drill: pick a broom target and keep your eyes on it through the slide.',
    'Turn drill: alternate in-turn and out-turn, watching where the curl starts.',
    'Sweep drill: sweep only after the hog line and note how far the stone carries.',
    'Takeout drill: hit the target stone thin first, then square, and compare rolls.',
    'End-game drill: with two ends left, decide guard or draw before touching a stone.',
  ];
  if (index >= 0 && index < hints.length) {
    return { drill: index, hint: hints[index] };
  }
  return {
    drill: index,
    hint: 'Free practice: pick one skill, throw five stones, and grade every shot.',
  };
}

// Debug mount (v4.1): expose the two headline helpers on
// window.__precisionCoach so a developer can probe delivery
// classification and streak multipliers from the console
// without rebuilding. Guarded for non-browser environments
// (tests, tooling) where window does not exist, and wrapped
// so a frozen or exotic global can never break module load.
try {
  if (typeof window !== 'undefined') {
    window.__precisionCoach = {
      classifyDelivery,
      streakLabel,
      shotGrade,
      drillHint,
    };
  }
} catch (err) {
  // Debug exposure is optional; gameplay must never depend on it.
}
