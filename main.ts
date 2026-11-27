// Gobble Dash — Thanksgiving turkey escape game entry (Node 22, standard
// library only).
//
// The game is the plain static files in game/ beside this file: index.html,
// the stylesheet, and the game logic as an ES module. Nothing the game runs,
// styles or shows loads over the network, and every sprite and sound is made
// in code (canvas drawing and WebAudio) — there are no asset files.
//
// This program hands the entry in. It copies game/ and screenshots/ from
// beside this file into the output directory and writes dossier.json there
// with the vendored make.fun library (vendor/makefun-game.ts, the kit's copy,
// unchanged: the scorer requires the dossier to be byte for byte what its
// own copy of that library writes).
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// The grader runs it with /output as the output directory.

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// Fail loudly instead of handing in an empty game: the game must exist.
if (!existsSync(join(here, "game", "index.html"))) {
  throw new Error("game/index.html missing — nothing to hand in");
}

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}

// Caps from the competition's gate: at most 4 screenshots of 256 KiB, game/
// at most 993 files and 48 MiB, and the dossier text capped at 160 KiB.
writeFileSync(
  join(out, "dossier.json"),
  buildDossier(out, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  }),
);
console.log("wrote dossier.json to " + out);
