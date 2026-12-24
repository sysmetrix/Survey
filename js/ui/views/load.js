// ① 불러오기 화면 — 분할 무대(왼쪽 키네틱 헤드라인·진행 순서 / 오른쪽 끌어놓기 영역) + 샘플 6타일 + 최근 작업 한 줄
import { state, loadDataset, loadCarried, applyProject, compute } from "../store.js";
import { parseFile, isWorkbookExt } from "../../io/parse.js";
import { makeTemplate } from "../../io/template-xlsx.js";
import { loadXlsx } from "../xlsx-loader.js";
import { parseProject } from "../../io/project.js";
import { toast, busy, download, readFileBytes, readFileText, nextFrame, esc } from "../util.js";
import { go, refresh } from "../router.js";
import { icon } from "../icons.js";
import { cache as historyCache, relTime, resumeProject, projectForCarry, flushPendingSave } from "../history/manager.js";
import { glyphMarkup } from "../sample-glyphs.js";
import { startLoadMotion, ENTRANCE_MS } from "../load-motion.js";
import { trackEvent } from "../../telemetry/track.js";

export const MAX_FILE_MB = 50;

export const SAMPLES = [
  { file: "2026_진로탐색_사전사후.xlsx", title: "사전·사후 + 성과지표", desc: "사전/사후 시트 ID 매칭, 사업정보·성과지표 시트 포함" },
  { file: "2026_청소년센터_만족도_구글폼.csv", title: "구글폼 만족도", desc: "텍스트 응답(매우 그렇다…), 복수응답, 추천의향" },
  { file: "2026_진로체험_네이버폼.csv", title: "네이버폼 원본", desc: "제목 행·긴 문항·‘매우 만족’ 문자 응답·이모지 의견" },
  { file: "2026_참여위원회_회고식.xlsx", title: "회고식 사전·사후", desc: "소표본(24명), 이전/현재 응답, 사업정보·성과지표 포함" },
  { file: "2026_리더십캠프_사전사후_한시트.xlsx", title: "한 시트 사전·사후", desc: "사전_/사후_ 접두어 문항, 동일 응답자, 사업정보·성과지표 포함" },
  { file: "2026_생태탐험_7점척도_NPS.xlsx", title: "7점 척도 + 역문항 + NPS", desc: "7점 척도, 역채점 문항 자동 인식, 0~10 추천의향, 성과지표 포함" },
];

/** 진행 순서 — desc 는 단계 위에 올리면 보이는 전체 설명, short 는 화면에 바로 보이는 한 줄 */
export const FLOW = [
  { name: "데이터 설정", short: "문항 역할·척도·짝 판별", desc: "자동 판별된 문항 역할·척도 범위·역문항·영역·사전·사후 짝을 확인합니다." },
  { name: "성과지표 (선택)", short: "지표 추가 또는 건너뛰기", desc: "빠른 추가로 지표를 넣거나 건너뜁니다. 사업정보·논리모형은 필요할 때만 입력합니다." },
  { name: "분석 결과", short: "달성 판정·사전사후·주관식", desc: "성과지표 달성, 사전·사후 변화, 만족도, 집단 비교, 주관식을 확인합니다." },
  { name: "보고서", short: "문장 편집 → HWPX·PDF", desc: "자동 작성된 개조식 문장을 고치고 글꼴을 골라 HWPX로 내려받거나 PDF로 인쇄합니다." },
  { name: "발표", short: "슬라이드 발표·PDF/HTML", desc: "핵심 결과를 슬라이드로 바로 발표하고, 발표 자료를 PDF나 HTML 파일로 내려받습니다." },
];

/** 끌어놓기 영역 아래에서 살짝 올라온 스프레드시트 그림(장식, 큰 화면에서만 보임) */
function sheetArt() {
  const cols = [24, 112, 200, 288, 376, 464], head = [52, 64, 44, 60, 48, 58], ys = [58, 92, 126, 160, 194];
  const cells = [[30, 44, 22, 38, 26, 34], [44, 22, 38, 26, 34, 30], [22, 38, 26, 34, 30, 44], [38, 26, 34, 30, 44, 22], [26, 34, 30, 44, 22, 38]];
  const hot = new Set(["0-2", "2-3", "3-0", "4-4"]);
  return `<svg class="ld-sheet" aria-hidden="true" viewBox="0 0 560 210" preserveAspectRatio="xMidYMin slice"><rect class="sh-page" x="1" y="1" width="558" height="300" rx="18"/><rect class="sh-head" x="2" y="2" width="556" height="40" rx="17"/>`
    + cols.map((x, i) => `<rect class="sh-hd" x="${x}" y="16" width="${head[i]}" height="9" rx="4.5"/>`).join("")
    + cells.map((row, r) => row.map((w, c) => `<rect class="sh-c${hot.has(`${r}-${c}`) ? " hot" : ""}" x="${cols[c]}" y="${ys[r]}" width="${w}" height="8" rx="4"/>`).join("")).join("")
    + `<path class="sh-grid" d="M0 42H560M0 76H560M0 110H560M0 144H560M0 178H560M84 0V300M172 0V300M260 0V300M348 0V300M436 0V300"/></svg>`;
}

