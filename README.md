# Frosthaven Curling — Midnight Classic (v4.1 Round 3 Broadcast Edition)

[![Competition](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![Rank](https://make.fun/badge/best-curling-game-20261228-2125/gehu55222-alt/frosthaven-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![Reward](https://make.fun/badge/best-curling-game-20261228-2125/gehu55222-alt/frosthaven-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

An original, offline, zero-dependency 2.5D desktop HTML5 curling game built with vanilla Canvas 2D and Web Audio API for the [make.fun "Make the best curling game"](https://make.fun/bounty/best-curling-game-20261228-2125) bounty.

## What's New in v4.1
- **Non-Blocking Hero Title Showcase**: Opens straight onto a gleaming overhead championship rink with live curling trajectory arc, corner lanterns, venue LED rail glow, and floating frosted title banner.
- **Broadcast-Grade Ice & Venues**: Layered crystalline pebbled ice, brushed lane corridors, overhead spotlight pools, and 3 distinct arenas (`Alpine Midnight`, `Fjord Classic`, `Championship Hall`) with unique friction/curl physics.
- **Precision Release Curve & Spin Sweet-Spot**: Left-wing telemetry card displays live **GUARD / DRAW / TAKEOUT** power zones, spin direction (`IN-TURN CCW` / `OUT-TURN CW`), and a glowing target sweet-spot halo on the parabolic curl preview.
- **Sweep Rhythm Pulse & Precision Streak**: Hold `Space` (or touch/hold) while two animated flanking sweepers scrub ahead of the stone, triggering a cyan **Sweep Rhythm Pulse** ring and building **`×1.0 → ×1.5 → ×2.0 → ×2.5` Precision Streak** multipliers (`Mastery Score`).
- **Tactical Shot Ratings & Match Recap**: Every shot earns a live tactical rating (`DRAW`, `GUARD`, `TAKEOUT`, `HAMMER CLUTCH`), tallied into a **Final Results Recap** with Grade (`S/A/B/C`), legal end-by-end scoreboard, and instant **Rematch**.

## Controls
- **Drag on Ice / `A`·`D` / Arrows**: Aim
- **Slider / `W`·`S`**: Delivery weight (`GUARD` / `DRAW` / `TAKEOUT`)
- **`Q`·`E`**: Spin (`↺ CCW` In-Turn / `↻ CW` Out-Turn)
- **`Space` / Touch**: Deliver stone & hold to sweep
- **`H` / `M`**: Hide / Show bottom control dock

## Compliance & Architecture
- 100% offline vanilla ES modules (`game/src/`: `constants.js`, `audio.js`, `physics.js`, `ai.js`, `game.js`, `renderer.js`, `input.js`, `main.js`).
- Zero external network requests, zero CDN dependencies, MIT licensed.
- Deterministic showcase modes: `?view=title`, `?view=sweep`, `?view=house`, `?view=end` (`no-transition` enabled for artifact-free captures).
