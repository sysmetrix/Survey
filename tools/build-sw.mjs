// index.html 모듈 미리 읽기 목록과 서비스워커 사전 캐시 목록·리비전 갱신: node tools/build-sw.mjs   (--check: 최신이 아니면 실패)
import { readFile, writeFile } from "node:fs/promises";
import { buildSwSource, buildIndexSource } from "./lib/sw-manifest.mjs";

// 리비전은 index.html 내용도 포함하므로 index.html 을 먼저 맞춘다
const htmlRaw = await readFile("index.html", "utf8"), crlf = htmlRaw.includes("\r\n"), html = htmlRaw.replace(/\r\n/g, "\n");
const nextHtml = await buildIndexSource(html);
if (nextHtml !== html) {
  if (process.argv.includes("--check")) { console.error("index.html 의 모듈 목록이 최신이 아닙니다 → node tools/build-sw.mjs"); process.exit(1); }
  await writeFile("index.html", crlf ? nextHtml.replace(/\n/g, "\r\n") : nextHtml);
  console.log("index.html 모듈 목록 갱신");
}

const src = await readFile("sw.js", "utf8");
const next = await buildSwSource(src);
if (process.argv.includes("--check")) {
  if (next !== src) { console.error("sw.js 가 최신이 아닙니다 → node tools/build-sw.mjs"); process.exit(1); }
  console.log("sw.js 최신");
} else {
  await writeFile("sw.js", next);
  console.log(next === src ? "sw.js 변경 없음" : "sw.js 갱신");
}
