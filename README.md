# Frosthaven Curling — Midnight Classic

[![Competition](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![Rank](https://make.fun/badge/best-curling-game-20261228-2125/gehu55222-alt/frosthaven-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![Reward](https://make.fun/badge/best-curling-game-20261228-2125/gehu55222-alt/frosthaven-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

An original, zero-dependency, offline desktop HTML5 curling game set inside a warm Nordic timber lodge lit by brass corner lanterns. Built for the [make.fun "Make the best curling game"](https://make.fun/bounty/best-curling-game-20261228-2125) bounty.

## Features
- **Full 4-End Curling Match** (plus Extra End sudden death on ties), 6 stones per team per end, Hammer advantage tracking, and Free Guard Zone protection on the opening stones.
- **Believable Pebbled-Ice Physics**: velocity-dependent friction, realistic late-breaking lateral curl, elastic granite-on-granite collisions with spin transfer, and active sweeping that reduces friction and straightens the line.
- **Strategic AI Skip (3 Tiers)**: `Club`, `Provincial`, and `Championship` AI that simulates candidate Draws, Guards, and Takeouts before picking its shot.
- **Crisp Controls**: Mouse drag on the ice or keyboard (`A/D` or `←/→` aim, `W/S` or `↑/↓` weight, `Q/E` in-turn/out-turn curl, `Space`/`Enter` throw & hold `Space` or button to sweep).
- **Zero-Dependency Web Audio**: Synthesized ice slide rumble, rhythmic broom sweeping, granite clack impacts, and brass scoring chimes.

## Architecture
- `game/index.html` — desktop layout shell, Nordic scoreboard, and shot control panel
- `game/style.css` — warm timber & brass visual design
- `game/src/constants.js` — sheet geometry, house radii, stone specs, and color palette
- `game/src/audio.js` — Web Audio synthesizer
- `game/src/physics.js` — ice friction, curl dynamics, collisions, trajectory predictor, and scoring
- `game/src/ai.js` — forward-simulating AI skip
- `game/src/renderer.js` — high-DPI canvas renderer with cached pebbled ice & melted brush trails
- `game/src/game.js` — match state machine (aim, slide, AI, end summary, extra end)
- `game/src/input.js` — mouse & keyboard controller
- `game/src/main.js` — bootstrap and UI bindings

## Local Preview
Open `game/index.html` through any local static server (no network requests, no build step):
```bash
npx --yes serve game
```

## Notes
- Replace `gehu55222-alt/frosthaven-curling` in the three badge URLs above with your public GitHub repository path after creation.
- Copy `vendor/makefun-game.ts` verbatim from the official competition kit before running `main.ts`.
