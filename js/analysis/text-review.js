// 주관식 응답을 담당자가 확인하고 고친 내용(유형·주제·대표 의견)과 직접 추가한 주제 — 순수 모듈
// 응답 원문은 담지 않고 원문에서 만든 짧은 표시(responseId)로만 가리킨다. 그래서 행 순서가 바뀌거나 일부 응답을 빼도 같은 글에 붙고,
// 똑같은 글이 여러 건이면 한 번에 적용된다. 코드북에 두어 저장·되돌리기·프로젝트 파일에 함께 실린다.
import { hash } from "../core/util.js";
import { QUOTE_KEY } from "../report/model.js";

export const TEXT_TYPES = ["positive", "negative", "suggestion", "neutral", "none"];
export const MAX_THEMES = 8;
export const responseId = text => { const s = String(text ?? "").trim(); return hash(s) + s.length.toString(36); };

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const ID = /^[0-9a-f]{8}[0-9a-z]{1,6}$/;
/** 문항 하나의 수정 내용. 알 수 없는 값은 버린다(프로젝트 파일은 믿을 수 없는 입력) */
export function cleanReview(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!ID.test(id) || !isObj(v)) continue;
    const e = {};
    if (TEXT_TYPES.includes(v.type)) e.type = v.type;
    if (Array.isArray(v.themes)) e.themes = [...new Set(v.themes.filter(t => typeof t === "string" && /^[a-z]+\d*$/.test(t)))].slice(0, 20);
    if (v.quote === 1 || v.quote === -1) e.quote = v.quote;
    if (Object.keys(e).length) out[id] = e;
  }
  return out;
}

/** 담당자가 추가한 주제: 이름과 찾을 말 */
export function cleanThemes(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw.filter(t => isObj(t) && /^u\d{1,4}$/.test(t.id) && typeof t.name === "string" && t.name.trim() && !seen.has(t.id) && seen.add(t.id)).slice(0, MAX_THEMES)
    .map(t => ({ id: t.id, name: t.name.trim().slice(0, 20), keys: splitKeys(Array.isArray(t.keys) ? t.keys.filter(k => typeof k === "string").join(",") : "") })).filter(t => t.keys.length);
}
/** '버스, 셔틀' → 찾을 말 목록(한 글자는 다른 낱말 속에서 잡히므로 쓰지 않는다) */
export const splitKeys = text => [...new Set(String(text ?? "").split(/[,，、\n]/).map(k => k.trim().slice(0, 20)).filter(k => k.length >= 2))].slice(0, 12);
export const nextThemeId = themes => `u${Math.max(0, ...themes.map(t => Number(t.id.slice(1)) || 0)) + 1}`;

/** 지운 주제를 응답의 수정 내용에서도 뺀다(다음에 추가한 주제가 같은 번호를 받아 응답을 물려받지 않게) */
export function dropTheme(all, themeId) {
  let out = all || {};
  for (const [col, list] of Object.entries(out)) for (const [id, e] of Object.entries(list)) {
    if (!e.themes?.includes(themeId)) continue;
    const themes = e.themes.filter(t => t !== themeId);
    out = editReview(out, col, id, { themes: themes.length ? themes : null });
  }
  return out;
}

/** 한 응답의 수정 내용을 바꾼다. 값이 null 이면 자동으로 되돌린다. 새 textReview 를 돌려준다 */
export function editReview(all, colKey, id, patch) {
  const col = cleanReview(all?.[colKey]), e = { ...col[id], ...patch };
  for (const k of Object.keys(e)) if (e[k] === null || e[k] === undefined) delete e[k];
  if (Object.keys(e).length) col[id] = e; else delete col[id];
  const out = { ...all, [colKey]: col };
  if (!Object.keys(col).length) delete out[colKey];
  return out;
}

const quotesOf = blocks => blocks.filter(b => b.type === "bullets").flatMap(b => b.items).filter(it => QUOTE_KEY.test(it.key || ""));
const groupOf = key => key.replace(/\d+$/, "");
/**
 * 인용문은 '몇 번째 대표 의견'으로 가리키므로, 분류를 고쳐 순서가 바뀌면 숨기거나 고친 내용이 다른 응답에 붙는다.
 * 앞뒤 보고서를 견주어 같은 글을 따라가게 옮기고, 담당자가 인용문을 뺀 자리에는 확인하지 않은 새 글이 저절로 들어오지 않게 한다.
 * @param {Set<string>} picked 담당자가 '꼭 싣기'로 고른 글(보고서에 적히는 모양)
 * @returns {{hidden:string[], overrides:object, overrideBase:object, dropped:string[]}} dropped: 숨기거나 고쳤는데 이제 실리지 않는 글(다시 나타나면 원문이 드러난다)
 */
export function followQuotes(before, after, { hidden = [], overrides = {}, overrideBase = {} }, picked = new Set()) {
  const was = quotesOf(before), now = quotesOf(after), hide = new Set(hidden), over = { ...overrides }, base = { ...overrideBase };
  const hiddenText = new Set(was.filter(q => hide.has(q.key)).map(q => q.text)), known = new Set(was.map(q => q.text));
  const curated = new Set(was.filter(q => hide.has(q.key)).map(q => groupOf(q.key)));
  const edited = new Map(was.filter(q => over[q.key] !== undefined).map(q => [q.text, [over[q.key], base[q.key]]]));
  for (const q of was) { hide.delete(q.key); delete over[q.key]; delete base[q.key]; }
  for (const q of now) {
    if (picked.has(q.text)) hiddenText.delete(q.text);
    if (hiddenText.has(q.text) || (!known.has(q.text) && !picked.has(q.text) && curated.has(groupOf(q.key)))) hide.add(q.key);
    const e = edited.get(q.text);
    if (e) { over[q.key] = e[0]; if (e[1] !== undefined) base[q.key] = e[1]; }
  }
  const shown = new Set(now.map(q => q.text));
  return { hidden: [...hide], overrides: over, overrideBase: base, dropped: [...new Set([...hiddenText, ...edited.keys()])].filter(t => !shown.has(t)) };
}
