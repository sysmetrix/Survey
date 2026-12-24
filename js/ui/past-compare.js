// '지난 조사와 비교' 카드: 지난 응답 파일이나 보관된 지난 작업을 골라 문항별 집계값만 남긴다 (분석 결과·데이터 설정 화면 공용)
import { state, compute, invalidate } from "./store.js";
import { pastSummary, sourceId, linkChoices, linkWithTwins, pastList, fromPastList, MAX_EARLIER } from "../analysis/past-compare.js";
import { kpiValuesStale } from "../evaluation/past-kpi.js";
import { METRICS } from "../evaluation/kpi.js";
import { parseFile, isWorkbookExt } from "../io/parse.js";
import { projectIdOf } from "../history/snapshot.js";
import { cache, readPastWork } from "./history/manager.js";
import { loadXlsx } from "./xlsx-loader.js";
import { esc, toast, busy, nextFrame, readFileBytes, option } from "./util.js";
import { refresh } from "./router.js";
import { icon } from "./icons.js";

const MAX_MB = 50;
export const PAST_CHAPTER = "지난 조사와 비교";
const compared = () => { const p = compute()?.past; return p ? p.rows.length + p.nps.length : 0; };

/** 고른 지난 응답은 이 화면을 닫을 때까지만 메모리에 두고(저장하지 않음), 문항을 잇거나 설정이 바뀌면 다시 계산하는 데 쓴다 */
let kept = { owner: null, sources: new Map() };
const sources = () => { if (kept.owner !== state.dataset) kept = { owner: state.dataset, sources: new Map() }; return kept.sources; };
const linksOf = x => (x.linked || []).map(({ sheet, index, header }) => ({ sheet, index, header }));
const summarize = (dataset, name, links) => pastSummary(dataset, state.codebook, { name, excludeStraight: state.excludeStraight, links, kpis: state.kpis, scoreBasis: state.settings.scoreBasis || "exact" });
let choiceMemo = new Map(), openLinks = -1;
function choicesFor(x) {
  const source = sources().get(x.sid);
  if (!source) return null;
  const key = JSON.stringify([x.sid, linksOf(x), state.codebook]);
  if (!choiceMemo.has(key)) { if (choiceMemo.size > 8) choiceMemo = new Map(); choiceMemo.set(key, linkChoices(source, state.codebook, linksOf(x))); }
  return choiceMemo.get(key);
}

/** 제목이 바뀐 문항 잇기: 지난 응답이 메모리에 있을 때만 고를 수 있다 */
function linkPanel(x, i, onlyNow) {
  const choices = choicesFor(x), linked = x.linked || [], many = pastList(state.past).length > 1;
  if (!choices) return linked.length || onlyNow ? `<p class="small muted past-links">${linked.length ? `직접 이은 문항 ${linked.length}개가 반영되어 있습니다. ` : ""}제목이 바뀐 문항을 이으려면 같은 지난 응답 파일을 다시 골라 주세요.</p>` : "";
  if (!choices.length && !linked.length) return "";
  const twice = (list, header) => list.filter(y => y.header === header).length > 1, tag = (list, header, name) => (twice(list, header) && name ? ` <span class="badge muted">${esc(name)}</span>` : ""), sheetOf = l => sources().get(x.sid).sheets[l.sheet]?.name;
  return `<details class="past-links" data-i="${i}"${openLinks === i ? " open" : ""}><summary>제목이 바뀐 문항 잇기${choices.length ? ` (짝을 못 찾은 이번 문항 ${choices.length}개)` : ""}</summary>
    <p class="small muted">${many ? `‘${esc(x.name)}’에서 ` : ""}같은 내용을 물은 지난 문항을 골라 주세요. 비슷한 제목이 위에 나옵니다. 이번에 새로 물은 문항이면 그대로 두세요.</p>
    <ul class="carry-missing">${linked.map((l, k) => `<li><span>${esc(l.header)}${tag(linked, l.header, sheetOf(l))}<span class="small muted"> ← ${esc(l.from)}</span></span><button class="btn sm ghost" data-act="past-unlink" data-i="${i}" data-k="${k}" aria-label="'${esc(l.header)}' 잇기 취소">잇기 취소</button></li>`).join("")}
    ${choices.map(c => `<li><span>${esc(c.header)}${tag(choices, c.header, c.sheetName)}</span><select class="in" data-change="past-link" data-i="${i}" data-header="${esc(c.header)}" aria-label="이번 문항 '${esc(c.label)}'에 이을 지난 문항">${option("", "지난 문항 선택", true)}${c.options.map(o => option(`${o.sheet}:${o.index}`, o.header, false)).join("")}</select></li>`).join("")}</ul></details>`;
}

