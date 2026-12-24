// 보고서 블록 → HTML (편집 미리보기·대시보드·인쇄·클립보드 공용, 순수 문자열 생성)
import { esc } from "../core/util.js";
import { chartSvg } from "./model.js";
import { parseInline, stripInlineMarks } from "./inline-marks.js";

const SYM = { 1: "□", 2: "○", 3: "-", 4: "·" };

function runHtml(r) {
  let html = esc(r.text).replace(/\n/g, "<br>");
  if (r.italic) html = `<em>${html}</em>`;
  if (r.bold) html = `<strong>${html}</strong>`;
  if (r.underline) html = `<u>${html}</u>`;
  if (r.strike) html = `<s>${html}</s>`;
  if (r.color) html = `<span style="color:${esc(r.color)}">${html}</span>`;
  return html;
}
export const inlineHtml = t => parseInline(t).map(runHtml).join("");

function editableText(it, editable) {
  const { key, text, edited, stale, auto } = it;
  if (!editable || !key) return `<span class="r-txt">${inlineHtml(text)}</span>`;
  return `<span class="r-txt" contenteditable="true" spellcheck="false" data-edit="${esc(key)}" data-raw="${esc(text)}" data-auto="${esc(auto ?? text)}">${inlineHtml(text)}</span>` +
    (stale ? `<span class="r-stale no-print" data-tip="${esc(`직접 고친 뒤 분석 결과(근거 수치)가 바뀌었습니다. 새 자동 문장: ${stripInlineMarks(auto).replace(/\n/g, " ")}`)}">근거 변경</span>` : "") +
    `<span class="r-tools">${edited ? `<button class="r-tool" data-act="reset-item" data-key="${esc(key)}" title="자동 문장으로 되돌리기" aria-label="자동 문장으로 되돌리기">↺</button>` : ""}<button class="r-tool" data-act="hide-item" data-key="${esc(key)}" title="이 문장 빼기" aria-label="이 문장 빼기">✕</button></span>`;
}

function cellHtml(cell, tag, columns, c) {
  const o = typeof cell === "object" && cell !== null ? cell : { text: cell };
  const cls = [o.shade ? `sh-${o.shade}` : "", o.bold ? "b" : "", `al-${(o.align || (tag === "th" ? "CENTER" : columns[c]?.align || "CENTER")).toLowerCase()}`].filter(Boolean).join(" ");
  return `<${tag}${o.colSpan > 1 ? ` colspan="${o.colSpan}"` : ""}${o.rowSpan > 1 ? ` rowspan="${o.rowSpan}"` : ""} class="${cls}">${inlineHtml(o.text)}</${tag}>`;
}

function tableHtml(b) {
  const hr = b.headerRows ?? 1;
  const occupied = [];
  const body = b.rows.map((row, r) => {
    let c = 0;
    const cells = row.map(cell => {
      occupied[r] ||= [];
      while (occupied[r][c]) c++;
      const o = typeof cell === "object" && cell !== null ? cell : {};
      for (let i = r; i < r + (o.rowSpan || 1); i++) { occupied[i] ||= []; for (let j = c; j < c + (o.colSpan || 1); j++) occupied[i][j] = true; }
      const html = cellHtml(cell, r < hr ? "th" : "td", b.columns, c);
      c += o.colSpan || 1;
      return html;
    }).join("");
    return `<tr>${cells}</tr>`;
  }).join("");
  const wsum = b.columns.reduce((s, c) => s + (c.weight || 1), 0);
  const cols = b.columns.map(c => `<col style="width:${((c.weight || 1) / wsum * 100).toFixed(2)}%">`).join("");
  return `<div class="r-cap">${esc(b.display)}</div>${b.unit ? `<div class="r-unit">${esc(b.unit)}</div>` : ""}` +
    `<div class="r-tblwrap"><table class="r-tbl${b.compact ? " compact" : ""}" aria-label="${esc(b.display)}"><colgroup>${cols}</colgroup>${body}</table></div>` +
    (b.notes || []).map(n => `<div class="r-note">${inlineHtml(n)}</div>`).join("");
}

