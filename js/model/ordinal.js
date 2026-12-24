// 순서가 있는 보기인지 판단해 설문지처럼 적은 쪽에서 많은 쪽으로 늘어놓는다 — "없다 · 1~2번 · 3번 이상", "너무 짧다 · 적당하다 · 너무 길다"
import { halfWidth } from "../core/util.js";
import { isMissingLabel, normLabel } from "./label-sets.js";
import { WORD_GROUPS, readLabel, signOf } from "./label-words.js";

/** 표의 맨 뒤에 두는 보기 */
const isTail = s => /^기타/.test(s.trim()) || isMissingLabel(s);

const NONE_RE = /(없|않|안\s*(함|한다|했|먹|마)|못\s*(함|했)|안\s+[가-힣]{1,3}$)/, ALMOST_RE = /^\s*(거의|별로)/;
/** 횟수·기간·금액 보기 → { kind, v }. 단위를 알 수 없으면 null */
function quantity(raw) {
  const s = halfWidth(raw).replace(/^\s*(\d{1,2}[.)]|[①-⑳])\s+/, "").replace(/(\d),(?=\d{3})/g, "$1").replace(/최근\s*\d+\s*(일|주|개월|년)\s*(동안|간|이내|내)?/, "").trim();
  if (/^거의\s*매일|^매일\s*(한다|함|이다)?$|^날마다/.test(s)) return { kind: "often", v: /거의/.test(s) ? 26 : 29 };
  // "1년에 1~2번"의 '1년에'는 양이 아니라 기간이다
  if (/^(올해\s*)?처음/.test(s)) return { kind: "회", v: 1 };
  const every = s.match(/^(?:1|한|일)?\s*(년|달|개월|주일?|일)에\s*(?=\d)/), body = every ? s.slice(every[0].length) : s;
  const m = body.match(/(\d+(?:\.\d+)?)\s*(?:(?:[~∼–-]|에서)\s*(\d+(?:\.\d+)?))?\s*(만\s*원|천\s*원|원|시간|분|개월|달|년|주일?|일|회|번|차례|컵|개|명|권|세|살|점|잔|km|%)?/);
  if (!m || !m[2] && !m[3]) return !m && NONE_RE.test(s) ? { kind: "none", v: ALMOST_RE.test(s) ? 0.001 : 0 } : null;
  // "1시간 30분"
  const hm = s.match(/(\d+)\s*시간\s*(\d+)\s*분/), unit = (m[3] || s.match(/\d\s*(회|번|일|시간|분|개월|년|명|개|원)/)?.[1] || "").replace(/\s/g, "");
  let v = hm ? +hm[1] * 60 + +hm[2] : +m[1], kind = unit || "수";
  if (!hm && unit === "시간") v *= 60;
  if (unit === "시간" || unit === "분") kind = "분";
  if (unit === "년") { v *= 12; kind = "개월"; }
  if (unit === "만원") v *= 10000; else if (unit === "천원") v *= 1000;
  if (/원$/.test(unit)) kind = "원";
  if (unit === "달") kind = "개월";
  if (unit === "번" || unit === "차례") kind = "회";
  const per = every ? { 년: "년", 달: "월", 개월: "월", 일: "매일" }[every[1]] || "주" : s.match(/매일|하루|날마다|매주|일주일|주(?=\s*(에\s*)?\d)|매월|매달|한\s*달|월(?=\s*(에\s*)?\d)|매년|(?:1\s*)?[연년](?=\s*(간|에)?\s*\d)|일년/)?.[0];
  if (per && ["회", "일", "컵", "잔"].includes(kind)) { v *= /매일|하루|날마다/.test(per) ? 30 : /주/.test(per) ? 4.3 : /월|달/.test(per) ? 1 : 1 / 12; kind = "often"; }
  // '1시간 미만'은 '1시간'보다 앞, '3번 이상'은 '3번'보다 뒤
  // '1년 이상 ~ 3년 미만'은 첫 숫자에 붙은 말로 정한다
  const tail = body.slice(m.index + m[0].length), near = tail.match(/^\s*(미만|이하|이내|이상|초과|넘)/)?.[1] || (/미만|이하|이내|안\s*됨/.test(tail) ? "미만" : /이상|초과|넘/.test(tail) ? "이상" : "");
  v += (/미만|이하|이내/.test(near) ? -1e-3 : near ? 1e-3 : 0) * (m[2] ? 0 : 1) * Math.max(1, v);
  return { kind, v };
}
function byQuantity(list) {
  const q = list.map(quantity);
  if (q.some(x => !x)) return null;
  const kinds = new Set(q.map(x => x.kind).filter(k => k !== "none"));
  if (!kinds.size) return null;
  // '1번 · 2~3번 · 월 1~2회 · 주 1회 이상': 기간 없는 횟수는 그 기간(보통 1년) 동안의 횟수로 본다
  if (kinds.size === 2 && kinds.has("often") && (kinds.has("회") || kinds.has("일"))) q.forEach(x => { if (x.kind === "회") x.v /= 12; else if (x.kind === "일") x.v *= 4.3; });
  else if (kinds.size > 1) return null;
  return q.map(x => x.v);
}

