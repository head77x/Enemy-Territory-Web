/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import { AudioStream } from "vibe-prefab/components/audio-stream/index.js";
import { HttpFetch } from "vibe-prefab/components/http-fetch/index.js";
import { InputCapture } from "vibe-prefab/components/input-capture/index.js";
import { OfflineShell } from "vibe-prefab/components/offline-shell/index.js";
import { StorageOpfs } from "vibe-prefab/components/storage-opfs/index.js";
import { UiDom } from "vibe-prefab/components/ui-dom/index.js";
import { use } from "vibe-prefab/framework/program.js";
import { createGameProgram, HOST, SESSION } from "../things.js";

// Host entry: choose the browser's components and drive the Program. The page's <meta> tags hold what whoever
// puts the page on a server may want to change without building it again.
const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? "";
const even = (n: number) => Math.round(n / 2) * 2;
const scale = Math.min(window.devicePixelRatio || 1, 1920 / window.innerWidth);
// ?args=+devmap testrooms starts the engine with those arguments. Read by hand, as URLSearchParams turns + into a space.
const args = /[?&]args=([^&]*)/.exec(location.search)?.[1];

declare const ENGINE_VERSION: string;
document.documentElement.dataset.engineVersion = ENGINE_VERSION;

const picture = { width: Math.max(640, even(window.innerWidth * scale)), height: Math.max(480, even(window.innerHeight * scale)) };
const program = createGameProgram({
  log: { about: [navigator.userAgent, `build ${ENGINE_VERSION}, picture ${picture.width} x ${picture.height}, pixel ratio ${window.devicePixelRatio}`] },
  ui: use("ui", UiDom, { root: document.getElementById("app") }),
  http: use("http", HttpFetch),
  storage: use("storage", StorageOpfs, { directory: "game" }),
  sound: use("sound", AudioStream),
  capture: use("capture", InputCapture, { selector: "#game", onKey: SESSION, onText: SESSION, onCapture: SESSION, onMove: HOST, onButton: HOST, onWheel: HOST }),
  shell: use("shell", OfflineShell),
  language: navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en",
  dataURL: meta("game-data-list") && new URL(meta("game-data-list"), location.href).href,
  sourceURL: meta("source-code"),
  picture,
  args: args ? decodeURIComponent(args).split(" ").filter(Boolean) : [],
});

let last = performance.now();
const frame = (now: number) => {
  program.tick(Math.min((now - last) / 1000, 0.25));
  last = now;
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
