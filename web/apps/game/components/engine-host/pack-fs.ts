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
 * A read-only folder of Blobs for Emscripten's file system. Files are read from disk piece by piece when the
 * engine asks, so hundreds of megabytes of resources never have to fit in memory. Only works in a Worker,
 * where FileReaderSync exists. The engine reads a pk3's directory a few bytes at a time, so pieces are kept.
 */
import type { Pack } from "./protocol.js";

type Node = { id: number; name: string; mode: number; size?: number; file?: Blob; parent: Node; contents?: Record<string, Node>; node_ops: object; stream_ops: object };
type Stream = { node: Node; position: number };
/** The parts of Emscripten's FS object used here. */
export type EmscriptenFs = {
  createNode(parent: Node | null, name: string, mode: number, dev: number): Node;
  ErrnoError: new (errno: number) => Error;
  mount(type: object, options: object, mountpoint: string): unknown;
  mkdirTree(path: string): void;
  readFile(path: string): Uint8Array;
  writeFile(path: string, data: Uint8Array): void;
  readdir(path: string): string[];
  stat(path: string): { mode: number; size: number; mtime: Date };
  isDir(mode: number): boolean;
};

const PIECE = 256 * 1024;
const KEPT = 48;
const [EPERM, ENOENT, EINVAL] = [63, 44, 28];
const [FILE, FOLDER] = [0o100444, 0o40555];

export function mountPacks(FS: EmscriptenFs, mountpoint: string, packs: Pack[], readSync: (blob: Blob) => ArrayBuffer): void {
  /** Pieces read lately, the oldest first. */
  const kept = new Map<string, Uint8Array>();
  const piece = (node: Node, index: number): Uint8Array => {
    const key = `${node.id}:${index}`;
    let bytes = kept.get(key);
    if (bytes) kept.delete(key);
    else {
      bytes = new Uint8Array(readSync((node.file as Blob).slice(index * PIECE, (index + 1) * PIECE)));
      if (kept.size >= KEPT) kept.delete(kept.keys().next().value as string);
    }
    kept.set(key, bytes);
    return bytes;
  };
  const refuse = () => {
    throw new FS.ErrnoError(EPERM);
  };
  const attributes = (node: Node) => {
    const size = node.size ?? 4096;
    const time = new Date(0);
    return { dev: 1, ino: node.id, mode: node.mode, nlink: 1, uid: 0, gid: 0, rdev: 0, size, atime: time, mtime: time, ctime: time, blksize: 4096, blocks: Math.ceil(size / 4096) };
  };
  const node_ops = {
    getattr: attributes,
    setattr: () => undefined,
    lookup: () => {
      throw new FS.ErrnoError(ENOENT);
    },
    mknod: refuse,
    rename: refuse,
    unlink: refuse,
    rmdir: refuse,
    symlink: refuse,
    readdir: (node: Node) => [".", "..", ...Object.keys(node.contents ?? {})],
  };
  const stream_ops = {
    read: (stream: Stream, buffer: Uint8Array, offset: number, length: number, position: number): number => {
      const node = stream.node;
      const n = Math.min(length, (node.size as number) - position);
      if (n <= 0) return 0;
      if (n >= PIECE) {
        buffer.set(new Uint8Array(readSync((node.file as Blob).slice(position, position + n))), offset);
        return n;
      }
      for (let done = 0; done < n; ) {
        const at = position + done;
        const bytes = piece(node, Math.floor(at / PIECE));
        const from = at % PIECE;
        const part = bytes.subarray(from, from + n - done);
        // The file on disk is shorter than it was: let the engine see a failed read.
        if (part.length === 0) return done;
        buffer.set(part, offset + done);
        done += part.length;
      }
      return n;
    },
    write: refuse,
    llseek: (stream: Stream, offset: number, whence: number): number => {
      const at = whence === 1 ? stream.position + offset : whence === 2 ? (stream.node.size as number) + offset : offset;
      if (at < 0) throw new FS.ErrnoError(EINVAL);
      return at;
    },
  };
  const type = {
    mount: (): Node => {
      const root = FS.createNode(null, "/", FOLDER, 0);
      Object.assign(root, { node_ops, stream_ops, contents: {} });
      for (const { name, file } of packs) {
        const node = FS.createNode(root, name, FILE, 0);
        Object.assign(node, { node_ops, stream_ops, file, size: file.size });
        (root.contents as Record<string, Node>)[name] = node;
      }
      return root;
    },
  };
  FS.mkdirTree(mountpoint);
  FS.mount(type, {}, mountpoint);
}
