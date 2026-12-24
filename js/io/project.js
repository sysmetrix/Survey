// 프로젝트 파일(*.survey.json): 코드북·사업정보·성과지표·보고서 수정사항 (원자료는 선택)
import { cleanOptions } from "../evaluation/kpi.js";
export const PROJECT_APP = "survey-v5";
export const PROJECT_SCHEMA = 2;

export function projectToJson(state, { includeData = false } = {}) {
  const obj = {
    app: PROJECT_APP, schema: PROJECT_SCHEMA, calculationVersion: "2", savedAt: new Date().toISOString(),
    settings: {
      orgName: state.settings.orgName, author: state.settings.author, reportTitle: state.settings.reportTitle, date: state.settings.date, thresholds: state.settings.thresholds, scoreBasis: state.settings.scoreBasis,
      fontPreset: state.settings.fontPreset, fontBody: state.settings.fontBody, fontHeading: state.settings.fontHeading, baseSize: state.settings.baseSize, lineSpacing: state.settings.lineSpacing,
      headerBlock: state.settings.headerBlock,
    },
    codebook: state.codebook, logicModel: state.logicModel, kpis: state.kpis,
    report: { overrides: state.overrides, overrideBase: state.overrideBase || {}, hidden: state.hidden, hiddenChapters: state.hiddenChapters },
    present: { hidden: state.deckHidden || [], overrides: state.deckOverrides || { bySlide: {}, customSlides: {} }, order: state.deckOrder || null },
    excludeStraight: state.excludeStraight,
    ...(state.past ? { past: state.past } : {}),
    dataFingerprint: state.dataset ? { fileName: state.dataset.fileName, headersHash: state.codebook?.headersHash, rows: state.dataset.sheets.map(s => s.rows.length) } : null,
  };
  if (includeData && state.dataset) obj.dataset = state.dataset;
  return JSON.stringify(obj, null, 1);
}

/**
 * '같은 설문, 새 자료': 지난 작업에서 이어받을 것만 남긴다.
 * 남김 — 문항 설정·영역·성과지표와 목표값·직접 추가한 주관식 주제·논리모형·서식·숨긴 장·불성실 응답 처리.
 * 비움 — 지난 결과를 적은 것(고친 문장·숨긴 문장·발표 편집·보고서 제목·직접 입력한 실적·개선 과제·주관식 분류를 고친 내용·확정한 응답자 짝·원자료).
 */
export function prepareCarryOver(project) {
  const p = structuredClone(project);
  delete p.dataset; delete p.dataFingerprint; delete p.past;
  p.settings = { ...p.settings }; delete p.settings.reportTitle; delete p.settings.date;
  p.kpis = (p.kpis || []).map(k => ({ ...k, actual: null }));
  p.report = { overrides: {}, overrideBase: {}, hidden: [], hiddenChapters: p.report?.hiddenChapters || [] };
  p.present = { hidden: [], overrides: { bySlide: {}, customSlides: {} }, order: null };
  if (p.codebook) {
    delete p.codebook.improvements; delete p.codebook.batch; delete p.codebook.textReview;
    if (p.codebook.pairing) p.codebook.pairing.confirmed = {};
  }
  return p;
}

const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const MAX_PROJECT_CHARS = 80 * 1024 * 1024;

/** 신뢰할 수 없는 JSON 읽기: 크기 제한 + 프로토타입 오염 키 제거 */
export function safeJsonParse(text, maxChars = MAX_PROJECT_CHARS) {
  if (typeof text !== "string") throw new Error("파일 내용을 읽을 수 없습니다");
  if (text.length > maxChars) throw new Error("파일이 너무 큽니다");
  return JSON.parse(text, (k, v) => (BAD_KEYS.has(k) ? undefined : v));
}

const KPI_NUM_KEYS = ["target", "actual", "prevActual", "sourceThreshold"];
/** 유한 숫자·숫자 문자열·null·"" 만 남기고 그 밖의 값(객체·배열·불리언·글자)은 null 로 */
const kpiNum = v => (v === null || v === "" || (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) ? v : null);
function sanitizeKpiNumbers(k) {
  for (const key of KPI_NUM_KEYS) if (key in k) k[key] = kpiNum(k[key]);
  if ("options" in k) k.options = cleanOptions(k.options);
  return k;
}

export function parseProject(text) {
  const obj = safeJsonParse(text);
  if (!obj || typeof obj !== "object" || obj.app !== PROJECT_APP) throw new Error("설문 분석 도구 v5 프로젝트 파일이 아닙니다");
  if (obj.schema > PROJECT_SCHEMA) throw new Error("더 최신 버전에서 저장된 파일입니다");
  // 구조 점검 (잘못된 형식이 화면 오류로 번지지 않도록)
  const isObj = v => v && typeof v === "object" && !Array.isArray(v);
  if (obj.settings !== undefined && !isObj(obj.settings)) throw new Error("프로젝트 파일 형식 오류(settings)");
  if (obj.codebook !== undefined && obj.codebook !== null && !(isObj(obj.codebook) && Array.isArray(obj.codebook.columns))) throw new Error("프로젝트 파일 형식 오류(codebook)");
  if (obj.kpis !== undefined && !Array.isArray(obj.kpis)) throw new Error("프로젝트 파일 형식 오류(kpis)");
  if (obj.kpis) obj.kpis = obj.kpis.filter(isObj).map(sanitizeKpiNumbers);
  if (obj.report !== undefined && !isObj(obj.report)) throw new Error("프로젝트 파일 형식 오류(report)");
  if (obj.present !== undefined && !isObj(obj.present)) throw new Error("프로젝트 파일 형식 오류(present)");
  if (obj.dataset !== undefined && !(isObj(obj.dataset) && Array.isArray(obj.dataset.sheets))) throw new Error("프로젝트 파일 형식 오류(dataset)");
  // 원자료의 날짜 문자열 복원은 불필요 (분석은 문자열/숫자 기반)
  if (!obj.schema || obj.schema === 1) {
    obj.schema = 2;
    obj.calculationNotice = "계산 규칙 v2: 복수 문항 합성·결측 처리·문항 일치 검증 및 0/음수 목표 판정이 변경되어 과거 결과와 다를 수 있습니다.";
    if (obj.codebook) obj.codebook.calculationNotice = obj.calculationNotice;
  }
  return obj;
}
