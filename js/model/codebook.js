// 코드북: 열 역할·척도·영역·사전사후 짝·성과지표 연결 — 모든 분석의 기준
import { recodeNumeric, isNoAnswer } from "./recode.js";
import { pearson } from "../stats/correlation.js";
import { mergeColumn } from "./carry.js";
import { detectColumn, adoptConstantItems, REVERSE_RE, directionOf, headerScale, harmonizeScales, harmonizePairScales, markGuessedScales, isLooseTime, parseTime, shortLabel, tidyLabel, gridParent, isOverallHeader, normKey } from "./detect.js";
import { LABEL_SETS, matchLabelSet, mapWithSet } from "./label-sets.js";
import { DEFAULT_YEAR_SCHEME } from "./year-bucket.js";
import { rankColumns } from "./ranks.js";
import { matchPrePost } from "./prepost.js";
import { isBlank, hash, toNum, halfWidth } from "../core/util.js";

/**
 * 같은 계열 라벨(예: 동의형)을 쓰는 문항들을 모든 응답을 합쳐 한 척도로 통일
 * (한 문항에 '보통' 응답이 없어 5점/4점이 갈리는 문제 방지)
 */
function harmonizeLabelScales(columns, dataset) {
  const labeled = columns.filter(c => c.role === "likert" && c.labelSetId);
  const famOf = c => LABEL_SETS.find(s => s.id === c.labelSetId)?.family;
  const families = [...new Set(labeled.map(famOf).filter(Boolean))];
  for (const fam of families) {
    const group = labeled.filter(c => famOf(c) === fam);
    // 모두 같은 척도이고 단계가 다 나왔으면 다시 맞출 것이 없다('조금 그렇다'와 '그렇다'를 문항마다 달리 쓴 5점 설문)
    if (new Set(group.map(c => c.labelSetId)).size === 1 && group.every(c => !c.labelAmbiguous)) continue;
    const valuesOf = c => dataset.sheets[c.sheet].rows.map(r => r[c.index]).filter(v => !isBlank(v));
    const fine = group.some(c => c.scale.max - c.scale.min >= 5);
    const union = matchLabelSet(group.flatMap(valuesOf), 0.8, LABEL_SETS.filter(s => s.family === fam && (fine || s.max - s.min < 5)), { mixed: !fine });
    if (!union) continue;
    group.forEach(c => {
      if (c.labelSetId !== union.set.id) {
        const m = mapWithSet(valuesOf(c), union.set);
        if (m.size >= Object.keys(c.labelMap || {}).length) {
          c.labelSetId = union.set.id;
          c.labelMap = Object.fromEntries(m);
          c.scale = { min: union.set.min, max: union.set.max };
          c.detected.reason = `라벨(${union.set.name}) — 같은 보기를 쓰는 ${group.length}개 문항 기준`;
        }
      }
      c.labelAmbiguous = union.ambiguous;
    });
  }
}

const CODE_OK_RE = /학년|나이|연령|횟수|회차|기수|차시|연도|년도|몇|인원|^\s*반\s*$|수\s*$/;
/** 보기 이름 없이 번호(1·2·3)만 적힌 선택 문항 — 번호의 뜻을 모르면 보고서를 읽을 수 없다 */
function codesOnly(det, header, vals) {
  if (!["demographic", "single", "multi"].includes(det.role) || det.yearKind || CODE_OK_RE.test(header)) return false;
  const v = vals.filter(x => !isBlank(x) && !isNoAnswer(x)).map(x => String(x).trim());
  return v.length >= 3 && v.every(x => /^\d{1,2}([\s,./·]+\d{1,2})*$/.test(x));
}

/** 표기만 다른 같은 답을 비교하는 형태: '한빛고'='한빛고등학교', '십대'='10대', '남자'='남', '네'='예' */
export function answerKey(v) {
  const s = halfWidth(String(v)).replace(/[\s.!]/g, "").toLowerCase();
  if (/^(남|남자|남성|남학생|남아)$/.test(s)) return "남";
  if (/^(여|여자|여성|여학생|여아)$/.test(s)) return "여";
  if (/^(예|네|넵|yes)$/.test(s)) return "예";
  if (/^(아니오|아니요|아뇨|no)$/.test(s)) return "아니오";
  if (/^[o○◯]$/.test(s)) return "o";
  if (/^[x×✕]$/.test(s)) return "x";
  const tens = { 십: 10, 이십: 20, 삼십: 30, 사십: 40, 오십: 50, 육십: 60 };
  return s.replace(/^(이십|삼십|사십|오십|육십|십)대/, (_, t) => `${tens[t]}대`)
    .replace(/초등학교|초등학생/, "초").replace(/중학교|중학생/, "중").replace(/고등학교|고등학생/, "고").replace(/^(초등|중등|고등)$/, m => m[0])
    .replace(/^([초중고]?\d+)학년$/, "$1").replace(/^(\d+)(세|살|회|번)$/, "$1");
}
/** 표기만 다른 답 → 가장 많이 쓴 표기. 합칠 것이 없으면 null */
export function sameAnswers(values) {
  const count = new Map(), groups = new Map();
  values.filter(v => !isBlank(v) && !(v instanceof Date) && !isNoAnswer(v)).forEach(v => { const s = String(v).trim(); count.set(s, (count.get(s) || 0) + 1); });
  for (const s of count.keys()) { const k = answerKey(s); if (k) groups.set(k, [...(groups.get(k) || []), s]); }
  const out = {};
  for (const list of groups.values()) if (list.length > 1) { const [main, ...rest] = list.sort((a, b) => count.get(b) - count.get(a) || a.length - b.length); rest.forEach(s => { out[s] = main; }); }
  return Object.keys(out).length ? out : null;
}

