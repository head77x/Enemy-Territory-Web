/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import { Component, type Reply } from "vibe-prefab/framework/component.js";
import { fire, type Handler } from "vibe-prefab/interfaces/ui.js";
import { BACKSPACE_CHAR, engineButton, engineKey, ESCAPE, WHEEL_DOWN, WHEEL_UP } from "./keys.js";
import type { EngineStats, FromEngine, HomeFile, Pack, SoundOutput, ToEngine } from "./protocol.js";

export type { EngineStats, HomeFile, Pack, SoundOutput } from "./protocol.js";

/** The parts of a Worker this component uses. */
export type EngineWorker = {
  postMessage(message: ToEngine, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: { data: FromEngine }) => void) | null;
  onerror: ((event: { message?: string; preventDefault?(): void }) => void) | null;
};
/** The parts of a canvas this component uses. */
export type EngineCanvas = { transferControlToOffscreen(): OffscreenCanvas; remove(): void; addEventListener(type: "mousedown", listener: () => void): void };

/**
 * Runs the original C engine, built as WebAssembly, in a Worker, and shows its picture on a canvas in the page.
 * run starts it with resource files (read from disk as needed), the files it wrote last time, a sound output
 * from audio-stream, and engine arguments. It takes what input-capture sends as it is. A run ends by itself
 * (the player quits, or the engine cannot go on) or with stop; each run is a fresh engine.
 *
 * @platform browser
 * @tags game, wasm
 */
export class EngineHost extends Component {
  /** Folder of the engine's files (worker.js, engine.mjs, engine.wasm, the game modules), relative to the page. */
  engineURL = "engine/";
  /** Selector of the element the canvas goes into. */
  container = "#game";
  /** Sent when the engine has started and draws its first frames: { sender }. */
  onStarted: Handler | null = null;
  /** Sent when a run is over: { sender, error? }. error is what the engine said when it could not go on. */
  onEnded: Handler | null = null;
  /** Sent with files the engine wrote or removed in its home folder: { sender, changed: HomeFile[], removed: string[] }. */
  onFiles: Handler | null = null;
  /** Sent with what the engine prints on its console: { sender, text }. */
  onPrint: Handler | null = null;
  /** Sent while a map loads: { sender, step } with what it is at, and "" when pictures move again. */
  onLoading: Handler | null = null;
  /** Sent about once a second: { sender, stats: EngineStats }. */
  onStats: Handler | null = null;
  /** Sent when the canvas is clicked: { sender }. */
  onPress: Handler | null = null;
  /** Sent when the engine asks for a web page: { sender, url }. */
  onOpenURL: Handler | null = null;
  /** Makes the Worker; null starts worker.js from engineURL. Tests pass a fake. */
  createWorker: (() => EngineWorker) | null = null;
  /** Makes the canvas; null adds one to the container. Tests pass a fake. */
  createCanvas: (() => EngineCanvas) | null = null;

