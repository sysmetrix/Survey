// 클라우드(로그인·공지·익명 통계) 서버가 없어진 뒤: 앱은 어떤 외부 요청도 보내지 않는다.
// 다시 클라우드를 켜려면 js/auth/api.js 의 CLOUD_ENABLED 를 true 로 바꾸고 주소·키를 새 프로젝트 값으로 채운다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CLOUD_ENABLED, restRequest } from "../../js/auth/api.js";

test("기본값은 클라우드 닫힘 — 요청은 네트워크로 나가기 전에 곧바로 실패한다", async () => {
  assert.equal(CLOUD_ENABLED, false);
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return { ok: true, status: 200, json: async () => [] }; };
  try {
    await assert.rejects(() => restRequest("/feature_flags?select=key,enabled"), /클라우드 기능이 종료되었습니다/);
    assert.equal(calls, 0, "죽은 서버로 fetch 를 보내지 않아야 함");
  } finally { globalThis.fetch = realFetch; }
});

test("index.html 보안 정책(CSP)이 외부 연결을 허용하지 않는다", async () => {
  const html = await readFile("index.html", "utf8");
  assert.match(html, /connect-src 'self'/);
  assert.doesNotMatch(html, /supabase\.co/i, "CSP 에 사라진 Supabase 주소가 남아 있으면 안 됨");
});
