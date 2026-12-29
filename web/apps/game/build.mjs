// This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
// Added in 2026; GPLv3 or later, see COPYING.txt at the top of the repository.
//
// Builds the game page into apps/game/dist/site: a folder to put on any web server (https, or localhost).
//   index.html, sw.js, index.webmanifest     the page, and what lets it open without a network
//   engine/                                  worker.js and the engine built by web/engine (make)
//   COPYING.txt, SOURCE.txt                  the licence, and where the source code is
// and dist/app.test.mjs, the tests that need no browser. ENGINE_BUILD=debug takes the debug engine.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { STREAM_WORKLET_SOURCE } from "vibe-prefab/components/audio-stream/worklet.js";
import { buildSingleHtml } from "vibe-prefab/tools/single-html.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const dist = join(here, "dist");
const site = join(dist, "site");
const engine = join(here, "../../engine/build", process.env.ENGINE_BUILD || "release");
// The engine asks for its modules by their own names; on the web they are .wasm files, which every server knows.
const ENGINE_FILES = { "engine.mjs": "engine.mjs", "engine.wasm": "engine.wasm", "qagame.wasm": "qagame.mp.wasm32.so", "cgame.wasm": "cgame.mp.wasm32.so", "ui.wasm": "ui.mp.wasm32.so" };

await build({
  entryPoints: [join(here, "test/app.test.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  outfile: join(dist, "app.test.mjs"),
  packages: "external",
  logLevel: "warning",
});

if (!process.argv.includes("--tests")) {
  await rm(site, { recursive: true, force: true });
  await mkdir(join(site, "engine"), { recursive: true });
  await build({
    entryPoints: [join(here, "components/engine-host/engine-worker.ts")],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    legalComments: "eof",
    outfile: join(site, "engine/worker.js"),
    logLevel: "warning",
  });
  const hash = createHash("sha256").update(await readFile(join(site, "engine/worker.js")));
  // The sound worklet as a file: a host's content policy may refuse the blob: URL it otherwise comes from.
  await writeFile(join(site, "engine/sound.js"), STREAM_WORKLET_SOURCE);
  hash.update(STREAM_WORKLET_SOURCE);
  for (const [name, built] of Object.entries(ENGINE_FILES)) {
    const bytes = await readFile(join(engine, built)).catch(() => {
      throw new Error(`${join(engine, built)} is missing: build the engine first (make -j in web/engine)`);
    });
    hash.update(bytes);
    await writeFile(join(site, "engine", name), bytes);
  }
  await copyFile(join(root, "COPYING.txt"), join(site, "COPYING.txt"));
  // The licence asks for the source of this very build, so its commit goes beside the address.
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD") + (git("status", "--porcelain", "--untracked-files=no") ? " with changes that are not published" : "");
  await writeFile(join(site, "SOURCE.txt"), (await readFile(join(here, "web/SOURCE.txt"), "utf8")).replace("{commit}", commit));
  const { bytes } = await buildSingleHtml({
    entry: join(here, "web/main.ts"),
    template: join(here, "web/index.html"),
    outfile: join(site, "index.html"),
    // The engine is part of the build's identity, so a new engine is a new version for the service worker.
    define: { ENGINE_VERSION: JSON.stringify(hash.digest("hex").slice(0, 16)) },
    offline: { name: "C engine in the browser", shortName: "C engine", themeColor: "#1c2127", backgroundColor: "#000000", files: ["worker.js", "sound.js", ...Object.keys(ENGINE_FILES)].map((name) => `engine/${name}`) },
  });
  console.log(`built apps/game/dist/site (index.html ${(bytes / 1024).toFixed(0)} KB)`);
}