  #worker: EngineWorker | null = null;
  #canvas: EngineCanvas | null = null;
  #size = { width: 0, height: 0 };
  readonly #onHide = (): void => {
    if (globalThis.document?.visibilityState === "hidden") this.#worker?.postMessage({ type: "save" });
  };

  start(): void {
    globalThis.document?.addEventListener("visibilitychange", this.#onHide);
  }

  destroy(): void {
    globalThis.document?.removeEventListener("visibilitychange", this.#onHide);
    this.stop();
  }

  /**
   * Start the engine. What happens next comes as onStarted, or as onEnded with an error.
   * @replies running: boolean - True once its Worker has been started.
   * @replies error: string - Set instead when this browser cannot run it, or it runs already.
   */
  run({ packs, home = [], args = [], sound = null, reply }: { packs: Pack[]; home?: HomeFile[]; args?: string[]; sound?: SoundOutput | null; reply?: Reply }): void {
    if (this.#worker) return this.reply(reply, { error: "The engine is running already." });
    try {
      const canvas = (this.createCanvas ?? (() => this.#addCanvas()))();
      this.#canvas = canvas;
      canvas.addEventListener("mousedown", () => this.#tell(this.onPress, "onPress"));
      const offscreen = canvas.transferControlToOffscreen();
      const worker = (this.createWorker ?? (() => new Worker(new URL(`${this.engineURL}worker.js`, globalThis.document.baseURI), { type: "module" }) as unknown as EngineWorker))();
      this.#worker = worker;
      worker.onmessage = ({ data }) => {
        if (this.#worker === worker) this.#take(data);
      };
      worker.onerror = (event) => {
        event.preventDefault?.();
        if (this.#worker === worker) this.#take({ type: "ended", error: event.message || "The engine could not be loaded." });
      };
      worker.postMessage({ type: "run", canvas: offscreen, packs, home, args, sound }, [offscreen as unknown as Transferable, ...(sound ? [sound.port] : [])]);
    } catch (failure) {
      this.stop();
      return this.reply(reply, { error: failure instanceof Error ? failure.message : String(failure) });
    }
    this.reply(reply, { running: true });
  }

  /** End the run at once, without onEnded. What the engine wrote in the last seconds may be lost; quit is the kind way. */
  stop(): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#canvas?.remove();
    this.#canvas = null;
  }

  /** Ask the engine to save its settings and end; onEnded follows. */
  quit(): void {
    this.command({ text: "quit" });
  }

  /** Run a console command. */
  command({ text }: { text: string }): void {
    this.#post({ type: "command", text });
  }

  /** Press and let go of Escape, which opens and closes the engine's own menu. */
  pressEscape(): void {
    this.#post({ type: "key", key: ESCAPE, down: true });
    this.#post({ type: "key", key: ESCAPE, down: false });
  }

  /**
   * Answer whether the engine runs, and the size of its picture.
   * @replies running: boolean - A run is on.
   * @replies width: number - Pixels, 0 before the first picture.
   * @replies height: number - Pixels, 0 before the first picture.
   */
  getState({ reply }: { reply?: Reply }): void {
    this.reply(reply, { running: this.#worker !== null, ...this.#size });
  }

  /** From input-capture: a key. */
  onKey({ code, down }: { code: string; down: boolean }): void {
    const key = engineKey(code);
    if (key === undefined) return;
    this.#post({ type: "key", key, down });
    if (down && code === "Backspace") this.#post({ type: "char", char: BACKSPACE_CHAR });
  }

  /** From input-capture: typed text. The engine's fonts only have ASCII, so other characters are left out. */
  onText({ text }: { text: string }): void {
    for (const c of text) {
      const char = c.codePointAt(0) as number;
      if (char >= 32 && char < 127) this.#post({ type: "char", char });
    }
  }

  /** From input-capture: mouse movement. */
  onMove({ dx, dy }: { dx: number; dy: number }): void {
    this.#post({ type: "mouse", dx, dy });
  }

  /** From input-capture: a mouse button. */
  onButton({ button, down }: { button: number; down: boolean }): void {
    const key = engineButton(button);
    if (key !== undefined) this.#post({ type: "key", key, down });
  }

  /** From input-capture: wheel notches. */
  onWheel({ steps }: { steps: number }): void {
    const key = steps > 0 ? WHEEL_DOWN : WHEEL_UP;
    for (let i = 0; i < Math.abs(steps); i++) for (const down of [true, false]) this.#post({ type: "key", key, down });
  }

  #post(message: ToEngine): void {
    this.#worker?.postMessage(message);
  }

  #tell(handler: Handler | null, event: string, payload: Record<string, unknown> = {}): void {
    fire((to, a, p) => this.send(to, a, p), handler, event, { sender: this.thingId, ...payload });
  }

  #take(message: FromEngine): void {
    switch (message.type) {
      case "print":
        return this.#tell(this.onPrint, "onPrint", { text: message.text });
      case "video":
        this.#size = { width: message.width, height: message.height };
        return;
      case "loading":
        return this.#tell(this.onLoading, "onLoading", { step: message.step });
      case "started":
        return this.#tell(this.onStarted, "onStarted");
      case "stats":
        return this.#tell(this.onStats, "onStats", { stats: message.stats satisfies EngineStats });
      case "files":
        return this.#tell(this.onFiles, "onFiles", { changed: message.changed, removed: message.removed });
      case "openURL":
        return this.#tell(this.onOpenURL, "onOpenURL", { url: message.url });
      case "ended":
        this.stop();
        return this.#tell(this.onEnded, "onEnded", message.error === undefined ? {} : { error: message.error });
    }
  }

  #addCanvas(): EngineCanvas {
    const place = globalThis.document.querySelector(this.container);
    if (!place) throw new Error(`No element matches ${this.container}.`);
    const canvas = globalThis.document.createElement("canvas");
    if (!canvas.transferControlToOffscreen) throw new Error("This browser cannot draw from a Worker (OffscreenCanvas).");
    place.append(canvas);
    return canvas;
  }
}

export default EngineHost;
