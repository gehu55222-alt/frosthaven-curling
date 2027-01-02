// Frosthaven Curling v4.1 — make.fun entrypoint (Node 22, erasable TS, no build step).
// The playable build lives as static files under game/ (index.html at its root);
// this file does not serve HTTP or pick a port — make.fun loads game/ offline.
// Its only job is packaging: ask the vendored library to describe game/ plus
// screenshots/ as a dossier, then persist those exact bytes for the scorer.
// Paths: prefer the entry directory beside this file when it holds game/;
// otherwise fall back to /output, where the grader stages the entry.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const entryDir = existsSync(join(here, 'game')) ? here : '/output';
const outputDir = existsSync('/output') ? '/output' : here;
const caps = { text_max_bytes: 163840, screenshots: { max: 4, max_bytes: 262144 }, game_max_files: 993, game_max_bytes: 50331648 };
// Caps mirror the bounty gate: text budget, screenshot count/size, tree size.
const dossier = buildDossier(entryDir, caps);
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'dossier.json'), dossier);
// Done: dossier.json now matches what the scorer rebuilds from the same tree.
// Re-running is idempotent: same game/ and screenshots/ in, same bytes out.
// If packaging refuses (missing index.html, oversized screenshot, tree past a
// cap), buildDossier throws and nothing is written — fix the entry, not caps.
// v4.1 note: entrypoint only; gameplay changes belong under game/, not here.
