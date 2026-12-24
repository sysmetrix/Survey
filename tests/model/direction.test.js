import test from "node:test";
import assert from "node:assert/strict";
import { headerScale, isNegativeItem, parseTime, detectColumn, directionOf } from "../../js/model/detect.js";
import { buildCodebook, lintCodebook, sameAnswers, answerKey } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { buildReport } from "../../js/report/build-report.js";
import { buildDeck } from "../../js/present/deck.js";
import { unitNumber, pickDelimiter, isNoAnswer } from "../../js/model/recode.js";
import { byLabel } from "../../js/narrative/vocab.js";

const make = (headers, rows) => { const d = { fileName: "가상.xlsx", sheets: [{ name: "응답", headers, rows }] }, cb = buildCodebook(d); return { d, cb, col: h => cb.columns.find(c => c.header === h), A: () => analyzeSurvey(buildSurvey(d, cb)) }; };
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test("제목에 적힌 척도를 읽는다", () => {
  const s = h => { const r = headerScale(h); return r && [r.min, r.max, r.bestFirst]; };
  assert.deepEqual(s("마음 상태 (1점 매우 힘듦 ~ 10점 매우 편안함)"), [1, 10, false]);
  assert.deepEqual(s("자신감은 몇 점인가요? (1~10점)"), [1, 10, false]);
  assert.deepEqual(s("업무협조(1매우만족~5매우불만)"), [1, 5, true]);
  assert.deepEqual(s("친절 1.매우만족 2.만족 3.보통 4.불만 5.매우불만"), [1, 5, true]);
  assert.deepEqual(s("시설 별점"), [1, 5, false]);
  assert.deepEqual(s("이해할 수 있었다 (①매우 그렇다 ②그렇다 ③보통 ④아니다 ⑤전혀 아니다)"), [1, 5, true]);
  for (const h of ["프로그램에 만족한다", "중1~고3 대상 안내", "3~4차시가 적절하다", "10~20분 휴식이 충분했다"]) assert.equal(s(h), null, h);
});

test("부정적으로 묻는 문항만 가려낸다", () => {
  for (const h of ["활동이 지루했다", "상담이 부담스러웠다", "쉽게 포기한다", "외롭다고 느꼈다", "수업 진도가 너무 빨라 따라가기 어려웠다", "재미가 없었다", "일정이 빡빡해서 쉴 틈이 없었다", "신청하러 직접 가는 것이 번거롭다", "줄 서서 기다리는 시간이 길었다", "해야 할 숙제를 미룬다", "그만하려고 할 때마다 실패한다", "가족과 다툰 적이 있다", "말이 통하지 않아 답답했다", "쉴 곳이 없어서 불편했다", "줄이 길어 불편"]) assert.ok(isNegativeItem(h), h);
  for (const h of ["스트레스가 줄었다", "지루하지 않았다", "어려운 일이 있어도 포기하지 않는다", "불안을 조절할 수 있다", "친구의 고민을 이해한다", "힘들어도 끝까지 한다", "프로그램이 즐거웠다", "불편한 점이 없었다", "기다리는 시간이 길지 않았다", "배운 일이 많았다", "봉사 시간이 길어 좋았다", "실패해도 다시 도전한다", "할 일을 미루지 않는다", "친구와 다툰 적이 없다", "말이 통하지 않아 답답하지는 않았다", "어렵지 않아 좋았다", "불편을 줄이려고 노력한다", "다퉈도 먼저 사과할 수 있다"]) assert.ok(!isNegativeItem(h), h);
});

test("부정 문항은 뒤집고 알리며, 이미 뒤집힌 점수로 보이면 그대로 둔다", () => {
  const H = ["내용에 만족한다", "강사가 친절했다", "활동이 지루했다"];
  const plain = make(H, rep(40, i => [2 + i % 4, 2 + (i + (i % 5 === 0)) % 4, 5 - i % 4 - (i % 7 === 0 ? 1 : 0)]));
  assert.equal(plain.col(H[2]).reverse, true);
  assert.ok(lintCodebook(plain.cb).some(w => w.code === "negative-item"));
  const text = JSON.stringify(buildReport({ analysis: plain.A(), codebook: plain.cb }));
  assert.match(text, /뒤집어 계산한 문항 1개: ‘활동이 지루했다’/);
  const done = make(H, rep(40, i => [2 + i % 4, 2 + i % 4, 2 + i % 4]));
  assert.equal(done.col(H[2]).reverse, false);
  assert.ok(lintCodebook(done.cb).some(w => w.code === "direction-conflict"));
});

