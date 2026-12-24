// 코드북: 열 역할·척도·영역·사전사후 짝·성과지표 연결 — 모든 분석의 기준
import { mergeColumn } from "./carry.js";
import { detectColumn, adoptConstantItems, REVERSE_RE, harmonizeScales, harmonizePairScales, markGuessedScales, isLooseTime, parseTime, shortLabel, gridParent, isOverallHeader, normKey } from "./detect.js";
import { LABEL_SETS, matchLabelSet, mapWithSet } from "./label-sets.js";
import { DEFAULT_YEAR_SCHEME } from "./year-bucket.js";
import { matchPrePost } from "./prepost.js";
import { isBlank, hash, toNum } from "../core/util.js";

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
    const valuesOf = c => dataset.sheets[c.sheet].rows.map(r => r[c.index]).filter(v => !isBlank(v));
    const union = matchLabelSet(group.flatMap(valuesOf), 0.8, LABEL_SETS.filter(s => s.family === fam));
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
        reverse: det.role === "likert" && REVERSE_RE.test(header), missingCodes: [], valueLabels: null,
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
        detected: { role: det.role, confidence: det.confidence, reason: det.reason, yearKind: det.yearKind || null, binary: !!det.binary },
        yearScheme: det.yearKind ? DEFAULT_YEAR_SCHEME[det.yearKind] : null,
        yearRefYear: null, // null = REF_YEAR(현재 연도) 사용
      });
    });
  });
  // '사전 안내가 충분했다'처럼 시점 표시로 보기 어렵고 짝도 없는 문항은 보통 문항으로 되돌린다('사전_…'처럼 표시가 분명한 문항은 그대로)
  if (responseSheets.length === 1) {
    columns.filter(c => c.probeKey && isLooseTime(c.header) && !columns.some(o => o.probeKey === c.probeKey && o.probeTime !== c.probeTime)).forEach(c => {
      c.time = null; c.pairKey = null; c.retrospective = false; c.probeKey = null;
      c.label = shortLabel(c.header, { keepTime: true });
    });
  }
  alignPairRoles(columns, dataset);
  adoptConstantItems(columns);
  harmonizeScales(columns);
  harmonizePairScales(columns);
  harmonizeLabelScales(columns, dataset);
  markGuessedScales(columns);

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
    ["observedMax", "constant", "probeKey", "probeTime", "scaleGuessed"].forEach(k => delete c[k]);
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
  const amb = cols.filter(c => c.role === "likert" && c.labelAmbiguous);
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
  return codebook.columns.filter(c => ["text", "demographic"].includes(c.role) && (c.auto?.role === c.role || c.autoWas === c.role) && codebook.responseSheets?.includes(c.sheet) && dataset.sheets[c.sheet])
    .map(c => ({ key: c.key, label: c.label, from: c.role, ...detectColumn(c.header, rawColumn(dataset, c)) })).filter(d => ["single", "multi"].includes(d.role)).map(({ key, label, from, role, options, delimiter }) => ({ key, label, from, role, options: options || null, delimiter: delimiter || null }));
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