/** 두 점수열의 상관(둘 다 답한 사람이 minN 명 이상일 때) */
const relation = (a, b, minN) => (a.filter((v, i) => v !== null && b[i] !== null).length >= minN ? pearson(a, b)?.r ?? NaN : NaN);
/** 다른 문항들의 점수를 0~1로 맞춰 응답자별로 평균 낸 값 */
const restMean = (others, n) => Array.from({ length: n }, (_, i) => { const v = others.map(o => (o.s[i] === null ? null : (o.s[i] - o.min) / (o.max - o.min))).filter(x => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; });

/** 점수 방향: 제목에 1점이 가장 좋다고 적혔거나 부정적으로 묻는 문항은 뒤집어, 높은 점수가 좋은 뜻이 되게 한다 */
function setDirections(columns, dataset) {
  const likert = columns.filter(c => c.role === "likert" && c.scale), dir = new Map(likert.map(c => [c, REVERSE_RE.test(c.header) ? null : directionOf(c)]));
  // "(보기 1번과 같음)"이라고 적힌 문항은 그 번호 문항의 보기 순서를 따른다
  for (const c of likert) { const no = c.header.match(/보기\s*(?:는\s*)?(\d+)\s*번과\s*(?:같|동일)/)?.[1], src = no && likert.find(o => o !== c && new RegExp(`^\\D{0,3}${no}\\s*[.)]`).test(o.header)); if (src && dir.get(src) === "best-first" && !dir.get(c)) dir.set(c, "best-first"); }
  const scores = c => recodeNumeric({ ...c, missingCodes: c.missingSuggest || [], reverse: c.reverse || dir.get(c) === "best-first" }, dataset.sheets[c.sheet].rows.map(r => r[c.index])).values;
  for (const c of likert.filter(x => dir.get(x) === "negative")) {
    // 다른 문항이 좋을수록 이 문항도 높으면 이미 뒤집어 둔 자료일 수 있어 그대로 두고 확인을 받는다
    const others = likert.filter(o => o !== c && o.sheet === c.sheet && dir.get(o) !== "negative" && !REVERSE_RE.test(o.header)).map(o => ({ s: scores(o), ...o.scale }));
    if (others.length < 2) continue;
    const own = scores(c);
    // "매우 불안하다"처럼 답 자체가 부정적이면 다른 문항과의 관계와 상관없이 뒤집는다
    if (!/^bad(_3|\d)$/.test(c.labelSetId || "") && relation(own, restMean(others, own.length), 15) >= 0.3) dir.set(c, "conflict");
  }
  // 사전에 없는 말로 부정적으로 물었을 수 있다: 다른 문항이 좋을수록 이 문항만 뚜렷하게 낮으면 뒤집지는 않고 확인을 받는다
  for (const sheet of new Set(likert.map(c => c.sheet))) {
    const list = likert.filter(c => c.sheet === sheet && c.time !== "pre" && !REVERSE_RE.test(c.header)).map(c => { const s = scores(c), flip = dir.get(c) === "negative"; return { c, s: flip ? s.map(v => (v === null ? null : c.scale.min + c.scale.max - v)) : s, ...c.scale }; });
    if (list.length < 4) continue;
    for (const x of list) if (!dir.get(x.c)) {
      const rest = list.filter(o => o !== x), n = x.s.length;
      if (relation(x.s, restMean(rest, n), 20) <= -0.35 && rest.filter(o => relation(x.s, o.s, 20) < 0).length >= rest.length * 0.75) x.odd = true;
    }
    // 반대로 움직이는 문항이 여럿이면 어느 쪽이 부정 문항인지 점수만으로는 알 수 없다
    const odd = list.filter(x => x.odd);
    if (odd.length <= list.length / 3) odd.forEach(x => dir.set(x.c, "opposite"));
  }
  // 사전·사후 짝은 같은 방향이어야 한다
  for (const c of likert.filter(x => x.pairKey)) if (likert.some(o => o !== c && o.pairKey === c.pairKey && dir.get(o) === "conflict") && dir.get(c) === "negative") dir.set(c, "conflict");
  for (const [c, d] of dir) {
    if (!d) continue;
    c.detected.direction = d;
    if (d === "conflict" || d === "opposite") continue;
    // 뒤집은 뒤에도 "(1매우만족~5매우불만)"이 이름에 남으면 점수를 거꾸로 읽게 된다
    if (d === "best-first") c.label = c.label.replace(/\s*[(\[][^()[\]]*[)\]]\s*$/, m => (headerScale(m)?.bestFirst ? "" : m)) || c.label;
    c.reverse = true;
    c.detected.reason += d === "negative" ? " · 부정적으로 묻는 문항이라 점수를 뒤집음" : " · 제목에 낮은 번호가 좋은 뜻이라고 적혀 점수를 뒤집음";
  }
}

/** "…1순위", "…2순위"로 나뉜 열은 모두 보기를 고른 문항이다(보기 번호를 점수로 읽지 않는다) */
const ranksIn = (columns, dataset) => {
  const valuesOf = c => rawColumn(dataset, c);
  return rankColumns(columns, valuesOf, g => detectColumn(`${g.label} 1순위`, g.columns.flatMap(valuesOf)).role)
    .map(g => ({ ...g, values: g.columns.flatMap(valuesOf) }));
};
function markRanks(columns, dataset) {
  for (const { label, columns: cols, values } of ranksIn(columns, dataset)) {
    const valueLabels = sameAnswers(values), coded = codesOnly({ role: "single" }, "", values);
    cols.forEach((c, k) => Object.assign(c, {
      role: "single", label: `${label} (${k + 1}순위)`, scale: null, labelMap: null, labelSetId: null, labelAmbiguous: false, options: null, delimiter: null,
      reverse: false, domain: null, time: null, pairKey: null, retrospective: false, isOverall: false, probeKey: null, probeTime: null, yearScheme: null, valueLabels, constant: undefined,
      detected: { role: "single", confidence: 0.8, reason: `${k + 1}순위로 고른 보기 — ${cols.length}개 순위를 한 표로 모아 싣습니다`, yearKind: null, binary: false, ...(coded ? { codesOnly: true } : {}) },
    }));
  }
}

/** 짝이 되는 문항이 척도인데 이쪽만 값이 한두 가지뿐이라 다르게 판별된 경우(전원 5점, 1·2점만 응답) 척도로 맞춘다 */
function alignPairRoles(columns, dataset) {
  for (const c of columns) {
    if (!c.probeKey || c.labelSetId || !(c.role === "numeric" || c.detected.binary)) continue;
    const mate = columns.find(o => o.probeKey === c.probeKey && o.probeTime !== c.probeTime && o.role === "likert" && o.scale && !o.labelSetId);
    if (!mate) continue;
    const v = dataset.sheets[c.sheet].rows.map(r => toNum(r[c.index])).filter(x => x !== null);
    if (!v.length || !v.every(x => Number.isInteger(x) && x >= mate.scale.min && x <= Math.max(mate.scale.max, 5))) continue;
    c.role = "likert"; c.scale = { min: mate.scale.min, max: Math.max(mate.scale.max, ...v) };
    c.time = c.probeTime; c.pairKey = c.probeKey; c.reverse = mate.reverse; c.isOverall = isOverallHeader(c.header);
    c.detected.role = "likert"; c.detected.confidence = 0.7; c.detected.reason = "짝이 되는 문항과 같은 척도로 판별";
  }
}

export const CODEBOOK_VERSION = 1;

/** 시트 이름으로 역할 추정 */
export function sheetRole(name) {
  const s = String(name);
  if (/문항\s*정보|코드\s*북|codebook|변수\s*정보/i.test(s)) return "codebook";
  if (/사업\s*정보|사업\s*개요|논리\s*모형/.test(s)) return "business";
  if (/성과\s*지표|kpi|평가\s*지표/i.test(s)) return "kpi";
  if (/안내|설명|readme|작성\s*방법|도움말/i.test(s)) return "guide";
  if (/^\s*(사전|pre|사전\s*검사|사전\s*조사)/i.test(s)) return "pre";
  if (/^\s*(사후|post|사후\s*검사|사후\s*조사)/i.test(s)) return "post";
  return "data";
}

/**
 * 사전·사후 짝이 없을 때 '응답' 후보가 될 수 있는 시트들 (역할=data, 내용 있음)
 * 후보가 2개 이상이면 첫 시트만 조용히 쓰지 않고 사용자에게 고르게 한다(setup.js).
 * @param {{sheets:{name:string, headers:string[], rows:any[][]}[]}} dataset
 * @returns {{index:number, name:string, nRows:number}[]}
 */
export function dataSheetCandidates(dataset) {
  const roles = dataset.sheets.map(s => sheetRole(s.name));
  if (roles.includes("pre") && roles.includes("post")) return [];
  return dataset.sheets.map((s, i) => ({ index: i, name: s.name, nRows: s.rows.length })).filter((c, i) => roles[i] === "data" && c.nRows > 0);
}

/**
 * 데이터셋에서 코드북 초안 생성
 * @param {{fileName:string, sheets:{name:string, headers:string[], rows:any[][]}[]}} dataset
 * @param {{dataSheetIndex?: number}} [opts] 응답 후보 시트가 여럿일 때 사용자가 고른 시트 인덱스
 */
export function buildCodebook(dataset, { dataSheetIndex = null } = {}) {
  const roles = dataset.sheets.map(s => ({ name: s.name, role: sheetRole(s.name), ...(s.hidden ? { hidden: true } : {}) }));
  const preIdx = roles.findIndex(r => r.role === "pre");
  const postIdx = roles.findIndex(r => r.role === "post");
  let responseSheets;
  if (preIdx >= 0 && postIdx >= 0) responseSheets = [preIdx, postIdx];
  else if (Number.isInteger(dataSheetIndex) && roles[dataSheetIndex]?.role === "data") responseSheets = [dataSheetIndex];
  else {
    const dataIdx = roles.findIndex(r => r.role === "data" && dataset.sheets[roles.indexOf(r)]?.rows.length);
    responseSheets = [dataIdx >= 0 ? dataIdx : 0];
  }

  const columns = [];
  responseSheets.forEach(si => {
    const sheet = dataset.sheets[si];
    const sheetTime = roles[si].role === "pre" ? "pre" : roles[si].role === "post" ? "post" : null;
    sheet.headers.forEach((header, ci) => {
      const vals = sheet.rows.map(r => r[ci]);
      const det = detectColumn(header, vals);
      const t = sheetTime ? { time: sheetTime, retrospective: false, pairKey: normKey(header) } : parseTime(header);
      const nums = vals.map(v => det.labelMap?.[String(v ?? "").trim()] ?? toNum(v)).filter(Number.isFinite).filter(v => !det.suggestMissing?.includes(String(v)));
      columns.push({
        key: `s${si}c${ci}`, sheet: si, index: ci, header: String(header), label: shortLabel(header, { keepTime: !!sheetTime && isLooseTime(header) }),
        role: det.role, scale: det.scale || null, labelMap: det.labelMap || null, labelSetId: det.labelSetId || null, labelAmbiguous: !!det.labelAmbiguous,
        options: det.options || null, delimiter: det.delimiter || null,
        // 헤더에 역문항 표시가 있으면 역채점 (예: "…지루했다(역문항)", "(R)")
        reverse: det.role === "likert" && REVERSE_RE.test(header), missingCodes: [], valueLabels: ["demographic", "single"].includes(det.role) && !det.yearKind ? sameAnswers(vals) : null,
        // 자동 판별이 찾은 결측 코드 후보(99·'잘 모르겠다' 등) — 자동 적용하지 않고 데이터 설정 화면에서 지정을 제안
        missingSuggest: det.suggestMissing?.length ? [...det.suggestMissing] : null,
        domain: gridParent(header), competency: null,
        time: ["likert", "nps", "numeric"].includes(det.role) && t ? t.time : null,
        pairKey: ["likert", "nps", "numeric"].includes(det.role) && t ? t.pairKey : null,
        retrospective: !!t?.retrospective,
        isOverall: det.role === "likert" && isOverallHeader(header),
        pii: !!det.pii, kpiIds: [],
        ...(det.constant !== undefined ? { constant: det.constant } : {}),
        probeKey: t?.pairKey ?? null, probeTime: t?.time ?? null,
        observedMax: nums.length ? Math.max(...nums) : undefined,
        observedTop: nums.length ? nums.filter(v => v === Math.max(...nums)).length / nums.length : undefined,
        ...(det.scaleFixed ? { scaleFixed: true } : {}),
        detected: { role: det.role, confidence: det.confidence, reason: det.reason, yearKind: det.yearKind || null, binary: !!det.binary, ...(codesOnly(det, header, vals) ? { codesOnly: true } : {}) },
        yearScheme: det.yearKind ? DEFAULT_YEAR_SCHEME[det.yearKind] : null,
        yearRefYear: null, // null = REF_YEAR(현재 연도) 사용
      });
    });
  });
  // "다음 장소가 얼마나 안전하다고 느끼십니까? - 화장실"처럼 앞부분이 같은 척도 문항이 셋 이상이면 뒷부분을 이름으로 쓴다(잘리면 이름이 모두 같아진다)
  const split = c => (c.role === "likert" && !c.domain ? c.header.match(/^(.{8,}?)\s+[-–:]\s+(.{1,60})$/s) || c.header.match(/^(.{5,}?[?？])\s*[.:]\s*(.{1,60})$/s) || c.header.match(/^(.{5,}?(?:주십시오|주세요|보세요|하세요|하십시오))\s*[.>:]+\s*(.{2,200})$/s) || c.header.match(/^([^.]{2,20}(?:만족도|평가))\.\s*(\D.{1,60})$/s) || c.header.match(/^(.{8,}?[?？])\s*\(([^()]{4,80})\)\s*$/s) : null), stems = new Map();
  columns.forEach(c => { const m = split(c); if (m) { const stem = shortLabel(m[1]); stems.set(stem, [...(stems.get(stem) || []), [c, m[2]]]); } });
  for (const [stem, list] of stems) if (list.length >= 3) list.forEach(([c, row]) => { c.label = shortLabel(row); // '생각을 표시하여 주십시오'처럼 답하는 방법만 적은 앞부분은 영역 이름으로 쓰지 않는다
    if (!/(세요|십시오)\s*[.!]?$/.test(stem)) c.domain = stem; });
  // '사전 안내가 충분했다'처럼 시점 표시로 보기 어렵고 짝도 없는 문항은 보통 문항으로 되돌린다('사전_…'처럼 표시가 분명한 문항은 그대로)
  if (responseSheets.length === 1) {
    columns.filter(c => c.probeKey && isLooseTime(c.header) && !columns.some(o => o.probeKey === c.probeKey && o.probeTime !== c.probeTime)).forEach(c => {
      c.time = null; c.pairKey = null; c.retrospective = false; c.probeKey = null;
      c.label = shortLabel(c.header, { keepTime: true });
    });
  }
  markRanks(columns, dataset);
  alignPairRoles(columns, dataset);
  adoptConstantItems(columns);
  harmonizeScales(columns);
  harmonizePairScales(columns);
  harmonizeLabelScales(columns, dataset);
  markGuessedScales(columns);
  setDirections(columns, dataset);

  // 응답 방법 안내를 뺀 이름이 다른 문항과 같아지면 원래 이름을 쓴다
  const tidy = new Map(columns.map(c => [c, tidyLabel(c.label, c.role)])), place = (c, s) => `${c.sheet}|${c.time}|${s}`, uses = new Map();
  columns.forEach(c => { const k = place(c, tidy.get(c)); uses.set(k, (uses.get(k) || 0) + 1); });
  columns.forEach(c => { if (uses.get(place(c, tidy.get(c))) === 1) c.label = tidy.get(c); });

  // 사전/사후 시트는 동일 문항명(pairKey)끼리 짝, 척도가 아닌 열도 sheet 기준으로 구분
  const design = inferDesign(columns, responseSheets.length);
  // 영역: 그리드 상위 질문이 없으면 null (직원이 지정)
  const domains = [...new Set(columns.map(c => c.domain).filter(Boolean))].map((name, i) => ({ id: `D${i + 1}`, name }));
  columns.forEach(c => { if (c.domain) c.domain = domains.find(d => d.name === c.domain).id; });

  // ID 열 (사전/사후 매칭용)
  // 여러 개면 중복이 적은 열을 우선한다
  const uniqueRatio = c => { const v = dataset.sheets[c.sheet].rows.map(r => r[c.index]).filter(x => !isBlank(x)).map(String); return v.length ? new Set(v).size / v.length : 0; };
  const idCols = responseSheets.map(si => {
    const ids = columns.filter(c => c.sheet === si && c.role === "id");
    return (ids.find(c => uniqueRatio(c) >= 0.9) || ids[0])?.key || null;
  });

  // 자동 판별 원본값 스냅샷 — 문항 설정 화면의 열별 '자동으로 되돌리기'에서 기준으로 사용(영역은 그 사이 이름이 바뀔 수 있어 id 대신 이름으로 저장)
  columns.forEach(c => {
    c.auto = {
      label: c.label, role: c.role, scale: c.scale ? { ...c.scale } : null,
      labelMap: c.labelMap ? { ...c.labelMap } : null, labelSetId: c.labelSetId, labelAmbiguous: c.labelAmbiguous,
      reverse: c.reverse, domainName: c.domain ? domains.find(d => d.id === c.domain)?.name ?? null : null,
      time: c.time, isOverall: c.isOverall, yearScheme: c.yearScheme, yearRefYear: c.yearRefYear,
      scaleGuessed: !!c.scaleGuessed,
    };
    ["observedMax", "observedTop", "scaleFixed", "scaleDoubt", "constant", "probeKey", "probeTime", "scaleGuessed"].forEach(k => delete c[k]);
  });

  return {
    version: CODEBOOK_VERSION,
    fileName: dataset.fileName,
    headersHash: hash(dataset.sheets.map(s => s.headers.join("")).join("")),
    sheets: roles, responseSheets, design,
    columns, domains,
    pairing: { idKeys: idCols, compositeKeys: [], confirmed: {} },
  };
}

function inferDesign(columns, nSheets) {
  if (nSheets === 2) return "prepost-sheets";
  const pre = new Set(columns.filter(c => c.time === "pre").map(c => c.pairKey));
  const post = columns.filter(c => c.time === "post" && pre.has(c.pairKey));
  if (!post.length) {
    columns.forEach(c => { c.time = null; c.pairKey = null; c.retrospective = false; });
    return "single";
  }
  return columns.some(c => c.retrospective && c.time) ? "retrospective" : "prepost-wide";
}

export const DESIGN_LABELS = {
  single: "단일 시점 조사",
  "prepost-wide": "사전·사후 (한 시트, 동일 응답자)",
  "prepost-sheets": "사전·사후 (시트 분리, ID 매칭)",
  retrospective: "회고식 사전·사후 (사후 시점에 이전/현재 응답)",
};

/** 사전·사후 문항 짝 목록 */
export function pairsOf(codebook) {
  const cols = codebook.columns.filter(c => ["likert", "nps", "numeric"].includes(c.role) && c.time);
  const pre = cols.filter(c => c.time === "pre");
  return pre.map(p => {
    const q = cols.find(c => c.time === "post" && c.pairKey === p.pairKey);
    return q ? { pairKey: p.pairKey, label: q.label || p.label, pre: p.key, post: q.key, domain: q.domain || p.domain } : null;
  }).filter(Boolean);
}

/** 만족도 등 단일 시점 척도 문항 (사전·사후 짝 문항은 성과 변화 분석으로 분리) */
export function scaleColumns(codebook) {
  const paired = new Set(codebook.design === "single" ? [] : pairsOf(codebook).flatMap(p => [p.pre, p.post]));
  return codebook.columns.filter(c => c.role === "likert" && !paired.has(c.key) && c.time !== "pre");
}

/** 5점 척도의 가운데 세 보기일 수도 있는 3점 척도인가 */
export const isThree = c => c.scale?.max - c.scale?.min === 2;

/** 코드북 검사 — 직원에게 보여줄 경고 */
export function lintCodebook(codebook) {
  const warn = [];
  const cols = codebook.columns;
  if (!cols.some(c => c.role === "likert" || c.role === "nps")) warn.push({ level: "error", msg: "척도 문항이 없습니다. 열 역할을 확인하세요." });
  cols.filter(c => c.role === "likert" && (!c.scale || c.scale.max <= c.scale.min)).forEach(c => warn.push({ level: "error", msg: `'${c.label}' 척도 범위가 올바르지 않습니다.` }));
  cols.filter(c => c.detected && c.detected.confidence < 0.6 && c.role === c.detected.role).forEach(c => warn.push({ level: "info", msg: `'${c.label}' 역할 판별이 불확실합니다 (${c.detected.reason}).` }));
  if (codebook.design === "prepost-sheets" && codebook.pairing.idKeys.some(k => !k) && !codebook.pairing.compositeKeys.length) {
    warn.push({ level: "warn", msg: "사전·사후 시트를 연결할 ID 열이 없습니다. ID 또는 이름+연락처 뒷자리 열을 지정하세요." });
  }
  if (codebook.design !== "single" && !pairsOf(codebook).length) warn.push({ level: "warn", msg: "사전·사후로 짝지어진 문항이 없습니다." });
  const hidden = (codebook.responseSheets || []).map(i => codebook.sheets?.[i]).filter(s => s?.hidden);
  if (hidden.length) warn.push({ level: "warn", code: "hidden-sheet", msg: `엑셀에서 숨겨 둔 시트(${hidden.map(s => `'${s.name}'`).join(", ")})를 응답으로 읽었습니다. 지난 자료나 연습용 시트가 아닌지 확인하세요.` });
  const recoded = cols.filter(c => c.role === "likert" && !c.reverse && /역\s*코딩|reverse[\s_-]*coded|recoded/i.test(c.header));
  if (recoded.length) warn.push({ level: "info", code: "recoded-header", msg: `제목에 '역코딩'이 적힌 문항 ${recoded.length}개(${recoded.slice(0, 3).map(c => c.label).join(", ")}${recoded.length > 3 ? " 등" : ""}): 파일의 점수가 이미 뒤집힌 값으로 보고 그대로 썼습니다. 아직 뒤집지 않은 값이면 그 문항의 '점수 방향 반대로'를 켜세요.` });
  const names = list => { const all = [...new Set(list.map(c => c.label))]; return `${all.slice(0, 3).map(x => `'${x}'`).join(", ")}${all.length > 3 ? " 등" : ""}`; }, dir = (d, rev) => cols.filter(c => c.role === "likert" && c.detected?.direction === d && !!c.reverse === rev);
  const neg = dir("negative", true), negOff = dir("negative", false), best = dir("best-first", true), odd = dir("conflict", false);
  if (neg.length) warn.push({ level: "warn", code: "negative-item", msg: `부정적으로 묻는 문항 ${neg.length}개(${names(neg)})는 점수가 높을수록 좋은 뜻이 되도록 점수를 뒤집었습니다. 뒤집지 않으려면 그 문항의 '점수 방향 반대로'를 끄세요.` });
  if (best.length) warn.push({ level: "warn", code: "best-first", msg: `제목에 1점이 가장 좋은 답이라고 적힌 문항 ${best.length}개(${names(best)})는 점수를 뒤집었습니다. 파일의 점수가 이미 뒤집힌 값이면 '점수 방향 반대로'를 끄세요.` });
  if (negOff.length) warn.push({ level: "info", code: "negative-off", msg: `부정적으로 묻는 문항 ${negOff.length}개(${names(negOff)})를 뒤집지 않고 썼습니다. 점수가 높을수록 좋지 않은 뜻이면 '점수 방향 반대로'를 켜세요.` });
  if (odd.length) warn.push({ level: "warn", code: "direction-conflict", msg: `문항 ${odd.length}개(${names(odd)})는 부정적으로 묻는 말인데 다른 문항과 점수가 같이 오르내립니다. 이미 뒤집어 둔 점수로 보고 그대로 썼으니 원래 설문지를 확인하세요.` });
  const coded = cols.filter(c => ["demographic", "single", "multi"].includes(c.role) && c.detected?.codesOnly);
  if (coded.length) warn.push({ level: "warn", code: "codes-only", msg: `보기가 번호로만 적힌 문항 ${coded.length}개(${names(coded)}): 보고서에도 번호로 나옵니다. 원본 파일에서 번호를 보기 이름으로 바꾼 뒤 다시 불러오세요.` });
  const bare = cols.filter(c => c.role !== "ignore" && /^\s*\d+\s*$/.test(c.label));
  if (bare.length) warn.push({ level: "warn", code: "number-header", msg: `제목이 번호뿐인 문항 ${bare.length}개(${names(bare)}): 문항 이름을 질문 내용으로 고치세요.` });
  const opp = dir("opposite", false).filter(c => !c.checked);
  if (opp.length) warn.push({ level: "warn", code: "direction-opposite", msg: `문항 ${opp.length}개(${names(opp)})는 다른 문항의 점수가 높을수록 낮습니다. 부정적으로 묻는 문항이면 '점수 방향 반대로'를 켜세요. 지금은 파일의 점수를 그대로 썼습니다.` });
  const three = cols.filter(c => c.role === "likert" && c.labelAmbiguous && isThree(c));
  if (three.length) warn.push({ level: "warn", code: "three-point", msg: `보기가 세 가지만 나온 문항 ${three.length}개(${names(three)})는 3점 척도로 계산했습니다. 설문지에 '매우 만족'처럼 더 센 보기가 있으면 척도 범위의 큰 쪽을 5로 바꾸세요.` });
  const amb = cols.filter(c => c.role === "likert" && c.labelAmbiguous && !isThree(c));
  if (amb.length) warn.push({ level: "warn", msg: `'보통' 응답이 없어 4점/5점 척도가 불분명한 문항 ${amb.length}개(${amb.slice(0, 3).map(c => c.label).join(", ")}${amb.length > 3 ? " 등" : ""}): 설문지의 보기 수를 확인하고 필요하면 척도 범위와 '보기 점수'를 고치세요.` });
  // 직원이 범위를 고친 문항(자동 추정값과 다름)은 확인된 것으로 보고 빼 준다
  const guessed = cols.filter(c => c.role === "likert" && c.auto?.scaleGuessed && c.scale && c.scale.min === c.auto.scale?.min && c.scale.max === c.auto.scale?.max);
  if (guessed.length) warn.push({ level: "warn", code: "scale-guessed", msg: `숫자 응답만 보고 척도 범위를 추정한 문항 ${guessed.length}개(${guessed.slice(0, 3).map(c => `${c.label} ${c.scale.min}~${c.scale.max}점`).join(", ")}${guessed.length > 3 ? " 등" : ""}): 100점 환산이 달라질 수 있으니 설문지의 최저·최고점을 확인하세요.` });
  const pii = cols.filter(c => c.pii);
  if (pii.length) warn.push({ level: "info", msg: `개인정보 추정 열 ${pii.length}개(${pii.map(c => c.label).join(", ")})는 분석에서 제외되며 화면에 마스킹됩니다.` });
  return warn;
}

/** 이전 버전에서 주관식·응답자 특성으로 읽어 저장한 문항 중 지금 기준으로는 보기를 고르는 문항인 것 (직접 역할을 고친 문항은 제외) */
export function choiceSuggestions(dataset, codebook) {
  // 순위로 답한 문항을 점수나 응답자 특성으로 읽어 저장한 경우
  const auto = c => c.auto?.role === c.role || c.autoWas === c.role;
  const ranked = ranksIn(codebook.columns.filter(c => codebook.responseSheets?.includes(c.sheet) && dataset.sheets[c.sheet]), dataset)
    .flatMap(g => g.columns).filter(c => c.role !== "single" && auto(c)).map(c => ({ key: c.key, label: c.label, from: c.role, role: "single" }));
  const seen = new Set(ranked.map(x => x.key));
  return ranked.concat(codebook.columns.filter(c => ["text", "demographic"].includes(c.role) && (c.auto?.role === c.role || c.autoWas === c.role) && codebook.responseSheets?.includes(c.sheet) && dataset.sheets[c.sheet])
    .map(c => ({ key: c.key, label: c.label, from: c.role, ...detectColumn(c.header, rawColumn(dataset, c)) })).filter(d => ["single", "multi"].includes(d.role)).map(({ key, label, from, role, options, delimiter }) => ({ key, label, from, role, options: options || null, delimiter: delimiter || null }))).filter((x, i) => i < ranked.length || !seen.has(x.key));
}

/**
 * 이전 버전에서 읽지 못한 말로 된 보기를 지금은 점수로 읽을 수 있는 문항. 직접 고친 역할·범위는 넣지 않는다
 * what: "role"(비율 → 점수) | "scale"(척도 범위가 달라짐) | "labels"(점수가 비어 있던 보기를 채움)
 */
export function scaleSuggestions(codebook) {
  const kind = c => {
    const a = c.auto;
    if (a?.role !== "likert" || !a.labelSetId || !a.labelMap) return null;
    if (["single", "demographic", "text"].includes(c.role)) return c.autoWas === c.role ? "role" : null;
    if (c.role !== "likert" || !c.scale || !a.scale) return null;
    if (c.scale.min !== a.scale.min || c.scale.max !== a.scale.max) return c.scaleWas === `${c.scale.min}-${c.scale.max}` ? "scale" : null;
    const skip = new Set((c.missingCodes || []).map(String));
    return Object.keys(a.labelMap).some(k => c.labelMap?.[k] === undefined && !skip.has(k)) ? "labels" : null;
  };
  return codebook.columns.map(c => ({ key: c.key, label: c.label, what: kind(c) })).filter(x => x.what);
}
export function applyScaleSuggestion(c, what) {
  const a = c.auto;
  c.labelMap = what === "labels" ? { ...a.labelMap, ...(c.labelMap || {}) } : { ...a.labelMap };
  if (what === "labels") return;
  c.scale = { ...a.scale }; c.labelSetId = a.labelSetId; c.labelAmbiguous = a.labelAmbiguous;
  if (what === "role") { c.role = "likert"; c.reverse = a.reverse; c.isOverall = a.isOverall; }
  delete c.autoWas; delete c.scaleWas;
}

/** 원자료 열 값 */
export function rawColumn(dataset, col) {
  return dataset.sheets[col.sheet].rows.map(r => (r[col.index] === undefined ? null : r[col.index]));
}

/**
 * 저장된 코드북을 새 데이터셋에 적용. 헤더가 똑같은 열을 먼저 잇고, 남은 열은 문항 번호·띄어쓰기·문장부호만 다르면 잇는다
 * (양쪽에서 하나씩만 맞을 때). carry=true 는 '같은 설문, 새 자료'로 이어받는 경우
 */
export function applySavedCodebook(saved, dataset, { carry = false } = {}) {
  const fresh = buildCodebook(dataset);
  const byHeader = new Map(), keyMap = {};
  for (const c of saved.columns) {
    const ref = `${saved.sheets[c.sheet]?.role}|${c.header}`;
    byHeader.set(ref, byHeader.has(ref) ? null : c);
  }
  const roleOf = (cb, c) => cb.sheets[c.sheet]?.role;
  const pick = new Map(fresh.columns.map(c => [c.key, byHeader.get(`${roleOf(fresh, c)}|${c.header}`)]).filter(([, s]) => s));
  const looseIndex = (cb, skip) => {
    const m = new Map();
    for (const c of cb.columns) if (!skip.has(c.key) && normKey(c.header)) { const ref = `${roleOf(cb, c)}|${normKey(c.header)}`; m.set(ref, m.has(ref) ? null : c); }
    return m;
  };
  const savedLoose = looseIndex(saved, new Set([...pick.values()].map(s => s.key)));
  for (const [ref, c] of looseIndex(fresh, pick)) if (c && savedLoose.get(ref)) pick.set(c.key, savedLoose.get(ref));
  // 지난 영역 목록을 쓰되, 이어지지 않은 새 열이 가진 영역은 이름으로 찾아 맞춘다(번호가 겹쳐 엉뚱한 영역에 들어가지 않게)
  const domains = (saved.domains || []).map(d => ({ ...d }));
  const domainFor = id => {
    const name = fresh.domains.find(d => d.id === id)?.name;
    if (!name) return null;
    let d = domains.find(x => x.name === name);
    if (!d) { let n = domains.length + 1; while (domains.some(x => x.id === `D${n}`)) n++; domains.push(d = { id: `D${n}`, name }); }
    return d.id;
  };
  fresh.columns = fresh.columns.map(c => {
    const s = pick.get(c.key);
    if (!s) return saved.domains && c.domain ? { ...c, domain: domainFor(c.domain) } : c;
    keyMap[s.key] = c.key;
    return mergeColumn(s, c, { carry });
  });
  if (saved.domains) fresh.domains = domains;
  if (saved.evaluationPurposes) fresh.evaluationPurposes = [...saved.evaluationPurposes];
  if (saved.instrument) fresh.instrument = structuredClone(saved.instrument);
  if (saved.improvements) fresh.improvements = structuredClone(saved.improvements);
  if (saved.textThemes) fresh.textThemes = structuredClone(saved.textThemes);
  if (saved.textReview && typeof saved.textReview === "object") fresh.textReview = Object.fromEntries(Object.entries(saved.textReview).filter(([k]) => keyMap[k]).map(([k, v]) => [keyMap[k], structuredClone(v)]));
  if (saved.calculationNotice) fresh.calculationNotice = saved.calculationNotice;
  if (saved.batch) fresh.batch = saved.batch;
  // 응답 시트 수가 달라졌으면(사전·사후 두 시트 ↔ 한 시트) 지난 조사 방식을 쓸 수 없다
  if (saved.design && (saved.responseSheets?.length ?? fresh.responseSheets.length) === fresh.responseSheets.length) fresh.design = saved.design;
  fresh.pairing = restorePairing(saved, fresh, keyMap, dataset);
  return { codebook: fresh, matched: pick.size, total: fresh.columns.length, keyMap };
}

/** 저장된 응답자 매칭 설정(ID 열·조합 키·직접 확정한 짝)을 새 열 키로 옮긴다 */
function restorePairing(saved, fresh, keyMap, dataset) {
  const old = saved.pairing;
  if (!old) return fresh.pairing;
  const pairing = {
    ...fresh.pairing,
    idKeys: fresh.pairing.idKeys.map((k, i) => keyMap[old.idKeys?.[i]] || k),
    compositeKeys: (old.compositeKeys || []).map(c => ({ ...c, pre: keyMap[c.pre], post: keyMap[c.post] })).filter(c => c.pre && c.post),
  };
  // 확정한 짝은 행 번호로 저장되므로 같은 파일이고 지금도 유사 ID 후보인 짝만 되살린다(다른 응답자끼리 이어지지 않도록)
  const confirmed = Object.entries(old.confirmed || {});
  if (confirmed.length && fresh.design === "prepost-sheets" && saved.fileName === dataset.fileName && saved.headersHash === fresh.headersHash) {
    const cands = new Set(matchPrePost(dataset, { ...fresh, pairing }).candidates.map(c => `${c.pre}|${c.post}`));
    pairing.confirmed = Object.fromEntries(confirmed.filter(([a, b]) => cands.has(`${a}|${b}`)));
  }
  return pairing;
}

export const isBlankRow = row => row.every(isBlank);
