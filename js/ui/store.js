// 앱 상태 저장소 + 분석 파이프라인 (브라우저 전용 계층이지만 DOM 미사용)
import { buildCodebook, applySavedCodebook, lintCodebook, dataSheetCandidates, choiceSuggestions } from "../model/codebook.js";
import { buildSurvey } from "../model/survey.js";
import { analyzeSurvey, analyzeTexts } from "../analysis/run.js";
import { cleanPast, comparePast, pastList } from "../analysis/past-compare.js";
import { editReview, followQuotes } from "../analysis/text-review.js";
import { literal } from "../report/inline-marks.js";
import { withPastActuals } from "../evaluation/past-kpi.js";
import { readBusinessFromDataset } from "../evaluation/business-sheet.js";
import { emptyLogicModel, normalizeLogicModel } from "../evaluation/logic-model.js";
import { evaluateKpis } from "../evaluation/kpi.js";
import { lintEvaluation } from "../evaluation/linkage.js";
import { buildReport } from "../report/build-report.js";
import { finalizeBlocks } from "../report/model.js";
import { buildDeck } from "../present/deck.js";
import { featureVisibilityKey } from "../admin/flags-client.js";
import { DEFAULT_THRESHOLDS, cleanScoreBasis } from "../narrative/vocab.js";
import { koDate } from "../core/util.js";
import { safeCssColor } from "./present-edit-model.js";
import { FONT_PRESETS, FONT_SIZES, LINE_SPACINGS, DEFAULT_FONT_PRESET, DEFAULT_BASE_SIZE, DEFAULT_LINE_SPACING, cleanFontName } from "../report/hwpx/fonts.js";
import { trackEvent } from "../telemetry/track.js";
import { prepareCarryOver } from "../io/project.js";
import { carrySummary, linkCarried, remapKpiRefs } from "../model/carry.js";

const LS_KEY = "survey-v5-settings";
function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch { /* 비공개 모드 등 */ }
  return {
    orgName: saved.orgName ?? "", author: saved.author || "",
    reportTitle: "", date: koDate(), thresholds: { ...DEFAULT_THRESHOLDS, ...(saved.thresholds || {}) },
    scoreBasis: cleanScoreBasis(saved.scoreBasis),
    ...pickDocSettings(saved),
  };
}
/** 한글 문서 서식 설정 (글꼴·크기·줄 간격) — 값 검증 후 기본값 */
export function pickDocSettings(o = {}) {
  const num = (v, ok, d) => (ok.includes(Number(v)) ? Number(v) : d);
  return {
    fontPreset: FONT_PRESETS.some(p => p.id === o.fontPreset) ? o.fontPreset : DEFAULT_FONT_PRESET,
    fontBody: cleanFontName(o.fontBody), fontHeading: cleanFontName(o.fontHeading),
    baseSize: num(o.baseSize, FONT_SIZES, DEFAULT_BASE_SIZE), lineSpacing: num(o.lineSpacing, LINE_SPACINGS, DEFAULT_LINE_SPACING),
    headerBlock: !!o.headerBlock,
  };
}
const DOC_KEYS = ["fontPreset", "fontBody", "fontHeading", "baseSize", "lineSpacing", "headerBlock"];
export function persistSettings() {
  const s = state.settings;
  try { localStorage.setItem(LS_KEY, JSON.stringify({ orgName: s.orgName, author: s.author, thresholds: s.thresholds, scoreBasis: s.scoreBasis, ...Object.fromEntries(DOC_KEYS.map(k => [k, s[k]])) })); return true; } catch { return false; }
}

export const state = {
  dataset: null, codebook: null, dataSheetIndex: null,
  logicModel: emptyLogicModel(), kpis: [],
  settings: loadSettings(),
  overrides: {}, hidden: [], hiddenChapters: [],
  deckHidden: [], overrideBase: {},
  deckOverrides: { bySlide: {}, customSlides: {} },
  deckOrder: null,
  excludeStraight: false,
  past: null,         // 비교할 지난 조사의 문항별 집계값(analysis/past-compare.js) — 원자료는 담지 않는다
  businessFound: null,
  pendingCarry: null, // 새 파일을 기다리는 '지난 설정'({name, project}) — 파일이 열리기 전에는 지금 작업을 건드리지 않는다
  carry: null,        // 이번 자료가 이어받은 지난 코드북({name, codebook, kpiRefs}) — 데이터 설정 화면의 확인 카드용
  results: null, dirty: true,
};

const listeners = new Set();
export const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const emit = () => listeners.forEach(fn => fn(state));
export const invalidate = () => { state.dirty = true; };