/** 지난 응답을 고르는 단추(파일·보관된 작업) */
function pickers(label) {
  const mine = projectIdOf(state.codebook), works = cache.projects.filter(x => x.id !== mine && x.hasData).slice(0, 30);
  return `<div class="row gap wrap"><label class="btn">${icon("upload", 16)}${label}<input type="file" class="sr-only" accept=".xlsx,.xls,.csv,.tsv" data-change="past-file"></label>
    ${works.length ? `<select class="in" data-change="past-work" aria-label="보관된 지난 작업에서 고르기">${option("", "보관된 지난 작업에서 고르기", true)}${works.map(w => option(w.id, w.summary?.fileName && w.summary.fileName !== w.name ? `${w.name} (${w.summary.fileName})` : w.name, false)).join("")}</select>` : ""}</div>`;
}

/** 설정이 바뀌어 다시 계산해야 하는 조사 안내. 지난 응답이 메모리에 있으면 단추 하나로 다시 계산한다 */
function staleNote(saved) {
  const straight = saved.some(x => x.excludeStraight !== state.excludeStraight), kpi = state.kpis.some(k => k.name && METRICS[k.metric]?.kind !== "manual") && saved.some(x => kpiValuesStale(x, state.settings.scoreBasis || "exact", state.kpis));
  if (!straight && !kpi) return "";
  const why = straight ? "‘불성실 응답 제외’를 바꾸기 전에 계산한 지난 점수가 있습니다." : "성과지표의 지난 실적이 빠진 조사가 있습니다.";
  return `<p class="hint warn-hint">${why} ${saved.every(x => sources().has(x.sid)) ? `<button class="btn sm" data-act="past-refresh">다시 계산</button>` : "같은 지난 응답 파일을 다시 고르면 새로 계산합니다."}</p>`;
}

