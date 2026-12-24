// '주관식 원문' 탭: 자동 분류를 읽어 보며 유형·주제·대표 의견을 고치고, 우리 사업에 맞는 주제를 추가한다
import { state, updateTextReview } from "./store.js";
import { MAX_THEMES, cleanThemes, dropTheme, editReview, nextThemeId, splitKeys } from "../analysis/text-review.js";
import { MAX_PICKED } from "../analysis/text.js";
import { esc, option, toast } from "./util.js";
import { refresh } from "./router.js";

const TYPE_LABEL = { positive: "긍정", negative: "부정", suggestion: "건의", neutral: "기타", none: "없음" };
const PAGE = 60, IMPROVE = ["negative", "suggestion"];
const filter = { col: "", type: "", theme: "", q: "", shown: PAGE };
/** 유형으로 걸러 보다가 고친 응답이 그 자리에서 사라지지 않게, 거르는 조건을 바꿀 때까지 남겨 둔다 */
let held = new Set(), open = "", addOpen = false, owner = null;
const setFilter = patch => { Object.assign(filter, { shown: PAGE }, patch); held = new Set(); open = ""; addOpen = false; refresh(); };

/** 똑같은 글은 한 줄로 묶는다 */
export function groupSame(responses) {
  const m = new Map();
  for (const r of responses) { const g = m.get(r.id); if (g) g.n++; else m.set(r.id, { ...r, n: 1 }); }
  return [...m.values()];
}
const cut = t => (t.length > 24 ? `${t.slice(0, 23)}…` : t);

function row(x, tx, inReport) {
  const at = `data-key="${esc(tx.key)}" data-id="${x.id}"`, name = esc(cut(x.text)), themes = x.themes.map(id => tx.themeList.find(t => t.id === id)?.name).filter(Boolean), isOpen = open === `${tx.key}|${x.id}`;
  const usable = x.type === "positive" || IMPROVE.includes(x.type);
  return `<li class="tx-row"><p class="tx-text">${esc(x.text)}${x.n > 1 ? ` <span class="badge muted">같은 글 ${x.n}건</span>` : ""}${inReport.has(x.text) ? ` <span class="badge info">대표 의견</span>` : ""}</p>
    <div class="tx-tools">
      <select class="in tx-type t-${x.type}" data-change="tx-type" ${at} aria-label="‘${name}’ 유형">${Object.entries(TYPE_LABEL).map(([k, v]) => option(k, k === x.autoType && x.type !== k ? `${v}(자동)` : v, k === x.type)).join("")}</select>
      <button class="btn sm tx-theme-btn" data-act="tx-open" ${at} aria-expanded="${isOpen}" aria-label="주제: ${themes.length ? esc(themes.join(", ")) : "없음"} · ‘${name}’ 고치기">주제: ${themes.length ? esc(themes.join(", ")) : "없음"}</button>
      ${usable ? `<select class="in" data-change="tx-quote" ${at} aria-label="‘${name}’ 대표 의견">${option("0", "대표 의견 자동", !x.quote)}${option("1", "꼭 싣기", x.quote === 1)}${option("-1", "싣지 않기", x.quote === -1)}</select>` : ""}
      ${x.reviewed || x.quote ? `<button class="btn sm ghost" data-act="tx-reset" ${at} aria-label="자동으로 되돌리기: ‘${name}’">자동으로</button>` : ""}
    </div>
    ${isOpen ? `<fieldset class="tx-themes"><legend class="sr-only">‘${name}’에 해당하는 주제</legend>${tx.themeList.map(t => `<label class="check"><input type="checkbox" data-change="tx-theme" ${at} data-n="${t.id}"${x.themes.includes(t.id) ? " checked" : ""}> ${esc(t.name)}</label>`).join("")}</fieldset>` : ""}</li>`;
}

