// 폼 서비스·종이 설문 입력에서 자주 나오는 열 모양의 판별
import test from "node:test";
import assert from "node:assert/strict";
import { detectColumn } from "../../js/model/detect.js";
import { matrixToSheet } from "../../js/io/parse.js";
import { splitMulti, pickDelimiter } from "../../js/model/recode.js";
import { applySavedCodebook, buildCodebook, choiceSuggestions } from "../../js/model/codebook.js";
import { tidyOptions } from "../../js/analysis/items.js";
import { pickOptions } from "../../js/evaluation/kpi.js";
import { classify } from "../../js/analysis/text.js";
import { dropTheme } from "../../js/analysis/text-review.js";
import { maskPII } from "../../js/core/util.js";
import { state, loadDataset, compute, updateTextReview } from "../../js/ui/store.js";
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i)), role = (h, f, n = 40) => detectColumn(h, rep(n, f)).role;
const of = xs => i => xs[i % xs.length], agree = of(["매우 그렇다", "그렇다", "보통이다"]);

test("동의·입력 담당자용 열은 빼고, 비슷한 말이 든 의견 문항은 남긴다", () => {
  assert.equal(role("개인정보 수집 및 이용에 동의하십니까?", () => "동의합니다"), "ignore"); assert.equal(role("동의", () => "O"), "ignore");
  assert.equal(role("개인정보 이용 동의 절차가 적절했다", agree), "likert"); assert.equal(role("비고", of(["조퇴", "결석"])), "ignore");
  assert.equal(role("강사는 수업 시작 시간을 잘 지켰다", agree), "likert"); assert.equal(role("만족도 [생활규칙(휴대폰 사용 등)]", agree), "likert");
  assert.equal(role("전자 메일", () => "anonymous"), "ignore"); assert.notEqual(role("소속 동아리 이름", of(["댄스팀", "밴드", "봉사단"])), "ignore");
  assert.equal(role("작성자 구분", of(["청소년", "보호자"])), "demographic");
});

test("순위·횟수·추천 문항", () => {
  for (const h of ["좋았던 활동 1순위", "제일 먼저 고칠 곳", "필요한 지원 1개"]) assert.equal(role(h, of(["체육관", "노래방", "정수기"])), "single", h);
  const d = detectColumn("참여 횟수", rep(30, i => (i % 3 ? 4 + i % 9 : `${5 + i % 4}회`))); assert.equal(d.role, "numeric"); assert.equal(d.labelMap["5회"], 5);
  assert.equal(role("평일 하루 평균 여가시간은 몇 시간인가요?", of([1.5, 2, 3, 0.5])), "numeric"); assert.equal(role("체험 시간은 충분했나요?", of([5, 4, 3, 2])), "likert");
  assert.equal(role("주변에 권하고 싶다 0~10", of([8, 10, 9, 7])), "nps"); assert.equal(role("외로움을 느꼈다", of(["전혀 없음", "거의 없음", "가끔", "자주"])), "likert");
});

test("복수응답을 나누는 기호를 찾고, 보기 안의 쉼표는 나누지 않는다", () => {
  assert.deepEqual(splitMulti("검정고시(초, 중, 고졸), 상담"), ["검정고시(초, 중, 고졸)", "상담"]); assert.deepEqual(splitMulti("①③⑤"), ["①", "③", "⑤"]);
  assert.equal(pickDelimiter(["진로, 진학;상담;", "상담;"]), ";"); assert.equal(pickDelimiter(["가, 나", "가"]), ",");
  const d = detectColumn("관심 분야를 모두 골라 주세요", rep(30, of(["진로, 진학;상담;", "상담;", "진로, 진학;"]))); assert.equal(d.role, "multi"); assert.deepEqual([...d.options].sort(), ["상담", "진로, 진학"]);
  assert.equal(role("힘든점", of(["③④", "⑤", "①②③"])), "multi");
});

test("보기마다 나뉜 열을 한 문항으로 모은다", () => {
  const Q = "좋았던 활동을 모두 고르세요", sheet = (heads, rows) => matrixToSheet("응답", [heads, ...rows]);
  const a = sheet(["성별", `${Q}_1.카약`, `${Q}_2.캠프`, `${Q}_3.별보기`, "소감"], rep(20, i => [i % 2 ? "남" : "여", i % 2, i % 4 === 1 ? 1 : 0, i % 3 ? 0 : 1, `좋아요 ${i}`]));
  assert.deepEqual(a.headers, ["성별", Q, "소감"]); assert.equal(a.rows[1][1], "카약\n캠프"); assert.equal(a.rows[2][1], null, "아무것도 고르지 않으면 무응답"); assert.deepEqual(a.folded, [{ header: Q, n: 3 }]);
  const b = sheet(["번호", "공간_체육관", "공간_북카페", "공간_노래방"], rep(20, i => [i + 1, i % 2 ? "O" : null, i % 3 ? null : "O", i === 4 ? "O" : null])); assert.deepEqual(b.headers, ["번호", "공간 (복수응답)"]);
  const own = sheet(["번호", "분야 - 미술", "분야 - 음악", "분야 - 기타"], rep(20, i => [i + 1, i % 2 ? "미술" : null, i % 3 ? null : "음악", i === 4 ? "드론" : null])); assert.deepEqual(own.headers, ["번호", "분야 (복수응답)", "분야 - 기타"]); assert.equal(own.rows[4][1], "기타");
  const joined = sheet(["번호", "분야", "분야 (미술)", "분야 (음악)", "분야 (체육)"], rep(20, i => [i + 1, i % 2 ? "미술, 음악" : "체육", String(!!(i % 2)), String(!!(i % 2)), String(!(i % 2))])); assert.deepEqual(joined.headers, ["번호", "분야"]);
  // 척도·퀴즈·사전사후 열은 그대로 둔다
  for (const f of [i => 1 + i % 5, i => (i % 2 ? "O" : "X"), () => 1]) assert.equal(sheet(["번호", "만족 [가]", "만족 [나]", "만족 [다]"], rep(20, i => [i + 1, f(i), f(i + 1), f(i + 2)])).headers.length, 4);
  assert.equal(sheet(["번호", "사전_가", "사전_나", "사전_다"], rep(20, i => [i + 1, i % 2, i % 3 ? 0 : 1, i % 2])).headers.length, 4);
});