/** 최근 작업 한 줄 — 이름을 누르면 바로 이어서 분석, 자세한 내용·발표 시작은 '전체 보기'에서 */
function recentRow(list) {
  return `<div class="ld-recent" role="group" aria-label="최근 작업">
      <span class="ld-recent-lbl">${icon("history", 13)}최근 작업</span>
      <div class="ld-recent-items">${list.map(p => `<button class="ld-recent-chip" data-act="resume-project" data-id="${esc(p.id)}" data-tip="${esc(`${p.name} · ${relTime(p.updatedAt)} · 이어서 분석`)}">${esc(p.name)}<span class="muted">${relTime(p.updatedAt)}</span></button>`).join("")}</div>
      <button class="btn sm ghost" data-act="goto" data-to="history">전체 보기</button>
    </div>`;
}

/** '같은 설문, 새 자료' — 지난 작업을 고르는 창(브라우저 기본 팝오버: 바깥 누르기·Esc 로 닫힘, 초점 되돌리기 포함) */
function carryPopover(list) {
  return `<div id="ld-carry" class="ld-carry" popover role="dialog" aria-labelledby="ld-carry-title">
    <h2 id="ld-carry-title" class="flush">어떤 설문의 설정을 이어받을까요?</h2>
    <p class="small muted">문항 설정·성과지표와 목표값·서식을 이어받습니다. 고친 문장과 직접 입력한 실적은 비우며, 지난 작업은 그대로 남습니다.</p>
    <div class="ld-carry-list">${list.map(p => `<button class="proj" data-act="carry-pick" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><span class="small muted">${esc(p.summary?.fileName || "")}</span><span class="small muted">${relTime(p.updatedAt)}</span></button>`).join("")}</div>
    <div class="row between gap wrap"><button class="btn sm ghost" data-act="goto" data-to="history">전체 작업에서 찾기</button><button class="btn sm" popovertarget="ld-carry" popovertargetaction="hide">닫기</button></div>
  </div>`;
}

/** 새 파일을 기다리는 동안의 안내 */
function pendingHint() {
  if (state.pendingCarry) return `<p class="hint ok ld-hint">${icon("check", 15)} ‘${esc(state.pendingCarry.name)}’ 설정을 이어받을 준비가 됐습니다. <b>새 응답 파일</b>을 올려 주세요. <button class="btn sm ghost" data-act="carry-cancel">취소</button></p>`;
  if (state.pendingProject) return `<p class="hint ok ld-hint">저장된 설정을 준비했습니다. 같은 설문 데이터 파일을 올리면 설정이 적용됩니다.${state.dataset ? " 그 전까지 지금 열린 작업은 그대로입니다." : ""}${state.pendingProject.codebook ? ` 응답이 바뀐 새 자료라면 <button class="btn sm" data-act="carry-pending">새 자료로 시작</button>을 먼저 누르세요(고친 문장·입력한 실적은 비웁니다).` : ""} <button class="btn sm ghost" data-act="carry-cancel">취소</button></p>`;
  return "";
}

// 샘플 트레이: 기본은 접힘. 다시 그려도(작업 내역 갱신·테마 변경) 펼침 상태를 잃지 않도록 모듈 변수로 둔다.
let samplesOpen = false;
let samplesSeen = false;   // 이번 방문에서 한 번이라도 펼쳤으면 첫 방문 유도(맥동)를 멈춘다
const TUTORIAL_DONE_KEY = "survey-v5-tutorial-complete";   // tutorial.js 와 같은 키

/** 처음 온 사람에게만 바의 아이콘을 은은히 맥동시킨다 — 화면 가이드를 끝냈거나 작업 내역이 있으면(재방문) 정적 */
function samplesNudge(recentCount) {
  if (samplesSeen || recentCount) return false;
  try { return !localStorage.getItem(TUTORIAL_DONE_KEY); } catch { return true; }
}