function themePanel() {
  const own = cleanThemes(state.codebook.textThemes);
  return `<details class="tx-own"${addOpen ? " open" : ""}><summary>우리 사업에 맞는 주제 추가${own.length ? ` (${own.length}개 추가함)` : ""}</summary>
    <p class="small muted">찾을 말이 들어 있는 응답을 그 주제로 묶어 보고서와 발표 자료에서 함께 셉니다. 같은 설문을 새 자료로 이어받을 때도 그대로 쓰입니다.</p>
    ${own.length ? `<ul class="carry-missing">${own.map(t => `<li><span><b>${esc(t.name)}</b> <span class="small muted">${esc(t.keys.join(", "))}</span></span><button class="btn sm ghost" data-act="tx-own-del" data-id="${t.id}" aria-label="‘${esc(t.name)}’ 주제 빼기">빼기</button></li>`).join("")}</ul>` : ""}
    ${own.length < MAX_THEMES ? `<div class="row gap wrap tx-own-add"><label class="field"><span>주제 이름</span><input class="in" id="txOwnName" maxlength="20" placeholder="예: 셔틀버스"></label><label class="field grow"><span>찾을 말(두 글자 이상, 쉼표로 구분)</span><input class="in" id="txOwnKeys" maxlength="200" placeholder="예: 버스, 셔틀, 차량"></label><button class="btn" data-act="tx-own-add">추가</button></div>` : `<p class="small muted">주제는 ${MAX_THEMES}개까지 추가할 수 있습니다.</p>`}</details>`;
}

export function textTab(r) {
  const A = r.analysis;
  if (owner !== state.dataset) { owner = state.dataset; Object.assign(filter, { col: "", type: "", theme: "", q: "", shown: PAGE }); held = new Set(); open = ""; addOpen = false; }   // 다른 자료를 열면 거르기를 처음으로
  if (!A.text.length) return `<p class="muted">주관식 문항이 없습니다.</p>`;
  const tx = A.text.find(t => t.key === filter.col) || A.text[0], inReport = new Set([...tx.quotes.positive, ...tx.quotes.improve]);
  const noTheme = x => x.type !== "none" && !x.themes.length;
  const hit = x => (!filter.type || x.type === filter.type) && (!filter.theme || (filter.theme === "-" ? noTheme(x) : filter.theme === "*" ? x.reviewed || !!x.quote : x.themes.includes(filter.theme)));
  const list = groupSame(tx.responses.filter(x => (hit(x) || held.has(x.id)) && (!filter.q || x.text.includes(filter.q)))), n = list.reduce((s, x) => s + x.n, 0);
  return `<div class="tx-filters">
      <select class="in" data-change="tx-col" aria-label="주관식 문항 선택">${A.text.map(t => option(t.key, t.label, t.key === tx.key)).join("")}</select>
      <select class="in" data-change="tx-theme-filter" aria-label="주제로 거르기">${option("", "모든 주제", !filter.theme)}${option("-", `주제 없음 (${tx.unclassified})`, filter.theme === "-")}${option("*", "직접 고친 응답", filter.theme === "*")}${tx.themeList.map(t => option(t.id, `${t.name} (${tx.themes.find(s => s.id === t.id)?.n || 0})`, filter.theme === t.id)).join("")}</select>
      <input class="in" placeholder="검색어" value="${esc(filter.q)}" data-change="tx-q" aria-label="${esc(tx.label)} 응답 검색">
    </div>
    <div class="seg-filter" role="group" aria-label="응답 유형 필터">
      <button class="seg-btn${filter.type ? "" : " on"}" aria-pressed="${!filter.type}" data-act="tx-type-set" data-type="" data-n="all">전체<span class="n">${tx.responses.length}</span></button>
      ${Object.entries(TYPE_LABEL).map(([k, v]) => `<button class="seg-btn${filter.type === k ? " on" : ""}" aria-pressed="${filter.type === k}" data-act="tx-type-set" data-type="${k}" data-n="${k}">${v}<span class="n">${tx.types[k]}</span></button>`).join("")}
    </div>
    <p class="small muted">${n}건 · 자동 분류는 틀릴 수 있습니다. 읽어 보고 다르면 여기서 고치세요. 건수·대표 의견·개선 방안이 보고서와 발표 자료에 함께 바뀝니다.${tx.types.neutral ? ` ‘기타’ ${tx.types.neutral}건부터 보는 것이 좋습니다.` : ""}<br>전화·이메일·직함과 함께 적힌 이름은 자동으로 가리지만 빠질 수 있으니 직접 확인하세요.</p>
    ${themePanel()}
    ${list.length ? `<ul class="responses tx-list" aria-label="주관식 응답 목록">${list.slice(0, filter.shown).map(x => row(x, tx, inReport)).join("")}</ul>` : `<p class="muted">조건에 맞는 응답이 없습니다.</p>`}
    ${list.length > filter.shown ? `<button class="btn" data-act="tx-more">더 보기 (${list.length - filter.shown}개 남음)</button>` : ""}`;
}

