// Makes a small stand-in game out of nothing: a map, a player model, textures, sounds and the scripts the game
// code refuses to start without. The original game data is under its own EULA and is never part of this repository,
// so the tests and the build check use this instead.
//
//   node make.mjs <folder>     writes the pk3 files into <folder>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeBsp, room } from "./bsp.mjs";
import { makeMdm, makeMdx } from "./models.mjs";
import { makePk3 } from "./zip.mjs";

/** An uncompressed 32 bit TGA; pixel(x, y) answers [r, g, b, a]. */
function tga(size, pixel) {
  const out = Buffer.alloc(18 + size * size * 4);
  out[2] = 2;
  out.writeUInt16LE(size, 12);
  out.writeUInt16LE(size, 14);
  out[16] = 32;
  out[17] = 0x28; // 8 alpha bits, first row on top
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b, a = 255] = pixel(x, y);
      out.set([b, g, r, a], 18 + (y * size + x) * 4);
    }
  return out;
}

const checker = (a, b, cell = 16) => tga(64, (x, y) => (((x / cell) | 0) + ((y / cell) | 0)) % 2 ? a : b);
const plain = (...color) => tga(16, () => color);

/** A mono 16 bit WAV of a fading tone. */
function wav(hz, seconds, rate = 22050) {
  const samples = Math.floor(seconds * rate);
  const out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0, "latin1");
  out.writeUInt32LE(36 + samples * 2, 4);
  out.write("WAVEfmt ", 8, "latin1");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "latin1");
  out.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) out.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 12000 * (1 - i / samples)), 44 + i * 2);
  return out;
}

/** A 5 x 7 block for every printable character: enough to see that text is drawn, and where. */
const consoleFont = () =>
  tga(256, (x, y) => {
    const code = ((y >> 4) << 4) | (x >> 4);
    const cx = (x & 15) - 3;
    const cy = (y & 15) - 3;
    const inside = cx >= 0 && cx < 10 && cy >= 0 && cy < 10 && code > 32;
    return inside && ((code * 2654435761) >>> (((cy >> 1) * 5 + (cx >> 1)) % 31)) & 1 ? [255, 255, 255, 255] : [255, 255, 255, 0];
  });

const MOVES = ["IDLE", "IDLECR", "WALK", "WALKBK", "WALKCR", "WALKCRBK", "RUN", "RUNBK", "SWIM", "SWIMBK", "STRAFERIGHT", "STRAFELEFT", "TURNRIGHT", "TURNLEFT", "CLIMBUP", "CLIMBDOWN", "FALLEN", "PRONE", "PRONEBK", "IDLEPRONE", "FLAILING"];
const EVENTS = ["PAIN", "DEATH", "FIREWEAPON", "JUMP", "LAND", "DROPWEAPON", "RAISEWEAPON", "RELOAD", "REVIVE"];

const animationScript = () => `defines

animations

${["RELAXED", "QUERY", "ALERT", "COMBAT"].map((state) => `STATE ${state}\n{\n${MOVES.map((m) => `\t${m}\n\t{\n\t\tdefault\n\t\t{\n\t\t\tboth stand\n\t\t}\n\t}\n`).join("")}}\n`).join("\n")}

canned_animations

events

${EVENTS.map((e) => `${e}\n{\n\tdefault\n\t{\n\t\tboth stand\n\t}\n}\n`).join("")}`;

function characters() {
  const files = {
    "models/test/player.mdm": makeMdm("models/test/player.mdm", "models/test/player"),
    "models/test/body.mdx": makeMdx("models/test/body.mdx"),
    "models/test/player_axis.skin": "body, textures/test/axis.tga\n",
    "models/test/player_allied.skin": "body, textures/test/allied.tga\n",
    "animations/test.aninc": "animgroup\n{\n\tanimfile \"models/test/body.mdx\"\n\t{\n\t\tstand 0 4 4 10 0 0 0\n\t}\n}\n",
    "animations/scripts/test.script": animationScript(),
  };
  for (const team of ["axis", "allied"])
    for (const cls of ["soldier", "medic", "engineer", "fieldops", "cvops"])
      files[`characters/temperate/${team}/${cls}.char`] = `characterDef\n{\n\tmesh "models/test/player.mdm"\n\tanimationGroup "animations/test.aninc"\n\tanimationScript "animations/scripts/test.script"\n\tskin "${team}"\n}\n`;
  return files;
}

const T = { floor: "textures/test/floor", wall: "textures/test/wall", ceiling: "textures/test/ceiling", crate: "textures/test/crate", mirror: "textures/test/mirror", fog: "textures/test/fog" };
const PLAYER_CLIP = 0x10000;
const NODRAW = 0x80;

