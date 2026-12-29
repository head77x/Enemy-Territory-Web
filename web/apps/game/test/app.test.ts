/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
// Tests of the game page that need no browser: stand-ins for the screen, the network, the store, and the Worker.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { HttpMemory } from "vibe-prefab/components/http-memory/index.js";
import { StorageMemory } from "vibe-prefab/components/storage-memory/index.js";
import { UiMemory } from "vibe-prefab/components/ui-memory/index.js";
import { Component, type ComponentClass, type Payload, type Reply } from "vibe-prefab/framework/component.js";
import { use } from "vibe-prefab/framework/program.js";
import { Probe, type Received } from "vibe-prefab/framework/testing.js";
import { interfaces } from "vibe-prefab/interfaces/index.js";
import { checkComponent, type ComponentManifest } from "vibe-prefab/schema.js";
import { EngineHost, type EngineWorker } from "../components/engine-host/index.js";
import engineHostManifest from "../components/engine-host/component.json" with { type: "json" };
import { engineButton, engineKey, WHEEL_DOWN, WHEEL_UP } from "../components/engine-host/keys.js";
import { type EmscriptenFs, mountPacks } from "../components/engine-host/pack-fs.js";
import type { FromEngine, ToEngine } from "../components/engine-host/protocol.js";
import { SoundPump } from "../components/engine-host/sound-pump.js";
import { EngineLog } from "../components/engine-log/index.js";
import engineLogManifest from "../components/engine-log/component.json" with { type: "json" };
import { GameSession } from "../components/game-session/index.js";
import gameSessionManifest from "../components/game-session/component.json" with { type: "json" };
import { HomeFiles } from "../components/home-files/index.js";
import homeFilesManifest from "../components/home-files/component.json" with { type: "json" };
import { MapList, mapsIn } from "../components/map-list/index.js";
import mapListManifest from "../components/map-list/component.json" with { type: "json" };
import { StartScreen } from "../components/start-screen/index.js";
import startScreenManifest from "../components/start-screen/component.json" with { type: "json" };
// @ts-expect-error: plain JavaScript without types
import { makePk3 } from "../../../test-game/zip.mjs";
import { TEXTS } from "../components/start-screen/texts.js";
import { createGameProgram, type GameOptions } from "../things.js";

const OWN: [ComponentClass, unknown][] = [[EngineHost, engineHostManifest], [EngineLog, engineLogManifest], [GameSession, gameSessionManifest], [HomeFiles, homeFilesManifest], [MapList, mapListManifest], [StartScreen, startScreenManifest]];

test("the app's own components match their manifests", () => {
  for (const [type, manifest] of OWN) assert.deepEqual(checkComponent(type, manifest as ComponentManifest, interfaces), [], type.name);
});

/** An http component with a few files, answered whole. */
class FileServer extends Component {
  files: Record<string, string | Uint8Array> = {};
  request({ url, reply }: { url: string; reply?: Reply }): void {
    const file = this.files[new URL(url).pathname];
    this.reply(reply, file === undefined ? { status: 404, ok: false } : { status: 200, ok: true, headers: {}, ...(typeof file === "string" ? { body: file } : { bytes: file }) });
  }
}

/** The smallest zip file: an empty directory's end mark, after some bytes that make files differ. */
const pk3 = (content: string) => new File([content, new Uint8Array([0x50, 0x4b, 5, 6, ...new Array(18).fill(0)])], "x.pk3");
const picked = (path: string, file: Blob) => ({ name: path.split("/").pop() as string, path, type: "", size: file.size, file });

/** The parts of a page that file-download uses; it keeps what was saved. */
function downloadPage(downloads: { name: string; text: Promise<string> }[]) {
  const createElement = () => {
    const link = { href: "", download: "", style: {}, click: () => void downloads.push({ name: link.download, text: fetch(link.href).then((r) => r.text()) }), remove: () => undefined };
    return link;
  };
  return { createElement, body: { appendChild: () => undefined } };
}

