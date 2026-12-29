/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import { type Address, Component, type Reply } from "vibe-prefab/framework/component.js";
import { fire, type Handler } from "vibe-prefab/interfaces/ui.js";
import type { EngineStats } from "../engine-host/protocol.js";

/**
 * What the engine prints on its console: the last lines for a problem report, and every line in the browser's
 * developer console, without the engine's color codes. saveFile writes them into a text file on the user's
 * computer, with how fast the pictures were; nothing is sent anywhere.
 *
 * @tags game, log
 */
export class EngineLog extends Component {
  /** How many lines are kept. */
  most = 20000;
  /** Takes each line; null means the browser's console. */
  write: ((line: string) => void) | null = null;
  /** The file-download component that saveFile uses. */
  saver: Address = { thing: "files", component: "save" };
  /** The clipboard component that takes the text where the page may not save a file. */
  clipboard: Address = { thing: "files", component: "clipboard" };
  /** Sent when the file could not be saved and the text was copied instead: { sender }. */
  onCopied: Handler | null = null;
  /** Lines at the top of a saved file: the browser and the build. */
  about: string[] = [];

  #lines: string[] = [];
  /** The start of a line whose end has not been printed yet. */
  #open = "";
  /** One entry a second while pictures move. */
  #stats: EngineStats[] = [];

  /** From engine-host: text the engine printed. */
  onPrint({ text }: { text: string }): void {
    const parts = (this.#open + text.replace(/\^[^^]/g, "").replace(/\[skipnotify\]/g, "")).split("\n");
    this.#open = parts.pop() ?? "";
    for (const line of parts) {
      this.#lines.push(line);
      (this.write ?? console.debug)(line);
    }
    if (this.#lines.length > this.most) this.#lines.splice(0, this.#lines.length - this.most);
  }

  /** From engine-host: the last second's pictures. */
  onStats({ stats }: { stats: EngineStats }): void {
    this.#stats.push(stats);
    if (this.#stats.length > 3600) this.#stats.shift();
  }

  /** Save the lines kept as a text file, for a problem report; where files cannot be saved, copy them. */
  saveFile(): void {
    const now = new Date();
    const text = [now.toISOString(), ...this.about, ...speed(this.#stats), "", ...this.#lines, this.#open].join("\n");
    this.send(this.saver, "save", { name: `engine-log-${now.toISOString().slice(0, 19).replace(/[T:]/g, "-")}.txt`, text, type: "text/plain", reply: this.replyTo("onSaved", text) });
  }

  /** The answer to a save: where that did not work, the text goes to the clipboard. */
  onSaved({ error, context }: { error?: string; context: string }): void {
    if (!error) return;
    this.send(this.clipboard, "setText", { text: context });
    fire((to, a, p) => this.send(to, a, p), this.onCopied, "onCopied", { sender: this.thingId });
  }

  /**
   * Answer the lines kept.
   * @replies lines: string[] - The last lines, oldest first.
   */
  getLines({ reply }: { reply?: Reply }): void {
    this.reply(reply, { lines: [...this.#lines] });
  }
}

/** How fast the pictures were, over all and in the last seconds. */
function speed(stats: EngineStats[]): string[] {
  if (!stats.length) return ["no pictures yet"];
  const most = (of: (s: EngineStats) => number) => Math.max(...stats.map(of));
  const fps = stats.map((s) => s.fps).sort((a, b) => a - b);
  return [
    `pictures: ${stats.length} s measured, ${fps[fps.length >> 1]} fps in the middle, ${fps[0]} at worst, longest picture ${most((s) => s.worstFrame)} ms`,
    `most in one picture: ${most((s) => s.draws)} draws, ${most((s) => s.triangles)} triangles`,
    `last seconds (fps/longest ms/draws): ${stats.slice(-60).map((s) => `${s.fps}/${s.worstFrame}/${s.draws}`).join(" ")}`,
  ];
}

export default EngineLog;
