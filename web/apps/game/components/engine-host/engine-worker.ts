/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
/**
 * The Worker that runs the engine: its own thread, an OffscreenCanvas, and resource files read from disk.
 * It is built to engine/worker.js, beside engine.mjs, engine.wasm and the game modules.
 */
import { type EmscriptenFs, mountPacks } from "./pack-fs.js";
import type { FromEngine, HomeFile, ToEngine } from "./protocol.js";
import { SoundPump } from "./sound-pump.js";

type Engine = {
  FS: EmscriptenFs;
  HEAP16: Int16Array;
  callMain(args: string[]): void;
  stringToNewUTF8(text: string): number;
  _free(pointer: number): void;
  _Web_Key(key: number, down: number): void;
  _Web_Char(character: number): void;
  _Web_Mouse(dx: number, dy: number): void;
  _Web_ReleaseKeys(): void;
  _Web_Command(text: number): void;
  _Web_SoundRing(): number;
  _Web_SoundRingFrames(): number;
  _Web_SoundAdvance(frames: number): void;
};
type Scope = { postMessage(message: FromEngine, transfer?: Transferable[]): void; onmessage: ((event: { data: ToEngine }) => void) | null; close(): void };

/** Reads a Blob while the caller waits; browsers have it in Workers only (and TypeScript's page types leave it out). */
declare const FileReaderSync: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };

const scope = globalThis as unknown as Scope;
const send = (message: FromEngine, transfer: Transferable[] = []) => scope.postMessage(message, transfer);
const MODULES = ["qagame", "cgame", "ui"];
const HOME = "/home";
/** Milliseconds between two looks for files the engine has written. */
const SAVE_EVERY = 3000;

let engine: Engine | null = null;
let ended = false;
let saving: ReturnType<typeof setInterval> | undefined;
/** Mouse movement smaller than a pixel, kept for the next one. */
let rest = { x: 0, y: 0 };

/** Every file under the home folder, by path relative to it, with a mark that changes when it is written. */
const marks = new Map<string, string>();
function homeFiles(FS: EmscriptenFs, folder = ""): Map<string, string> {
  const found = new Map<string, string>();
  for (const name of FS.readdir(`${HOME}/${folder}`)) {
    if (name === "." || name === "..") continue;
    const path = folder ? `${folder}/${name}` : name;
    // The mark of a running game. Pages are closed without saying goodbye, and a mark left behind would make the
    // engine think that it crashed and reset the video settings.
    if (name === "profile.pid") continue;
    const { mode, size, mtime } = FS.stat(`${HOME}/${path}`);
    if (FS.isDir(mode)) for (const [p, mark] of homeFiles(FS, path)) found.set(p, mark);
    else found.set(path, `${size}:${mtime.getTime()}`);
  }
  return found;
}

function save(): void {
  const FS = engine?.FS;
  if (!FS) return;
  const now = homeFiles(FS);
  const changed: HomeFile[] = [];
  for (const [path, mark] of now) if (marks.get(path) !== mark) changed.push({ path, bytes: FS.readFile(`${HOME}/${path}`).slice() });
  const removed = [...marks.keys()].filter((path) => !now.has(path));
  marks.clear();
  for (const [path, mark] of now) marks.set(path, mark);
  if (changed.length || removed.length) send({ type: "files", changed, removed }, changed.map((f) => f.bytes.buffer as ArrayBuffer));
}

function end(error?: string): void {
  if (ended) return;
  ended = true;
  clearInterval(saving);
  try {
    save();
  } catch {
    // The engine stopped in the middle of something; what was saved before stays.
  }
  send(error === undefined ? { type: "ended" } : { type: "ended", error });
}