test("1점이 가장 좋다고 적힌 문항은 뒤집고 이름에서 척도를 뺀다", () => {
  const h = "업무협조(1매우만족~5매우불만)", x = make([h, "강의가 유익했다"], rep(16, i => [1 + i % 2, 4 + i % 2]));
  assert.deepEqual([x.col(h).reverse, x.col(h).label], [true, "업무협조"]);
  assert.equal(x.A().items[0].mean, 4.5);
});

test("제목의 척도가 다른 문항의 흔한 척도나 응답 최고점보다 앞선다", () => {
  const pre = "상담을 시작할 때의 마음 상태는 몇 점이었나요? (1점 매우 힘듦 ~ 10점 매우 편안함)", post = "지금의 마음 상태는 몇 점인가요? (1점 매우 힘듦 ~ 10점 매우 편안함)";
  const x = make([pre, post, "별점", "안전하다", "깨끗하다"], rep(30, i => [1 + i % 5, 5 + i % 6, 1 + i % 5, 1 + i % 7, 1 + (i + 2) % 7]));
  assert.deepEqual(x.cb.columns.map(c => c.scale.max), [10, 10, 5, 7, 7]);
  assert.deepEqual([x.col(pre).time, x.col(post).time, x.cb.design], ["pre", "post", "retrospective"]);
  assert.equal(parseTime("교육 전, 나의 자신감").time, "pre");
  assert.equal(make(["지금의 생활에 만족한다", "나는 행복하다"], rep(20, i => [1 + i % 5, 1 + i % 5])).cb.design, "single");
});

test("별 그림, 7단계 만족, '아닌 편이다' 보기를 점수로 읽는다", () => {
  const top = v => { const d = detectColumn("숙소 상태", v); return [d.role, d.scale?.max, d.labelMap?.[v[0]]]; };
  assert.deepEqual(top(["★★★★☆", "★★☆☆☆", "★★★★★"]), ["likert", 5, 4]);
  assert.deepEqual(top(["약간 만족", "매우 만족", "약간 불만족", "만족", "보통"]), ["likert", 7, 5]);
  assert.deepEqual(top(["아닌 편이다", "그런 편이다", "전혀 아니다", "매우 그렇다"]), ["likert", 4, 2]);
});

test("단위가 붙은 숫자를 버리거나 자르지 않는다", () => {
  assert.deepEqual([unitNumber("0.5시간", "여가(시간)"), unitNumber("1시간 30분", "여가(시간)"), unitNumber("30분", "여가(시간)"), unitNumber("2시간", "이용 시간(분)"), unitNumber("6개월", "경력"), unitNumber("10회"), unitNumber("많이")], [0.5, 1.5, 0.5, 120, 0.5, 10, null]);
  const x = make(["하루 여가(시간)"], [2, 1, 3.5, 2.5, "1.5시간", "0.5시간", "3시간", 4, 2, 1].map(v => [v]));
  assert.equal(x.cb.columns[0].role, "numeric");
  assert.deepEqual(x.A().numerics[0].values, [2, 1, 3.5, 2.5, 1.5, 0.5, 3, 4, 2, 1]);
});

test("빗금·가운뎃점으로 이은 복수응답은 나누고, 보기 이름의 빗금은 두며, 무응답은 세지 않는다", () => {
  assert.equal(pickDelimiter([...rep(10, i => ["학교", "SNS", "현수막"][i % 3]), "학교/SNS", "SNS/현수막"]), "/");
  assert.equal(pickDelimiter([...rep(10, i => ["게임/e스포츠", "미술"][i % 2])]), ",");
  assert.equal(pickDelimiter(["1", "2", "3", "1.3", "2.3"]), ".");
  assert.ok(isNoAnswer("무응답") && isNoAnswer("-") && !isNoAnswer("없음") && !isNoAnswer("모름"));
  const x = make(["참여 이유(복수응답)"], [...rep(20, i => [["친구", "진로", "재미"][i % 3]]), ["친구/진로"], ["진로/재미"], ["무응답"]]);
  const m = x.A().multi[0];
  assert.deepEqual([m.answered, m.options.map(o => o.option).sort()], [22, ["재미", "진로", "친구"]]);
});