/** 새 데이터셋 적용 (프로젝트의 코드북이 있으면 재연결) */
export function loadDataset(dataset, project = null, { carry = false } = {}) {
  state.dataset = dataset;
  state.carry = null;
  state.dataSheetIndex = null;
  let note = null;
  if (project?.codebook) {
    const r = applySavedCodebook(project.codebook, dataset, { carry });
    state.codebook = r.codebook;
    note = `저장된 설정 적용: ${r.matched}/${r.total}개 열 연결`;
    state.kpis = remapKpiRefs(state.kpis, r.keyMap);
  } else {
    // 사전·사후 짝이 없는데 '응답' 후보 시트가 여럿이면 일단 첫 시트로 시작 — 데이터 설정 화면에서 고를 수 있음
    state.codebook = buildCodebook(dataset);
  }
  const biz = readBusinessFromDataset(dataset, state.codebook);
  state.businessFound = biz.found;
  if (!project) {
    state.logicModel = biz.logicModel || emptyLogicModel();
    state.kpis = biz.kpis || [];
    state.overrides = {}; state.hidden = []; state.hiddenChapters = []; state.deckHidden = []; state.overrideBase = {};
    state.deckOverrides = { bySlide: {}, customSlides: {} }; state.deckOrder = null;
    state.settings.reportTitle = ""; state.settings.date = koDate();
    state.past = null;
    state.excludeStraight = false;   // 앞 설문에서 켠 '불성실 응답 제외'가 새 설문에 조용히 이어지지 않게
  }
  invalidate();
  return note;
}

/** '같은 설문, 새 자료': 지난 설정을 이어받아 새 파일을 연다. 새 파일의 사업정보·성과지표 시트가 있으면 그쪽을 쓴다 */
export function loadCarried(dataset, { name = "", project, projectId = null }) {
  const p = prepareCarryOver(project);
  if (!p.codebook) throw new Error("이어받을 문항 설정이 없습니다");
  const kpiRefs = Object.fromEntries((p.kpis || []).map(k => [k.id, k.targetRef]));
  applyProjectState(p);
  state.pendingProject = null;
  loadDataset(dataset, p, { carry: true });
  state.codebook.batch = Date.now().toString(36);
  state.codebook.carriedHash = p.codebook.headersHash;   // 직접 이은 문항을 지난 결과 비교에서도 알아보도록
  state.settings.reportTitle = ""; state.settings.date = koDate();
  const biz = readBusinessFromDataset(dataset, state.codebook);
  if (biz.found?.business && biz.logicModel) state.logicModel = biz.logicModel;
  if (biz.kpis?.length) state.kpis = biz.kpis;
  state.carry = { name, codebook: p.codebook, kpiRefs, projectId };
  invalidate();
  return carryStatus();
}
export const carryStatus = () => carrySummary(state.carry, state.codebook, state.kpis);
export function linkCarriedColumn(savedKey, freshKey) {
  const r = linkCarried(state.carry, state.codebook, state.kpis, savedKey, freshKey);
  if (!r) return false;
  state.codebook = r.codebook; state.kpis = r.kpis;
  invalidate();
  return true;
}
/** 이어받은 설정을 버리고 지금 파일을 처음부터 다시 판별 */
export function restartWithoutCarry() {
  const batch = state.codebook?.batch;
  loadDataset(state.dataset);
  if (batch) state.codebook.batch = batch;   // 열 구성이 같은 지난 작업에 섞이지 않게 별도 작업으로 유지
}

/** 사전·사후 짝이 없을 때, 응답으로 쓸 시트를 사용자가 다시 고름(다른 열 설정은 처음부터 다시 판별) */
export function chooseDataSheet(index) {
  if (!state.dataset || !dataSheetCandidates(state.dataset).some(c => c.index === index)) return;
  state.dataSheetIndex = index;
  state.carry = null;
  const batch = state.codebook?.batch;
  state.codebook = buildCodebook(state.dataset, { dataSheetIndex: index });
  if (batch) state.codebook.batch = batch;
  const biz = readBusinessFromDataset(state.dataset, state.codebook);
  state.businessFound = biz.found;
  state.logicModel = biz.logicModel || emptyLogicModel();
  state.kpis = biz.kpis || [];
  state.overrides = {}; state.hidden = []; state.hiddenChapters = []; state.deckHidden = []; state.overrideBase = {};
  state.deckOverrides = { bySlide: {}, customSlides: {} }; state.deckOrder = null;
  invalidate();
}