export function pastCard() {
  const p = compute()?.past;
  if (!p) {
    return `<section class="card past-card" aria-labelledby="past-title">
      <div><h2 id="past-title" class="as-h3 flush">지난 조사와 비교</h2><p class="small muted flush">같은 설문을 전에도 했다면 지난 응답을 골라 문항별 점수, 성과지표 실적, 응답자 구성을 나란히 볼 수 있습니다. 집계값만 저장하고 지난 응답은 이 작업에 남기지 않습니다.</p></div>
      ${pickers("지난 응답 파일 고르기")}</section>`;
  }
  const all = [{ name: p.name, nPast: p.nPast, count: p.rows.length + p.nps.length, onlyNow: p.onlyNow.length }, ...p.earlier], saved = pastList(state.past), ready = saved.every(x => sources().has(x.sid)), n = all[0].count, list = (title, xs) => (xs.length ? `<h3>${title} ${xs.length}개</h3><ul class="small">${xs.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  const unlike = p.profiles.unlike, dropped = p.mismatch.length + p.onlyPast.length + p.onlyNow.length + unlike.length;
  return `<section class="card past-card" aria-labelledby="past-title">
    <div class="row between wrap gap"><div><h2 id="past-title" class="as-h3 flush">지난 조사와 비교</h2><p class="small muted flush">이번 조사 ${p.nNow}명${all.length > 1 ? " · 맨 위 조사와 문항별로 검정하고, 나머지는 추이에만 넣습니다" : ""}</p></div>
      ${n ? `<button class="btn sm" data-act="goto" data-to="dash" data-sub="${PAST_CHAPTER}">비교 결과 보기</button>` : ""}</div>
    <ol class="past-list">${all.map((x, i) => `<li><label class="field inline"><span>${i ? "더 이전 조사" : "지난 조사"} 이름</span><input class="in" maxlength="60" value="${esc(x.name)}" data-change="past-name" data-i="${i}"></label>
      <span class="small ${x.count ? "muted" : "warn-text"}">${x.nPast}명 · ${x.count ? `비교한 문항 ${x.count}개` : "제목과 척도가 같은 문항 없음"}</span>
      <span class="row gap">${i ? `<button class="btn sm ghost" data-act="past-up" data-i="${i}" aria-label="${esc(x.name)} 한 칸 위로">위로</button>` : ""}<button class="btn sm ghost" data-act="past-remove" data-i="${i}" aria-label="${esc(x.name)} 비교에서 빼기">빼기</button></span>${linkPanel(saved[i], i, x.onlyNow)}</li>`).join("")}</ol>
    ${n ? "" : `<p class="hint warn-hint">맨 위 조사에 제목과 척도가 같은 문항이 없어 비교할 수 없습니다. 같은 설문의 응답 파일인지 확인하세요.</p>`}
    ${staleNote(saved)}
    ${all.length > MAX_EARLIER ? (ready ? "" : pickers("지난 응답 다시 고르기")) : `<div class="past-more"><p class="small muted flush">더 이전 조사를 넣으면 조사별 추이도 볼 수 있습니다. 최근 조사가 위로 오게 두세요.</p>${pickers("더 이전 응답 추가")}</div>`}
    ${dropped ? `<details><summary>비교하지 않은 문항 보기</summary>${list("척도나 점수 방향이 다른 문항", p.mismatch)}${p.mismatch.length ? `<p class="small muted">비교한 뒤 문항 설정을 고쳤다면 ${ready ? `<button class="btn sm" data-act="past-refresh">다시 계산</button>` : "같은 지난 응답 파일을 다시 골라 주세요."}</p>` : ""}${list("보기 이름이 달라 구성을 비교하지 않은 응답자 특성", unlike)}${list("지난 조사에만 있는 문항", p.onlyPast)}${list("이번 조사에만 있는 문항", p.onlyNow)}</details>` : ""}
  </section>`;
}

/** 지금 자료와 똑같은 파일을 지난 조사로 고르면 모든 차이가 0이 되므로 막는다 */
const sameData = ds => JSON.stringify(ds.sheets) === JSON.stringify(state.dataset.sheets);
/** 이어받기 때 이름이 달라 직접 이은 문항: 지난 열 위치 → 이번 제목 */
function linksFor(old) {
  if (!old || !state.codebook.carriedHash || old.headersHash !== state.codebook.carriedHash) return [];
  const now = new Map(state.codebook.columns.filter(c => c.carriedFrom).map(c => [c.carriedFrom, c.header]));
  return old.columns.filter(c => now.has(c.key)).map(c => ({ sheet: c.sheet, index: c.index, header: now.get(c.key) }));
}

async function apply(read) {
  busy(true, "지난 조사를 계산하는 중…");
  await nextFrame();
  try {
    const { name, dataset, codebook = null } = await read();
    if (sameData(dataset)) throw new Error("지금 열린 자료와 응답이 똑같습니다. 지난 조사의 응답을 골라 주세요");
    const list = pastList(state.past), sid = sourceId(dataset), same = x => JSON.stringify([x.n, x.items.map(({ header, ...v }) => v), x.nps]);
    let added = summarize(dataset, name, linksFor(codebook));
    // 이미 넣은 조사를 다시 고르면 이름과 직접 이은 문항은 그대로 두고 새로 계산한다
    const again = list.findIndex(x => x.sid === sid || same(x) === same(added));
    sources().set(sid, dataset);
    if (again >= 0) {
      if (list[again].linked?.length) added = summarize(dataset, name, linksOf(list[again]));
      state.past = fromPastList(list.map((x, i) => (i === again ? { ...added, name: x.name } : x)));
      invalidate();
      toast(`이미 넣은 조사라 새로 계산했습니다: ${list[again].name}`, "ok", 6000);
      return;
    }
    if (list.length > MAX_EARLIER) throw new Error(`지난 조사는 ${MAX_EARLIER + 1}개까지 넣을 수 있습니다`);
    state.past = fromPastList([...list, added]);
    invalidate();
    const n = list.length ? added.items.length && compute().past.earlier.at(-1).count : compared();
    toast(n && list.length ? `더 이전 조사를 넣었습니다. 보고서와 발표 자료에 조사별 추이가 들어갑니다.` : n ? `지난 조사와 문항 ${n}개를 비교했습니다. 보고서와 발표 자료에도 들어갑니다.` : "제목과 척도가 같은 문항을 찾지 못했습니다", n ? "ok" : "bad", 6000);
  } catch (e) { console.error(e); toast(`비교하지 못했습니다: ${e.message}`, "bad", 7000); }
  finally { busy(false); refresh(); }
}

/** 메모리에 있는 지난 응답으로 다시 계산한다(which: 조사 순서, links: 그 조사에서 이을 문항) */
async function recompute(which, links) {
  busy(true, "지난 조사를 다시 계산하는 중…");
  await nextFrame();
  try {
    state.past = fromPastList(pastList(state.past).map((x, i) => { const source = sources().get(x.sid); return source && (which === null || which === i) ? summarize(source, x.name, links || linksOf(x)) : x; }));
    invalidate();
    return true;
  } catch (e) { console.error(e); toast(`다시 계산하지 못했습니다: ${e.message}`, "bad", 7000); return false; }
  finally { busy(false); refresh(); }
}
const setList = change => { openLinks = -1; state.past = fromPastList(change(pastList(state.past))); invalidate(); refresh(); };
const usePastWork = id => apply(() => readPastWork(id));
export const pastActions = {
  "past-file": async el => {
    const f = el.files?.[0]; el.value = "";
    if (!f) return;
    if (f.size > MAX_MB * 1048576) { toast(`파일이 너무 큽니다. ${MAX_MB}MB 이하로 줄여 주세요.`, "bad", 6000); return; }
    await apply(async () => {
      const dataset = parseFile(await readFileBytes(f), f.name, { XLSX: isWorkbookExt(f.name) ? await loadXlsx() : undefined, Papa: window.Papa });
      if (!dataset.sheets.some(s => s.rows.length)) throw new Error("응답이 한 줄도 없습니다");
      return { name: f.name.replace(/\.[^.]+$/, ""), dataset };
    });
  },
  "past-work": async el => { if (el.value) await usePastWork(el.value); },
  "past-carry": async () => { if (state.carry?.projectId) await usePastWork(state.carry.projectId); },
  "past-refresh": async () => { if (await recompute(null)) toast("지난 조사를 다시 계산했습니다", "ok"); },
  "past-link": async el => {
    const i = Number(el.dataset.i), x = pastList(state.past)[i], [sheet, index] = el.value.split(":").map(Number), header = el.dataset.header;
    if (!el.value || !x) return;
    openLinks = i;
    const more = linkWithTwins(choicesFor(x) || [], header, { sheet, index });
    if (!more.length || !await recompute(i, [...linksOf(x), ...more])) return;
    const label = state.codebook.columns.find(c => c.header === header)?.label, bad = i === 0 && compute().past.mismatch.includes(label);
    toast(bad ? "이었지만 척도가 달라 점수는 비교하지 않습니다" : more.length > 1 ? "지난 문항을 이었습니다. 제목이 똑같이 바뀐 다른 시트의 문항도 함께 이었습니다" : "지난 문항을 이었습니다", bad ? "info" : "ok", 5000);
  },
  "past-unlink": async el => { const i = Number(el.dataset.i), x = pastList(state.past)[i]; if (!x) return; openLinks = i; await recompute(i, linksOf(x).filter((_, k) => k !== Number(el.dataset.k))); },
  "past-name": el => { const name = el.value.trim().slice(0, 60), i = Number(el.dataset.i) || 0; if (name) setList(list => list.map((x, k) => (k === i ? { ...x, name } : x))); else refresh(); },
  "past-up": el => { const i = Number(el.dataset.i); setList(list => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; return list; }); },
  "past-remove": el => { const i = Number(el.dataset.i) || 0; setList(list => list.filter((_, k) => k !== i)); },
};
