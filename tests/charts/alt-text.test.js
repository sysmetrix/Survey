import test from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { chartAlt } from "../../js/charts/alt-text.js";
import { chartSvg } from "../../js/report/model.js";
import { blocksToHtml } from "../../js/report/render-html.js";

const CHARTS = {
  hbar: { kind: "hbar", data: [{ label: "강사 <R&D>", value: 88.2 }, { label: "빈 값", value: NaN }], opts: { max: 100, refValue: 75, refLabel: "평균", unit: "점" } },
  likert: { kind: "likertDiverging", rows: [{ label: "내용", pct: [5, 10, 20, 40, 25], n: 80 }], levelLabels: ["전혀 아니다", "아니다", "보통", "그렇다", "매우 그렇다"] },
  dumbbell: { kind: "dumbbell", data: [{ label: "자기효능감", pre: 3.1, post: 3.9, sig: true }], opts: { min: 1, max: 5 } },
  kpi: { kind: "kpiBullet", data: [{ label: "참여", rate: 115 }, { label: "역량", rate: NaN }] },
  ipa: { kind: "ipaScatter", data: [{ label: "가", importance: 0.7, performance: 60 }, { label: "나", importance: 0.3, performance: 80 }], opts: { meanI: 0.5, meanP: 70 } },
  nps: { kind: "npsBar", data: { detractors: 20, passives: 30, promoters: 50, nps: 30, n: 100 } },
  grouped: { kind: "groupedHbar", categories: ["내용"], series: [{ name: "남", values: [80] }, { name: "여", values: [NaN] }] },
};

test("모든 보고서 차트에 값이 담긴 대체 텍스트가 붙는다", () => {
  const expected = { hbar: /강사 <R&D> 88\.2점, 빈 값 값 없음\. 평균 75\.0점/, likert: /내용: 전혀 아니다 5% · .*매우 그렇다 25%/, dumbbell: /자기효능감 사전 3\.10에서 사후 3\.90\(유의함\)/, kpi: /참여 115\.0%, 역량 측정 불가/, ipa: /가 중요도 0\.70 · 만족도 60\.0점\(집중 개선\), 나 [^(]*\.$/, nps: /추천 50\.0%.*NPS \+30\.0/, grouped: /내용: 남 80\.0\.$/ };
  for (const [k, c] of Object.entries(CHARTS)) {
    assert.match(chartAlt(c), expected[k], k);
    const doc = new DOMParser().parseFromString(chartSvg(c).svg, "image/svg+xml").documentElement;
    assert.equal(doc.getAttribute("role"), "img");
    assert.equal(doc.getAttribute("aria-label"), chartAlt(c), k);
  }
});

test("문항이 많으면 나머지 개수를 적고, 깨진 사양에도 멈추지 않는다", () => {
  assert.match(chartAlt({ kind: "kpiBullet", data: Array.from({ length: 20 }, (_, i) => ({ label: `지표${i}`, rate: 100 })) }), /외 5개/);
  assert.equal(chartAlt({ kind: "hbar" }), "그래프");
  assert.equal(chartAlt({ kind: "없음", opts: { title: "제목" } }), "제목. 그래프");
  // 프로젝트 파일에서 되살린 차트는 형식 함수가 문자열·객체일 수 있음
  assert.match(chartAlt({ ...CHARTS.hbar, opts: { valueFmt: "x" } }), /88\.2/);
});

test("평균선과 겹쳐도 값 글자가 선 위에 그려진다", () => {
  const { svg } = chartSvg(CHARTS.hbar);
  assert.ok(svg.indexOf("88.2점</text>") > svg.indexOf('stroke-dasharray="5,4"'));
});

test("제목 단계를 건너뛰지 않는다", () => {
  const h = (level, text) => ({ type: "heading", level, text, display: text });
  const tags = (blocks, opts) => [...blocksToHtml(blocks, opts).matchAll(/<h(\d)/g)].map(m => Number(m[1]));
  const title = { type: "title", text: "보고서" };
  assert.deepEqual(tags([title, h(2, "가"), h(2, "나"), h(1, "Ⅰ"), h(2, "1"), h(2, "2"), h(1, "Ⅱ")]), [1, 2, 2, 2, 3, 3, 2]);
  assert.deepEqual(tags([h(1, "Ⅳ"), h(2, "1")], { headingBase: 2 }), [2, 3]);
  assert.deepEqual(tags([title, h(2, "1")], { headingBase: 2 }), [2, 3]);
});