const edit = (el, patch) => { held.add(el.dataset.id); updateTextReview(cb => { cb.textReview = editReview(cb.textReview, el.dataset.key, el.dataset.id, patch); }); };
const setThemes = themes => updateTextReview(cb => { cb.textThemes = themes; });

export const textActions = {
  "tx-col": el => setFilter({ col: el.value, type: "", theme: "", q: "" }),
  "tx-theme-filter": el => setFilter({ theme: el.value }),
  "tx-type-set": el => setFilter({ type: el.dataset.type }),
  "tx-q": el => setFilter({ q: el.value.trim() }),
  "tx-more": () => { filter.shown += PAGE; refresh(); },
  "tx-open": el => { const k = `${el.dataset.key}|${el.dataset.id}`; open = open === k ? "" : k; refresh(); },
  "tx-type": el => { edit(el, { type: el.value }); refresh(); },
  "tx-quote": el => {
    const quote = Number(el.value), tx = () => state.results.analysis.text.find(t => t.key === el.dataset.key);
    edit(el, { quote: quote || null });
    const x = tx().responses.find(r => r.id === el.dataset.id);
    if (quote > 0 && x && ![...tx().quotes.positive, ...tx().quotes.improve].includes(x.text)) toast(`대표 의견은 긍정과 개선에 각각 ${MAX_PICKED}건까지 싣습니다. 다른 의견을 빼야 이 의견이 실립니다.`, "info", 6000);
    refresh();
  },
  "tx-theme": el => {
    const x = state.results.analysis.text.find(t => t.key === el.dataset.key).responses.find(r => r.id === el.dataset.id);
    edit(el, { themes: el.checked ? [...x.themes, el.dataset.n] : x.themes.filter(t => t !== el.dataset.n) });
    refresh();
  },
  "tx-reset": el => { edit(el, { type: null, themes: null, quote: null }); refresh(); },
  "tx-own-add": () => {
    const name = document.getElementById("txOwnName").value.trim(), keys = splitKeys(document.getElementById("txOwnKeys").value), own = cleanThemes(state.codebook.textThemes);
    addOpen = true;
    if (!name || !keys.length) { toast(name ? "찾을 말을 두 글자 이상 적어 주세요" : "주제 이름을 적어 주세요", "bad"); document.getElementById(name ? "txOwnKeys" : "txOwnName").focus(); return; }
    if (state.results.analysis.text[0].themeList.some(t => t.name === name)) { toast("이미 있는 주제 이름입니다", "bad"); return; }
    const id = nextThemeId(own);
    setThemes([...own, { id, name, keys }]);
    const n = state.results ? state.results.analysis.text.reduce((s, t) => s + (t.themes.find(x => x.id === id)?.n || 0), 0) : 0;
    toast(n ? `‘${name}’ 주제에 응답 ${n}건을 묶었습니다` : `‘${name}’ 주제를 추가했지만 찾을 말이 든 응답이 없습니다`, n ? "ok" : "info", 5000);
    refresh();
  },
  "tx-own-del": el => { addOpen = true; updateTextReview(cb => { cb.textThemes = cleanThemes(cb.textThemes).filter(t => t.id !== el.dataset.id); cb.textReview = dropTheme(cb.textReview, el.dataset.id); }); refresh(); },
};
