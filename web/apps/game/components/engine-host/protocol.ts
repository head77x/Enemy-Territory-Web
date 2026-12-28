/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
/** Messages between engine-host (the page) and the engine's Worker. */

/** A file the engine writes: settings, profiles, demos. path is relative to the engine's home folder. */
export type HomeFile = { path: string; bytes: Uint8Array };
/** A resource file, read from disk as the engine asks for it. */
export type Pack = { name: string; file: Blob };
/** An open audio-stream: the port that takes samples and their rate. */
export type SoundOutput = { port: MessagePort; sampleRate: number };

export type ToEngine =
  | { type: "run"; canvas: OffscreenCanvas; packs: Pack[]; home: HomeFile[]; args: string[]; sound: SoundOutput | null }
  | { type: "key"; key: number; down: boolean }
  | { type: "char"; char: number }
  | { type: "mouse"; dx: number; dy: number }
  | { type: "releaseKeys" }
  | { type: "command"; text: string }
  /** Report changed home files now, without waiting for the next look. */
  | { type: "save" };

export type EngineStats = { fps: number; draws: number; triangles: number; vertexBytes: number; worstFrame: number };

export type FromEngine =
  | { type: "print"; text: string }
  | { type: "video"; width: number; height: number }
  /** A map is loading, and this is what it is at; "" when pictures move again. */
  | { type: "loading"; step: string }
  | { type: "started" }
  | { type: "stats"; stats: EngineStats }
  | { type: "files"; changed: HomeFile[]; removed: string[] }
  | { type: "openURL"; url: string }
  /** The engine is over: it quit, or it could not go on (error). */
  | { type: "ended"; error?: string };
