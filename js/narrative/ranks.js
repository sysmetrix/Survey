// 순위 문항의 문장과 그래프 (보고서·발표 공용)
import { f1, f2, topNames } from "./vocab.js";
import { josa } from "./josa.js";

const q = s => `‘${s}’`;

/**
 * @param {object} m rankStats 결과
 * @param {{polite?:boolean, name?:(s:string)=>string}} [opts] polite: '많습니다' / 아니면 '많음'
 * @returns {{first:string, sum:string, named:object[]}} first: 1순위로 가장 많은 보기, sum: 합계 또는 평균 순위가 앞선 보기
 */
export function rankText(m, { polite = false, name = s => s } = {}) {
  const end = (a, b) => (polite ? b : a), named = m.options.filter(o => !o.other), etc = m.options.filter(o => o.other);
  const say = (list, value, text, what) => {
    const same = list.filter(o => value(o) === value(list[0])).length;
    const except = etc.some(o => value(o) > value(list[0])) ? "기타를 제외하면 " : "";
    if (same > 1 && same === list.length) return `${what.all}이 ${same}개 항목에서 ${text(list[0])}${what.to} ${end("같음", "같습니다")}`;
    return `${what.pre}${except}${josa(topNames(list, o => String(value(o)), o => q(name(o.option)), "항목"), "이")} ${same > 1 ? "각각 " : ""}${text(list[0])}${what.to} ${end("가장 많음", "가장 많습니다")}`;
  };
  const count = n => `${f1(m.answered ? n / m.answered * 100 : 0)}%(${n}명)`;
  const byFirst = [...named].sort((a, b) => b.at[0] - a.at[0]), span = `1~${m.depth}순위`;
  const first = byFirst[0]?.at[0] ? say(byFirst, o => o.at[0], o => count(o.at[0]), { all: "1순위 비율", pre: "1순위는 ", to: "로" }) : "";
  if (!named.length) return { first, sum: "", named };
  if (!m.all) return { first, sum: say([...named].sort((a, b) => b.n - a.n), o => o.n, o => count(o.n), { all: `${span} 합계`, pre: `${span}를 합하면 `, to: "로" }), named };
  const byAvg = [...named].sort((a, b) => a.avg - b.avg), same = byAvg.filter(o => f2(o.avg) === f2(byAvg[0].avg)).length;
  const sum = same > 1 && same === named.length ? `평균 순위가 ${f2(byAvg[0].avg)}위로 모두 ${end("같음", "같습니다")}`
    : `평균 순위는 ${josa(topNames(byAvg, o => f2(o.avg), o => q(name(o.option)), "항목"), "이")} ${f2(byAvg[0].avg)}위로 가장 ${end("앞섬", "앞섭니다")}`;
  return { first, sum, named };
}

/** 보기별 1순위와 합계를 나란히, 모두 순위를 매긴 문항은 1순위만 */
export function rankChart(m, { max = 12, ...opts } = {}) {
  const shown = m.options.slice(0, max), pct = n => (m.answered ? n / m.answered * 100 : 0);
  if (m.all) return { kind: "hbar", data: shown.map(o => ({ label: o.option, value: pct(o.at[0]) })), opts: { max: 100, unit: "%", valueFmt: f1, ...opts } };
  return { kind: "groupedHbar", categories: shown.map(o => o.option), series: [{ name: `1~${m.depth}순위 합계(%)`, values: shown.map(o => o.pct) }, { name: "1순위(%)", values: shown.map(o => pct(o.at[0])) }], opts: { max: 100, valueFmt: f1, ...opts } };
}
