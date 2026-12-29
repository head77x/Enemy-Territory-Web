/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import { type Address, Component, type Payload } from "vibe-prefab/framework/component.js";
import { fire, type Handler } from "vibe-prefab/interfaces/ui.js";
import type { HomeFile, Pack, SoundOutput } from "../engine-host/protocol.js";

/** Where a session stands. */
export type SessionState = "idle" | "starting" | "playing" | "paused";

/**
 * One game from pressing Play until the engine ends: it opens the sound, takes the keyboard and mouse, collects
 * the resource files and the saved settings, and starts the engine. When the browser takes the pointer back
 * (Escape, another window) the engine's own menu opens and the session is paused until the picture is clicked.
 *
 * @tags game
 */
export class GameSession extends Component {
  /** The engine-host component. */
  engine: Address = { component: "engine" };
  /** The input-capture component. */
  capture: Address = { component: "capture" };
  /** The audio-stream component. */
  sound: Address = { component: "sound" };
  /** The home-files component. */
  home: Address = { component: "home" };
  /** The asset-library component with the resource files. */
  assets: Address = { thing: "files", component: "assets" };
  /** Go full screen when a game starts; Escape then reaches the engine instead of letting the pointer go. */
  fullscreen = false;
  /** Engine arguments for every game. */
  args: string[] = [];
  /** Engine arguments for the first game only, before there are saved settings. */
  firstArgs: string[] = [];
  /** Sent when the session changes: { sender, state, error? }. error says why a game ended or did not start. */
  onState: Handler | null = null;

  #state: SessionState = "idle";
  /** The map to go straight to, or "". */
  #map = "";
  #packs: Pack[] | null = null;
  #files: HomeFile[] | null = null;
  #output: SoundOutput | null | undefined;
  /** When Escape was last passed to the engine, so letting the pointer go does not press it twice. */
  #escaped = 0;

  /** Start a game, in answer to a click. map goes straight to a map; without it the game's own menu opens. */
  play({ map = "" }: { map?: string } = {}): void {
    if (this.#state !== "idle") return;
    this.#map = /^[\w-]+$/.test(map) ? map : "";
    this.#packs = this.#files = null;
    this.#output = undefined;
    this.#set("starting");
    this.send(this.capture, "capture", { fullscreen: this.fullscreen });
    this.send(this.sound, "open", { reply: this.replyTo("onSound") });
    this.send(this.assets, "blobs", { reply: this.replyTo("onPacks") });
    this.send(this.home, "load", { reply: this.replyTo("onHome") });
  }

  /** The sound output, or an error: then the game runs without sound. */
  onSound({ port, sampleRate }: { port?: MessagePort; sampleRate?: number }): void {
    this.#output = port && sampleRate ? { port, sampleRate } : null;
    this.#launch();
  }

  /** The resource files. */
  onPacks({ blobs, error }: { blobs?: Record<string, Blob>; error?: string }): void {
    if (this.#state !== "starting") return;
    if (error || !blobs) return this.#finish(error ?? "no resource files");
    this.#packs = Object.entries(blobs).map(([name, file]) => ({ name, file }));
    this.#launch();
  }

  /** The saved settings. */
  onHome({ files, error }: { files?: HomeFile[]; error?: string }): void {
    if (this.#state !== "starting") return;
    if (error || !files) return this.#finish(error ?? "no settings");
    this.#files = files;
    this.#launch();
  }

  /** The engine-host's answer to run. */
  onRun({ error }: { error?: string }): void {
    if (error) this.#finish(error);
  }

  /** From engine-host: the first pictures are there. */
  onStarted(): void {
    if (this.#state === "starting") this.#set("playing");
  }

  /** From engine-host: the game is over. */
  onEnded({ error }: { error?: string }): void {
    this.#finish(error);
  }

  /** From engine-host: the picture was clicked. */
  onPress(): void {
    if (this.#state === "paused") this.send(this.capture, "capture", { fullscreen: this.fullscreen });
  }

  /** From input-capture: a key; the engine gets it too. */
  onKey(event: { code: string; down: boolean }): void {
    if (event.code === "Escape" && event.down) this.#escaped = Date.now();
    this.send(this.engine, "onKey", event);
  }

  /** From input-capture: typed text; it takes the same way as the keys, so it stays behind the key that typed it. */
  onText(event: { text: string }): void {
    this.send(this.engine, "onText", event);
  }

  /** From input-capture: the pointer was taken, let go, or refused. */
  onCapture({ captured }: { captured: boolean }): void {
    if (captured && this.#state === "paused") this.#set("playing");
    if (!captured && this.#state === "playing") {
      if (Date.now() - this.#escaped > 500) this.send(this.engine, "pressEscape", {});
      this.#set("paused");
    }
  }

  /** The user's choice of full screen. */
  setFullscreen({ fullscreen, checked }: { fullscreen?: boolean; checked?: boolean }): void {
    this.fullscreen = fullscreen ?? checked ?? false;
  }

  #launch(): void {
    if (this.#state !== "starting" || !this.#packs || !this.#files || this.#output === undefined) return;
    const first = this.#files.length === 0;
    const payload: Payload = { packs: this.#packs, home: this.#files, sound: this.#output, args: [...(first ? this.firstArgs : []), ...this.args, ...(this.#map ? ["+devmap", this.#map] : [])], reply: this.replyTo("onRun") };
    this.send(this.engine, "run", payload);
    this.#packs = this.#files = null;
    this.#output = undefined;
  }

  #finish(error?: string): void {
    if (this.#state === "idle") return;
    this.#state = "idle";
    this.send(this.capture, "release", {});
    this.send(this.sound, "close", {});
    fire((to, a, p) => this.send(to, a, p), this.onState, "onState", { sender: this.thingId, state: "idle", ...(error ? { error } : {}) });
  }

  #set(state: SessionState): void {
    this.#state = state;
    fire((to, a, p) => this.send(to, a, p), this.onState, "onState", { sender: this.thingId, state });
  }
}

export default GameSession;
