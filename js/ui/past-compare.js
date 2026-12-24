// '지난 조사와 비교' 카드: 지난 응답 파일이나 보관된 지난 작업을 골라 문항별 집계값만 남긴다 (분석 결과·데이터 설정 화면 공용)
import { state, compute, invalidate } from "./store.js";
import { pastSummary } from "../analysis/past-compare.js";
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

export function pastCard() {
  const p = compute()?.past;
  if (!p) {
    const mine = projectIdOf(state.codebook), works = cache.projects.filter(x => x.id !== mine && x.hasData).slice(0, 30);
    return `<section class="card past-card" aria-labelledby="past-title">
      <div><h2 id="past-title" class="as-h3 flush">지난 조사와 비교</h2><p class="small muted flush">같은 설문을 전에도 했다면 지난 응답을 골라 문항별 점수를 나란히 볼 수 있습니다. 문항별 인원·평균·표준편차만 저장하고 지난 응답은 이 작업에 남기지 않습니다.</p></div>
      <div class="row gap wrap"><label class="btn">${icon("upload", 16)}지난 응답 파일 고르기<input type="file" class="sr-only" accept=".xlsx,.xls,.csv,.tsv" data-change="past-file"></label>
      ${works.length ? `<select class="in" data-change="past-work" aria-label="보관된 지난 작업에서 고르기">${option("", "보관된 지난 작업에서 고르기", true)}${works.map(w => option(w.id, w.summary?.fileName && w.summary.fileName !== w.name ? `${w.name} (${w.summary.fileName})` : w.name, false)).join("")}</select>` : ""}</div></section>`;
  }
  const n = p.rows.length + p.nps.length, list = (title, xs) => (xs.length ? `<h3>${title} ${xs.length}개</h3><ul class="small">${xs.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  return `<section class="card past-card" aria-labelledby="past-title">
    <div class="row between wrap gap"><div><h2 id="past-title" class="as-h3 flush">지난 조사와 비교</h2><p class="small muted flush">지난 ${p.nPast}명 · 이번 ${p.nNow}명 · 비교한 문항 ${n}개</p></div>
      <div class="row gap wrap"><label class="field inline">지난 조사 이름<input class="in" maxlength="60" value="${esc(p.name)}" data-change="past-name"></label>
      ${n ? `<button class="btn sm" data-act="goto" data-to="dash" data-sub="${PAST_CHAPTER}">비교 결과 보기</button>` : ""}<button class="btn sm ghost" data-act="past-remove">비교 빼기</button></div></div>
    ${n ? "" : `<p class="hint warn-hint">제목과 척도가 같은 문항이 없어 비교할 수 없습니다. 같은 설문의 응답 파일인지 확인하세요.</p>`}
    ${state.past.excludeStraight !== state.excludeStraight ? `<p class="hint warn-hint">‘불성실 응답 제외’를 바꾸기 전에 계산한 지난 점수입니다. 비교를 빼고 지난 조사를 다시 골라 주세요.</p>` : ""}
    ${p.mismatch.length + p.onlyPast.length + p.onlyNow.length ? `<details><summary>비교하지 않은 문항 보기</summary>${list("척도나 점수 방향이 다른 문항", p.mismatch)}${p.mismatch.length ? `<p class="small muted">비교한 뒤 문항 설정을 고쳤다면 비교를 빼고 지난 조사를 다시 골라 주세요.</p>` : ""}${list("지난 조사에만 있는 문항", p.onlyPast)}${list("이번 조사에만 있는 문항", p.onlyNow)}</details>` : ""}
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
    state.past = pastSummary(dataset, state.codebook, { name, excludeStraight: state.excludeStraight, links: linksFor(codebook) });
    invalidate();
    const n = compared();
    toast(n ? `지난 조사와 문항 ${n}개를 비교했습니다. 보고서와 발표 자료에도 들어갑니다.` : "제목과 척도가 같은 문항을 찾지 못했습니다", n ? "ok" : "bad", 6000);
  } catch (e) { console.error(e); toast(`비교하지 못했습니다: ${e.message}`, "bad", 7000); }
  finally { busy(false); refresh(); }
}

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
  "past-name": el => { const name = el.value.trim().slice(0, 60); if (state.past && name) { state.past = { ...state.past, name }; invalidate(); } refresh(); },
  "past-remove": () => { state.past = null; invalidate(); refresh(); },
};
