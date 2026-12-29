# 웹 버전

2010년에 GPLv3로 공개된 C 엔진 소스(`src/`)를 WebAssembly로 빌드해 브라우저에서 실행한다. 비공식, 비상업 프로젝트다. Unity 프로젝트와는 별개다.

게임 데이터(pk3)는 이 저장소에 없고, 넣어서도 안 된다. 데이터는 GPL이 아니라 원본 EULA를 따른다. 플레이어가 자기 설치 폴더의 `etmain/*.pk3`를 골라 넣으면 브라우저 안에만 보관된다.

## 실행해 보기

Node.js 22 이상과 Emscripten([`engine/emscripten-version.txt`](engine/emscripten-version.txt)의 버전)이 필요하다.

```bash
cd web
npm ci
make -C engine -j            # 엔진과 게임 모듈: engine/build/release
npm run build                # 페이지: apps/game/dist/site
npm run serve                # http://localhost:8080
```

브라우저는 `https` 주소와 `localhost`에서만 파일 보관을 허락한다. 내부 네트워크의 다른 기기에서도 열려면 앞에 HTTPS 프록시를 둔다. 예를 들어 [THIN9](https://github.com/head77x/thin9-mcp)의 무료 실행기는 사설 IP를 가리키는 이름과 인증서를 마련하고 이 서버로 넘겨 준다.

```bash
npx github:head77x/thin9-mcp 8080 --label <이름> --https-port 8443    # https://<이름>.thin9.com:8443
```

`npm run artifact`는 claude.ai 아티팩트로 올릴 파일을 `apps/game/dist/artifact`에 만든다. 아티팩트는 다른 페이지 안의 프레임에서 열려 서비스 워커가 없으므로 오프라인 시작은 빠진다.

`npm run package`는 빌드한 페이지와 서버를 `apps/game/dist/web-version.zip`으로 묶는다. 받는 사람은 Node.js만 있으면 된다. GitHub Actions의 `site` 결과물을 내려받아 압축을 풀고 `node tools/serve.mjs <폴더>/site`로 열어도 된다. 파일을 더블클릭해서 여는 방식(`file://`)은 브라우저가 파일 보관과 Worker를 막기 때문에 동작하지 않는다.

원본 데이터가 없으면 `node test-game/make.mjs <폴더>`가 만드는 작은 시험용 게임을 넣고 시작할 곳에서 `testrooms`를 고른다. `?args=+devmap testrooms`처럼 주소로 엔진 인자를 줄 수도 있다.

## 구성

| 폴더 | 내용 |
|---|---|
| `../src/web/` | 브라우저용 플랫폼 코드. `src/unix`, `src/win32`와 같은 역할이고, OpenGL 1.x를 WebGL로 바꾸는 `web_gl.c`가 들어 있다. |
| `engine/` | Emscripten 빌드 |
| `apps/game/` | 페이지. [vibe-prefab](https://github.com/head77x/vibe-prefab) 컴포넌트로 조립한다(`things.ts`). |
| `test-game/` | 원본 데이터 없이 시험하는 작은 게임을 만드는 스크립트 |
| `tools/` | 로컬 서버, 내려받기 목록 만들기 |

엔진은 Worker 안에서 돌고 OffscreenCanvas에 그린다. pk3는 메모리에 통째로 올리지 않고 브라우저 저장소(OPFS)에서 필요한 만큼 읽는다. 설정과 데모처럼 엔진이 쓰는 파일도 같은 저장소에 남는다.

## 큰 파일 보관

- 저장소는 OPFS를 먼저 쓰고, 막혀 있으면 IndexedDB를 쓴다. 둘 다 막힌 창에서는 메모리에 두고, 닫으면 사라진다고 화면에 알린다.
- 문제가 생기면 "기록 저장"으로 엔진 기록과 화면 속도를 텍스트 파일로 남긴다. 어디로도 전송하지 않는다.
- 직접 고른 파일과 내려받은 파일을 같은 방식으로 보관한다. 목록, 크기, 삭제, 손상 검사가 시작 화면에 있다.
- 내려받기는 끊긴 곳부터 이어지고, 끝나면 크기와 SHA-256을 확인한다. 이미 있는 파일은 다시 받지 않는다.
- 내려받을 파일을 제공하려면 `node tools/data-list.mjs <폴더> <버전> > list.json`으로 목록을 만들고, `index.html`의 `game-data-list` 메타 태그에 그 주소를 적는다. 다시 빌드할 필요는 없다. 서버는 범위 요청(Range)과 CORS를 지원해야 한다. 원본 데이터를 배포해도 되는지는 EULA를 확인하고 결정한다.

## 시험

```bash
npm run typecheck
npm test                                                      # 브라우저 없이 하는 시험
npm install --no-save playwright && npx playwright install    # 브라우저 시험 준비
node apps/game/test/browser.mjs chromium firefox webkit       # npm run build 다음에
```

## 라이선스

엔진과 이 폴더의 코드는 GPLv3 이상이다([`../COPYING.txt`](../COPYING.txt), 추가 조건 포함). 페이지를 서비스하는 사람은 그 빌드의 소스 코드를 함께 제공해야 하고, 화면 아래의 링크(`source-code` 메타 태그)가 그 역할을 한다. 고친 원본 파일에는 `web port (2026)`이라고 표시했다. 원래 게임의 이름과 로고는 상표이므로 이 페이지의 이름으로 쓰지 않는다. vibe-prefab은 Apache License 2.0이다.