/** deckOverrides 는 항상 bySlide·customSlides 두 사전을 갖도록 방어(프로젝트 파일·이전 버전 내역 호환) */
const normalizeDeckOverrides = v => ({
  bySlide: v && typeof v.bySlide === "object" ? v.bySlide : {},
  customSlides: v && typeof v.customSlides === "object" ? v.customSlides : {},
});

/** 외부(프로젝트 파일·내역)에서 온 설정은 알려진 항목만 검증해 반영 */
function applySettingsFrom(s) {
  if (!s || typeof s !== "object") return;
  ["orgName", "author", "reportTitle", "date"].forEach(k => { if (typeof s[k] === "string") state.settings[k] = s[k].slice(0, 200); });
  if (s.thresholds && typeof s.thresholds === "object" && !Array.isArray(s.thresholds)) state.settings.thresholds = { ...DEFAULT_THRESHOLDS, ...s.thresholds };
  if (s.scoreBasis !== undefined) state.settings.scoreBasis = cleanScoreBasis(s.scoreBasis);
  Object.assign(state.settings, pickDocSettings({ ...state.settings, ...s }));
}

/** 편집 가능한 값 적용 (되돌리기·버전 복원) — 같은 설문일 때만 코드북 교체 */
export function applyEditable(e) {
  if (!e || typeof e !== "object") return;
  if (e.codebook && state.codebook && e.codebook.headersHash === state.codebook.headersHash) { if (e.codebook.batch !== state.codebook.batch) state.carry = null; state.codebook = e.codebook; }
  state.logicModel = normalizeLogicModel(e.logicModel || {});
  state.kpis = Array.isArray(e.kpis) ? e.kpis : [];
  state.overrides = e.overrides && typeof e.overrides === "object" ? e.overrides : {};
  state.hidden = Array.isArray(e.hidden) ? e.hidden : [];
  state.hiddenChapters = Array.isArray(e.hiddenChapters) ? e.hiddenChapters : [];
  state.deckHidden = Array.isArray(e.deckHidden) ? e.deckHidden : [];
  state.overrideBase = e.overrideBase && typeof e.overrideBase === "object" ? e.overrideBase : {};
  state.deckOverrides = normalizeDeckOverrides(e.deckOverrides);
  state.deckOrder = Array.isArray(e.deckOrder) ? e.deckOrder : null;
  state.excludeStraight = !!e.excludeStraight;
  state.past = cleanPast(e.past);
  applySettingsFrom(e.settings);
  invalidate();
}

/** 프로젝트 적용. 원자료가 없는 설정 파일은 응답 파일이 열릴 때까지 기다리게만 하고, 지금 열린 작업은 건드리지 않는다 */
export function applyProject(p) {
  if (!p.dataset) { state.pendingProject = p; state.pendingCarry = null; return null; }
  applyProjectState(p);
  return loadDataset(p.dataset, p);
}
function applyProjectState(p) {
  state.logicModel = normalizeLogicModel(p.logicModel || {});
  state.kpis = p.kpis || [];
  state.overrides = p.report?.overrides || {};
  state.hidden = p.report?.hidden || [];
  state.hiddenChapters = p.report?.hiddenChapters || [];
  state.deckHidden = p.present?.hidden || [];
  state.overrideBase = p.report?.overrideBase || {};
  state.deckOverrides = normalizeDeckOverrides(p.present?.overrides);
  state.deckOrder = Array.isArray(p.present?.order) ? p.present.order : null;
  state.excludeStraight = !!p.excludeStraight;
  state.past = cleanPast(p.past);
  applySettingsFrom(p.settings);
  invalidate();
}

/** analysis_complete 이용 통계 중복 방지용 자료 식별값 */
let lastAnalysisKey = null;
const analysisDataKey = () => JSON.stringify([state.dataset?.fileName ?? "", state.codebook?.headersHash ?? "", (state.dataset?.sheets || []).map(s => s.rows?.length ?? 0)]);

/** 통계 계산(가장 오래 걸림) 결과 보관 — 기관명·성과지표·문장처럼 통계와 무관한 변경에서는 다시 계산하지 않는다.
 *  코드북은 화면에서 제자리 수정되므로 객체가 아니라 내용으로 비교한다. */