test("표기만 다른 같은 답을 합치고 다른 답은 섞지 않는다", () => {
  assert.deepEqual(sameAnswers(["한빛고", "한빛고", "한빛고등학교", "누리중"]), { 한빛고등학교: "한빛고" });
  assert.equal(answerKey("십대"), answerKey("10대")); assert.equal(answerKey("O"), answerKey("○"));
  assert.notEqual(answerKey("중1"), answerKey("고1")); assert.notEqual(answerKey("이십대"), answerKey("10대"));
  assert.equal(sameAnswers(["남", "여"]), null);
  const x = make(["성별", "만족한다"], [...rep(10, i => ["남", 3 + i % 3]), ...rep(10, i => ["여", 3 + i % 3]), ["남자", 5], ["여학생", 4]]);
  assert.deepEqual(x.A().respondents[0].levels.map(l => [l.value, l.n]), [["남", 11], ["여", 11]]);
});

test("5명 미만 집단은 검정에서 빼고, 의견이 몇 건뿐이면 '가장 많다'고 하지 않는다", () => {
  const x = make(["학년", "만족한다", "바라는 점"], [...rep(20, i => [i % 2 ? "중1" : "중2", 3 + i % 3, i < 2 ? "간식이 부족해서 아쉬웠어요" : null]), ["중3", 1, null], ["중3", 1, null]]);
  const A = x.A();
  assert.equal(A.cross[0].rows[0].test.name, "Welch t");
  assert.doesNotMatch(buildDeck({ analysis: A, codebook: x.cb }).find(s => s.id === "voice").title, /가장 많/);
});

test("발표의 '부정응답이 가장 많은 문항'은 11번째 밖에 있어도 맞게 고른다", () => {
  const H = rep(13, i => `${"가나다라마바사아자차카타파"[i]} 활동에 만족한다`), x = make(H, rep(20, i => H.map((_, k) => (k === 12 ? 1 + i % 5 : k < 6 ? 5 - i % 2 : 5 - i % 3))));
  const s = buildDeck({ analysis: x.A(), codebook: x.cb }).find(v => v.id === "dist");
  assert.match(s.title, /파 활동/); assert.ok(s.chart.rows.some(r => /파 활동/.test(r.label)));
});

test("만족을 묻지 않은 설문은 만족도라 부르지 않고, 물음형 제목에 조사를 잘못 붙이지 않는다", () => {
  const x = make(["나는 내 생각을 말할 수 있다", "나는 계획을 세운다"], rep(30, i => [1 + i % 5, 1 + (i + 1) % 5])), text = JSON.stringify(buildReport({ analysis: x.A(), codebook: x.cb }));
  assert.doesNotMatch(text, /만족도/);
  assert.equal(byLabel("성별"), "성별에 따른"); assert.equal(byLabel("어떻게 알게 되었나요"), "‘어떻게 알게 되었나요’ 응답별");
  assert.equal(detectColumn("귀하의 성별은?", ["남", "여", "남"]).role, "demographic");
  assert.equal(make(["귀하의 성별은?"], [["남"], ["여"], ["남"]]).cb.columns[0].label, "성별");
});

test("척도 설명 속의 '않음·없음'은 문항의 뜻으로 보지 않는다", () => {
  const d = (h, max) => directionOf({ header: h, scale: { min: 1, max } });
  assert.equal(d("연속 수강은 신체적으로 무리였다 (1=전혀 동의하지 않음, 7=전적으로 동의함)", 7), "negative");
  assert.equal(d("언어가 통하지 않아 답답했던 정도 1(전혀)~10(아주 많이)", 10), "negative");
  assert.equal(d("자리 때문에 불편했던 정도 (0 없음 ~ 5 매우 심함)", 5), "negative");
  assert.equal(d("바로 적용할 수 있었다 (1=전혀 동의하지 않음, 7=전적으로 동의함)", 7), null);
  assert.equal(d("지루하지 않았다 (1=전혀 동의하지 않음, 7=전적으로 동의함)", 7), null);
});
