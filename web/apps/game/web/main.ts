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
import { StorageIndexedDb } from "vibe-prefab/components/storage-indexeddb/index.js";
import { StorageMemory } from "vibe-prefab/components/storage-memory/index.js";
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

/** The store this browser gives the page: the file system, a database, or none. A page inside another page may get less. */
async function findStore(): Promise<"files" | "database" | "none"> {
  const works = (attempt: () => Promise<unknown>) =>
    Promise.race([attempt().then(() => true), new Promise<boolean>((resolve) => setTimeout(resolve, 3000, false))]).catch(() => false);
  const files = async () => {
    const root = await navigator.storage.getDirectory();
    await (await root.getFileHandle("probe", { create: true })).getFile();
    await root.removeEntry("probe");
  };
  const database = () =>
    new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("probe", 1);
      open.onupgradeneeded = () => void open.result.createObjectStore("probe");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        // Resource files are kept as Blobs, which some private windows refuse.
        const write = open.result.transaction("probe", "readwrite");
        write.objectStore("probe").put(new Blob(["x"]), "x");
        write.oncomplete = () => (open.result.close(), resolve());
        write.onabort = () => (open.result.close(), reject(write.error));
      };
    });
  return (await works(files)) ? "files" : (await works(database)) ? "database" : "none";
}

/** claude.ai shows a page in a frame that may not start downloads; it takes files through this instead. */
type Host = { use(name: "downloads"): Promise<{ save(file: { filename: string; data: Blob }): Promise<unknown> } | null> };
const host = (window as unknown as { claude?: Host }).claude;
const downloads = host?.use("downloads").catch(() => null);
async function deliver(filename: string, data: Blob): Promise<void> {
  const taker = await Promise.race([downloads, new Promise<null>((resolve) => setTimeout(resolve, 1500, null))]);
  if (!taker) throw new Error("This page may not save files.");
  await taker.save({ filename, data }).catch((failure: { code?: string }) => {
    if (failure.code !== "declined") throw failure;
  });
}

async function begin(): Promise<void> {
  const store = await findStore();
  const program = createGameProgram({
    log: { about: [navigator.userAgent, `build ${ENGINE_VERSION}, picture ${picture.width} x ${picture.height}, pixel ratio ${window.devicePixelRatio}, store: ${store}${window.top === window ? "" : ", inside another page"}`] },
    ui: use("ui", UiDom, { root: document.getElementById("app") }),
    http: use("http", HttpFetch),
    storage: store === "files" ? use("storage", StorageOpfs, { directory: "game" }) : store === "database" ? use("storage", StorageIndexedDb, { databaseName: "game" }) : use("storage", StorageMemory),
    temporary: store === "none",
    sound: use("sound", AudioStream, { workletURL: new URL("engine/sound.js", document.baseURI).href }),
    capture: use("capture", InputCapture, { selector: "#game", onKey: SESSION, onText: SESSION, onCapture: SESSION, onMove: HOST, onButton: HOST, onWheel: HOST }),
    // A copy for a host without service workers has no web manifest either.
    ...(document.querySelector('link[rel="manifest"]') ? { shell: use("shell", OfflineShell) } : {}),
    ...(host ? { saver: { deliver } } : {}),
    language: navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en",
    dataURL: meta("game-data-list") && new URL(meta("game-data-list"), document.baseURI).href,
    sourceURL: meta("source-code"),
    picture,
    args: args ? decodeURIComponent(args).split(" ").filter(Boolean) : [],
  });
  document.documentElement.dataset.store = store;

  let last = performance.now();
  const frame = (now: number) => {
    program.tick(Math.min((now - last) / 1000, 0.25));
    last = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
void begin();