function setup(more: Partial<GameOptions> = {}) {
  const errors: unknown[] = [];
  const heard: Received[] = [];
  const sent: ToEngine[] = [];
  const lines: string[] = [];
  const downloads: { name: string; text: Promise<string> }[] = [];
  let worker: EngineWorker | null = null;
  const createWorker = (): EngineWorker => (worker = { postMessage: (m) => void sent.push(m), terminate: () => void (worker = null), onmessage: null, onerror: null });
  const press: (() => void)[] = [];
  const createCanvas = () => ({ transferControlToOffscreen: () => ({}) as OffscreenCanvas, remove: () => undefined, addEventListener: (_: string, listener: () => void) => void press.push(listener) });
  const probe = (key: string) => ({ key, type: Probe as ComponentClass, props: { received: heard } });
  const program = createGameProgram({
    ui: use("ui", UiMemory, { width: 1000, height: 700 }),
    http: use("http", HttpMemory, { routes: [] }),
    storage: use("storage", StorageMemory),
    sound: probe("sound"),
    capture: probe("capture"),
    engine: { createWorker, createCanvas },
    log: { write: (line: string) => void lines.push(line), about: ["a browser"] },
    saver: { document: downloadPage(downloads) },
    language: "en",
    dataURL: "",
    sourceURL: "https://example.test/source",
    picture: { width: 800, height: 600 },
    program: { onError: (e) => void errors.push(e) },
    ...more,
  });
  program.addThing({ id: "answers", components: [probe("probe")] });
  const idle = async () => {
    program.tick(0.016);
    await program.whenIdle();
  };
  const send = async (thing: string, component: string, action: string, payload: Payload = {}) => {
    program.send({ thing, component }, action, payload);
    await idle();
  };
  let n = 0;
  const ask = async (thing: string, component: string, action: string, payload: Payload = {}) => {
    const name = `a${n++}`;
    await send(thing, component, action, { ...payload, reply: { to: { thing: "answers", component: "probe" }, action: name } });
    return heard.find((h) => h.action === name)?.payload as Payload;
  };
  const element = async (id: string) => (await ask("ui", "ui", "inspect", { id })).element as { text: string; attrs: Record<string, string>; layout: { visible: boolean } };
  const text = async (id: string) => (await element(id)).text;
  const enabled = async (id: string) => (await element(id)).attrs.disabled === undefined;
  const visible = async (id: string) => (await element(id)).layout.visible;
  const rows = async () => (await ask("list", "grid", "getRows")).rows as string[][];
  const add = (files: ReturnType<typeof picked>[]) => send("start", "screen", "onPicked", { files });
  const engine = async (message: FromEngine) => {
    worker?.onmessage?.({ data: message });
    await idle();
  };
  const click = (id: string) => send("ui", "ui", "dispatch", { id, event: "click" });
  return { program, errors, heard, sent, lines, downloads, idle, send, ask, text, enabled, visible, rows, add, engine, click, press, running: () => worker !== null };
}

const needed = [picked("etmain/pak0.pk3", pk3("one")), picked("etmain/mp_bin.pk3", pk3("two"))];
const T = TEXTS.en;

test("the start screen saves the user's files, and lets a game start once the needed ones are there", async () => {
  const g = setup();
  await g.idle();
  assert.equal(await g.text("message"), T.needed("pak0.pk3, mp_bin.pk3"));
  assert.equal(await g.enabled("play"), false);
  await g.add([picked("Game/etmain/PAK0.pk3", pk3("one")), picked("Game/other/z_other.pk3", pk3("no")), picked("Game/etmain/cut.pk3", new Blob(["PK, but cut off"]))]);
  assert.equal(await g.text("message"), `${T.imported(1)} ${T.notPack("cut.pk3")}`);
  assert.deepEqual((await g.rows()).map((r) => r[0]), ["PAK0.pk3"], "other folders' files are left out");
  await g.add([needed[1] as (typeof needed)[0]]);
  assert.equal(await g.enabled("play"), true);
  assert.equal(await g.visible("download"), false, "nothing is offered without a list");
  await g.send("start", "screen", "onSelectCell", { row: 0 });
  await g.click("remove");
  assert.deepEqual([(await g.rows()).map((r) => r[0]), await g.enabled("play"), await g.text("message")], [["mp_bin.pk3"], false, T.removed("PAK0.pk3")]);
  assert.deepEqual(g.errors, []);
});

