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

/**
 * What the engine prints on its console: the last lines for a problem report, and every line in the browser's
 * developer console, without the engine's color codes.
 *
 * @tags game, log
 */
export class EngineLog extends Component {
  /** How many lines are kept. */
  most = 1000;
  /** Takes each line; null means the browser's console. */
  write: ((line: string) => void) | null = null;

  #lines: string[] = [];
  /** The start of a line whose end has not been printed yet. */
  #open = "";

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

  /**
   * Answer the lines kept.
   * @replies lines: string[] - The last lines, oldest first.
   */
  getLines({ reply }: { reply?: Reply }): void {
    this.reply(reply, { lines: [...this.#lines] });
  }
}

export default EngineLog;
