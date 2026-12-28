// This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
// Added in 2026; GPLv3 or later, see COPYING.txt at the top of the repository.
//
// Packs the built page and its small web server into apps/game/dist/web-version.zip, to try it on a computer that
// only has Node.js:  npm run build && npm run package
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makePk3 } from "../test-game/zip.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(web, "apps/game/dist");

const HOW = `\ufeffC 엔진 웹 버전 (비공식, 비상업, GPLv3)

Node.js 18 이상이 필요합니다. 게임 데이터(pk3)는 들어 있지 않습니다.

1. 이 폴더에서 실행합니다.
     node serve.mjs site 8080
2. 이 컴퓨터에서는 http://localhost:8080 으로 바로 열 수 있습니다.
3. 내부 주소로 열려면 다른 터미널에서 실행합니다. <이름>은 원하는 이름으로 바꿉니다.
     npx github:head77x/thin9-mcp 8080 --label <이름> --https-port 8443
   준비되면 https://<이름>.thin9.com:8443 으로 엽니다.
4. "폴더 고르기"로 원본 게임 폴더를 고릅니다. 파일은 그 브라우저 안에만 보관됩니다.
5. 맵으로 바로 들어가려면 주소 뒤에 붙입니다.
     /?args=+devmap oasis

문제가 생기면 "기록 저장"을 눌러 나온 텍스트 파일을 보내 주세요.
라이선스와 소스 코드: site/COPYING.txt, site/SOURCE.txt
`;

const files = { "README.txt": Buffer.from(HOW, "utf8"), "serve.mjs": await readFile(join(web, "tools/serve.mjs")) };
for (const entry of await readdir(join(dist, "site"), { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  files[`site/${path.slice(join(dist, "site").length + 1).replaceAll("\\", "/")}`] = await readFile(path);
}
const zip = makePk3(Object.fromEntries(Object.entries(files).map(([name, bytes]) => [`web-version/${name}`, bytes])));
await writeFile(join(dist, "web-version.zip"), zip);
console.log(`packed apps/game/dist/web-version.zip (${(zip.length / 1024 / 1024).toFixed(1)} MB, ${Object.keys(files).length} files)`);
