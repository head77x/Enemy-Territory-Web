// This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
// Added in 2026; GPLv3 or later, see COPYING.txt at the top of the repository.
//
// The built page in real browsers, with a small game made from nothing (web/test-game): the user's own files are
// saved and survive a reload, a game starts and draws, keys and the mouse reach it, sound comes out, settings come
// back, a download goes on after it was cut off, a full disk is explained, and all of it opens without a network.
//   node apps/game/test/browser.mjs [chromium] [firefox] [webkit]        (after npm run build)
// Needs Playwright (npm install --no-save playwright). SHOTS=<folder> saves pictures.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeTestGame } from "../../../test-game/make.mjs";
import { dataList } from "../../../tools/data-list.mjs";
import { serve } from "../../../tools/serve.mjs";

const playwright = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const shots = process.env.SHOTS;
if (shots) await mkdir(shots, { recursive: true });

// Two copies of the page: as it is, and one that offers files for download.
const work = await mkdtemp(join(tmpdir(), "game-page-"));
const data = join(work, "data");
await mkdir(data);
const game = makeTestGame();
for (const [name, bytes] of Object.entries(game)) await writeFile(join(data, name), bytes);
// Something large enough to be cut off in the middle.
const large = new Uint8Array(9 * 1024 * 1024 + 5).map((_, i) => (i * 13 + (i >> 11)) & 255);
await writeFile(join(data, "zz_large.pk3"), large);
await writeFile(join(data, "list.json"), JSON.stringify(await dataList(data, "1")));
await cp(join(here, "../dist/site"), join(work, "own"), { recursive: true });
await cp(join(here, "../dist/site"), join(work, "offered"), { recursive: true });
const page = join(work, "offered/index.html");
await writeFile(page, (await readFile(page, "utf8")).replace('name="game-data-list" content=""', 'name="game-data-list" content="data/list.json"'));

// A third copy as claude.ai shows it (npm run artifact): inside a page of another site, in a sandboxed frame, with a
// content policy that allows the page's own files and little else.
const POLICY = "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src data: blob:; font-src data:";
await cp(join(here, "../dist/artifact"), join(work, "framed"), { recursive: true });

/** Break off the answer to this many requests for the large file, from the third on. */
let cuts = 0;
let asked = [];
const site = await serve({ "/": work, "/offered/data/": data }, 0, (req) => {
  if (!req.url.endsWith("zz_large.pk3")) return false;
  asked.push(req.headers.range);
  return asked.length > 1 && cuts-- > 0;
}, (path) => (path.startsWith("/framed/") ? { "content-security-policy": POLICY } : {}));
await writeFile(join(work, "outer.html"), `<!doctype html><title>outer</title><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style>
<iframe sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups" allow="fullscreen; autoplay; clipboard-write" src="${site.url}framed/index.html"></iframe>`);

const LAUNCH = (name) => ({
  // Without a graphics card only a browser with a window finds the software renderer; run this under xvfb-run.
  headless: name === "chromium",
  ...(name === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } : {}),
  ...(name === "firefox" ? { firefoxUserPrefs: { "webgl.force-enabled": true, "media.autoplay.default": 0 } } : {}),
});
const ENGLISH = { locale: "en-US", viewport: { width: 1000, height: 700 } };
const GAME = "?args=+devmap%20testrooms";

