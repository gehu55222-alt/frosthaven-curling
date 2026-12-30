# Frosthaven Curling — Midnight Classic

[![Competition](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![Rank](https://make.fun/badge/best-curling-game-20261228-2125/gehu55222-alt/frosthaven-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![Reward](https://make.fun/badge/best-curling-game-20261228-2125/gehu55222-alt/frosthaven-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

An original, zero-dependency, offline desktop HTML5 curling game built as a **2.5D Olympic Broadcast Edition** for the [make.fun "Make the best curling game"](https://make.fun/bounty/best-curling-game-20261228-2125) bounty.

## What's New in v3.0
- **Overhead Animated Curling Athletes**: two flanking sweepers actively running beside the stone with team-colored jackets, hoods, beanies, stride cycle, grounded shadows, and angled carbon brooms; an opposite-end **Skip** behind the house holding a target broom aligned to your aim line; and a crouched **Thrower** at the hack during aiming.
- **3 Selectable Rink Venues**: `Alpine Midnight` (balanced), `Fjord Classic` (keener ice, extra curl), and `Championship Hall` (heavy controlled arena ice), each with its own stadium lighting, boards, and metallic trim.
- **2 Play Modes**: `Classic Match` (4-end + extra end vs AI Skip) and **`6 Skill Drills`** (`Button Draw`, `Centre Guard`, `Clean Takeout`, `Double Takeout`, `Freeze Shot`, `Tight Measure`) with star ratings.
- **Club Match Stat Sheet**: end-of-match overlay displays Accuracy %, Avg Distance, Takeouts, and Swept Distance alongside legal end-by-end scoring.
- **2.5D Broadcast Presentation & Foley**: beveled wood/slate boards, overhead spotlight pools, high-contrast granite speckle stones with directional spin arrows, tapering melt-gloss ribbon trails, collision shockwaves, pulsing Shot Stone ring with margin badge, live **House Cam PiP**, toggleable ambient winter **BGM** pad loop, and Web Audio foley.
- **Tactical Skip AI (6 Shot Classes)**: simulates `DRAW`, `GUARD`, `TAKEOUT`, `HIT_AND_ROLL`, `FREEZE`, and `DOUBLE_TAKEOUT` across `Club`, `Provincial`, and `Championship` tiers.

## Controls
- **Aim**: Drag on the ice or use `A / D` (`← / →`)
- **Weight**: Slider or `W / S` (`↑ / ↓`)
- **Spin / Curl**: `Q` (CCW) / `E` (CW)
- **Deliver & Sweep**: `Space` / `Enter` to throw; hold `Space`, mouse button, or `SWEEP` to sweep
- **Toggle Control Dock**: `H` / `M` or `HIDE MENU (H)` button

## Architecture
- `game/index.html` — broadcast top bar, arena canvas shell, Skill Drills & Club Stat Sheet overlays, collapsible dock
- `game/style.css` — dark slate-navy broadcast theme with venue accents
- `game/src/constants.js` — sheet geometry, house radii, 3 venue themes, and 6 skill drills
- `game/src/audio.js` — ambient BGM pad loop & zero-dependency Web Audio foley
- `game/src/physics.js` — friction, late-breaking curl, venue ice modifiers, board-clamped collisions, and `getHouseMeasure`
- `game/src/ai.js` — 6-class tactical forward-simulating AI skip
- `game/src/renderer.js` — 2.5D cached venue/ice, granite textures, overhead athletes, shockwaves, and House Cam PiP
- `game/src/game.js` — match/drill state machine, stats tracker, FGZ rules, extra end
- `game/src/input.js` — mouse & keyboard controller
- `game/src/main.js` — bootstrap, UI bindings, and `?view=cover|sweep|takeout|end` showcase modes

## Local Preview
```bash
npx --yes serve game
```
