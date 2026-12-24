// '지난 조사와 비교' 카드: 지난 응답 파일이나 보관된 지난 작업을 골라 문항별 집계값만 남긴다 (분석 결과·데이터 설정 화면 공용)
import { state, compute, invalidate } from "./store.js";
import { pastSummary, pastList, fromPastList, MAX_EARLIER } from "../analysis/past-compare.js";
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

/** 지난 응답을 고르는 단추(파일·보관된 작업) */
function pickers(label) {
  const mine = projectIdOf(state.codebook), works = cache.projects.filter(x => x.id !== mine && x.hasData).slice(0, 30);
  return `<div class="row gap wrap"><label class="btn">${icon("upload", 16)}${label}<input type="file" class="sr-only" accept=".xlsx,.xls,.csv,.tsv" data-change="past-file"></label>
    ${works.length ? `<select class="in" data-change="past-work" aria-label="보관된 지난 작업에서 고르기">${option("", "보관된 지난 작업에서 고르기", true)}${works.map(w => option(w.id, w.summary?.fileName && w.summary.fileName !== w.name ? `${w.name} (${w.summary.fileName})` : w.name, false)).join("")}</select>` : ""}</div>`;
}

export function pastCard() {
  const p = compute()?.past;
  if (!p) {
    return `<section class="card past-card" aria-labelledby="past-title">
      <div><h2 id="past-title" class="as-h3 flush">지난 조사와 비교</h2><p class="small muted flush">같은 설문을 전에도 했다면 지난 응답을 골라 문항별 점수, 성과지표 실적, 응답자 구성을 나란히 볼 수 있습니다. 집계값만 저장하고 지난 응답은 이 작업에 남기지 않습니다.</p></div>
      ${pickers("지난 응답 파일 고르기")}</section>`;
  }
  const all = [{ name: p.name, nPast: p.nPast, count: p.rows.length + p.nps.length }, ...p.earlier], n = all[0].count, list = (title, xs) => (xs.length ? `<h3>${title} ${xs.length}개</h3><ul class="small">${xs.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  const unlike = p.profiles.unlike, dropped = p.mismatch.length + p.onlyPast.length + p.onlyNow.length + unlike.length;
  return `<section class="card past-card" aria-labelledby="past-title">
    <div class="row between wrap gap"><div><h2 id="past-title" class="as-h3 flush">지난 조사와 비교</h2><p class="small muted flush">이번 조사 ${p.nNow}명${all.length > 1 ? " · 맨 위 조사와 문항별로 검정하고, 나머지는 추이에만 넣습니다" : ""}</p></div>
      ${n ? `<button class="btn sm" data-act="goto" data-to="dash" data-sub="${PAST_CHAPTER}">비교 결과 보기</button>` : ""}</div>
    <ol class="past-list">${all.map((x, i) => `<li><label class="field inline"><span>${i ? "더 이전 조사" : "지난 조사"} 이름</span><input class="in" maxlength="60" value="${esc(x.name)}" data-change="past-name" data-i="${i}"></label>
      <span class="small ${x.count ? "muted" : "warn-text"}">${x.nPast}명 · ${x.count ? `비교한 문항 ${x.count}개` : "제목과 척도가 같은 문항 없음"}</span>
      <span class="row gap">${i ? `<button class="btn sm ghost" data-act="past-up" data-i="${i}" aria-label="${esc(x.name)} 한 칸 위로">위로</button>` : ""}<button class="btn sm ghost" data-act="past-remove" data-i="${i}" aria-label="${esc(x.name)} 비교에서 빼기">빼기</button></span></li>`).join("")}</ol>
    ${n ? "" : `<p class="hint warn-hint">맨 위 조사에 제목과 척도가 같은 문항이 없어 비교할 수 없습니다. 같은 설문의 응답 파일인지 확인하세요.</p>`}
    ${pastList(state.past).some(x => x.excludeStraight !== state.excludeStraight) ? `<p class="hint warn-hint">‘불성실 응답 제외’를 바꾸기 전에 계산한 지난 점수가 있습니다. 그 조사를 빼고 다시 골라 주세요.</p>` : ""}
    ${state.kpis.some(k => k.name && METRICS[k.metric]?.kind !== "manual") && pastList(state.past).some(x => kpiValuesStale(x, state.settings.scoreBasis || "exact")) ? `<p class="hint">성과지표의 지난 실적이 빠진 조사가 있습니다. 그 조사를 빼고 지난 응답을 다시 고르면 지난 실적도 계산합니다.</p>` : ""}
    ${all.length <= MAX_EARLIER ? `<div class="past-more"><p class="small muted flush">더 이전 조사를 넣으면 조사별 추이도 볼 수 있습니다. 최근 조사가 위로 오게 두세요.</p>${pickers("더 이전 응답 추가")}</div>` : ""}
    ${dropped ? `<details><summary>비교하지 않은 문항 보기</summary>${list("척도나 점수 방향이 다른 문항", p.mismatch)}${p.mismatch.length ? `<p class="small muted">비교한 뒤 문항 설정을 고쳤다면 비교를 빼고 지난 조사를 다시 골라 주세요.</p>` : ""}${list("보기 이름이 달라 구성을 비교하지 않은 응답자 특성", unlike)}${list("지난 조사에만 있는 문항", p.onlyPast)}${list("이번 조사에만 있는 문항", p.onlyNow)}</details>` : ""}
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
    const added = pastSummary(dataset, state.codebook, { name, excludeStraight: state.excludeStraight, links: linksFor(codebook), kpis: state.kpis, scoreBasis: state.settings.scoreBasis }), list = pastList(state.past), same = x => JSON.stringify([x.n, x.items, x.nps]);
    if (list.length > MAX_EARLIER) throw new Error(`지난 조사는 ${MAX_EARLIER + 1}개까지 넣을 수 있습니다`);
    if (list.some(x => same(x) === same(added))) throw new Error("이미 넣은 조사입니다. 다른 해의 응답을 골라 주세요");
    state.past = fromPastList([...list, added]);
    invalidate();
    const n = list.length ? added.items.length && compute().past.earlier.at(-1).count : compared();
    toast(n && list.length ? `더 이전 조사를 넣었습니다. 보고서와 발표 자료에 조사별 추이가 들어갑니다.` : n ? `지난 조사와 문항 ${n}개를 비교했습니다. 보고서와 발표 자료에도 들어갑니다.` : "제목과 척도가 같은 문항을 찾지 못했습니다", n ? "ok" : "bad", 6000);
  } catch (e) { console.error(e); toast(`비교하지 못했습니다: ${e.message}`, "bad", 7000); }
  finally { busy(false); refresh(); }
}

const setList = change => { state.past = fromPastList(change(pastList(state.past))); invalidate(); refresh(); };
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
  "past-name": el => { const name = el.value.trim().slice(0, 60), i = Number(el.dataset.i) || 0; if (name) setList(list => list.map((x, k) => (k === i ? { ...x, name } : x))); else refresh(); },
  "past-up": el => { const i = Number(el.dataset.i); setList(list => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; return list; }); },
  "past-remove": el => { const i = Number(el.dataset.i) || 0; setList(list => list.filter((_, k) => k !== i)); },
};