/** A lamp: brighter near the given point. */
const lamp = (at, reach, color) => (p, n) => {
  const to = at.map((v, i) => v - p[i]);
  const d = Math.hypot(...to);
  const facing = Math.max(0, to.reduce((s, v, i) => s + v * n[i], 0) / d);
  const power = facing * Math.max(0, 1 - d / reach);
  return color.map((c) => 26 + c * power);
};

/** Two rooms joined by a doorway, with crates to walk around and jump on, a mirror, and a pool of fog. */
export function testMap() {
  const boxes = [
    ...room([-512, -512, 0], [512, 512, 256], T).filter((b) => !(b.faces[0] === "-x")),
    // the wall between the rooms, with a doorway of 128 x 144
    { mins: [512, -512, 0], maxs: [528, -64, 256], shader: T.wall },
    { mins: [512, 64, 0], maxs: [528, 512, 256], shader: T.wall },
    { mins: [512, -64, 144], maxs: [528, 64, 256], shader: T.wall },
    ...room([528, -256, 0], [1040, 256, 256], T).filter((b) => !(b.faces[0] === "+x")),
    { mins: [-64, 128, 0], maxs: [0, 192, 40], shader: T.crate },
    { mins: [-200, 200, 0], maxs: [-120, 280, 72], shader: T.crate },
    { mins: [160, -260, 0], maxs: [240, -180, 48], shader: T.crate },
    { mins: [760, -40, 0], maxs: [840, 40, 64], shader: T.crate },
    { mins: [1032, -120, 24], maxs: [1040, 120, 184], shader: T.mirror, faces: ["-x"] },
    { mins: [180, 80, 0], maxs: [420, 320, 1], shader: T.floor, faces: ["+z"], fog: 0 },
    { mins: [260, 160, 1], maxs: [330, 230, 90], shader: T.crate, fog: 0 },
    { mins: [240, 440, 0], maxs: [300, 500, 256], shader: "textures/common/clip", contents: PLAYER_CLIP, surfaceFlags: NODRAW, invisible: true },
  ];
  const fogs = [{ mins: [180, 80, 0], maxs: [420, 320, 64], shader: T.fog }];
  const spawns = (team, x, angle) => [-96, 0, 96].map((y) => ({ classname: `team_CTF_${team}spawn`, origin: `${x} ${y} 24`, angle, spawnflags: 2 | 1 }));
  const entities = [
    { classname: "worldspawn", message: "Test rooms", gravity: 800 },
    { classname: "info_player_intermission", origin: "-400 -400 200", angles: "20 45 0" },
    { classname: "info_player_deathmatch", origin: "-300 0 24", angle: 0 },
    ...spawns("red", -400, 0),
    ...spawns("blue", 960, 180),
    { classname: "team_WOLF_objective", description: "West room", origin: "-400 0 32", spawnflags: 1 },
    { classname: "team_WOLF_objective", description: "East room", origin: "960 0 32", spawnflags: 2 },
    { classname: "misc_portal_surface", origin: "1024 0 104" },
    { classname: "info_player_start", origin: "-300 0 24", angle: 0 },
  ];
  const near = lamp([0, 0, 240], 1100, [230, 215, 180]);
  const far = lamp([780, 0, 240], 700, [150, 180, 240]);
  return makeBsp({ boxes, fogs, entities, light: (p, n) => (p[0] > 520 ? far(p, n) : near(p, n)) });
}

// Effects the game draws over the whole view, faded by the vertex colour. Without a shader they would cover it.
const overlays = ["viewFadeBlack", "viewFlashBlood", ...[1, 2, 3, 4, 5].map((i) => `viewBloodBlend${i}`), ...Array.from({ length: 16 }, (_, i) => `viewFlashFire${i + 1}`)];
const overlayShaders = overlays.map((name) => `${name}\n{\n\t{\n\t\tmap ${name === "viewFadeBlack" ? "black.tga" : "textures/test/axis.tga"}\n\t\tblendFunc GL_SRC_ALPHA GL_ONE_MINUS_SRC_ALPHA\n\t\trgbGen vertex\n\t\talphaGen vertex\n\t}\n}\n`).join("\n");

const shaders = `${overlayShaders}
${T.ceiling}
{
	{
		map $lightmap
		rgbGen identity
	}
	{
		map textures/test/ceiling.tga
		blendFunc GL_DST_COLOR GL_ZERO
		rgbGen identity
	}
}

${T.mirror}
{
	portal
	surfaceparm nolightmap
	{
		map textures/test/glass.tga
		blendFunc GL_SRC_ALPHA GL_ONE_MINUS_SRC_ALPHA
		depthWrite
	}
}

${T.fog}
{
	surfaceparm fog
	surfaceparm nonsolid
	surfaceparm trans
	fogparms ( .6 .7 .8 ) 400
}

textures/test/glow
{
	{
		map textures/test/crate.tga
		rgbGen wave sin 0.5 0.5 0 1
	}
}
`;

