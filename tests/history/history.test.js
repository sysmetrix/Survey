// 작업 내역: 스냅샷 캡처·비교·보관 규칙·되돌리기·암호화
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parseFile } from "../../js/io/parse.js";
import { state, loadDataset, applyProject, compute } from "../../js/ui/store.js";
import { captureEditable, stableStringify, contentHash, diffEditable, diffCount, planRetention, summarize, projectIdOf, rawDataFor, sameRawData } from "../../js/history/snapshot.js";
import { createUndoStack } from "../../js/history/undo.js";
import { encryptJson, decryptJson } from "../../js/history/crypto.js";
const require = createRequire(import.meta.url);
const XLSX = require("../../vendor/xlsx-0.20.3.full.min.js"), Papa = require("../../vendor/papaparse-5.4.1.min.js");

test("스냅샷: 원자료 제외·키 순서 무관 해시·변경 내용 비교", async () => {
  const f = "2026_진로탐색_사전사후.xlsx";
  loadDataset(parseFile(new Uint8Array(await readFile(`samples/${f}`)), f, { XLSX, Papa }));
  const before = captureEditable(state);
  assert.ok(!("dataset" in before) && before.codebook && before.kpis.length === 6);
  assert.equal(stableStringify({ b: 1, a: [1, { d: 2, c: 3 }] }), stableStringify({ a: [1, { c: 3, d: 2 }], b: 1 }));
  assert.equal(contentHash(stableStringify(before)), contentHash(stableStringify(captureEditable(state))));
  assert.ok(projectIdOf(state.codebook).startsWith("p-"));

  const col = state.codebook.columns.find(c => c.role === "likert");
  col.label = "바꾼 문항명"; col.reverse = true;
  state.kpis[0].target = 20;
  state.kpis.push({ id: "K9", name: "새 지표" });
  state.overrides["sum.kpi"] = "직접 고친 문장";
  state.hiddenChapters.push("주관식 응답 분석");
  state.settings.fontPreset = "hancom";   // 기본값(공문서형)에서 바꿔야 변경으로 잡힌다
  const after = captureEditable(state);
  const d = diffEditable(before, after);
  const areas = Object.fromEntries(d.map(g => [g.area, g.items.join(" / ")]));
  assert.match(areas["데이터 설정"], /표시 이름/);
  assert.match(areas["데이터 설정"], /역문항 지정/);
  assert.match(areas["성과지표"], /목표 12→20/);
  assert.match(areas["성과지표"], /추가: ‘새 지표’/);
  assert.match(areas["보고서 문장"], /직접 수정 1건/);
  assert.match(areas["보고서 구성"], /장 1개 숨김/);
  assert.match(areas["보고서 설정"], /글꼴/);
  assert.equal(diffCount(diffEditable(after, after)), 0);
  const sm = summarize(state, compute());
  assert.equal(sm.n, 94);
  assert.ok(sm.kpi && sm.fileName === f);
});

test("보관 규칙: 고정·직접 저장 유지, 자동 저장은 개수·기간 제한, 최신은 항상 유지", () => {
  const now = Date.UTC(2026, 8, 14);
  const day = 86400000;
  const snaps = [
    ...Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, kind: "auto", createdAt: now - i * 3600000 })),
    { id: "old-auto", kind: "auto", createdAt: now - 200 * day },
    { id: "old-manual", kind: "manual", createdAt: now - 400 * day },
    { id: "old-pinned", kind: "export", pinned: true, createdAt: now - 400 * day },
    { id: "old-export", kind: "export", createdAt: now - 100 * day },
  ];
  const rm = new Set(planRetention(snaps, { maxAuto: 30, maxAgeDays: 90, now }));
  assert.ok(!rm.has("a0") && !rm.has("a29") && rm.has("a30") && rm.has("a39"));
  assert.ok(rm.has("old-auto") && rm.has("old-export"));
  assert.ok(!rm.has("old-manual") && !rm.has("old-pinned"));
  assert.deepEqual(planRetention([{ id: "only", kind: "auto", createdAt: now - 999 * day }], { now }), []);
});

test("되돌리기·다시 실행 스택", () => {
  const u = createUndoStack({ limit: 3 });
  u.reset("s0");
  assert.equal(u.record("s0"), false);
  ["s1", "s2", "s3", "s4"].forEach(s => u.record(s));
  assert.deepEqual(u.depth, { undo: 3, redo: 0 });
  assert.equal(u.undo(), "s3");
  assert.equal(u.undo(), "s2");
  assert.equal(u.redo(), "s3");
  u.record("s5");
  assert.equal(u.canRedo, false);
  assert.equal(u.undo(), "s3");
  assert.equal(u.undo(), "s2");
  assert.equal(u.undo(), "s1");
  assert.equal(u.undo(), null, "한도(3) 넘는 과거는 버림");
});