/** 상단 표제부(공문서 붙임 서식) 미리보기 — HWPX writer.js 의 titleBlock() 과 같은 모양(붙임 칸은 항상 HY헤드라인M) */
export function titleBlockHtml(text) {
  return `<div class="r-titleblock" aria-hidden="true"><span class="r-tb-label">붙임</span><span class="r-tb-title">${esc(text)}</span></div>`;
}

/**
 * @param {object[]} blocks  finalizeBlocks 결과
 * @param {{editable?:boolean, figureHtml?:(b)=>string, theme?:'light'|'dark', headingBase?:number}} opts
 *   theme: 화면 표시용 차트 테마(보고서·HWPX는 항상 light)
 *   headingBase: 제목(title) 블록의 h 단계(기본 1=h1, 장 h2, 절 h3) — 이 함수 출력이 그 자체로 페이지의
 *   주된 내용일 때만 1을 쓴다. 이미 그 위에 페이지 자체의 h1(예: dash.js "분석 결과")이 있는 자리에 끼워
 *   넣을 때는 2를 넘겨, 화면 낭독기의 제목 탐색에서 h1 이 페이지마다 하나만 있고 순서대로 내려가게 한다.
 */
export function blocksToHtml(blocks, { editable = false, figureHtml = null, theme = "light", headingBase = 1 } = {}) {
  let chIdx = 0; // 장(레벨1 제목) 순번 — 보고서 화면 도구모음의 "장 이동"이 같은 순번의 id로 이동
  // 제목 단계(level 0=제목, 1=장, 2=절)를 건너뛰지 않게, 바로 위 제목 다음 단계의 h 를 쓴다(장 없이 절만 있는 요약, 제목 없이 장부터 시작하는 분석 결과 탭)
  const depth = [];
  const hTag = level => {
    depth.length = Math.min(depth.length, level);
    const above = depth.filter(Boolean).at(-1);
    depth[level] = above ? above + 1 : headingBase;
    return `h${Math.min(6, depth[level])}`;
  };
  return blocks.map(b => {
    switch (b.type) {
      case "title": { const t = hTag(0); return `<${t} class="r-title">${esc(b.text)}</${t}>${b.subtitle ? `<p class="r-sub">${esc(b.subtitle)}</p>` : ""}`; }
      case "heading": { const t = hTag(b.level === 1 ? 1 : 2); return b.level === 1 ? `<${t} class="r-h1" id="r-ch-${chIdx++}">${esc(b.display)}</${t}>` : `<${t} class="r-h2">${esc(b.display)}</${t}>`; }
      case "bullets": return b.items.map(it => `<p class="r-b r-b${it.level}${it.edited ? " edited" : ""}"><span class="r-sym">${SYM[it.level]}</span>${editableText(it, editable)}</p>`).join("");
      case "box": return `<div class="r-box">${b.lines.map(l => `<p class="r-boxline${l.edited ? " edited" : ""}">${editableText(l, editable)}</p>`).join("")}</div>`;
      case "paragraph": return `<p class="r-p${b.style === "note" ? " r-note" : ""}">${editableText(b, editable)}</p>`;
      case "table": return tableHtml(b);
      case "figure": {
        let inner;
        try { inner = figureHtml ? figureHtml(b) : chartSvg(theme === "light" ? b.chart : { ...b.chart, opts: { ...(b.chart.opts || {}), theme } }).svg; } catch (e) { inner = `<div class="r-err">차트 오류: ${esc(e.message)}</div>`; }
        return `<figure class="r-fig">${inner}<figcaption>${esc(b.display)}</figcaption>${(b.notes || []).map(n => `<div class="r-note c">${inlineHtml(n)}</div>`).join("")}</figure>`;
      }
      case "pageBreak": return `<div class="r-pb" aria-hidden="true"></div>`;
      default: return "";
    }
  }).join("\n");
}

/** 장(Ⅰ, Ⅱ …) 단위로 블록 나누기 */
export function splitChapters(blocks) {
  const chapters = [];
  let cur = { title: "요약", key: "summary", blocks: [] };
  blocks.forEach(b => {
    if (b.type === "heading" && b.level === 1) { chapters.push(cur); cur = { title: b.text, display: b.display, key: b.text, blocks: [b] }; }
    else cur.blocks.push(b);
  });
  chapters.push(cur);
  return chapters.filter(c => c.blocks.length);
}