const menu = (name, y, text, extra = "") => `
menuDef {
	name "${name}"
	visible 0
	fullscreen 0
	rect 80 ${y} 480 80
	${extra}
	itemDef {
		name "${name}_text"
		type ITEM_TYPE_TEXT
		rect 0 0 480 40
		style WINDOW_STYLE_FILLED
		backcolor .2 .25 .3 .8
		text "${text}"
		textfont UI_FONT_COURBD_30
		textscale .3
		textalign ITEM_ALIGN_LEFT
		textalignx 20
		textaligny 26
		forecolor 1 1 1 1
		visible 1
		decoration
	}
}
`;

const menus = `#include "ui/menudef.h"
{
	assetGlobalDef {
		fadeClamp 1.0
		fadeCycle 1
		fadeAmount 0.1
	}
${menu("backgroundmusic", 60, "Test game")}
${menu("main_opener", 160, "Main menu")}
${menu("ingame_main", 160, "In game menu", "onESC { uiScript closeingame }")}
${menu("popupError", 260, "Error")}
${menu("team", 160, "Team")}
${menu("connect", 160, "Connecting")}
}
`;

const menudef = () => readFileSync(new URL("../../etmain/ui/menudef.h", import.meta.url));

/** Everything but the map, by path. */
export const baseFiles = () => ({
  "default.cfg": "unbindall\nbind w +forward\nbind s +back\nbind a +moveleft\nbind d +moveright\nbind SPACE +moveup\nbind MOUSE1 +attack\nbind ` toggleconsole\nset com_hunkmegs 96\n",
  "ui/menudef.h": menudef(),
  "ui/menus.txt": '{\n\tloadMenu { "ui/test.menu" }\n}\n',
  "ui/test.menu": menus,
  "gameinfo.txt": "{\n}\n",
  "scripts/shaderlist.txt": "test\n",
  "scripts/test.shader": shaders,
  "textures/test/floor.tga": checker([120, 110, 96], [96, 88, 76]),
  "textures/test/wall.tga": checker([150, 132, 110], [132, 116, 98], 32),
  "textures/test/ceiling.tga": checker([90, 92, 96], [80, 82, 86], 32),
  "textures/test/crate.tga": tga(64, (x, y) => (x < 4 || y < 4 || x > 59 || y > 59 || Math.abs(x - y) < 3 ? [110, 72, 32] : [170, 120, 60])),
  "textures/test/glass.tga": plain(120, 150, 170, 40),
  "textures/test/axis.tga": plain(150, 60, 50),
  "textures/test/allied.tga": plain(60, 90, 150),
  "gfx/2d/consolechars.tga": consoleFont(),
  "gfx/2d/hudchars.tga": consoleFont(),
  "white.tga": plain(255, 255, 255),
  "black.tga": plain(0, 0, 0),
  "console-16bit.tga": plain(20, 24, 30, 220),
  "console2-16bit.tga": plain(20, 24, 30, 220),
  "gfx/2d/backtile.tga": plain(40, 40, 40),
  "sound/player/default/jump1.wav": wav(330, 0.15),
  "sound/test/tone.wav": wav(440, 0.5),
  ...characters(),
});

/** The files of the stand-in game: pak name to bytes. */
export function makeTestGame() {
  return {
    // Named like the official modules, which a pure server looks for; the browser build has its own.
    "mp_bin.pk3": makePk3({ "cgame.mp.i386.so": "stand-in\n", "ui.mp.i386.so": "stand-in\n" }),
    "pak0.pk3": makePk3(baseFiles()),
    "pak1.pk3": makePk3({ "maps/testrooms.bsp": testMap(), "maps/testrooms.script": "game_manager\n{\n\tspawn\n\t{\n\t\twm_axis_respawntime 5\n\t\twm_allied_respawntime 5\n\t\twm_set_round_timelimit 30\n\t}\n}\n", "scripts/testrooms.arena": '{\n\tmap "testrooms"\n\tlongname "Test rooms"\n\ttype "wolfmp"\n\ttimelimit 30\n}\n' }),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) throw new Error("usage: node make.mjs <folder>");
  mkdirSync(folder, { recursive: true });
  for (const [name, bytes] of Object.entries(makeTestGame())) {
    writeFileSync(join(folder, name), bytes);
    console.log(name, bytes.length);
  }
}