let openingTimer = 0;
function setSamples(open) {
  const was = samplesOpen;
  samplesOpen = open;
  if (open) samplesSeen = true;
  const sec = document.querySelector(".ld-samples");
  if (!sec) return;
  sec.classList.toggle("open", open);
  if (open) sec.classList.remove("nudge");
  // 펼치는 순간에만 타일·그래프가 차례로 나타난다. .opening 은 그 연출이 끝나면 떼야 한다 —
  // 계속 붙어 있으면 타일에서 마우스를 뗄 때마다 호버용 그래프 애니메이션이 이 애니메이션으로 되돌아가 다시 재생된다.
  if (open && !was) {
    clearTimeout(openingTimer);
    sec.classList.add("opening");
    openingTimer = setTimeout(() => sec.classList.remove("opening"), 1400);
  } else if (!open) { clearTimeout(openingTimer); sec.classList.remove("opening"); }
  sec.querySelector(".ld-samples-bar")?.setAttribute("aria-expanded", String(open));
}

export function render() {
  const recent = historyCache.projects.slice(0, 2), carryList = historyCache.projects.slice(0, 5);
  return `<div class="ld-stage">
    <div class="ld-bg" aria-hidden="true"></div>

    <section class="ld-hero">
      <div class="ld-hero-top">
        <p class="eyebrow ld-in" style="--d:0s">${icon("sparkle", 14)}청소년 사업 평가 도구</p>
        <h1 class="ld-h1" data-kinetic>
          <span class="ln"><span class="tx">설문 엑셀 하나로</span> <span class="roll" data-roll><span class="roll-track"><span class="rw">분석부터</span><span class="rw" data-alt>보고서까지</span><span class="rw" data-alt>발표까지</span><span class="rw" data-alt>분석부터</span></span></span></span>
          <span class="ln"><span class="tx">한글 보고서·발표 자료까지</span></span>
        </h1>
        <p class="lead ld-in" style="--d:.55s">파일을 올리면 <b>통계 분석 → 성과지표 달성 판정 → 분석글·그래프가 들어간 한글(HWPX) 붙임 보고서</b>와 <b>발표용 슬라이드</b>를 자동으로 만듭니다.</p>
        <ul class="trust ld-trust ld-in" style="--d:.7s">
          <li>${icon("shield", 16)}브라우저 안에서만 처리 · 외부 전송 없음</li>
          <li>${icon("doc", 16)}한글(HWPX) 보고서</li>
          <li>${icon("play", 16)}발표 모드</li>
          <li>${icon("history", 16)}작업 내역 자동 저장</li>
          <li>${icon("install", 16)}앱 설치 · 오프라인 사용</li>
        </ul>
        ${recent.length ? `<div class="ld-in" style="--d:.85s">${recentRow(recent)}</div>` : ""}
      </div>
      <ol class="ld-flow" aria-label="진행 순서">${FLOW.map((s, i) => `<li style="--i:${i}" title="${esc(s.desc)}"><span class="node">${i + 1}</span><b>${esc(s.name)}</b><span class="fs">${esc(s.short)}</span></li>`).join("")}</ol>
    </section>

    <section class="ld-side" aria-label="설문 데이터 불러오기">
      <label class="drop ld-drop" data-drop="data">
        <input type="file" id="fileInput" accept=".xlsx,.xls,.csv,.tsv" data-change="pick-file" class="sr-only" aria-label="설문 데이터 파일 선택">
        <span class="corners" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <span class="ld-drop-cap">설문 데이터 불러오기</span>
        <span class="ld-drop-in">
          <span class="drop-icon">${icon("upload", 34)}</span>
          <span class="drop-msgs"><span class="drop-main">엑셀·CSV 파일을 끌어다 놓거나 눌러서 선택하세요</span><span class="drop-over-msg" aria-hidden="true">놓으면 바로 분석을 시작합니다</span></span>
          <span class="drop-sub"><span class="ds-a">.xlsx .xls .csv .tsv (최대 ${MAX_FILE_MB}MB)</span><span class="ds-b">여러 시트(사전/사후/사업정보/성과지표) 자동 인식</span><span class="ds-c">구글폼·네이버폼·타입폼·탈리 원본 그대로 가능</span></span>
        </span>
        ${sheetArt()}
      </label>
      <div class="ld-side-row">
        <div class="ld-open">
          <label class="btn" data-tip="${esc("지난번 '프로젝트 파일 저장'으로 내려받은 설정 파일(.json)을 열면 문항 설정·성과지표·문장 수정이 이어집니다. 처음 쓰신다면 몰라도 됩니다 — 아래에서 설문 데이터부터 올리세요.")}">${icon("folder", 17)}프로젝트 파일 열기<input type="file" class="sr-only" accept=".json" data-change="pick-project"></label>
          ${carryList.length ? `<button class="btn ld-carry-btn" popovertarget="ld-carry" data-tip="지난번과 같은 설문을 새로 받았다면, 문항 설정과 성과지표를 다시 입력하지 않고 이어받을 수 있습니다.">${icon("copy", 17)}같은 설문, 새 자료</button>${carryPopover(carryList)}` : ""}
          ${state.dataset ? `<button class="btn primary" data-act="goto" data-to="setup">현재 데이터 계속 (${esc(state.dataset.fileName)}) ${icon("right", 16)}</button>` : ""}
        </div>
        <div class="ld-tpl"><b>입력 템플릿</b>
          <button class="btn sm" data-act="template" data-kind="satisfaction">${icon("download", 15)}만족도 조사 템플릿</button>
          <button class="btn sm" data-act="template" data-kind="prepost">${icon("download", 15)}사전·사후 조사 템플릿</button>
        </div>
      </div>
      ${pendingHint()}
      <p class="ld-tpl-note small muted" data-tip="${esc("처음이라면 템플릿에 맞춰 입력하세요. 사업정보·성과지표 시트를 채우면 보고서에 논리모형과 달성표가 자동으로 들어갑니다(선택).")}">처음이라면 템플릿에 맞춰 입력하세요. 사업정보·성과지표 시트를 채우면 보고서에 논리모형과 달성표가 자동으로 들어갑니다(선택).</p>
    </section>

    <section class="ld-samples${samplesOpen ? " open" : ""}${samplesNudge(recent.length) ? " nudge" : ""}" aria-label="샘플로 체험하기">
      <button type="button" class="ld-samples-bar" data-act="samples-toggle" aria-expanded="${samplesOpen}" aria-controls="ld-samples-tray">
        <span class="sb-ic">${icon("sparkle", 16)}</span><b class="sb-t">샘플로 체험하기</b><span class="sb-d">파일이 없다면 예시 6종으로 먼저 둘러보세요</span><span class="sb-chev">${icon("chevronDown", 16)}</span>
      </button>
      <div class="ld-tray" id="ld-samples-tray" role="group" aria-label="샘플 6종"><div class="ld-tray-in">
        <div class="samples ld-sample-row">
          ${SAMPLES.map((s, i) => `<button class="sample" style="--i:${i}" data-act="sample" data-file="${esc(s.file)}" data-tip="${esc(`${s.title} — ${s.desc}`)}">${glyphMarkup(s.file)}<b>${esc(s.title)}${s.file.includes("청소년센터") ? ` <span class="badge info">처음 추천</span>` : ""}</b><span class="desc">${esc(s.desc)}</span>${icon("right", 16, "go")}</button>`).join("")}
        </div>
      </div></div>
    </section>
  </div>
  <div class="ld-foot no-print"><span class="ld-priv" data-tip="R/Python 실행 환경 없이 브라우저에서 바로 분석하고, 별도 설치가 필요하지 않기 때문에 JavaScript를 사용합니다.">${icon("shield", 14)}현재 통계 분석은 브라우저에서 JavaScript로 수행됩니다.</span><span class="ld-dot" aria-hidden="true">·</span><span data-act="admin-entry">by Sysmetrix</span></div>`;
}