async function run({ canvas, packs, home, args, sound }: Extract<ToEngine, { type: "run" }>): Promise<void> {
  const here = new URL(".", import.meta.url);
  const fetched = async (name: string) => {
    const response = await fetch(new URL(name, here));
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  const [{ default: createEngine }, ...modules] = await Promise.all([import(new URL("engine.mjs", here).href) as Promise<{ default: (options: object) => Promise<Engine> }>, ...MODULES.map((name) => fetched(`${name}.wasm`))]);

  let pump: SoundPump | null = null;
  let loading = false;
  let frames = 0;
  let worst = 0;
  let last = performance.now();
  let measured = last;
  const host = {
    onPrint: (text: string) => {
      send({ type: "print", text });
      // The browser shows no new picture while a map loads, so the page has to say how far it is.
      const step = /^LOADING\.\.\. ?(.*)/.exec(text)?.[1]?.replace(/^\s*-\s*/, "").trim();
      if (step) send({ type: "loading", step });
      loading ||= Boolean(step);
    },
    onFatal: (text: string) => end(text),
    onQuit: () => end(),
    onOpenURL: (url: string) => send({ type: "openURL", url }),
    onVideoMode: (width: number, height: number) => send({ type: "video", width, height }),
    onWantPointer: () => undefined,
    onFrame: (draws: number, triangles: number, vertexBytes: number) => {
      pump?.pump();
      if (loading && !(loading = false)) send({ type: "loading", step: "" });
      const now = performance.now();
      frames++;
      worst = Math.max(worst, now - last);
      last = now;
      if (now - measured < 1000) return;
      send({ type: "stats", stats: { fps: Math.round((frames * 1000) / (now - measured)), draws, triangles, vertexBytes, worstFrame: Math.round(worst) } });
      [frames, worst, measured] = [0, 0, now];
    },
    onSoundStart: () => {
      const m = engine;
      if (!sound || !m) return 0;
      pump?.stop();
      pump = new SoundPump(sound, { heap: () => m.HEAP16, at: m._Web_SoundRing() >> 1, frames: m._Web_SoundRingFrames(), advance: (n) => m._Web_SoundAdvance(n) }, () => performance.now());
      return sound.sampleRate;
    },
    onSoundStop: () => {
      pump?.stop();
      pump = null;
    },
  };
  const reader = new FileReaderSync();
  engine = await createEngine({
    canvas,
    host,
    print: (text: string) => send({ type: "print", text: `${text}\n` }),
    printErr: (text: string) => send({ type: "print", text: `${text}\n` }),
    onAbort: (what: unknown) => end(`The engine stopped: ${String(what)}`),
  });
  const FS = engine.FS;
  FS.mkdirTree("/engine");
  MODULES.forEach((name, i) => FS.writeFile(`/engine/${name}.mp.wasm32.so`, modules[i] as Uint8Array));
  mountPacks(FS, "/game/etmain", packs, (blob) => reader.readAsArrayBuffer(blob));
  for (const { path, bytes } of home) {
    FS.mkdirTree(`${HOME}/${path.split("/").slice(0, -1).join("/")}`);
    FS.writeFile(`${HOME}/${path}`, bytes);
  }
  for (const [path, mark] of homeFiles(FS)) marks.set(path, mark);
  engine.callMain(args);
  if (ended) return;
  saving = setInterval(save, SAVE_EVERY);
  send({ type: "started" });
}

/** A thrown error that is only Emscripten's way to unwind after an exit is not one. */
const isExit = (failure: unknown) => (failure as { name?: unknown } | null)?.name === "ExitStatus";
const text = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

function take(message: ToEngine): void {
  if (message.type === "run") {
    run(message).catch((failure: unknown) => {
      if (!isExit(failure)) end(text(failure));
    });
    return;
  }
  const m = engine;
  if (!m || ended) return;
  switch (message.type) {
    case "key":
      return m._Web_Key(message.key, message.down ? 1 : 0);
    case "char":
      return m._Web_Char(message.char);
    case "mouse": {
      const x = message.dx + rest.x;
      const y = message.dy + rest.y;
      rest = { x: x - Math.trunc(x), y: y - Math.trunc(y) };
      if (Math.trunc(x) || Math.trunc(y)) m._Web_Mouse(Math.trunc(x), Math.trunc(y));
      return;
    }
    case "releaseKeys":
      return m._Web_ReleaseKeys();
    case "command": {
      const pointer = m.stringToNewUTF8(message.text);
      m._Web_Command(pointer);
      return m._free(pointer);
    }
    case "save":
      return save();
  }
}

scope.onmessage = ({ data }) => take(data);
// The main loop throws outside of any call made here.
globalThis.addEventListener?.("error", (event) => {
  if (!isExit((event as ErrorEvent).error)) end(text((event as ErrorEvent).error ?? (event as ErrorEvent).message));
});
globalThis.addEventListener?.("unhandledrejection", (event) => {
  if (!isExit((event as PromiseRejectionEvent).reason)) end(text((event as PromiseRejectionEvent).reason));
});