test("비슷한 보기를 섞지 않고, 혼자 쓴 긴 글은 가린다", () => {
  const raw = ["1.5시간", "2.5시간", "매우 있다", "매우있다"].map(option => ({ option, who: [] })), got = x => pickOptions([x], raw).found.map(o => o.option);
  assert.deepEqual(got("1.5시간"), ["1.5시간"]); assert.deepEqual(got("매우 있다"), ["매우 있다"]); assert.deepEqual(got("2.5 시간"), ["2.5시간"]);
  const w = (option, n, from) => ({ option, who: rep(n, i => i + from) });
  const t = tidyOptions([w("친구", 20, 0), w("학교", 9, 20), w("담임 선생님이 억지로 데려와서", 1, 29)], 30); assert.deepEqual(t.options.map(o => o.option), ["친구", "학교", "기타"]); assert.equal(t.merged, 1);
  assert.deepEqual(tidyOptions([w("가", 25, 0), w("나", 5, 25), w("지난해 보기", 0, 0)], 30).options.map(o => o.option), ["가", "나"]);
  assert.deepEqual(tidyOptions([w("있다", 29, 0), w("없다", 1, 29)], 30).options.map(o => o.option), ["있다", "없다"]);
});

test("불만이 없다는 말, 지운 주제, 뺀 대표 의견", () => {
  for (const s of ["아쉬운 게 없어요", "별로 어렵지 않았어요", "불편한 게 없었습니다"]) assert.equal(classify(s), "none", s);
  assert.equal(classify("지루할 틈이 없었어요"), "positive");
  assert.deepEqual(dropTheme({ a: { "0000000a1": { themes: ["u1"] }, "0000000b1": { themes: ["u1", "staff"], type: "none" } } }, "u1"), { a: { "0000000b1": { themes: ["staff"], type: "none" } } });
  loadDataset({ fileName: "a.xlsx", source: "file", sheets: [{ name: "응답", headers: ["성별", "좋았던 점"], rows: rep(8, i => ["남", i ? `체험이 재미있었어요 ${i}` : "도우미 김민수가 도와줘서 정말 좋았어요"]) }] });
  const it = compute().analysis.text[0].responses.find(x => /김민수/.test(x.text)), set = p => updateTextReview(cb => { cb.textReview = { s0c1: { [it.id]: { ...cb.textReview?.s0c1?.[it.id], ...p } } }; });
  set({ quote: 1 }); const key = compute().blocksRaw.flatMap(b => b.items || []).find(x => /qp\d+$/.test(x.key) && /김민수/.test(x.text)).key;
  state.overrides[key] = "“또래가 도와줘서 좋았어요”"; set({ type: "neutral" }); set({ type: "positive" });
  assert.ok(!compute().blocksRaw.flatMap(b => b.items || []).some(x => /qp\d+$/.test(x.key) && /김민수/.test(x.text)), "고쳐 쓴 의견의 원문이 되살아나지 않음");
});

test("이어받은 자료: 역할 안내가 남고, 복수응답 보기는 새 자료에서 찾는다", () => {
  const ds = why => ({ fileName: "a.xlsx", source: "file", sheets: [{ name: "응답", headers: ["가장 좋았던 활동은 무엇인가요?", "참여 이유(모두 선택)"], rows: rep(60, i => [["캠프", "멘토링", "체험"][i % 3], why[i % why.length]]) }] });
  const saved = buildCodebook(ds(["친구, 학교", "홍보물"])); saved.columns[0].role = saved.columns[0].auto.role = "text";
  const next = ds(["친구, 부모님", "진로", "친구", "부모님"]), cb = applySavedCodebook(saved, next, { carry: true }).codebook;
  assert.deepEqual([...cb.columns[1].options].sort(), ["부모님", "진로", "친구"]); assert.deepEqual(choiceSuggestions(next, cb).map(x => x.role), ["single"]);
  saved.columns[0].auto.role = "single"; assert.equal(choiceSuggestions(next, applySavedCodebook(saved, next, { carry: true }).codebook).length, 0, "직접 정한 역할은 안내하지 않음");
});

test("‘○○○ 형·누나’처럼 적힌 이름도 가린다", () => {
  for (const s of ["김민수 형이 도와줘서 좋았어요", "박지영 언니가 친절했어요", "이준호 오빠 최고"]) assert.match(maskPII(s), /^[가-힣]○○/, s);
  for (const s of ["전문성 형성에 도움", "체험형 수업이 좋았어요", "친한 형이 생겼어요"]) assert.equal(maskPII(s), s);
});