let statsCache = { dataset: null, key: "", textKey: "", value: null };
function computeStats() {
  // 주관식 분류를 고칠 때는 점수 통계를 다시 계산하지 않고 주관식 부분만 바꾼다
  const cb = state.codebook, { textReview, textThemes, ...rest } = cb;
  const key = JSON.stringify([rest, state.excludeStraight, state.settings.scoreBasis]), textKey = JSON.stringify([textReview, textThemes]);
  if (statsCache.dataset === state.dataset && statsCache.key === key) {
    if (statsCache.textKey !== textKey) statsCache = { ...statsCache, textKey, value: { ...statsCache.value, analysis: { ...statsCache.value.analysis, text: analyzeTexts(statsCache.value.survey, cb) } } };
    return statsCache.value;
  }
  let survey = buildSurvey(state.dataset, cb);
  const straight = survey.straightLiners.length;
  let excludedCount = 0;
  if (state.excludeStraight && straight) {
    survey = buildSurvey(state.dataset, cb, { exclude: new Set(survey.straightLiners) });
    excludedCount = straight;
  }
  const analysis = analyzeSurvey(survey, { scoreBasis: state.settings.scoreBasis });
  if (excludedCount) analysis.meta.straightLiners = straight;
  statsCache = { dataset: state.dataset, key, textKey, value: { survey, analysis, straight, excludedCount, choiceHints: choiceSuggestions(state.dataset, cb) } };
  return statsCache.value;
}

/** 분석 파이프라인 (변경 시에만 재계산) */
export function compute() {
    if (!state.dataset || !state.codebook) return null;
    const visibilityKey = featureVisibilityKey();
    if (!state.dirty && state.results && state.results.visibilityKey === visibilityKey) return state.results;
  const t0 = performance.now();
  const cb = state.codebook;
  const { survey, analysis, straight, excludedCount, choiceHints } = computeStats();
  const kpis = withPastActuals(state.kpis.filter(k => k.name), pastList(state.past), analysis, cb);
  const evaluation = kpis.length ? evaluateKpis(kpis, analysis, cb, state.settings.thresholds) : null;
  const lint = kpis.length || state.logicModel.goals.length ? lintEvaluation(state.logicModel, kpis, cb, analysis, state.settings.thresholds) : [];
  const past = comparePast(analysis, state.past, cb, { scoreBasis: state.settings.scoreBasis });
  const blocksRaw = buildReport({ analysis, past, evaluation, lint, logicModel: state.logicModel, codebook: cb, settings: { ...state.settings, excludedCount }, survey });
  state.results = { survey, analysis, past, evaluation, lint, blocksRaw, straight, excludedCount, choiceHints, codebookWarnings: lintCodebook(cb), ms: Math.round(performance.now() - t0) };
  // 재계산(설정 변경·화면 이동)마다 보내지 않고, 불러온 자료(파일명·헤더 해시·행 수)마다 한 번만
  const dataKey = analysisDataKey();
  if (dataKey !== lastAnalysisKey) { lastAnalysisKey = dataKey; trackEvent("dash", "analysis_complete"); }
    state.results.visibilityKey = visibilityKey;
    state.dirty = false;
  return state.results;
}

/** 주관식 수정을 적용한다. 숨기거나 고친 인용문은 같은 글을 따라가게 하고, 더는 실리지 않는 글은 다시 나타나지 않게 '싣지 않기'로 남긴다 */
export function updateTextReview(change) {
  const first = compute(), before = first.blocksRaw, literalOf = t => `“${literal(t)}”`;
  const wasPicked = new Set(first.analysis.text.flatMap(tx => tx.responses.filter(x => x.quote > 0).map(x => `${tx.key}|${x.id}`)));
  change(state.codebook);
  invalidate();
  const r = compute(), all = r.analysis.text.flatMap(tx => tx.responses.map(x => ({ ...x, col: tx.key })));
  const moved = followQuotes(before, r.blocksRaw, state, new Set(all.filter(x => x.quote > 0 && !wasPicked.has(`${x.col}|${x.id}`)).map(x => literalOf(x.text))));
  Object.assign(state, { hidden: moved.hidden, overrides: moved.overrides, overrideBase: moved.overrideBase });
  const gone = new Set(moved.dropped);
  let review = state.codebook.textReview;
  for (const x of all) if (gone.has(literalOf(x.text)) && x.quote !== -1) review = editReview(review, x.col, x.id, { quote: -1 });
  if (review !== state.codebook.textReview) { state.codebook.textReview = review; invalidate(); compute(); }
}