test("files listed at the data address are offered, downloaded, and checked", async () => {
  const bytes = new Uint8Array(await pk3("one").arrayBuffer());
  const hash = `sha256-${createHash("sha256").update(bytes).digest("hex")}`;
  const list = { version: "1", assets: [{ id: "pak0.pk3", url: "pak0.pk3", size: bytes.length, hash }] };
  const g = setup({ dataURL: "https://data.example.test/list.json", http: use("http", FileServer, { files: { "/list.json": JSON.stringify(list), "/pak0.pk3": bytes } }) });
  await g.idle();
  assert.deepEqual([await g.visible("download"), (await g.rows())[0]?.[2]], [true, T.state.absent]);
  await g.click("download");
  assert.deepEqual([await g.text("message"), (await g.rows())[0]?.[2]], [T.downloaded, T.state.different]);
  assert.deepEqual(g.errors, []);
});

test("a list that cannot be loaded is told, and saved files still work", async () => {
  const g = setup({ dataURL: "https://data.example.test/none.json", http: use("http", FileServer) });
  await g.idle();
  assert.equal(await g.text("message"), T.noList);
  await g.add(needed);
  assert.equal(await g.enabled("play"), true);
});

test("a game gets the files, saved settings and sound; Escape and clicks pause and go on; quitting comes back", async () => {
  const g = setup();
  await g.add(needed);
  await g.click("play");
  assert.deepEqual(g.heard.filter((h) => ["capture", "open"].includes(h.action)).map((h) => h.action), ["capture", "open"]);
  assert.equal(g.sent.length, 0, "it waits for the sound");
  const { port1 } = new MessageChannel();
  await g.send("game", "session", "onSound", { port: port1, sampleRate: 48000 });
  const run = g.sent[0] as Extract<ToEngine, { type: "run" }>;
  assert.deepEqual([run.type, run.packs.map((p) => p.name).sort(), run.home, run.sound?.sampleRate], ["run", ["mp_bin.pk3", "pak0.pk3"], [], 48000]);
  assert.deepEqual(run.args, ["+set", "r_mode", "-1", "+set", "r_customwidth", "800", "+set", "r_customheight", "600"]);
  await g.engine({ type: "started" });
  assert.equal(await g.visible("cover"), false);

  // As input-capture sends them, without waiting in between: the character must not overtake its key.
  g.program.send({ thing: "game", component: "session" }, "onKey", { code: "KeyW", down: true });
  g.program.send({ thing: "game", component: "session" }, "onText", { text: "w" });
  await g.idle();
  await g.send("game", "engine", "onMove", { dx: 4, dy: -1 });
  await g.send("game", "engine", "onWheel", { steps: -1 });
  assert.deepEqual(g.sent.slice(1), [{ type: "key", key: 119, down: true }, { type: "char", char: 119 }, { type: "mouse", dx: 4, dy: -1 }, { type: "key", key: WHEEL_UP, down: true }, { type: "key", key: WHEEL_UP, down: false }]);

  for (const text of ["^3one ^7li", "ne\ntwo\nthr"]) await g.engine({ type: "print", text });
  assert.deepEqual([g.lines, (await g.ask("game", "log", "getLines")).lines], [["one line", "two"], ["one line", "two"]]);

  // The log as a file, also while the game runs.
  await g.engine({ type: "stats", stats: { fps: 60, draws: 700, triangles: 9000, vertexBytes: 1, worstFrame: 21 } });
  await g.engine({ type: "stats", stats: { fps: 30, draws: 900, triangles: 8000, vertexBytes: 1, worstFrame: 90 } });
  await g.click("log");
  assert.match(g.downloads[0]?.name ?? "", /^engine-log-[\d-]+\.txt$/);
  const saved = (await g.downloads[0]?.text)?.split("\n") ?? [];
  assert.deepEqual([saved[1], saved[2], saved[3], saved.slice(-3)], ["a browser", "pictures: 2 s measured, 60 fps in the middle, 30 at worst, longest picture 90 ms", "most in one picture: 900 draws, 9000 triangles", ["one line", "two", "thr"]]);

  await g.engine({ type: "loading", step: "sounds" });
  assert.deepEqual([await g.visible("loading"), await g.text("loading")], [true, T.loading("sounds")]);
  await g.engine({ type: "loading", step: "" });
  assert.equal(await g.visible("loading"), false);

  g.sent.length = 0;
  await g.send("game", "session", "onCapture", { captured: false });
  assert.deepEqual([g.sent, await g.visible("paused"), await g.visible("pausedLog")], [[{ type: "key", key: 27, down: true }, { type: "key", key: 27, down: false }], true, true]);
  g.press[0]?.();
  await g.idle();
  assert.equal(g.heard.filter((h) => h.action === "capture").length, 2);
  await g.send("game", "session", "onCapture", { captured: true });
  assert.deepEqual([await g.visible("paused"), await g.visible("pausedLog")], [false, false]);

  await g.engine({ type: "files", changed: [{ path: "etmain/profiles/a b_c/etconfig.cfg", bytes: new Uint8Array([1, 2]) }], removed: [] });
  await g.engine({ type: "ended" });
  assert.deepEqual([g.running(), await g.visible("cover")], [false, true]);

  // The next game starts with what the engine wrote, and without the first game's settings.
  g.sent.length = 0;
  await g.click("play");
  await g.send("game", "session", "onSound", { error: "no sound here" });
  const again = g.sent[0] as Extract<ToEngine, { type: "run" }>;
  assert.deepEqual([again.home, again.sound, again.args], [[{ path: "etmain/profiles/a b_c/etconfig.cfg", bytes: new Uint8Array([1, 2]) }], null, []]);
  await g.engine({ type: "ended", error: "^1Couldn't load default.cfg" });
  assert.equal(await g.text("message"), T.ended("Couldn't load default.cfg"));
  assert.equal(await g.enabled("play"), true);
  port1.close();
  assert.deepEqual(g.errors, []);
});