const FREQ = [[/^(전혀|한번도|아예).*(없|않|안)|^(그런적이?)?(없다|없음|없었다|없어요)$/, 0], [/^(거의|별로).*(없|않|안)|^드물게/, 1], [/^(한두번|한번|어쩌다)/, 2], [/^(가끔|때때로|이따금)/, 3], [/^(자주|종종)/, 4], [/^(매우|아주)자주|^거의항상/, 5], [/^(항상|언제나|늘)/, 6]];
const byFrequency = norms => { const v = norms.map(s => FREQ.find(([re]) => re.test(s))?.[1]); return v.includes(undefined) || !norms.some(s => /^(가끔|자주|때때로|종종|항상|한두번)/.test(s)) ? null : v; };

const POLES = [["짧", "길"], ["적", "많"], ["느리", "빠르"], ["작", "크"], ["낮", "높"], ["일찍", "늦"], ["쉽", "어렵"], ["좁", "넓"], ["춥", "덥"]];
const FORM = { 느림: "느리", 느렸: "느리", 느려: "느리", 빠름: "빠르", 빨랐: "빠르", 빨라: "빠르", 큼: "크", 컸: "크", 커: "크", 쉬움: "쉽", 쉬웠: "쉽", 쉬운: "쉽", 쉬워: "쉽", 어려움: "어렵", 어려웠: "어렵", 어려운: "어렵", 어려워: "어렵", 긺: "길", 긴: "길", 추움: "춥", 추웠: "춥", 더움: "덥", 더웠: "덥" };
const poleOf = s => { for (const k of Object.keys(FORM)) if (s.startsWith(k)) return FORM[k]; return s; };
/** '너무 짧다 · 짧다 · 적당하다 · 길다 · 너무 길다' */
function byPole(norms) {
  for (const [a, b] of POLES) {
    const v = norms.map(s => {
      if (/^(적당|적절|알맞|보통|딱)/.test(s)) return 0;
      const strong = /^(너무|매우|아주|많이|훨씬)/.test(s), weak = /^(조금|약간|다소)/.test(s), t = poleOf(s.replace(/^(너무|매우|아주|많이|훨씬|조금|약간|다소)/, ""));
      if (a === "적" && /^적[당절]/.test(t)) return undefined;
      return t.startsWith(a) ? -(strong ? 3 : weak ? 1 : 2) : t.startsWith(b) ? (strong ? 3 : weak ? 1 : 2) : undefined;
    });
    if (!v.includes(undefined)) return v;
  }
  return null;
}
/** '전혀 필요하지 않다 · 조금 필요하다 · 매우 필요하다' */
function byWords(norms) {
  const r = norms.map(readLabel);
  for (const g of WORD_GROUPS) {
    const v = r.map(x => {
      const mid = x.neutral || (!x.degree && g.mid?.includes(x.stem)), sign = mid ? 0 : signOf(x.stem, g);
      return mid ? 0 : sign ? sign * ({ strong: 3, well: 2.5, weak: 1 }[x.degree] ?? 2) : undefined;
    });
    if (!v.includes(undefined) && v.some(x => x)) return v;
  }
  return null;
}
const FIXED = [["하", "중하", "중", "중상", "상"], ["기대이하", "기대수준", "기대한만큼", "기대만큼", "기대이상"]];
const byFixed = norms => { for (const f of FIXED) if (norms.every(s => f.includes(s))) return norms.map(s => f.indexOf(s)); return null; };

/**
 * 보기의 순위(작은 값이 먼저). 순서가 없는 보기면 null
 * @param {string[]} options 서로 다른 보기 — 기타·모름은 빼고 판단한다
 */
export function optionRanks(options) {
  const list = options.map(String).filter(s => !isTail(s));
  if (list.length < 3 || list.length > 15) return null;
  const norms = list.map(normLabel), v = byQuantity(list) || byFrequency(norms) || byFixed(norms) || byPole(norms) || byWords(norms);
  // 순위가 겹치면 순서를 잘못 읽었을 수 있다(표기만 다른 같은 답은 앞에서 합쳐진다)
  if (!v || new Set(v).size !== v.length) return null;
  return new Map(list.map((s, i) => [s, v[i]]));
}
/** 순서가 있으면 그 순서로, 없으면 null */
export function inOrder(options) {
  const rank = optionRanks(options);
  return rank && [...options].sort((a, b) => (rank.get(String(a)) ?? Infinity) - (rank.get(String(b)) ?? Infinity) || 0);
}