// ── 화면 표시·정리 (main.js 가 렌더 뒤 mount, 다른 화면으로 옮길 때 unmount 호출) ──
let enteredAt = 0;   // 이번 방문에서 처음 그린 시각 — 다시 그려도(작업 내역 갱신·테마 변경) 진입 모션을 처음부터 다시 틀지 않는다
let stopMotion = null;

// 트레이 바깥을 누르면 닫는다 (바·타일 안의 클릭은 제외)
const onOutside = e => { if (samplesOpen && !e.target.closest?.(".ld-samples")) setSamples(false); };
// 화면 가이드가 샘플 타일을 강조하기 전에 트레이를 열어 달라고 보내는 신호(data-act 클릭은 가이드가 '사용자 조작'으로 보고 끝내 버린다)
const onSamplesEvent = e => setSamples(!!e.detail?.open);

export function mount() {
  document.body.classList.add("view-load"); // 이 화면만 한 줄 푸터·여백 없는 무대(css/app.css .view-load)
  stopMotion?.();
  const now = Date.now();
  if (!enteredAt) enteredAt = now;
  stopMotion = startLoadMotion(document.getElementById("main"), { elapsed: now - enteredAt, entranceMs: ENTRANCE_MS });
  document.addEventListener("click", onOutside);
  document.addEventListener("survey:samples", onSamplesEvent);
}