test("the maps in the files can be started at once; without storage or downloads the page says so", async () => {
  const files: Record<string, Uint8Array> = { "pak0.pk3": makePk3({ "maps/readme.txt": "x" }), "mp_bin.pk3": makePk3({ x: "x" }), "pak1.pk3": makePk3({ "maps/testrooms.bsp": "x", "maps/testrooms.script": "x", "maps/bad name.bsp": "x" }) };
  assert.deepEqual(await mapsIn(new Blob([files["pak1.pk3"] as Uint8Array<ArrayBuffer>])), ["testrooms"]);
  assert.deepEqual(await mapsIn(new Blob(["no zip"])), []);
  const g = setup({ temporary: true, saver: { deliver: () => Promise.reject(new Error("not here")) } });
  await g.idle();
  assert.equal(await g.text("space"), T.temporary);
  await g.add(Object.entries(files).map(([name, bytes]) => picked(`etmain/${name}`, new Blob([bytes as Uint8Array<ArrayBuffer>]))));
  assert.match(await g.text("map"), /Game menu.*testrooms/);
  await g.send("start", "screen", "onChange", { itemIndex: 1 });
  await g.click("play");
  await g.send("game", "session", "onSound", { error: "no sound here" });
  assert.deepEqual((g.sent[0] as Extract<ToEngine, { type: "run" }>).args.slice(-2), ["+devmap", "testrooms"]);
  await g.engine({ type: "ended" });
  assert.match(await g.text("map"), /testrooms/);
  await g.click("log");
  assert.equal(await g.text("message"), T.copied);
  assert.match(String((await g.ask("files", "clipboard", "getText")).text), /a browser/);
  assert.deepEqual(g.errors, []);
});

test("keys have the engine's own numbers", () => {
  // The numbers in keycodes.h, counted as the C compiler does. The tests run from the repository.
  const header = join(dirname(fileURLToPath(import.meta.url)), "../../../../src/ui/keycodes.h");
  assert.ok(existsSync(header), header);
  const numbers: Record<string, number> = {};
  let next = 0;
  for (const [, name, , value] of readFileSync(header, "latin1").split("typedef enum")[1]?.matchAll(/^\s*(K_\w+)\s*(=\s*(\d+))?/gm) ?? []) next = (numbers[name as string] = value ? Number(value) : next) + 1;
  const pairs: [string, string][] = [["Tab", "TAB"], ["Backspace", "BACKSPACE"], ["ArrowUp", "UPARROW"], ["ShiftLeft", "SHIFT"], ["End", "END"], ["F1", "F1"], ["F12", "F12"], ["Numpad7", "KP_HOME"], ["NumpadEqual", "KP_EQUALS"], ["Escape", "ESCAPE"]];
  for (const [code, name] of pairs) assert.equal(engineKey(code), numbers[`K_${name}`], code);
  assert.deepEqual([0, 1, 2, 3, 4].map(engineButton), [1, 3, 2, 4, 5].map((n) => numbers[`K_MOUSE${n}`]));
  assert.deepEqual([WHEEL_DOWN, WHEEL_UP], [numbers.K_MWHEELDOWN, numbers.K_MWHEELUP]);
  assert.deepEqual([engineKey("KeyQ"), engineKey("Digit4"), engineKey("Backquote"), engineKey("BrowserBack")], [113, 52, 96, undefined]);
});