/** 발표 슬라이드: 분석 결과가 바뀔 때만 다시 구성(자동 생성분만, 순서·숨김·사용자 슬라이드는 반영 전) */
let deckCache = { results: null, settingsKey: "", slides: [] };
export function deckSlides() {
  const r = compute();
  if (!r) return [];
  const settingsKey = JSON.stringify([state.settings.orgName, state.settings.author, state.settings.reportTitle, state.settings.date, state.settings.scoreBasis]);
  if (deckCache.results !== r || deckCache.settingsKey !== settingsKey) {
    deckCache = { results: r, settingsKey, slides: buildDeck({ analysis: r.analysis, past: r.past, evaluation: r.evaluation, logicModel: state.logicModel, codebook: state.codebook, settings: state.settings }) };
  }
  return deckCache.slides;
}

/** 발표 화면에서 '슬라이드 편집'을 누른 슬라이드 id — 편집 화면이 한 번 읽고 비움 */
export const slideToEdit = { id: null };

/** 새 빈 슬라이드 뼈대(사용자가 처음부터 채우는 자유배치 슬라이드) */
export function blankCustomSlide() {
  const id = `custom:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { id, type: "custom", section: "사용자 슬라이드", title: "새 슬라이드", notes: [], elements: [] };
}

/** 자동 생성 슬라이드 + 사용자가 추가한 슬라이드를 정해진 순서로 하나로 합침(숨김 포함, 개요 화면용) —
 *  문구·요소 오버라이드(state.deckOverrides.bySlide)는 여기서 섞지 않고 각 렌더 함수가 그때그때 얹음
 *  (보고서 finalizeBlocks() 와 같은 원칙 — 자동 내용과 사용자 수정을 읽을 때마다 새로 합쳐야 되돌리기·
 *  "근거 변경" 감지가 가능함) */
export function allDeckSlides() {
  const auto = deckSlides();
  const custom = state.deckOverrides.customSlides || {};
  const byId = new Map(auto.map(s => [s.id, s]));
  for (const id of Object.keys(custom)) byId.set(id, custom[id]);
  return effectiveDeckOrder().map(id => byId.get(id)).filter(Boolean).map(withSlideOverrides);
}

/** 슬라이드 단위 사용자 설정(배경색 bg·발표자 노트 notes — state.deckOverrides.bySlide[id])을 슬라이드 객체에 얹어
 *  화면·발표 노트 패널·내보내기(HTML·PPTX)가 모두 slide.bg / slide.notes 하나만 보게 함. 자동 생성 슬라이드는
 *  캐시(deckCache)를 공유하므로 원본을 고치지 않고 얕은 사본을 만듦. 노트는 사용자가 고친 값이 자동 노트보다 우선(빈 배열도 우선) */
function withSlideOverrides(s) {
  const e = state.deckOverrides.bySlide?.[s.id];
  if (!e) return s;
  const bg = safeCssColor(e.bg);
  const notes = Array.isArray(e.notes) ? e.notes.filter(n => typeof n === "string") : null;
  if (!bg && !notes) return s;
  return { ...s, ...(bg ? { bg } : {}), ...(notes ? { notes } : {}) };
}

/** 위 목록에서 숨긴 슬라이드만 뺀 것 — 발표·인쇄·내보내기(present.js·export-html.js·앞으로의
 *  render-pptx.js)가 공통으로 쓰는 단일 진입점 */
export function assembledDeckSlides() {
  const hidden = new Set(state.deckHidden);
  return allDeckSlides().filter(s => !hidden.has(s.id));
}

/** 지금 실제로 쓰이고 있는 순서를 배열로(state.deckOrder 가 비어 있으면 자동 순서를 그대로 material화) —
 *  슬라이드 추가·삭제·순서변경은 항상 이 배열을 고쳐 state.deckOrder 에 씀 */
export function effectiveDeckOrder() {
  const auto = deckSlides().map(s => s.id);
  if (!(Array.isArray(state.deckOrder) && state.deckOrder.length)) return [...auto, ...Object.keys(state.deckOverrides.customSlides || {})];
  // 순서를 정한 뒤 새로 생긴 자동 슬라이드(지표 추가 등)는 원래 앞에 있던 자동 슬라이드 바로 뒤에 끼움
  const order = [...new Set(state.deckOrder)];
  auto.forEach((id, i) => {
    if (order.includes(id)) return;
    const prev = auto.slice(0, i).reverse().find(x => order.includes(x));
    order.splice(prev === undefined ? 0 : order.indexOf(prev) + 1, 0, id);
  });
  return order;
}

export function reportBlocks() {
  const r = compute();
  if (!r) return [];
  return finalizeBlocks(r.blocksRaw, { overrides: state.overrides, hidden: new Set(state.hidden), hiddenChapters: new Set(state.hiddenChapters), overrideBase: state.overrideBase || {} });
}
