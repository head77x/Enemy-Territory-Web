/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import type { AssetEntry, AssetFailure, SavedAsset } from "vibe-prefab/components/asset-library/index.js";
import type { PickedFile } from "vibe-prefab/components/file-pick/index.js";
import { type Address, Component } from "vibe-prefab/framework/component.js";
import { fire, type Handler } from "vibe-prefab/interfaces/ui.js";
import type { SessionState } from "../game-session/index.js";
import { type Language, size, TEXTS } from "./texts.js";

type Row = { id: string; bytes: number; state: string; saved: boolean };
type Rejected = { name: string; reason: AssetFailure };

/**
 * Decides what the start screen shows: the resource files with their size and state, how much room is left, what
 * is going on, and whether a game can start. Its buttons send add, addFolder, download, cancel, remove, verify,
 * and play. The controls themselves are ordinary ones it sends captions, rows, and states to.
 *
 * @tags game, ui
 */
export class StartScreen extends Component {
  /** The language of the texts, "ko" or "en". */
  language: string = "en";
  /** Files a game cannot start without. */
  required: string[] = ["pak0.pk3", "mp_bin.pk3"];
  /** SHA-256 ("sha256-…") of original files by name, to tell the user whether theirs is the known one. */
  known: Record<string, string> = {};
  /** The asset-library component with the files. */
  assets: Address = { thing: "files", component: "assets" };
  /** The storage component behind it (for the space left). */
  storage: Address = { thing: "files", component: "storage" };
  /** The file-pick component. */
  picker: Address = { thing: "files", component: "pick" };
  /** The grid with the files. */
  list: Address = { thing: "list", component: "grid" };
  /** The label that says what is going on. */
  message: Address = { thing: "message", component: "label" };
  /** The label about space. */
  space: Address = { thing: "space", component: "label" };
  /** Progress of a download or an import. */
  progress: Address = { thing: "progress", component: "progress" };
  /** The control of the progress bar. */
  progressControl: Address = { thing: "progress", component: "control" };
  /** The combo-box with the maps to start on; its first item is the game's own menu. */
  mapBox: Address = { thing: "map", component: "box" };
  /** The map-list component. */
  maps: Address = { thing: "files", component: "maps" };
  /** The files last only as long as the page: this browser gave it no storage. */
  temporary = false;
  /** The label of the note that a paused game waits. */
  pausedLabel: Address = { thing: "paused", component: "label" };
  /** Controls to use only while nothing is going on. */
  idleControls: Address[] = [];
  /** Controls to use only while files are being fetched. */
  busyControls: Address[] = [];
  /** The control of the download button; it shows only when the manifest lists files. */
  downloadControl: Address = { thing: "download", component: "control" };
  /** The control of the play button. */
  playControl: Address = { thing: "play", component: "control" };
  /** Controls that cover the page while no game runs. */
  screen: Address[] = [];
  /** Controls shown over the game while it waits for a click. */
  pauseNote: Address[] = [];
  /** The label over the game that says how far a map has loaded, and its control. */
  loadingNote: Address = { thing: "loading", component: "label" };
  loadingControl: Address = { thing: "loading", component: "control" };
  /** Sent when the user starts a game: { sender, map }; map is "" for the game's own menu. */
  onPlay: Handler | null = null;

  #rows: Row[] = [];
  #picked = -1;
  #busy = false;
  #downloading = false;
  #listed: AssetEntry[] = [];
  #maps: string[] = [];
  #map = "";
  #saved: SavedAsset[] = [];
  /** Bad files left out before an import, to be told with its result. */
  #bad: string[] = [];

