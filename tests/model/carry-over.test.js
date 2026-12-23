// '같은 설문, 새 자료': 지난 설정 이어받기 — 문항 잇기·누락·추가·성과지표 대상·비울 것
import test from "node:test";
import assert from "node:assert/strict";
import { state, loadDataset, loadCarried, carryStatus, linkCarriedColumn, restartWithoutCarry, compute, applyEditable } from "../../js/ui/store.js";
import { applySavedCodebook, buildCodebook } from "../../js/model/codebook.js";
import { prepareCarryOver, projectToJson, parseProject } from "../../js/io/project.js";
import { captureEditable, projectIdOf } from "../../js/history/snapshot.js";
import { MISSING_REF } from "../../js/model/carry.js";
import * as setup from "../../js/ui/views/setup.js";

const rowsOf = (n, k, max = 5) => Array.from({ length: n }, (_, i) => [i % 2 ? "남" : "여", ...Array.from({ length: k }, (_, j) => ((i + j) % max) + 1)]);
const file = (headers, name = "새 응답.csv") => ({ fileName: name, source: "file", sheets: [{ name: "응답", headers, rows: rowsOf(20, headers.length - 1) }] });
const OLD = ["성별", "1. 강사가 친절했다", "2. 내용이 유익했다", "3. 시설이 편리했다"];

function lastYear() {
  loadDataset(file(OLD, "작년.csv"));
  const [, a, b, c] = state.codebook.columns;
  a.label = "강사 친절"; b.reverse = true; c.label = "시설";
  state.kpis = [
    { id: "K1", name: "강사 만족", metric: "score100", targetRef: `@item:${a.key}`, target: 80 },
    { id: "K2", name: "시설 만족", metric: "score100", targetRef: `@item:${c.key}`, target: 70 },
    { id: "K3", name: "운영 횟수", metric: "manual", targetRef: "", target: 10, actual: 12 },
  ];
  state.overrides = { "sum.1": "작년에 고친 문장" }; state.hidden = ["x"]; state.hiddenChapters = ["부록"]; state.deckOrder = ["a"];
  state.settings.reportTitle = "작년 보고서"; state.settings.baseSize = 12; state.excludeStraight = true;
  return parseProject(projectToJson(state));
}

test("비울 것만 비운다: 문장·발표 편집·제목·직접 입력 실적·원자료", () => {
  const p = lastYear(); p.dataset = { sheets: [] };
  const before = JSON.stringify(p), c = prepareCarryOver(p);
  assert.equal(JSON.stringify(p), before, "원본은 그대로");
  assert.deepEqual(c.report, { overrides: {}, overrideBase: {}, hidden: [], hiddenChapters: ["부록"] });
  assert.equal(c.dataset, undefined); assert.equal(c.settings.reportTitle, undefined); assert.equal(c.settings.baseSize, 12);
  assert.equal(c.kpis[2].actual, null); assert.equal(c.kpis[2].target, 10);
  assert.equal(c.present.order, null);
});