export function unmount() {
  stopMotion?.(); stopMotion = null;
  enteredAt = 0;
  samplesOpen = false;   // 다른 화면에 다녀오면 다시 접힌 채로 시작
  document.removeEventListener("click", onOutside);
  document.removeEventListener("survey:samples", onSamplesEvent);
  document.body.classList.remove("view-load");
}

/** 샘플 트레이: Esc 로 닫기 (파일 선택 칸은 실제 파일 입력칸이 포커스를 받으므로 Enter·Space 를 브라우저가 처리) */
export function onKey(e) {
  if (e.key === "Escape" && samplesOpen) {
    const inside = e.target.closest?.(".ld-tray");
    setSamples(false);
    if (inside) document.querySelector(".ld-samples-bar")?.focus();   // 타일에 있던 포커스가 숨겨진 요소에 갇히지 않게 바로 되돌림
  }
}

const tooBig = f => {
  if (f.size <= MAX_FILE_MB * 1024 * 1024) return false;
  toast(`파일이 너무 큽니다(${(f.size / 1048576).toFixed(0)}MB). ${MAX_FILE_MB}MB 이하로 줄여 주세요 — 불필요한 시트·열을 지우면 됩니다.`, "bad", 7000);
  return true;
};

/** 고른·끌어놓은 파일: 바이트를 읽는 동안부터 진행 표시를 띄운다 */
async function openFile(f) {
  if (tooBig(f)) return;
  busy(true, "파일 읽는 중…");
  let bytes;
  try { bytes = await readFileBytes(f); } catch (e) {
    busy(false);
    trackEvent("load", "file_load_error", { code: e?.code || "read_error" });
    toast(`파일을 읽지 못했습니다: ${e.message}`, "bad", 6000);
    return;
  }
  await openBytes(bytes, f.name);
}

async function openBytes(bytes, fileName) {
  busy(true, "파일 읽는 중…");
  await nextFrame();
  await flushPendingSave();   // 방금까지 고친 앞 작업을 먼저 저장
  try {
    const XLSX = isWorkbookExt(fileName) ? await loadXlsx() : undefined;
    const ds = parseFile(bytes, fileName, { XLSX, Papa: window.Papa });
    if (!ds.sheets.length || !ds.sheets.some(s => s.rows.length)) throw new Error("응답이 한 줄도 없습니다. 첫 줄에 문항, 둘째 줄부터 응답이 있는지 엑셀에서 열어 확인한 뒤 다시 올려 주세요.");
    const carry = state.pendingCarry, project = carry ? null : state.pendingProject || null;
    let note;
    if (carry) { const c = loadCarried(ds, carry); note = `지난 문항 ${c.total}개 중 ${c.kept}개 이어짐`; }
    else note = project ? applyProject({ ...project, dataset: ds }) : loadDataset(ds);
    state.pendingProject = null; state.pendingCarry = null;
    const cb = state.codebook;
    trackEvent("load", "file_load");
    const totals = cb.responseSheets.reduce((s, i) => s + (state.dataset.sheets[i]?.droppedTotals || 0), 0);
    if (totals) setTimeout(() => toast(`표 아래 합계·평균 행 ${totals}줄은 응답자가 아니라고 보고 뺐습니다.`, "info", 7000), 3200);
    toast(`${fileName}: 응답 시트 ${cb.responseSheets.length}개, 열 ${cb.columns.length}개 인식${note ? ` · ${note}` : ""}${!project && (state.businessFound?.business || state.businessFound?.kpi) ? " · 사업정보/성과지표 시트 반영" : ""}`, "ok", 3000);
    document.dispatchEvent(new CustomEvent("survey:loaded", { detail: { fileName } }));
    // 무거운 동기 분석 계산을 진행 표시가 덮은 채로 미리 끝내 둔다 (계산 오류는 분석 화면에서 다시 드러나므로 여기서는 기록만)
    busy(true, "분석 계산 중…");
    await nextFrame();
    try { compute(); } catch (err) { console.error(err); }
    go("setup");
  } catch (e) {
    console.error(e);
    trackEvent("load", "file_load_error", { code: e?.code || "parse_error" });
    toast(`파일을 읽지 못했습니다: ${e.message}`, "bad", 6000);
  } finally { busy(false); }
}

