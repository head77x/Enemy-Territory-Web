// This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
// Added in 2026; GPLv3 or later, see COPYING.txt at the top of the repository.
//
// A small web server for this computer only, to try the built page:  node tools/serve.mjs <folder> [port]
// It answers ranges, as a server for resource files has to. Other computers cannot reach it; to open the page at an
// https address in the local network, put an https proxy on this computer in front of it (see web/README.md).
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8" };

/** Serve folders: { "/": folder, "/data/": folder }. onRequest(req) may answer true to break an answer off in the middle; headersOf(path) adds headers. */
export function serve(folders, port = 0, onRequest = () => false, headersOf = () => ({})) {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const [prefix, folder] = Object.entries(folders).sort((a, b) => b[0].length - a[0].length).find(([p]) => path.startsWith(p)) ?? [];
    const file = folder && normalize(join(folder, path.slice(prefix.length) || "index.html"));
    const info = file && (file + sep).startsWith(normalize(folder)) && (await stat(file).catch(() => null));
    if (!info || !info.isFile()) return res.writeHead(404).end("not found");
    const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache", "accept-ranges": "bytes", ...headersOf(path) };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const start = range ? Number(range[1]) : 0;
    const end = Math.min(range?.[2] ? Number(range[2]) : info.size - 1, info.size - 1);
    if (range && start >= info.size) return res.writeHead(416, { "content-range": `bytes */${info.size}` }).end();
    res.writeHead(range ? 206 : 200, { ...headers, "content-length": info.size ? end - start + 1 : 0, ...(range ? { "content-range": `bytes ${start}-${end}/${info.size}` } : {}) });
    if (req.method === "HEAD" || info.size === 0) return res.end();
    if (onRequest(req)) return createReadStream(file, { start, end: Math.min(end, start + 999) }).once("data", (chunk) => res.write(chunk, () => res.destroy()));
    createReadStream(file, { start, end }).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://localhost:${server.address().port}/`, close: () => server.close() })));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [folder, port = "8080"] = process.argv.slice(2);
  if (!folder) throw new Error("usage: node tools/serve.mjs <folder> [port]");
  console.log((await serve({ "/": folder }, Number(port))).url);
}
