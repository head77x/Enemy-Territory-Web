/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import type { Address, Payload } from "vibe-prefab/framework/component.js";
import { Component } from "vibe-prefab/framework/component.js";
import { fire, type Handler } from "vibe-prefab/interfaces/ui.js";

/**
 * Finds the maps in the saved resource files, so that a player can go straight to one: maps/<name>.bsp in the
 * directories of the pk3 (zip) files. Only the directories are read, and each file's once.
 *
 * @tags game
 */
export class MapList extends Component {
  /** The asset-library component with the files. */
  assets: Address = { component: "assets" };
  /** Sent after refresh: { sender, maps: string[] }, sorted. */
  onMaps: Handler | null = null;

  /** Maps by file, for files looked at before. */
  #known = new Map<string, string[]>();

  /** Look at the saved files again; onMaps follows. */
  refresh(): void {
    this.send(this.assets, "blobs", { reply: this.replyTo("onBlobs") });
  }

  /** The saved files. */
  onBlobs({ blobs = {} }: { blobs?: Record<string, Blob> }): void {
    this.defer(
      Promise.all(
        Object.entries(blobs).map(async ([name, file]) => {
          const mark = `${name}:${file.size}`;
          if (!this.#known.has(mark)) this.#known.set(mark, await mapsIn(file).catch(() => []));
          return this.#known.get(mark) as string[];
        }),
      ).then((found) => {
        const payload: Payload = { sender: this.thingId, maps: [...new Set(found.flat())].sort() };
        fire((to, a, p) => this.send(to, a, p), this.onMaps, "onMaps", payload);
      }),
    );
  }
}

/** Names of the maps in a pk3 file. */
export async function mapsIn(file: Blob): Promise<string[]> {
  const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const from = Math.max(0, file.size - 65557);
  const tail = await view(from, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return [];
  const start = tail.getUint32(end + 16, true);
  const list = await view(start, start + tail.getUint32(end + 12, true));
  const maps: string[] = [];
  for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === 0x02014b50; ) {
    const length = list.getUint16(at + 28, true);
    const name = String.fromCharCode(...new Uint8Array(list.buffer, at + 46, length));
    // The name goes into an engine command, so only names that are plain words count.
    const map = /^maps\/([\w-]+)\.bsp$/i.exec(name)?.[1];
    if (map) maps.push(map.toLowerCase());
    at += 46 + length + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }
  return maps;
}

export default MapList;