test("원자료 암호화: AES-GCM 왕복·비밀번호 오류·변조 감지·짧은 비밀번호 거부", async () => {
  const data = { sheets: [{ name: "응답", headers: ["이름"], rows: [["홍길동"]] }] };
  const box = await encryptJson(data, "correct horse 1");
  assert.equal(box.alg, "AES-GCM-256");
  assert.ok(!JSON.stringify(box).includes("홍길동"));
  assert.deepEqual(await decryptJson(box, "correct horse 1"), data);
  await assert.rejects(decryptJson(box, "wrong password"), /비밀번호/);
  const tampered = { ...box, data: box.data.slice(0, -4) + (box.data.endsWith("AAAA") ? "BBBB" : "AAAA") };
  await assert.rejects(decryptJson(tampered, "correct horse 1"));
  await assert.rejects(encryptJson(data, "short"), /8자/);
});

test("같은 파일을 다시 열면 이전 원자료 사본만 덜어내고, 내용이 다르거나 고정·직접 저장한 기록은 그대로 둔다", async () => {
  const { duplicateData } = await import("../../js/history/snapshot.js");
  const s = (id, patch) => ({ id, kind: "load", dataHash: "A", dataEnc: {}, ...patch });
  const fresh = s("new");
  const list = [fresh, s("same"), s("other", { dataHash: "B" }), s("pinned", { pinned: true }), s("manual", { kind: "manual" }), s("old", { dataHash: undefined })];
  assert.deepEqual(duplicateData(list, fresh).map(x => x.id), ["same"]);
  assert.deepEqual(duplicateData(list, { id: "x", kind: "auto" }), []);
});

test("설정과 원자료는 같은 자료끼리만 짝짓고, 지금 작업의 원자료 기록은 기간이 지나도 남긴다", () => {
  const now = Date.UTC(2026, 11, 24), day = 86400000, box = { v: 2 };
  const s = (id, age, patch) => ({ id, kind: "auto", createdAt: now - age * day, summary: { fileName: "a.xlsx" }, ...patch });
  const loadA = s("loadA", 200, { kind: "load", dataHash: "A", dataEnc: box }), loadB = s("loadB", 150, { kind: "load", dataHash: "B", dataEnc: box });
  const latest = s("latest", 0, { dataHash: "A" }), list = [latest, loadB, loadA];
  assert.equal(rawDataFor(latest, list).id, "loadA", "더 최근이어도 다른 자료(B)는 쓰지 않는다");
  assert.equal(rawDataFor(s("x", 0, { dataHash: "C" }), list), null);
  const rm = planRetention(list, { maxAuto: 30, maxAgeDays: 90, now });
  assert.deepEqual(rm, ["loadB"]);
  // 자료 해시가 없는 예전 기록은 파일 이름으로 판단
  assert.ok(sameRawData(s("o", 0, {}), loadA));
  assert.ok(!sameRawData(s("o", 0, { summary: { fileName: "b.xlsx" } }), loadA));
  // 비밀번호로 보관한 버전이라도 이 기기에 같은 자료가 있으면 그쪽을 먼저 쓴다
  const manual = s("m", 1, { kind: "manual", dataHash: "A", dataEnc: { v: 1 } });
  assert.equal(rawDataFor(manual, [manual, loadA]).id, "loadA");
});

test("원자료 없는 설정 파일을 열어도 응답 파일이 올 때까지 지금 작업은 그대로다", async () => {
  const f = "2026_진로탐색_사전사후.xlsx", ds = parseFile(new Uint8Array(await readFile(`samples/${f}`)), f, { XLSX, Papa });
  loadDataset(ds);
  state.overrides = { "sum.kpi": "지금 문장" }; state.excludeStraight = true; state.settings.date = "2020. 1. 1.";
  const before = stableStringify(captureEditable(state));
  applyProject({ codebook: null, kpis: [], report: { overrides: { x: "다른 작업" } } });
  assert.equal(stableStringify(captureEditable(state)), before);
  assert.ok(state.pendingProject);
  state.pendingProject = null;
  loadDataset(ds);
  assert.equal(state.excludeStraight, false, "앞 설문의 불성실 응답 제외가 이어지지 않는다");
  assert.notEqual(state.settings.date, "2020. 1. 1.");
});
