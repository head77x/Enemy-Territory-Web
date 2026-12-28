/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import { type Address, Component, type Payload, type Reply } from "vibe-prefab/framework/component.js";
import { fire, type Handler } from "vibe-prefab/interfaces/ui.js";
import type { HomeFile } from "../engine-host/protocol.js";

/**
 * Keeps the files the engine writes (settings, profiles, demos) in a storage component between visits: load
 * answers them all for the next run, and onFiles saves what engine-host says has changed.
 *
 * @tags game, storage
 */
export class HomeFiles extends Component {
  /** Where the files are kept; one entry per file. */
  storage: Address = { component: "storage" };
  /** Start of the storage keys of these files, so they can share a store with others. */
  prefix = "home.";
  /** Sent when files could not be saved: { sender, error, full? } (full: there is no room left). */
  onError: Handler | null = null;

  #next = 1;
  #waiting = new Map<number, (answer: Payload) => void>();

  /**
   * Answer every saved file.
   * @replies files: HomeFile[] - { path, bytes } for each.
   * @replies error: string - Set instead when they cannot be read.
   */
  load({ reply }: { reply?: Reply }): void {
    this.defer(
      (async () => {
        const keys = (await this.#ask("list", { prefix: this.prefix })).keys as string[];
        return Promise.all(keys.map(async (key): Promise<HomeFile> => ({ path: this.#path(key), bytes: (await this.#ask("readBytes", { key })).bytes as Uint8Array })));
      })().then(
        (files) => this.reply(reply, { files }),
        (failure: Error) => this.reply(reply, { error: failure.message }),
      ),
    );
  }

  /** From engine-host: files the engine wrote or removed. */
  onFiles({ changed, removed }: { changed: HomeFile[]; removed: string[] }): void {
    this.defer(
      Promise.all([...changed.map(({ path, bytes }) => this.#ask("writeBytes", { key: this.#key(path), bytes })), ...removed.map((path) => this.#ask("remove", { key: this.#key(path) }))]).then(
        () => undefined,
        (failure: Error & { full?: boolean }) => fire((to, a, p) => this.send(to, a, p), this.onError, "onError", { sender: this.thingId, error: failure.message, ...(failure.full ? { full: true } : {}) }),
      ),
    );
  }

  /** Answers from the storage component. */
  onAnswer({ context, ...answer }: Payload): void {
    const done = this.#waiting.get(context as number);
    this.#waiting.delete(context as number);
    done?.(answer);
  }

  async #ask(action: string, payload: Payload): Promise<Payload> {
    const id = this.#next++;
    const answer = await new Promise<Payload>((resolve) => {
      this.#waiting.set(id, resolve);
      this.send(this.storage, action, { ...payload, reply: this.replyTo("onAnswer", id) });
    });
    if (typeof answer.error === "string") throw Object.assign(new Error(answer.error), { full: answer.full === true });
    return answer;
  }

  /** A path as a storage key: characters a key cannot have are written as _ and two hex digits per byte. */
  #key(path: string): string {
    return this.prefix + [...new TextEncoder().encode(path)].map((b) => (/[A-Za-z0-9.-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `_${b.toString(16).padStart(2, "0")}`)).join("");
  }

  #path(key: string): string {
    return decodeURIComponent(key.slice(this.prefix.length).replace(/%/g, "%25").replace(/_([0-9a-f]{2})/g, "%$1"));
  }
}

export default HomeFiles;