export const actions = {
  "pick-file": async el => { const f = el.files?.[0]; el.value = ""; if (f) await openFile(f); },
  "drop-data": async file => openFile(file),
  "pick-project": async el => {
    const f = el.files?.[0]; if (!f) return;
    try {
      if (tooBig(f)) return;
      const p = parseProject(await readFileText(f));
      await flushPendingSave();
      state.pendingCarry = null; state.pendingProject = null;
      const note = applyProject(p);
      toast(p.dataset ? `프로젝트와 원자료를 불러왔습니다${note ? ` · ${note}` : ""}` : "프로젝트 설정을 불러왔습니다. 설문 데이터 파일을 올려 주세요.", "ok", 5000);
      if (p.dataset) { document.dispatchEvent(new CustomEvent("survey:loaded", { detail: { fileName: f.name } })); go("setup"); }
      else go("load");
    } catch (e) { toast(`프로젝트 파일 오류: ${e.message}`, "bad"); }
    finally { el.value = ""; }
  },
  "carry-pick": async el => {
    try { state.pendingCarry = await projectForCarry(el.dataset.id); state.pendingProject = null; }
    catch (e) { toast(e.message, "bad"); return; }
    document.getElementById("ld-carry")?.hidePopover?.();
    refresh();
    document.getElementById("fileInput")?.click();   // 막는 브라우저에서도 안내 문구와 끌어놓기 영역이 남아 있다
  },
  "carry-pending": () => { state.pendingCarry = { name: state.pendingProject?.dataFingerprint?.fileName || "프로젝트 파일", project: state.pendingProject }; state.pendingProject = null; refresh(); },
  "carry-cancel": () => { state.pendingCarry = null; state.pendingProject = null; refresh(); },
  "samples-toggle": () => setSamples(!samplesOpen),
  sample: async el => {
    busy(true, "샘플을 불러오는 중…");
    try {
      const res = await fetch(`samples/${encodeURIComponent(el.dataset.file)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.pendingProject = null; state.pendingCarry = null;
      trackEvent("load", "sample_load", { file: el.dataset.file });
      await openBytes(new Uint8Array(await res.arrayBuffer()), el.dataset.file);
    } catch (e) { busy(false); toast(`샘플을 불러오지 못했습니다(${e.message}). 웹 주소(https://…)로 접속했는지 확인하세요.`, "bad", 6000); }
  },
  // history.js(작업 내역 화면)는 이 화면에서 안 쓰면 안 받아오도록 여기서만 필요해질 때 받아옴
  "open-project": async el => { const { selectProject } = await import("./history.js"); selectProject(el.dataset.id); go("history"); },
  "resume-project": async el => openStoredProject(el.dataset.id, "dash"),
  "present-project": async el => openStoredProject(el.dataset.id, "present"),
  template: async el => {
    const kind = el.dataset.kind;
    busy(true, "템플릿을 준비하는 중…");
    try {
      const XLSX = await loadXlsx();
      download(makeTemplate(kind, XLSX), kind === "prepost" ? "설문입력템플릿_사전사후.xlsx" : "설문입력템플릿_만족도.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    } catch (e) { toast(`템플릿을 만들지 못했습니다: ${e.message}`, "bad", 6000); }
    finally { busy(false); }
  },
};

async function openStoredProject(id, target) {
  state.pendingCarry = null;
  busy(true, target === "present" ? "발표 자료 준비 중…" : "원자료 복원 중…");
  try {
    const r = await resumeProject(id);
    if (r.mode === "ready") { go(target, target === "present" ? "1" : ""); return; }
    const { selectProject } = await import("./history.js");
    selectProject(id);
    if (r.mode === "needPassword") toast("비밀번호로 보관한 원자료입니다. 작업 이력에서 복원해 주세요.", "info", 6000);
    else toast(`‘${r.fileName || "같은 설문"}’ 파일을 다시 연결해 주세요.`, "info", 6000);
    go(r.mode === "needPassword" ? "history" : "load");
  } catch (e) { toast(`작업을 열지 못했습니다: ${e.message}`, "bad", 6000); }
  finally { busy(false); }
}