test("이어받기: 번호가 바뀐 문항은 맞추고, 문구가 바뀐 문항은 누락·추가로 알린 뒤 직접 잇는다", () => {
  const project = lastYear(), oldId = projectIdOf(state.codebook);
  loadCarried(file(["성별", "2) 강사가  친절했다", "3) 내용이 유익했다", "4) 공간이 쾌적했다", "5) 다시 참여하고 싶다"]), { name: "작년 사업", project });
  const s = carryStatus(), cols = state.codebook.columns;
  assert.deepEqual([s.exact.length, s.renamed.length, s.missing.length, s.added.length], [1, 2, 1, 2]);
  assert.equal(cols[1].label, "강사 친절"); assert.equal(cols[1].header, "2) 강사가  친절했다"); assert.equal(cols[2].reverse, true);
  assert.equal(state.kpis[0].targetRef, `@item:${cols[1].key}`);
  assert.equal(state.kpis[1].targetRef, MISSING_REF);
  assert.deepEqual(s.lostKpis.map(k => k.id), ["K2"]);
  assert.equal(state.kpis[2].actual, null);
  assert.deepEqual(state.overrides, {}); assert.equal(state.settings.reportTitle, ""); assert.equal(state.settings.baseSize, 12); assert.equal(state.excludeStraight, true);
  assert.notEqual(projectIdOf(state.codebook), oldId);

  let html = setup.render();
  assert.match(html, /‘작년 사업’ 설정을 이어받았습니다/);
  assert.match(html, /data-change="carry-link"/); assert.match(html, /시설 만족/);
  assert.doesNotMatch(html.replace(/data-[a-z-]+="[^"]*"/g, ""), /undefined|\[object Object\]/);

  const undoPoint = JSON.parse(JSON.stringify(captureEditable(state)));
  assert.equal(linkCarriedColumn(s.missing[0].key, cols[3].key), true);
  assert.equal(state.codebook.columns[3].label, "시설");
  assert.equal(state.kpis[1].targetRef, `@item:${cols[3].key}`);
  assert.equal(carryStatus().missing.length, 0); assert.equal(carryStatus().lostKpis.length, 0);
  assert.equal(linkCarriedColumn(s.missing[0].key, cols[4].key), false, "이미 이은 문항은 다시 잇지 않음");
  assert.ok(Number.isFinite(compute().evaluation.results[1].actualValue));

  applyEditable(undoPoint);
  assert.equal(carryStatus().missing.length, 1, "되돌리면 연결도 되돌아감");

  restartWithoutCarry();
  assert.equal(state.carry, null); assert.equal(state.kpis.length, 0); assert.equal(state.codebook.columns[1].carriedFrom, undefined);
  html = setup.render(); assert.doesNotMatch(html, /carry-card/);
});

test("열 구성이 똑같은 새 자료도 지난 작업과 섞이지 않는 별도 작업이 된다", () => {
  const project = lastYear(), oldId = projectIdOf(state.codebook), hash = state.codebook.headersHash;
  loadCarried(file(OLD), { name: "작년", project });
  assert.equal(state.codebook.headersHash, hash);
  assert.notEqual(projectIdOf(state.codebook), oldId);
  const own = projectIdOf(state.codebook);
  restartWithoutCarry();
  assert.equal(projectIdOf(state.codebook), own, "새로 시작해도 지난 작업에 섞이지 않음");
  const again = applySavedCodebook(JSON.parse(JSON.stringify(state.codebook)), file(OLD)).codebook;
  assert.equal(projectIdOf(again), projectIdOf(state.codebook), "저장한 파일을 다시 열어도 같은 작업");
  assert.ok(again.columns.every(c => !("carriedFrom" in c)));
});

test("새 파일의 성과지표 시트가 있으면 지난 지표 대신 쓴다 · 거의 맞지 않으면 새로 시작을 권한다", () => {
  const project = lastYear();
  const ds = file(["지역", "급식이 맛있었다", "교통이 편했다"]);
  ds.sheets.push({ name: "성과지표", headers: ["지표명", "측정방법", "목표값"], rows: [["교통 만족도", "100점 환산", 85]] });
  loadCarried(ds, { name: "작년", project });
  assert.deepEqual(state.kpis.map(k => k.name), ["교통 만족도"]);
  assert.equal(carryStatus().poor, true);
  assert.match(setup.render(), /다른 설문이라면/);
});

test("비슷한 문항이 여럿이면 짐작해서 잇지 않는다", () => {
  const saved = buildCodebook(file(["성별", "1. 만족한다", "2. 유익했다"]));
  const r = applySavedCodebook(saved, file(["성별", "1) 만족한다", "2) 만족한다", "3) 유익했다"]));
  assert.deepEqual(Object.values(r.keyMap), ["s0c0", "s0c3"]);
});

test("이어지지 않은 새 문항의 영역은 번호가 아니라 이름으로 맞춘다", () => {
  const saved = buildCodebook(file(["성별", "시설 [편리했다]", "시설 [깨끗했다]"]));
  const r = applySavedCodebook(saved, file(["성별", "강사 [친절했다]", "시설 [편리했다]", "시설 [깨끗했다]"])).codebook;
  const name = i => r.domains.find(d => d.id === r.columns[i].domain)?.name;
  assert.equal(name(1), "강사"); assert.equal(name(2), "시설"); assert.equal(name(3), "시설");
});

test("시트 수가 달라지면 지난 조사 방식을 그대로 쓰지 않는다", () => {
  const two = { fileName: "a.xlsx", sheets: ["사전", "사후"].map(name => ({ name, headers: ["번호", "자신감"], rows: rowsOf(12, 1).map((r, i) => [`A${i}`, r[1]]) })) };
  assert.equal(applySavedCodebook(buildCodebook(two), file(OLD)).codebook.design, "single");
});