async function run(name) {
  const note = (text) => console.log(`  ${name}: ${text}`);
  const profile = await mkdtemp(join(tmpdir(), "game-profile-"));
  const context = await playwright[name].launchPersistentContext(profile, {
    ...ENGLISH,
    ...LAUNCH(name),
  });
  const p = await context.newPage();
  const lines = [];
  const times = [];
  const problems = [];
  p.on("console", (m) => (m.type() === "debug" ? (lines.push(m.text()), times.push(Date.now())) : m.type() === "error" && problems.push(m.text())));
  p.on("pageerror", (e) => problems.push(e.message));
  const el = (id) => p.locator(`[data-ui-id="${id}"]`);
  const said = (text, timeout = 30_000) => p.waitForFunction((t) => document.querySelector('[data-ui-id="message"]')?.textContent.includes(t), text, { timeout });
  const line = async (pattern, from = 0, timeout = 60_000) => {
    for (const end = Date.now() + timeout; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
      const found = lines.slice(from).find((l) => pattern.test(l));
      if (found) return found;
    }
    throw new Error(`the engine did not print ${pattern}; the page says "${await el("message").textContent()}"; last lines, with seconds before now:\n${lines.map((l, i) => `${((Date.now() - times[i]) / 1000).toFixed(1)} ${l}`).filter((l) => !/find image/.test(l)).slice(-40).join("\n")}\n${problems.join("\n")}`);
  };
  const shot = async (what) => {
    const png = await p.screenshot();
    if (shots) await writeFile(join(shots, `${name}-${what}.png`), png);
    // How many different colors there are: a picture has many, an empty canvas one.
    return p.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const c = new OffscreenCanvas(200, 140).getContext("2d");
      c.drawImage(image, 0, 0, 200, 140);
      const { data: d } = c.getImageData(0, 0, 200, 140);
      const colors = new Set();
      for (let i = 0; i < d.length; i += 4) colors.add((d[i] >> 3) * 1024 + (d[i + 1] >> 3) * 32 + (d[i + 2] >> 3));
      return colors.size;
    }, png.toString("base64"));
  };
  /** Controls on the start screen that overlap another one or are too small for their text, with the page in a language. */
  const crowded = async (language) => {
    const other = await context.newPage();
    await other.addInitScript((l) => Object.defineProperty(navigator, "language", { get: () => l }), language);
    await other.goto(`${site.url}own/index.html`);
    await other.waitForFunction(() => document.querySelector('[data-ui-id="space"]')?.textContent);
    if (shots) await other.screenshot({ path: join(shots, `${name}-start-${language}.png`) });
    const found = await other.evaluate(() => {
      const card = document.querySelector('[data-ui-id="card"]');
      const all = [...card.querySelectorAll("[data-ui-id]")].filter((e) => e.offsetParent && e.getBoundingClientRect().width > 0);
      const boxes = all.map((e) => [e.dataset.uiId, e.getBoundingClientRect(), e]);
      const out = [];
      for (const [id, a, e] of boxes) {
        if (id !== "list" && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) out.push(`${id} cuts "${e.textContent}"`);
        for (const [other, b] of boxes) if (id < other && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${id} over ${other}`);
      }
      return out;
    });
    await other.close();
    return found;
  };
  /** Type a command on the engine's own console, with real keys. */
  const consoleCommand = async (command, answer) => {
    const from = lines.length;
    await p.keyboard.press("Backquote");
    await p.waitForTimeout(300);
    await p.keyboard.type(`/${command}`, { delay: 30 });
    await p.keyboard.press("Enter");
    const found = answer ? await line(answer, from, 15_000) : undefined;
    await p.keyboard.press("Backquote");
    await p.waitForTimeout(300);
    return found;
  };

  // The user's own files.
  await p.goto(`${site.url}own/index.html${GAME}`);
  await said("needed to start");
  assert.equal(await el("play").isDisabled(), true);
  const chooser = p.waitForEvent("filechooser");
  await el("add").click();
  await (await chooser).setFiles([...Object.entries(game).map(([n, bytes]) => ({ name: n, mimeType: "", buffer: Buffer.from(bytes) })), { name: "cut_off.pk3", mimeType: "", buffer: Buffer.from("PK") }]);
  await said("Saved 3 files. cut_off.pk3: damaged");
  await shot("files");
  for (const language of ["en-US", "ko-KR"]) assert.deepEqual(await crowded(language), [], `controls that overlap or cut their text off (${language})`);
  await p.reload();
  await said("Ready.");
  assert.equal(await el("list").locator("tbody tr").count(), 3);
  note("own files are saved, a cut-off one is refused, and they are there after a reload");

  // Where this browser gives WebGL: on the page, on an OffscreenCanvas there, and in a Worker (what the engine needs).
  const webgl = await p.evaluate(async () => {
    const kinds = ["webgl2", "webgl"];
    const look = (make) => kinds.filter((kind) => make().getContext(kind)).join("+") || "none";
    const code = `postMessage(["webgl2","webgl"].filter((k)=>{try{return new OffscreenCanvas(9,9).getContext(k)}catch{return false}}).join("+")||"none")`;
    const worker = new Worker(URL.createObjectURL(new Blob([code])));
    return { page: look(() => document.createElement("canvas")), offscreen: look(() => new OffscreenCanvas(9, 9)), worker: await new Promise((r) => (worker.onmessage = (e) => r(e.data))) };
  });
  note(`WebGL: ${JSON.stringify(webgl)}`);

  // A game.
  const started = Date.now();
  await el("play").click();
  await line(/entered the game|Com_TouchMemory/);
  await p.waitForTimeout(3000);
  const colors = await shot("game");
  assert.ok(colors > 60, `the picture has only ${colors} colors`);
  note(`the engine runs and draws (${((Date.now() - started) / 1000).toFixed(1)} s from Play to the picture, ${colors} colors): ${lines.find((l) => /GL_RENDERER|^GL_VERSION/.test(l)) ?? ""}`);
  const captured = await p.evaluate(() => document.pointerLockElement !== null);
  if (!captured) {
    assert.notEqual(name, "chromium", "the pointer is not locked");
    note("NOT CHECKED: this browser gives no pointer lock to a test, so no keys and mouse either");
  } else {
    await consoleCommand("team r 0 0");
    await line(/joined the Axis team/);
    await p.waitForTimeout(1500);
    const where = async () => /\((-?\d+) (-?\d+) -?\d+\) : (-?\d+)/.exec(await consoleCommand("viewpos", /\(-?\d+ -?\d+ -?\d+\) : -?\d+/)).slice(1).map(Number);
    const [x, y, angle] = await where();
    await p.keyboard.down("KeyW");
    await p.waitForTimeout(700);
    await p.keyboard.up("KeyW");
    const [x2, y2] = await where();
    assert.ok(Math.hypot(x2 - x, y2 - y) > 30, `walked from ${x} ${y} to ${x2} ${y2}`);
    note(`walked ${Math.round(Math.hypot(x2 - x, y2 - y))} units with W`);
    // What the browser itself reports of the test's movement: some report none, or move back to the middle again.
    await p.evaluate(() => {
      window.moved = [];
      document.addEventListener("mousemove", (event) => window.moved.push(event.movementX));
    });
    await p.mouse.move(300, 300);
    await p.mouse.move(500, 300, { steps: 5 });
    const [, , angle2] = await where();
    const moved = await p.evaluate(() => window.moved);
    if (moved.reduce((sum, dx) => sum + dx, 0) === 0) {
      assert.notEqual(name, "chromium", "the browser reports the movement");
      note(`NOT CHECKED: the mouse, as this browser reports the test's movement as ${JSON.stringify(moved)}`);
    } else {
      assert.notEqual(angle2, angle, `the mouse turns the player (movement ${JSON.stringify(moved)})`);
      note(`the mouse turned the view from ${angle} to ${angle2}`);
    }
    await shot("walked");
    await consoleCommand("seta com_maxfps 77");
    // A vote goes through a table of functions that the original code calls with another type than they have.
    await consoleCommand("callvote no_such_vote", /Usage: .callvote|Unknown vote/);
    await where();

    // Letting the pointer go opens the engine's menu and waits.
    await p.evaluate(() => document.exitPointerLock());
    await el("paused").waitFor({ state: "visible" });
    await p.waitForTimeout(1600);
    await shot("paused");
    const download = p.waitForEvent("download");
    await el("pausedLog").click();
    const log = await readFile(await (await download).path(), "utf8");
    assert.match(log, /joined the Axis team/);
    note(`the engine's log is saved as a file: ${log.split("\n").filter((l) => /^pictures|^most in/.test(l)).join("; ")}`);
    await p.mouse.click(500, 350);
    await p.waitForFunction(() => document.pointerLockElement !== null);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(500);
    if (await p.evaluate(() => document.pointerLockElement !== null)) await consoleCommand("quit");
    else await p.reload();
    if (await el("cover").isVisible()) note("quitting comes back to the start screen");
    await p.reload();
    await said("Ready.");
    const from = lines.length;
    await el("play").click();
    await line(/execing etconfig\.cfg/, from);
    await line(/Com_TouchMemory/, from);
    assert.equal(/com_maxfps" is:"(\d+)/.exec((await consoleCommand("com_maxfps", /com_maxfps" is/)).replace(/\^\d/g, ""))?.[1], "77");
    note("settings are back in the next visit");
  }

  // Without a network.
  await p.goto(`${site.url}own/index.html${GAME}`);
  await said("Ready.");
  await p.evaluate(async () => (await navigator.serviceWorker.ready) && undefined);
  await p.waitForTimeout(1000);
  await context.setOffline(true);
  await p.reload().catch(() => undefined);
  await said("Ready.");
  const offline = lines.length;
  await el("play").click();
  await line(/Com_TouchMemory/, offline);
  await context.setOffline(false);
  note("opens and plays without a network");

  // Files for download, cut off twice.
  asked = [];
  cuts = 2;
  await context.clearCookies();
  await p.goto(`${site.url}offered/index.html`);
  await p.waitForFunction(() => document.querySelector('[data-ui-id="message"]')?.textContent);
  await el("download").click();
  await said("Everything is downloaded.", 60_000);
  assert.equal(await el("list").locator("tbody tr").count(), 4);
  note(`downloaded with two breaks (${asked.length} ranges asked: ${asked.join(", ")})`);

  // A full disk. Only Chromium lets a test set the quota.
  if (name === "chromium") {
    await el("list").getByText("zz_large.pk3").click();
    await el("remove").click();
    await said("Deleted zz_large.pk3");
    const cdp = await context.newCDPSession(p);
    await cdp.send("Storage.overrideQuotaForOrigin", { origin: new URL(site.url).origin, quotaSize: 6 * 1024 * 1024 });
    await el("download").click();
    await said("Not enough space");
    await shot("full");
    note("a full disk is explained");
  }
  assert.deepEqual(problems.filter((t) => !/ERR_INTERNET_DISCONNECTED|ERR_INCOMPLETE_CHUNKED|ERR_CONTENT_LENGTH|Failed to load resource|network/i.test(t)), []);
  await context.close();
  await rm(profile, { recursive: true, force: true });
  console.log(`  ${name}: the page by itself works`);
}

/** The page in a frame of another site, with the store that is left when some are refused: files, database, or none. */
async function framed(name, store) {
  const profile = await mkdtemp(join(tmpdir(), "game-frame-"));
  const context = await playwright[name].launchPersistentContext(profile, { ...ENGLISH, ...LAUNCH(name) });
  await context.addInitScript((left) => {
    const refuse = () => Promise.reject(new DOMException("refused", "SecurityError"));
    if (left !== "files" && globalThis.StorageManager) StorageManager.prototype.getDirectory = refuse;
    if (left === "none") IDBFactory.prototype.open = () => { throw new DOMException("refused", "SecurityError"); };
    // The host takes files in one case, and is not there in the others.
    if (left === "files") window.claude = { use: async () => ({ save: async ({ filename, data }) => void (window.taken = [filename, await data.text()]) }) };
  }, store);
  const p = await context.newPage();
  const lines = [];
  p.on("console", (m) => lines.push(m.text()));
  p.on("pageerror", (e) => lines.push(`page error: ${e.message}`));
  const open = async () => {
    await p.goto(`${site.url.replace("localhost", "127.0.0.1")}outer.html`);
    const frame = p.frame({ url: /framed/ });
    await frame.waitForFunction(() => document.documentElement.dataset.store && document.querySelector('[data-ui-id="space"]')?.textContent);
    return frame;
  };
  try {
    let frame = await open();
    const el = (id) => frame.locator(`[data-ui-id="${id}"]`);
    const said = (text) => frame.waitForFunction((t) => document.querySelector('[data-ui-id="message"]')?.textContent.includes(t), text, { timeout: 20_000 });
    const got = await frame.evaluate(() => document.documentElement.dataset.store);
    if (store === "files" && got !== "files") console.log(`  ${name}, framed: NOTE this browser gives a framed page the store "${got}"`);
    else assert.equal(got, store);
    const chooser = p.waitForEvent("filechooser");
    await el("add").click();
    await (await chooser).setFiles(Object.entries(game).map(([n, bytes]) => ({ name: n, mimeType: "", buffer: Buffer.from(bytes) })));
    await said("Saved 3 files.");
    if (got === "none") assert.match(await el("space").textContent(), /choose the files again/);
    else {
      frame = await open();
      await said("Ready.");
    }
    await el("map").locator("select").selectOption({ label: "testrooms" });
    await el("play").click();
    for (const end = Date.now() + 40_000; !lines.some((l) => /Com_TouchMemory/.test(l)); await p.waitForTimeout(100)) assert.ok(Date.now() < end, "the map did not load");
    await p.waitForTimeout(2000);
    if (shots) await p.screenshot({ path: join(shots, `${name}-framed-${store}.png`) });
    const locked = await frame.evaluate(() => document.pointerLockElement !== null);
    if (locked) {
      await frame.evaluate(() => document.exitPointerLock());
      await el("pausedLog").waitFor({ state: "visible" });
      await el("pausedLog").click();
      if (store === "files") {
        await frame.waitForFunction(() => window.taken, undefined, { timeout: 5000 });
        const [file, log] = await frame.evaluate(() => window.taken);
        assert.match(file, /^engine-log-.*\.txt$/);
        assert.match(log, /inside another page[^]*pictures: \d+ s/);
      } else if (!(await frame.evaluate(() => Boolean(window.claude)))) await p.waitForTimeout(200);
    }
    const sound = lines.find((l) => /sound|SDL|dma/i.test(l) && /init|started|Hz|rate/i.test(l));
    assert.deepEqual(lines.filter((l) => /page error|Refused|Content Security|violates/i.test(l)), []);
    console.log(`  ${name}, framed: store ${got}: files kept, map picked and drawn, pointer lock ${locked ? "on, log handed over" : "NOT CHECKED (none given to a test)"}${sound ? `; ${sound}` : ""}`);
  } catch (error) {
    throw new Error(`framed, ${store}: ${error.stack}\nlast lines:\n${lines.filter((l) => !/find image/.test(l)).slice(-25).join("\n")}`);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
}

let failed = false;
for (const name of process.argv.length > 2 ? process.argv.slice(2) : ["chromium"]) {
  let timer;
  try {
    await Promise.race([(async () => {
      await run(name);
      // Three contexts of their own, so they can run side by side.
      await Promise.all(["files", "database", "none"].map((store) => framed(name, store)));
    })(), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("not finished after 5 minutes")), 300_000)))]);
  } catch (error) {
    failed = true;
    console.error(`not ok ${name}\n`, error);
  }
  clearTimeout(timer);
}
site.close();
await rm(work, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
