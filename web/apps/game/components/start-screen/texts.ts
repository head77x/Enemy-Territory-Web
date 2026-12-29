/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
/** What the start screen says, in Korean and English. */
import type { AssetFailure } from "vibe-prefab/components/asset-library/index.js";

export type Language = "ko" | "en";

type Texts = {
  columns: string[];
  state: { ready: string; original: string; different: string; part: (percent: number) => string; absent: string };
  intro: string;
  needed: (names: string) => string;
  ready: string;
  room: (free: string) => string;
  kept: string;
  notKept: string;
  importing: (name: string, percent: number) => string;
  downloading: (name: string, percent: number) => string;
  imported: (n: number) => string;
  downloaded: string;
  nothing: string;
  notPack: (name: string) => string;
  removed: (name: string) => string;
  intact: string;
  damaged: (names: string) => string;
  failures: Record<AssetFailure, string>;
  noStorage: string;
  insecure: string;
  noList: string;
  starting: string;
  loading: (step: string) => string;
  paused: string;
  ended: (error: string) => string;
  settingsNotSaved: string;
  menu: string;
  copied: string;
  temporary: string;
};

export const TEXTS: Record<Language, Texts> = {
  ko: {
    columns: ["파일", "크기", "상태"],
    state: { ready: "보관됨", original: "보관됨 (원본 확인)", different: "보관됨 (알려진 원본과 다름)", part: (p) => `받는 중 (${p}%)`, absent: "아직 받지 않음" },
    intro: "원본 게임의 etmain 폴더에 있는 pk3 파일을 고르면 이 브라우저에 보관합니다. 파일은 어디로도 전송되지 않습니다.",
    needed: (names) => `시작하려면 ${names} 파일이 필요합니다.`,
    ready: "준비됐습니다.",
    room: (free) => `남은 공간 ${free}.`,
    kept: "브라우저가 파일을 계속 보관합니다.",
    notKept: "저장 공간이 부족하면 브라우저가 파일을 지울 수 있습니다.",
    importing: (name, p) => `${name} 보관 중 ${p}%`,
    downloading: (name, p) => `${name} 받는 중 ${p}%`,
    imported: (n) => `파일 ${n}개를 보관했습니다.`,
    downloaded: "모두 받았습니다.",
    nothing: "새로 보관할 pk3 파일이 없습니다.",
    notPack: (name) => `${name}: 손상되었거나 pk3 파일이 아닙니다.`,
    removed: (name) => `${name} 파일을 지웠습니다.`,
    intact: "보관된 파일이 모두 온전합니다.",
    damaged: (names) => `손상된 파일을 지웠습니다: ${names}. 다시 가져와 주세요.`,
    failures: {
      cancelled: "멈췄습니다. 받은 만큼은 남아 있어 다음에 이어 받습니다.",
      space: "저장 공간이 부족합니다. 디스크를 비우거나 필요 없는 파일을 지운 뒤 다시 해 주세요.",
      network: "연결이 끊겼습니다. 다시 누르면 받던 곳부터 이어 받습니다.",
      server: "파일을 주는 서버에 문제가 있습니다. 잠시 뒤에 다시 해 주세요.",
      damaged: "파일이 목록과 달라 보관하지 않았습니다.",
      storage: "브라우저 저장소에 쓰지 못했습니다. 다른 탭에서 이 페이지가 열려 있다면 닫아 주세요.",
    },
    noStorage: "이 창에서는 파일을 보관할 수 없습니다. 시크릿 창이라면 일반 창에서 열어 주세요.",
    insecure: "이 주소로는 파일을 보관할 수 없습니다. https로 시작하는 주소나 localhost로 열어 주세요.",
    noList: "내려받을 파일 목록을 불러오지 못했습니다. 이미 보관된 파일로는 시작할 수 있습니다.",
    starting: "시작하는 중입니다.",
    loading: (step) => `맵을 불러오는 중: ${step}`,
    paused: "화면을 클릭하면 계속합니다.",
    ended: (error) => `게임이 멈췄습니다: ${error}`,
    settingsNotSaved: "저장 공간이 부족해 게임 설정을 저장하지 못했습니다.",
    menu: "게임 메뉴",
    copied: "여기서는 파일로 저장할 수 없어 기록을 복사했습니다.",
    temporary: "이 브라우저가 저장소를 주지 않아, 창을 닫으면 파일을 다시 골라야 합니다.",
  },
  en: {
    columns: ["File", "Size", "Status"],
    state: { ready: "Saved", original: "Saved (matches the original)", different: "Saved (differs from the known original)", part: (p) => `Partly downloaded (${p}%)`, absent: "Not downloaded yet" },
    intro: "Choose the pk3 files from the etmain folder of your original game. They are kept in this browser and sent nowhere.",
    needed: (names) => `${names} needed to start.`,
    ready: "Ready.",
    room: (free) => `${free} free.`,
    kept: "The browser keeps the files.",
    notKept: "The browser may delete the files when space runs low.",
    importing: (name, p) => `Saving ${name} ${p}%`,
    downloading: (name, p) => `Downloading ${name} ${p}%`,
    imported: (n) => (n === 1 ? "Saved 1 file." : `Saved ${n} files.`),
    downloaded: "Everything is downloaded.",
    nothing: "There are no new pk3 files to save.",
    notPack: (name) => `${name}: damaged, or not a pk3 file.`,
    removed: (name) => `Deleted ${name}.`,
    intact: "All saved files are intact.",
    damaged: (names) => `Deleted damaged files: ${names}. Please add them again.`,
    failures: {
      cancelled: "Stopped. What was downloaded stays, and the next download goes on from there.",
      space: "Not enough space. Free some disk space or delete files you do not need, then try again.",
      network: "The connection was lost. Press again to go on from where it stopped.",
      server: "The server with the files has a problem. Please try again later.",
      damaged: "The file differs from the list, so it was not saved.",
      storage: "Could not write to the browser's storage. If this page is open in another tab, close it there.",
    },
    noStorage: "This window cannot keep files. If it is a private window, open the page in a normal one.",
    insecure: "Files cannot be kept at this address. Open the page at an https address or at localhost.",
    noList: "The list of files for download could not be loaded. You can still play with the files saved here.",
    starting: "Starting.",
    loading: (step) => `Loading the map: ${step}`,
    paused: "Click the picture to go on.",
    ended: (error) => `The game stopped: ${error}`,
    settingsNotSaved: "There is not enough space to save the game's settings.",
    menu: "Game menu",
    copied: "Files cannot be saved here, so the log was copied.",
    temporary: "This browser gives the page no storage: choose the files again after closing it.",
  },
};

/** Bytes as people read them. */
export function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(bytes ? 1 : 0, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
