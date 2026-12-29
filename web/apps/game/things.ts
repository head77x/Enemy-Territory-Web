/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
import { AssetLibrary } from "vibe-prefab/components/asset-library/index.js";
import { Button } from "vibe-prefab/components/button/index.js";
import { CheckBox } from "vibe-prefab/components/check-box/index.js";
import { Control } from "vibe-prefab/components/control/index.js";
import { Clipboard } from "vibe-prefab/components/clipboard/index.js";
import { ComboBox } from "vibe-prefab/components/combo-box/index.js";
import { FileDownload } from "vibe-prefab/components/file-download/index.js";
import { FilePick } from "vibe-prefab/components/file-pick/index.js";
import { Grid } from "vibe-prefab/components/grid/index.js";
import { Label } from "vibe-prefab/components/label/index.js";
import { Panel } from "vibe-prefab/components/panel/index.js";
import { Progress } from "vibe-prefab/components/progress/index.js";
import { type ComponentSpec, Program, type ProgramOptions, use } from "vibe-prefab/framework/program.js";
import { EngineHost } from "./components/engine-host/index.js";
import { EngineLog } from "./components/engine-log/index.js";
import { GameSession } from "./components/game-session/index.js";
import { HomeFiles } from "./components/home-files/index.js";
import { MapList } from "./components/map-list/index.js";
import { StartScreen } from "./components/start-screen/index.js";
import { type Language, TEXTS } from "./components/start-screen/texts.js";

export type GameOptions = {
  /** Platform components: real ones in the browser, stand-ins in tests. */
  ui: ComponentSpec;
  http: ComponentSpec;
  storage: ComponentSpec;
  /** The storage lasts only as long as the page. */
  temporary?: boolean;
  sound: ComponentSpec;
  capture: ComponentSpec;
  shell?: ComponentSpec;
  /** More properties for the engine-host, engine-log, file-pick and file-download components. */
  engine?: Record<string, unknown>;
  log?: Record<string, unknown>;
  picker?: Record<string, unknown>;
  saver?: Record<string, unknown>;
  language: Language;
  /** Address of a list of resource files to download (tools/data-list.mjs makes one); "" when none are offered. */
  dataURL: string;
  /** Size of the engine's first picture. */
  picture: { width: number; height: number };
  /** Engine arguments for every game. */
  args?: string[];
  /** Where the source code is. */
  sourceURL: string;
  program?: ProgramOptions;
};

/** SHA-256 of files of the original release, for the "matches the original" note. Taken from a public list, not from the files themselves. */
const KNOWN = {
  "pak0.pk3": "sha256-712966b20e06523fe81419516500e499c86b2b4fec823856ddbd333fcb3d26e5",
  "pak1.pk3": "sha256-5610fd749024405b4425a7ce6397e58187b941d22092ef11d4844b427df53e5d",
  "pak2.pk3": "sha256-a48ab749a1a12ab4d9137286b1f23d642c29da59845b2bafc8f64e052cf06f3e",
};

const CAPTIONS = {
  ko: { title: "C 엔진 웹 버전", add: "파일 고르기", folder: "폴더 고르기", map: "시작할 곳", download: "내려받기", cancel: "멈추기", remove: "선택한 파일 지우기", verify: "파일 검사", log: "기록 저장", fullscreen: "전체 화면", play: "시작", source: "GPLv3 소스 코드와 라이선스", unofficial: "공개된 GPL 엔진 소스의 비공식, 비상업 웹 빌드입니다. 보증은 없습니다." },
  en: { title: "C engine in the browser", add: "Choose files", folder: "Choose folder", map: "Start at", download: "Download", cancel: "Stop", remove: "Delete picked file", verify: "Check files", log: "Save log", fullscreen: "Full screen", play: "Play", source: "GPLv3 source code and licence", unofficial: "An unofficial, non-commercial web build of the published GPL engine source. It comes without any warranty." },
};

const SCREEN = { thing: "start", component: "screen" };
const SESSION = { thing: "game", component: "session" };
const LOG = { thing: "game", component: "log" };
const HOST = { thing: "game", component: "engine" };
const control = (thing: string) => ({ thing, component: "control" });

/**
 * The game page.
 *   ui        the ui implementation
 *   files     http · storage · assets (asset-library) · pick (file-pick) · save (file-download)
 *             · clipboard · maps (MapList)     files on this computer
 *   game      engine · log · capture · sound · home · session                 one run of the engine
 *   start     screen (StartScreen)                                           what the controls below show
 *   cover     the page while no game runs, with card and the controls in it
 *   shell     offline-shell, when given
 */
