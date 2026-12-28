// This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
// Added in 2026; GPLv3 or later, see COPYING.txt at the top of the repository.
//
// Writes the list of resource files a page can offer for download (its game-data-list address):
//   node tools/data-list.mjs <folder with pk3 files> <version> > list.json
// Put the list beside the files on a server that answers ranges and allows the page's address (CORS). Whether you
// may offer the files is up to their licence, not to this tool.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function dataList(folder, version) {
  const assets = [];
  for (const name of (await readdir(folder)).filter((n) => /\.pk3$/i.test(n)).sort()) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(join(folder, name))) hash.update(chunk);
    assets.push({ id: name, url: encodeURIComponent(name), size: (await stat(join(folder, name))).size, hash: `sha256-${hash.digest("hex")}` });
  }
  return { version, assets };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [folder, version] = process.argv.slice(2);
  if (!folder || !version) throw new Error("usage: node tools/data-list.mjs <folder> <version>");
  console.log(JSON.stringify(await dataList(folder, version), null, 2));
}
