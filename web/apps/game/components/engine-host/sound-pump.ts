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
 * Moves the engine's mixed sound to an audio-stream port. The engine mixes about a fifth of a second ahead into
 * a ring; every frame the pump sends just enough of it to keep a short, steady amount waiting at the output.
 */
import type { SoundOutput } from "./protocol.js";

export type Ring = { heap(): Int16Array; at: number; frames: number; advance(frames: number): void };

/** Seconds kept waiting at the output, at least: less is quicker to hear, but breaks up when a frame is late. */
const SHORTEST = 0.05;
/** Never send further ahead than the engine has mixed (its s_mixahead is 0.2 seconds). */
const LONGEST = 0.15;

export class SoundPump {
  #sent = 0;
  #position = 0;
  #played = 0;
  #reported = 0;
  #gaps = 0;
  #delay = SHORTEST;

  constructor(
    readonly output: SoundOutput,
    readonly ring: Ring,
    readonly now: () => number,
  ) {
    this.#reported = now();
    output.port.onmessage = ({ data }: MessageEvent<{ played: number; queued: number; gaps: number }>) => {
      // A gap means that this machine's frames come less evenly than the delay allows for.
      if (data.gaps > this.#gaps) this.#delay = Math.min(LONGEST, this.#delay * 1.25);
      this.#gaps = data.gaps;
      this.#played = data.played;
      this.#reported = this.now();
    };
  }

  pump(): void {
    const { sampleRate: rate, port } = this.output;
    // Between reports the output goes on playing; past a tenth of a second it has probably stopped.
    const since = Math.min(0.1, (this.now() - this.#reported) / 1000);
    const waiting = Math.max(0, this.#sent - this.#played - (this.#played > 0 ? since * rate : 0));
    const n = Math.min(Math.floor(this.#delay * rate - waiting), Math.floor(LONGEST * rate));
    if (n < 64) return;
    const { at, frames } = this.ring;
    const block = new Int16Array(n * 2);
    const heap = this.ring.heap();
    const from = this.#position % frames;
    const first = Math.min(n, frames - from);
    block.set(heap.subarray(at + from * 2, at + (from + first) * 2));
    if (first < n) block.set(heap.subarray(at, at + (n - first) * 2), first * 2);
    port.postMessage(block, [block.buffer]);
    this.#sent += n;
    this.#position += n;
    this.ring.advance(n);
  }

  stop(): void {
    this.output.port.postMessage("flush");
    this.output.port.onmessage = null;
  }
}