test("resource files are read piece by piece, exactly", () => {
  const bytes = Uint8Array.from({ length: 700_000 }, (_, i) => (i * 7 + (i >> 9)) & 255);
  let reads = 0;
  // A stand-in Blob that can be read at once, as FileReaderSync does.
  const blob = (from: number, to: number): Blob => ({ size: to - from, slice: (a: number, b: number) => blob(Math.min(from + a, to), Math.min(from + b, to)), from, to }) as unknown as Blob;
  const readSync = (b: Blob) => {
    reads++;
    const { from, to } = b as unknown as { from: number; to: number };
    return bytes.slice(from, to).buffer;
  };
  type Ops = { read(s: object, buffer: Uint8Array, offset: number, length: number, position: number): number; write(): void };
  const nodes: Record<string, { stream_ops: Ops; node_ops: { getattr(n: object): { size: number } } }> = {};
  let ids = 1;
  const FS = {
    createNode: (_: unknown, name: string, mode: number) => (nodes[name] = { id: ids++, name, mode } as never),
    ErrnoError: class extends Error {},
    mkdirTree: () => undefined,
    mount: (type: { mount(): unknown }) => type.mount(),
  } as unknown as EmscriptenFs;
  mountPacks(FS, "/game/etmain", [{ name: "pak0.pk3", file: blob(0, bytes.length) }], readSync);
  const node = nodes["pak0.pk3"] as (typeof nodes)[string];
  assert.equal(node.node_ops.getattr(node).size, 700_000);
  const read = (position: number, length: number) => {
    const buffer = new Uint8Array(length + 2);
    const n = node.stream_ops.read({ node, position }, buffer, 1, length, position);
    assert.deepEqual([...buffer.subarray(1, 1 + n)], [...bytes.subarray(position, position + n)]);
    return n;
  };
  for (let at = 0; at < 1000; at += 4) read(at, 4);
  assert.equal(reads, 1, "small reads share a piece");
  assert.deepEqual([read(262_140, 10), read(100, 600_000), read(699_990, 100), read(800_000, 5)], [10, 600_000, 10, 0]);
  assert.throws(() => node.stream_ops.write());
});

test("the sound pump keeps a steady amount waiting and takes the ring in order", () => {
  const frames = 16384;
  const heap = new Int16Array(4 + frames * 2);
  for (let i = 0; i < frames; i++) heap[4 + i * 2] = heap[5 + i * 2] = i % 30_000;
  const blocks: Int16Array[] = [];
  let advanced = 0;
  let now = 0;
  const port = { postMessage: (b: Int16Array | "flush") => void (b !== "flush" && blocks.push(b)), onmessage: null as ((e: object) => void) | null };
  const pump = new SoundPump({ port: port as unknown as MessagePort, sampleRate: 48_000 }, { heap: () => heap, at: 4, frames, advance: (n) => void (advanced += n) }, () => now);
  let played = 0;
  for (let i = 0; i < 120; i++) {
    pump.pump();
    now += 16;
    played = Math.min(advanced, played + 768);
    port.onmessage?.({ data: { played, queued: advanced - played, gaps: 0 } });
    assert.ok(advanced - played > 0 && advanced - played <= 48_000 * 0.06, `${advanced - played} waiting`);
  }
  let expected = 0;
  for (const b of blocks) for (let i = 0; i < b.length; i += 2) assert.equal(b[i], expected++ % frames % 30_000);
  assert.equal(expected, advanced);
});
