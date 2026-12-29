// This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
// Added in 2026; GPLv3 or later, see COPYING.txt at the top of the repository.
//
// Makes apps/game/dist/artifact from the built page: the files to publish as a claude.ai artifact. That host shows
// a page inside a frame of its own, without service workers, so the parts for opening offline are left out.
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../apps/game/dist");
const out = join(dist, "artifact");
const ABOUT =
  "An unofficial, non-commercial WebAssembly build of a GPL first-person shooter engine from 2010, running in the browser. " +
  "The player chooses the game's own pk3 files, which stay in the browser, picks a map, and plays alone with keyboard and mouse. " +
  "A small grey start screen lists the files with buttons to add, check and delete them. No game data comes with it.";

await rm(out, { recursive: true, force: true });
await cp(join(dist, "site"), out, { recursive: true, filter: (from) => !/(sw\.js|\.webmanifest)$/.test(from) });
const page = await readFile(join(out, "index.html"), "utf8");
const made = page.replace(/<link rel="manifest"[^>]*>/, "").replace("</title>", () => `</title>\n<meta name="claude:search" content="${ABOUT}">`);
if (made.includes('rel="manifest" href') || !made.includes("claude:search")) throw new Error("The page is not as expected.");
await writeFile(join(out, "index.html"), made);
console.log("made apps/game/dist/artifact");