export function createGameProgram(options: GameOptions): Program {
  const { language, picture } = options;
  const c = CAPTIONS[language];
  const t = TEXTS[language];
  const program = new Program(options.program);
  const button = (id: string, caption: string, action: string, left: number, top: number, width: number, more: { visible?: boolean; kind?: "default" } = {}) =>
    program.addThing({ id, components: [use("control", Control, { parent: "card", left, top, width, height: 32, visible: more.visible ?? true }), use("button", Button, { caption, kind: more.kind ?? "normal", onClick: { ...SCREEN, action } })] });
  const label = (id: string, caption: string, top: number, height: number, props: { wordWrap?: boolean; href?: string } = {}, style: Record<string, string> = {}) =>
    program.addThing({ id, components: [use("control", Control, { parent: "card", left: 24, top, width: 592, height, style }), use("label", Label, { caption, layout: "top", ...props })] });

  program.addThing({ id: "ui", components: [options.ui] });
  program.addThing({
    id: "files",
    components: [
      options.http,
      options.storage,
      use("assets", AssetLibrary, { manifestURL: options.dataURL, storage: { component: "storage" }, retries: 3, onReady: { ...SCREEN, action: "refresh" }, onError: { ...SCREEN, action: "onListFailed" }, onProgress: SCREEN }),
      use("pick", FilePick, options.picker ?? {}),
      use("save", FileDownload, options.saver ?? {}),
      use("clipboard", Clipboard),
      use("maps", MapList, { onMaps: SCREEN }),
    ],
  });
  program.addThing({
    id: "game",
    components: [
      use("engine", EngineHost, { onStarted: SESSION, onEnded: SESSION, onPress: SESSION, onFiles: { thing: "game", component: "home" }, onPrint: LOG, onStats: LOG, onLoading: SCREEN, ...options.engine }),
      use("log", EngineLog, { onCopied: SCREEN, ...options.log }),
      options.capture,
      options.sound,
      use("home", HomeFiles, { storage: { thing: "files", component: "storage" }, onError: SCREEN }),
      use("session", GameSession, {
        onState: SCREEN,
        args: options.args ?? [],
        firstArgs: ["+set", "r_mode", "-1", "+set", "r_customwidth", String(picture.width), "+set", "r_customheight", String(picture.height)],
      }),
    ],
  });
  program.addThing({ id: "cover", components: [use("control", Control, { align: "client" }), use("panel", Panel)] });
  program.addThing({ id: "card", components: [use("control", Control, { parent: "cover", align: "center", width: 640, height: 566 }), use("panel", Panel, { frame: "raised" })] });
  label("title", c.title, 18, 30, {}, { "font-size": "20px", "font-weight": "600" });
  label("intro", t.intro, 54, 40, { wordWrap: true });
  button("add", c.add, "add", 24, 100, 120);
  button("folder", c.folder, "addFolder", 152, 100, 120);
  button("download", c.download, "download", 280, 100, 110, { visible: false });
  // Never disabled: it is there for when something else went wrong.
  program.addThing({ id: "log", components: [use("control", Control, { parent: "card", left: 320, top: 318, width: 100, height: 32 }), use("button", Button, { caption: c.log, onClick: { ...LOG, action: "saveFile" } })] });
  button("cancel", c.cancel, "cancel", 506, 100, 110, { visible: false });
  program.addThing({ id: "list", components: [use("control", Control, { parent: "card", left: 24, top: 142, width: 592, height: 168 }), use("grid", Grid, { rowSelect: true, onSelectCell: SCREEN })] });
  button("remove", c.remove, "remove", 24, 318, 170);
  button("verify", c.verify, "verify", 202, 318, 110);
  program.addThing({ id: "progress", components: [use("control", Control, { parent: "card", left: 24, top: 408, width: 592, height: 8, visible: false }), use("progress", Progress)] });
  label("message", "", 420, 40, { wordWrap: true });
  label("space", "", 462, 20, {}, { "font-size": "12px", color: "var(--pc-muted)" });
  program.addThing({ id: "fullscreen", components: [use("control", Control, { parent: "card", left: 376, top: 366, width: 122, height: 32 }), use("check", CheckBox, { caption: c.fullscreen, onClick: { ...SESSION, action: "setFullscreen" } })] });
  program.addThing({ id: "mapLabel", components: [use("control", Control, { parent: "card", left: 24, top: 366, width: 78, height: 32 }), use("label", Label, { caption: c.map })] });
  program.addThing({ id: "map", components: [use("control", Control, { parent: "card", left: 104, top: 366, width: 256, height: 32 }), use("box", ComboBox, { onChange: SCREEN })] });
  button("play", c.play, "play", 506, 366, 110, { kind: "default" });
  label("unofficial", c.unofficial, 486, 36, { wordWrap: true }, { "font-size": "12px", color: "var(--pc-muted)" });
  label("source", c.source, 528, 20, { href: options.sourceURL }, { "font-size": "12px" });
  const note = (id: string, caption: string, top: number) =>
    program.addThing({ id, components: [use("control", Control, { left: 16, top, width: 320, height: 32, visible: false, style: { background: "rgba(0,0,0,.7)", color: "#fff", "border-radius": "4px" } }), use("label", Label, { caption, alignment: "center" })] });
  note("paused", t.paused, 16);
  note("loading", "", 56);
  program.addThing({ id: "pausedLog", components: [use("control", Control, { left: 16, top: 96, width: 100, height: 32, visible: false, style: { "pointer-events": "auto" } }), use("button", Button, { caption: c.log, onClick: { ...LOG, action: "saveFile" } })] });
  program.addThing({
    id: "start",
    components: [
      use("screen", StartScreen, {
        language,
        temporary: options.temporary ?? false,
        known: KNOWN,
        onPlay: { ...SESSION, action: "play" },
        idleControls: ["add", "folder", "download", "remove", "verify", "map"].map(control),
        busyControls: [control("cancel")],
        screen: [control("cover")],
        pauseNote: [control("paused"), control("pausedLog")],
      }),
    ],
  });
  if (options.shell) program.addThing({ id: "shell", components: [options.shell] });
  return program;
}

export { HOST, SCREEN, SESSION };
