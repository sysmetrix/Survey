// 로그인 화면: 클라우드가 닫힌 뒤에는 입력칸·로그인 버튼 없이 안내만 (CSP: 인라인 핸들러 없음)
import test from "node:test";
import assert from "node:assert/strict";
import * as login from "../../js/ui/views/login.js";

test("로그인 화면: 클라우드가 닫혀 있으면 안내와 첫 화면 버튼만 보여 준다", () => {
  const html = login.render();
  assert.doesNotMatch(html, /\son(click|change|input|submit|load|error|mouse\w+|key\w+)\s*=|javascript:/i, "인라인 핸들러 금지(CSP)");
  assert.match(html, /관리자 로그인 종료/);
  assert.match(html, /data-act="login-back"/);
  assert.doesNotMatch(html, /id="loginEmail"/, "죽은 서버로 보낼 입력칸을 남기지 않음");
  assert.doesNotMatch(html, /data-act="login-submit"/, "로그인 버튼을 남기지 않음");
  assert.doesNotMatch(html, /undefined|\[object Object\]/);
});

test("로그인 화면: 첫 화면으로 돌아가는 훅이 있다", () => {
  assert.equal(typeof login.actions["login-back"], "function");
});
