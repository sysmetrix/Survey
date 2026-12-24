import test from "node:test";
import assert from "node:assert/strict";
import { representativenessCheck, REP_DIFF_CAUTION } from "../../js/analysis/representativeness.js";

const fakeSurvey = values => ({ values: () => values });

test("모집단 비율 입력이 없으면 계산하지 않음", () => {
  const cols = [{ key: "sex", role: "demographic", label: "성별" }];
  assert.deepEqual(representativenessCheck(fakeSurvey(["남", "여", "남"]), cols), []);
});

test("응답자 분포와 모집단 비율의 차이(%p) 계산", () => {
  const cols = [{ key: "sex", role: "demographic", label: "성별", popPct: { 남: 50, 여: 50 } }];
  const vals = [...Array(18).fill("남"), ...Array(6).fill("여")]; // 남 75% · 여 25%
  const [rep] = representativenessCheck(fakeSurvey(vals), cols);
  assert.equal(rep.n, 24);
  const male = rep.rows.find(r => r.category === "남");
  assert.ok(Math.abs(male.observedPct - 75) < 1e-9);
  assert.ok(Math.abs(male.diffPts - 25) < 1e-9);
  assert.ok(rep.maxDiff >= REP_DIFF_CAUTION, "25%p 차이는 참고 기준(10%p)을 넘어야 함");
});

test("모집단 비율을 입력하지 않은 카테고리는 diffPts 없이 관측값만 표시", () => {
  const cols = [{ key: "grade", role: "demographic", label: "학년", popPct: { "중1": 40 } }];
  const vals = [...Array(12).fill("중1"), ...Array(6).fill("중2")];
  const [rep] = representativenessCheck(fakeSurvey(vals), cols);
  const g2 = rep.rows.find(r => r.category === "중2");
  assert.equal(g2.popPct, null);
  assert.equal(g2.diffPts, null);
});

test("5명 미만 집단은 묶어서 견주고, 묶어도 비교할 집단이 없으면 싣지 않음", () => {
  const cols = [{ key: "g", role: "demographic", label: "학년", popPct: { 중1: 50, 중2: 30, 중3: 10, 기타: 10 } }];
  const [rep] = representativenessCheck(fakeSurvey([...Array(20).fill("중1"), ...Array(14).fill("중2"), ...Array(3).fill("중3"), ...Array(3).fill("기타")]), cols);
  assert.deepEqual(rep.rows.map(r => [r.category, r.n, r.popPct]), [["중1", 20, 50], ["중2", 14, 30], ["그 외(5명 미만 항목 포함)", 6, 20]]);
  assert.deepEqual(representativenessCheck(fakeSurvey(["중1", "중1", "중2"]), cols), []);
});