  start(): void {
    this.onMaps({ maps: [] });
    this.send(this.list, "setColumns", { columns: this.#t.columns, widths: [220, 90, 270] });
    this.#show("");
    this.refresh();
  }

  /** Ask again what is saved, listed, and free. */
  refresh(): void {
    this.send(this.assets, "list", { reply: this.replyTo("onListed") });
  }

  /** The files the manifest lists; none without a manifest. */
  onListed({ assets = [] }: { assets?: AssetEntry[] }): void {
    this.#listed = assets;
    this.send(this.assets, "saved", { reply: this.replyTo("onSaved") });
    this.send(this.storage, "space", { reply: this.replyTo("onSpace") });
  }

  /** From the asset library: the list of files for download could not be loaded. */
  onListFailed(): void {
    this.#show(this.#t.noList);
    this.refresh();
  }

  /** The files in storage. */
  onSaved({ assets, error }: { assets?: SavedAsset[]; error?: string }): void {
    if (error || !assets) {
      this.#saved = [];
      // Browsers give storage to https and localhost pages only.
      this.#say(globalThis.isSecureContext === false ? this.#t.insecure : this.#t.noStorage);
    } else this.#saved = assets;
    this.#draw();
    if (!this.#busy) this.send(this.maps, "refresh", {});
  }

  /** From map-list: the maps in the saved files. */
  onMaps({ maps }: { maps: string[] }): void {
    this.#maps = maps;
    if (!maps.includes(this.#map)) this.#map = "";
    this.send(this.mapBox, "setItems", { items: [this.#t.menu, ...maps], itemIndex: maps.indexOf(this.#map) + 1 });
  }

  /** From the map box: the user's choice. */
  onChange({ itemIndex }: { itemIndex: number }): void {
    this.#map = this.#maps[itemIndex - 1] ?? "";
  }

  /** From engine-log: no file could be saved, so the log is on the clipboard. */
  onCopied(): void {
    this.#say(this.#t.copied);
    this.send(this.pausedLabel, "setCaption", { caption: this.#t.copied });
  }

  /** The room left. */
  onSpace({ available, persisted, error }: { available?: number | null; persisted?: boolean; error?: string }): void {
    const t = this.#t;
    if (this.temporary) return this.send(this.space, "setCaption", { caption: t.temporary });
    if (error) return;
    this.send(this.space, "setCaption", { caption: [typeof available === "number" ? t.room(size(available)) : "", this.#saved.length ? (persisted ? t.kept : t.notKept) : ""].filter(Boolean).join(" ") });
  }

  /** Let the user choose pk3 files. */
  add(): void {
    if (!this.#busy) this.send(this.picker, "pickFiles", { accept: ".pk3", reply: this.replyTo("onPicked") });
  }

  /** Let the user choose the game's folder; its pk3 files are taken. */
  addFolder(): void {
    if (!this.#busy) this.send(this.picker, "pickFiles", { accept: ".pk3", folder: true, reply: this.replyTo("onPicked") });
  }

  /** The chosen files. */
  onPicked({ files }: { files?: PickedFile[] }): void {
    if (!files || this.#busy) return;
    // A whole game folder also holds other mods' files; the game itself is in etmain.
    const inGame = files.filter((f) => /(^|\/)etmain\/[^/]+$/i.test(f.path));
    const chosen = inGame.length ? inGame : files;
    this.#start(false);
    this.defer(
      Promise.all(chosen.map((f) => isPack(f.file))).then((good) => {
        this.#bad = chosen.filter((_, i) => !good[i]).map((f) => f.name);
        this.send(this.assets, "importFiles", { files: chosen.filter((_, i) => good[i]).map(({ name, file }) => ({ name, file })), keepUnlisted: true, reply: this.replyTo("onImported") });
      }),
    );
  }

  /** How an import ended. */
  onImported({ imported, rejected, reason }: { imported: string[]; rejected: Rejected[]; reason?: AssetFailure }): void {
    const t = this.#t;
    const lines = [...this.#bad.map(t.notPack), ...rejected.map((r) => `${r.name}: ${t.failures[r.reason]}`), ...(reason ? [reason === "cancelled" ? "" : t.failures[reason]] : [])].filter(Boolean);
    this.#bad = [];
    if (imported.length) lines.unshift(t.imported(imported.length));
    this.#finish(lines.length ? lines.join(" ") : reason ? "" : t.nothing);
  }

  /** Download every listed file that is not saved yet. */
  download(): void {
    if (this.#busy) return;
    this.#start(true);
    this.send(this.assets, "download", { reply: this.replyTo("onDownloaded") });
  }

  /** How a download ended. */
  onDownloaded({ reason }: { reason?: AssetFailure }): void {
    this.#finish(reason ? this.#t.failures[reason] : this.#t.downloaded);
  }

  /** Stop a download or an import. */
  cancel(): void {
    this.send(this.assets, "cancel", {});
  }

  /** From the asset library: how far it is. */
  onProgress({ id, done, need }: { id: string; done: number; need: number }): void {
    const percent = need > 0 ? Math.min(100, Math.floor((done / need) * 100)) : 0;
    this.send(this.progress, "setPosition", { position: percent });
    this.#say(this.#downloading ? this.#t.downloading(id, percent) : this.#t.importing(id, percent));
  }

  /** From the grid: the user picked a file. */
  onSelectCell({ row }: { row: number }): void {
    this.#picked = row;
  }

  /** Delete the picked file's saved copy. */
  remove(): void {
    const row = this.#rows[this.#picked];
    if (this.#busy || !row?.saved) return;
    this.send(this.assets, "removeDownloads", { ids: [row.id], reply: this.replyTo("onRemoved", row.id) });
  }

  /** A copy was deleted. */
  onRemoved({ error, context }: { error?: string; context: string }): void {
    this.#finish(error ? this.#t.failures.storage : this.#t.removed(context));
  }

  /** Read every saved file again and compare it with its hash. */
  verify(): void {
    if (this.#busy) return;
    this.#start(false);
    this.send(this.assets, "verify", { reply: this.replyTo("onVerified") });
  }

  /** What the check found. */
  onVerified({ damaged = [], error }: { damaged?: string[]; error?: string }): void {
    this.#finish(error ? this.#t.failures.storage : damaged.length ? this.#t.damaged(damaged.join(", ")) : this.#t.intact);
  }

  /** Start a game when the needed files are there. */
  play(): void {
    if (!this.#busy && this.#missing().length === 0) fire((to, a, p) => this.send(to, a, p), this.onPlay, "onPlay", { sender: this.thingId, map: this.#map });
  }

  /** From game-session: cover the page, or make way for the picture. */
  onState({ state, error }: { state: SessionState; error?: string }): void {
    for (const to of this.screen) this.send(to, "setVisible", { visible: state === "idle" || state === "starting" });
    for (const to of this.pauseNote) this.send(to, "setVisible", { visible: state === "paused" });
    if (state === "paused") this.send(this.pausedLabel, "setCaption", { caption: this.#t.paused });
    if (state === "idle") this.onLoading({ step: "" });
    this.#enable(state === "idle");
    if (state === "starting") this.#say(this.#t.starting);
    if (state === "idle") this.#finish(error ? this.#t.ended(plain(error)) : "");
  }

  /** From engine-host: what a loading map is at. */
  onLoading({ step }: { step: string }): void {
    if (step) this.send(this.loadingNote, "setCaption", { caption: this.#t.loading(step) });
    this.send(this.loadingControl, "setVisible", { visible: step !== "" });
  }

  /** From home-files: the game's settings could not be saved. */
  onError({ full }: { full?: boolean }): void {
    this.#say(full ? this.#t.settingsNotSaved : this.#t.failures.storage);
  }

  get #t() {
    return TEXTS[(this.language in TEXTS ? this.language : "en") as Language];
  }

  #missing(): string[] {
    return this.required.filter((name) => !this.#saved.some((a) => a.complete && a.id.toLowerCase() === name));
  }

  #start(downloading: boolean): void {
    this.#busy = true;
    this.#downloading = downloading;
    this.send(this.progress, "setPosition", { position: 0 });
    this.send(this.progressControl, "setVisible", { visible: true });
    this.#enable(false);
    for (const to of this.busyControls) this.send(to, "setVisible", { visible: true });
  }

  #finish(text: string): void {
    this.#busy = false;
    this.send(this.progressControl, "setVisible", { visible: false });
    for (const to of this.busyControls) this.send(to, "setVisible", { visible: false });
    this.#enable(true);
    this.#show(text);
    this.refresh();
  }

  /** What was last said, kept until something else happens; "" shows what is needed next. */
  #last = "";
  #show(text: string): void {
    this.#last = text;
    if (text) this.#say(text);
  }

  #say(caption: string): void {
    this.send(this.message, "setCaption", { caption });
  }

  #enable(enabled: boolean): void {
    for (const to of this.idleControls) this.send(to, "setEnabled", { enabled });
    this.send(this.playControl, "setEnabled", { enabled: enabled && this.#missing().length === 0 });
  }

  #draw(): void {
    const t = this.#t;
    const rows: Row[] = this.#saved.map((a) => {
      const total = this.#listed.find((l) => l.id === a.id)?.size;
      const original = this.known[a.id.toLowerCase()];
      const state = !a.complete ? t.state.part(total ? Math.floor((a.size / total) * 100) : 0) : !original ? t.state.ready : original === a.hash ? t.state.original : t.state.different;
      return { id: a.id, bytes: a.size, state, saved: true };
    });
    for (const l of this.#listed) if (!rows.some((r) => r.id === l.id)) rows.push({ id: l.id, bytes: l.size ?? 0, state: t.state.absent, saved: false });
    this.#rows = rows.sort((a, b) => (a.id < b.id ? -1 : 1));
    this.#picked = -1;
    this.send(this.list, "setRows", { rows: this.#rows.map((r) => [r.id, size(r.bytes), r.state]) });
    this.send(this.downloadControl, "setVisible", { visible: this.#listed.length > 0 });
    if (this.#busy) return;
    this.#enable(true);
    const missing = this.#missing();
    if (!this.#last) this.#say(missing.length ? t.needed(missing.join(", ")) : t.ready);
  }
}

/** Engine texts carry color codes such as ^1. */
const plain = (text: string) => text.replace(/\^[^^]/g, "").trim();

/** A pk3 is a zip file: its directory's end mark is within the last 64 KB. A cut-off file has none. */
async function isPack(file: Blob): Promise<boolean> {
  try {
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
    for (let i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) return true;
  } catch {
    // Not readable: not usable either.
  }
  return false;
}

export default StartScreen;
