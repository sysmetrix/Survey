// 자동 생성 슬라이드 → 자유배치 요소 배열. '자유배치로 바꾸기'의 초깃값이자 PPTX 내보내기의 배치 원본.
// css/present.css 의 치수(여백 4.2%/5.2%, hero 33%, 곁다리 27%, 카드 여백·글자 크기)를 그대로 옮겨 적은 값이라,
// 그 CSS 가 바뀌면 여기도 함께 손봐야 함(tests/present/detach.test.js 가 대표 값을 고정해 드리프트를 잡아냄).
// 계산은 모두 cqw(슬라이드 폭의 1%) 단위로 하고, 요소로 만들 때만 저장 단위(폭·높이 각각의 백분율)로 바꿈.
// 글자 줄 수는 어림으로 재서 상자 높이와 다음 요소 위치를 정함 — 긴 제목이 아래 글과 겹치지 않게.
import { parseInline, literal } from "../../report/inline-marks.js";
import { fieldText, statField } from "./keys.js";
import { textWidth, wrap } from "../../charts/svg.js";
import { maskPII } from "../../core/util.js";

let seq = 0;
const newId = () => `el${Date.now().toString(36)}${(seq++).toString(36)}`;

const SLIDE_H = 56.25, V = 100 / SLIDE_H; // 16:9 — 높이 56.25cqw, cqw → 높이 백분율
const PAD_X = 5.2, PAD_Y = 4.2, FULL_W = 100 - PAD_X * 2, GAP = 2.6; // .slide padding · .s-body gap
const FOOT_Y = 51.7, BODY_BOTTOM = 50; // .s-foot 윗줄 · 본문이 끝나는 곳
const INK = "#0b0b0b", MUTED = "#6f6d68", SOFT = "#f4f4f1", LINE = "#e6e5df", BRAND = "#3B5A7A";
const EYEBROW = "#4A7298"; // BRAND 보다 조금 밝게 — 어두운 무대의 자유배치 슬라이드에서도 읽히도록
const SAFETY = 1.07; // 받는 PC 의 글꼴이 화면 글꼴보다 넓을 때를 위한 여유
const LH = { text: 1.3, richtext: 1.35 }; // .s-el-text / .s-el-richtext 줄간격
const TONE = { good: ["✓", "#0ca30c", "#ffffff"], warning: ["△", "#fab219", INK], critical: ["✕", "#d03b3b", "#ffffff"] };

const r3 = n => Math.round(n * 1000) / 1000;
const box = (x, y, w, h) => ({ id: newId(), x: r3(x), y: r3(y * V), w: r3(w), h: r3(h * V), rot: 0, z: 1 });
const textEl = ({ x, y, w, h, markup, fontSize, align = "left", weight = null, color = null, ...rest }) =>
  ({ ...box(x, y, w, h), kind: "text", markup: String(markup ?? ""), fontSize, align, weight, color, ...rest });
const shapeEl = ({ x, y, w, h, fill, shapeType = "rect", ...rest }) => ({ ...box(x, y, w, h), kind: "shape", shapeType, fill, stroke: null, strokeWidth: 0, ...rest });
const cardEl = (x, y, w, h) => shapeEl({ x, y, w, h, fill: SOFT, shapeType: "roundRect", radius: 12 });
const chartEl = ({ x, y, w, h, chart }) => ({ ...box(x, y, w, h), kind: "chart", chart });
const bulletsEl = ({ x, y, w, h, items, fontSize, color = null }) =>
  ({ ...box(x, y, w, h), kind: "richtext", blocks: items.map(text => ({ type: "bullet", text: String(text ?? "") })), fontSize, align: "left", color });

const plain = s => parseInline(String(s ?? "")).map(r => r.text).join("");
const lineCount = (s, w, fs) => plain(s).split("\n").reduce((n, l) => n + Math.max(1, wrap(l, w / SAFETY, fs, 99).length), 0);
const textH = (s, w, fs) => lineCount(s, w, fs) * LH.text * fs;
const bulletsH = (items, w, fs) => items.reduce((h, t) => h + lineCount(t, w - 2, fs) * LH.richtext * fs + fs / 2, 0);
/** 한 줄에 들어가도록 글자 크기를 줄임 */
const fitFont = (s, w, fs) => Math.min(fs, Math.floor(((w * fs) / (textWidth(plain(s), fs) * SAFETY || 1)) * 100) / 100);
/** 화면(.s-qgroup blockquote)처럼 정한 줄 수까지만 — 넘치면 말줄임 */
function clampLines(s, w, fs, max) {
  if (lineCount(s, w, fs) <= max) return s;
  let cut = s;
  while (cut.length > 1 && lineCount(`${cut}…`, w, fs) > max) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}
/** 상자 안 내용이 남은 높이를 넘지 않는 첫 번째 크기(모두 넘으면 가장 작은 것) */
const firstFit = (tries, height, avail) => tries.find(t => height(t) <= avail) ?? tries[tries.length - 1];
const centerY = (top, h) => top + Math.max(0, (BODY_BOTTOM - top - h) / 2);

function toneEls(tone, x, y, size) {
  if (!TONE[tone]) return [];
  const [glyph, fill, color] = TONE[tone];
  return [shapeEl({ x, y, w: size, h: size, fill, shapeType: "ellipse" }), textEl({ x, y, w: size, h: size, markup: glyph, fontSize: r3(size * 0.58), align: "center", weight: "bold", color, valign: "middle", lineHeight: 1 })];
}
function eyebrow(section, x, y) {
  if (!section) return [];
  section = literal(section);
  return [shapeEl({ x, y: y + 0.7, w: 2, h: 0.26, fill: EYEBROW }), textEl({ x: x + 2.8, y, w: 60, h: 1.7, markup: section, fontSize: 1.15, weight: "bold", color: EYEBROW })];
}
/** 머리글(장 이름·제목·부제) → 요소와 본문이 시작되는 높이 */
function head(s, t) {
  const out = eyebrow(s.section, PAD_X, PAD_Y);
  let y = PAD_Y + (s.section ? 2.6 : 0);
  const w = FULL_W * 0.94, title = t("title", s.title);
  const fs = firstFit([2.7, 2.3, 1.9, 1.6], f => textH(title, w, f), 7.2), th = textH(title, w, fs); // 세 줄부터 글자를 줄여 본문 자리를 지킴
  out.push(textEl({ x: PAD_X, y, w, h: th, markup: title, fontSize: fs, weight: "bold" }));
  y += th + 0.8;
  if (s.subtitle) {
    const sub = t("subtitle", s.subtitle), sh = textH(sub, FULL_W, 1.4);
    out.push(textEl({ x: PAD_X, y, w: FULL_W, h: sh, markup: sub, fontSize: 1.4, color: MUTED }));
    y += sh;
  }
  return { out, top: y + 2 };
}
/** 바닥글(출처 · 기관명 · 쪽 번호). 쪽 번호는 순서가 굳은 내보내기에서만 넣음 */
function foot(s, { org, index, total }) {
  const edge = s.type === "cover" || s.type === "end", out = [];
  const right = [literal(org), !edge && total ? `${index + 1} / ${total}` : ""].filter(Boolean).join(" · ");
  if (!edge) out.push(shapeEl({ x: PAD_X, y: FOOT_Y, w: FULL_W, h: 0.1, fill: LINE }));
  if (!edge && s.source) out.push(textEl({ x: PAD_X, y: FOOT_Y + 1.2, w: 64, h: 1.4, markup: clampLines(literal(s.source), 64, 0.95, 1), fontSize: 0.95, color: MUTED }));
  if (right) out.push(textEl({ x: 100 - PAD_X - 25, y: FOOT_Y + 1.2, w: 25, h: 1.4, markup: right, fontSize: 0.95, align: "right", color: MUTED }));
  return out;
}

function coverEls(s, t) {
  const x = 7, w = 58, title = t("title", s.title), sub = s.subtitle ? t("subtitle", s.subtitle) : "";
  const sh = sub ? textH(sub, w, 1.6) : 0;
  // 작은 이름표: 폭을 재어 줄을 나눔
  const chips = [], chipH = 2.7;
  let cx = 0, cy = 0;
  for (const c of (s.chips || []).map(literal)) {
    const cw = Math.min(w, textWidth(plain(c), 1.15) * SAFETY + 2.8);
    if (cx && cx + cw > w) { cx = 0; cy += chipH + 0.8; }
    chips.push({ c, x: cx, y: cy, w: cw });
    cx += cw + 0.8;
  }
  const rest = 3 + (sub ? 1.2 + sh : 0) + (chips.length ? 2.6 + cy + chipH : 0);
  const fs = firstFit([4.5, 3.8, 3.2, 2.7, 2.2, 1.8], f => textH(title, w, f), FOOT_Y - PAD_Y - rest);
  const th = textH(title, w, fs), h = rest + th;
  let y = Math.max(PAD_Y, (SLIDE_H - h) / 2);
  const out = [];
  [[7, 0.22], [12, 0.42], [17, 0.7], [23, 1]].forEach(([bh, opacity], i) =>
    out.push(shapeEl({ x: 93 - 17.8 + i * 4.8, y: SLIDE_H * 0.83 - bh, w: 3.4, h: bh, fill: BRAND, shapeType: "roundRect", radius: 6, opacity })));
  out.push(...eyebrow(s.section, x, y));
  y += 3;
  out.push(textEl({ x, y, w, h: th, markup: title, fontSize: fs, weight: "bold" }));
  y += th;
  if (sub) { y += 1.2; out.push(textEl({ x, y, w, h: sh, markup: sub, fontSize: 1.6, color: MUTED })); y += sh; }
  y += 2.6;
  for (const c of chips) out.push(textEl({ x: x + c.x, y: y + c.y, w: c.w, h: chipH, markup: c.c, fontSize: 1.15, align: "center", valign: "middle", color: "#52514e", fill: SOFT, radius: 13 }));
  return out;
}

function statsEls(s, t) {
  const { out, top } = head(s, t), n = s.stats.length || 1, gap = 1.6;
  const rows = n === 5 ? [3, 2] : n <= 4 ? [n] : Array.from({ length: Math.ceil(n / 3) }, (_, i) => Math.min(3, n - i * 3));
  const f0 = (st, i, part) => { const [k, old] = statField(st, i, part); return t(k, st[part] || "", old); };
  const cards = s.stats.map((st, i) => ({ st, label: f0(st, i, "label"), value: `${f0(st, i, "value")}${st.unit || ""}`, sub: f0(st, i, "sub") }));
  let i = 0;
  const laid = rows.map(k => { const w = (FULL_W - gap * (k - 1)) / k, cs = cards.slice(i, (i += k)); return { w, cs, subH: Math.max(1.5, ...cs.map(c => textH(c.sub, w - 4.4 - (TONE[c.st.tone] ? 2 : 0), 1.1))) }; });
  const total = f => laid.reduce((h, r) => h + f.pad * 2 + 1.7 + 0.7 + f.fs * 1.3 + 0.5 + r.subH, 0) + gap * (laid.length - 1);
  const f = firstFit([{ fs: 5, pad: 2 }, { fs: 3.8, pad: 1.4 }, { fs: 2.8, pad: 1 }], total, BODY_BOTTOM - top);
  let y = centerY(top, total(f));
  for (const r of laid) {
    const h = f.pad * 2 + 1.7 + 0.7 + f.fs * 1.3 + 0.5 + r.subH;
    r.cs.forEach((c, k) => {
      const x = PAD_X + k * (r.w + gap), ix = x + 2.2, iw = r.w - 4.4, tone = TONE[c.st.tone] ? 2 : 0, lfs = Math.max(1, fitFont(c.label, iw, 1.3));
      let cy = y + f.pad;
      out.push(cardEl(x, y, r.w, h), textEl({ x: ix, y: cy, w: iw, h: 1.7, markup: clampLines(c.label, iw, lfs, 1), fontSize: lfs, weight: "bold", color: "#52514e" }));
      cy += 2.4;
      out.push(textEl({ x: ix, y: cy, w: iw, h: f.fs * 1.3, markup: c.value, fontSize: fitFont(c.value, iw, f.fs), weight: "bold", color: INK, valign: "middle" }));
      cy += f.fs * 1.3 + 0.5;
      out.push(...toneEls(c.st.tone, ix, cy, 1.4));
      if (c.sub) out.push(textEl({ x: ix + tone, y: cy, w: iw - tone, h: r.subH, markup: c.sub, fontSize: 1.1, color: "#52514e" }));
    });
    y += h + gap;
  }
  return out;
}

function heroEls(s, t) {
  const { out, top } = head(s, t), w = FULL_W * 0.33, value = `${t("hero.value", s.hero.value)}${s.hero.unit || ""}`, cap = t("hero.caption", s.hero.caption), facts = (s.hero.facts || []).map(literal);
  const fs = fitFont(value, w, 8.4), vh = fs * 1.3, ch = textH(cap, w, 1.55);
  const h = f => vh + 0.8 + ch + 1.2 + (facts.length ? 1.2 + bulletsH(facts, w, f) : 0);
  const f = firstFit([1.3, 1.2, 1.1, 1], h, BODY_BOTTOM - top);
  let y = centerY(top, h(f));
  out.push(textEl({ x: PAD_X, y, w, h: vh, markup: value, fontSize: fs, weight: "bold" }));
  y += vh + 0.8;
  out.push(textEl({ x: PAD_X, y, w, h: ch, markup: cap, fontSize: 1.55, weight: "bold", color: MUTED }));
  y += ch + 1.2;
  out.push(shapeEl({ x: PAD_X, y, w, h: 0.1, fill: LINE }));
  if (facts.length) out.push(bulletsEl({ x: PAD_X, y: y + 1.2, w, h: bulletsH(facts, w, f), items: facts, fontSize: f }));
  if (s.chart) out.push(chartEl({ x: PAD_X + w + GAP, y: top, w: FULL_W - w - GAP, h: BODY_BOTTOM - top, chart: s.chart }));
  return out;
}

function voiceEls(s, t) {
  const { out, top } = head(s, t), left = s.chart ? FULL_W * 0.4 : 0, x = PAD_X + (s.chart ? left + GAP : 0), w = FULL_W - (s.chart ? left + GAP : 0), iw = w - 5;
  if (s.chart) out.push(chartEl({ x: PAD_X, y: top, w: left, h: BODY_BOTTOM - top, chart: s.chart }));
  // 화면과 같이 내보내기 직전에도 개인정보를 한 번 더 가림
  const groups = [["좋았던 점", s.quotes?.positive, "good"], ["개선이 필요한 점", s.quotes?.improve, "critical"]]
    .filter(g => g[1]?.length).map(([title, qs, tone]) => ({ title, tone, qs: qs.map(q => literal(maskPII(typeof q === "string" ? q : q?.text ?? ""))) }));
  const lay = f => groups.map(g => ({ ...g, qs: g.qs.map(q => { const text = clampLines(q, iw, f.fs, f.max); return { text, h: textH(text, iw, f.fs) + 2 }; }) }));
  const height = f => lay(f).reduce((h, g) => h + 3 + g.qs.reduce((a, q) => a + q.h + 0.9, 0), 0) + (groups.length - 1) * 1.1;
  const f = firstFit([{ fs: 1.3, max: 3 }, { fs: 1.3, max: 2 }, { fs: 1.15, max: 2 }, { fs: 1.1, max: 1 }], height, BODY_BOTTOM - top);
  let y = centerY(top, height(f));
  for (const g of lay(f)) {
    out.push(...toneEls(g.tone, x, y + 0.2, 1.5), textEl({ x: x + 2.2, y, w: w - 2.2, h: 2, markup: g.title, fontSize: 1.45, weight: "bold" }));
    y += 3;
    for (const q of g.qs) {
      out.push(cardEl(x, y, w, q.h), textEl({ x: x + 1.1, y: y + 0.3, w: 2, h: 3.2 * 0.9, markup: "“", fontSize: 2.6, color: MUTED, lineHeight: 1 }));
      out.push(textEl({ x: x + 3.4, y: y + 1, w: iw, h: q.h - 2, markup: q.text, fontSize: f.fs, color: INK }));
      y += q.h + 0.9;
    }
    y += 1.1;
  }
  return out;
}

function columnsEls(s, t) {
  const { out, top } = head(s, t), n = Math.max(3, s.columns.length), gap = 1.8, w = (FULL_W - gap * (n - 1)) / n, iw = w - 4.4;
  const cols = s.columns.map((c, i) => ({ tone: c.tone, title: t(`columns.${i}.title`, c.title), items: c.items?.length ? c.items.map(literal) : ["해당 없음"] }));
  const tw = c => iw - (TONE[c.tone] ? 2.2 : 0);
  const titleH = Math.max(...cols.map(c => textH(c.title, tw(c), 1.45)));
  const h = f => 4.4 + titleH + 1 + Math.max(...cols.map(c => bulletsH(c.items, iw, f)));
  const f = firstFit([1.3, 1.2, 1.1, 1, 0.9], h, BODY_BOTTOM - top), ch = h(f), y = centerY(top, ch);
  cols.forEach((c, i) => {
    const x = PAD_X + i * (w + gap), ix = x + 2.2;
    out.push(cardEl(x, y, w, ch), ...toneEls(c.tone, ix, y + 2.4, 1.5));
    out.push(textEl({ x: ix + iw - tw(c), y: y + 2.2, w: tw(c), h: titleH, markup: c.title, fontSize: 1.45, weight: "bold", color: INK }));
    out.push(bulletsEl({ x: ix, y: y + 2.2 + titleH + 1, w: iw, h: bulletsH(c.items, iw, f), items: c.items, fontSize: f, color: INK }));
  });
  return out;
}

function endEls(s, t) {
  const title = t("title", s.title), sub = s.subtitle ? t("subtitle", s.subtitle) : "", fs = firstFit([5.2, 4.2, 3.4, 2.7], f => textH(title, FULL_W, f), 28), th = textH(title, FULL_W, fs), sh = sub ? textH(sub, FULL_W, 1.6) : 0;
  const y = (SLIDE_H - th - sh - 1.4) / 2;
  const out = [textEl({ x: PAD_X, y, w: FULL_W, h: th, markup: title, fontSize: fs, weight: "bold", align: "center" })];
  if (sub) out.push(textEl({ x: PAD_X, y: y + th + 1.4, w: FULL_W, h: sh, markup: sub, fontSize: 1.6, align: "center", color: MUTED }));
  return out;
}

function chartEls(s, t) {
  const { out, top } = head(s, t), aw = FULL_W * 0.27, w = s.aside ? FULL_W - aw - GAP : FULL_W;
  if (s.chart) out.push(chartEl({ x: PAD_X, y: top, w, h: BODY_BOTTOM - top, chart: s.chart }));
  if (s.aside) {
    const x = PAD_X + w + GAP, iw = aw - 4.4, items = (s.aside.items || []).map(literal), asideTitle = literal(s.aside.title), titleH = textH(asideTitle, iw, 1.45);
    const h = f => 4 + titleH + (items.length ? 1 + bulletsH(items, iw, f) : 0);
    const f = firstFit([1.3, 1.2, 1.1, 1, 0.9, 0.8], h, BODY_BOTTOM - top), y = centerY(top, h(f));
    out.push(cardEl(x, y, aw, h(f)), textEl({ x: x + 2.2, y: y + 2, w: iw, h: titleH, markup: asideTitle, fontSize: 1.45, weight: "bold", color: INK }));
    if (items.length) out.push(bulletsEl({ x: x + 2.2, y: y + 3 + titleH, w: iw, h: bulletsH(items, iw, f), items, fontSize: f, color: INK }));
  }
  return out;
}

const BY_TYPE = { cover: coverEls, stats: statsEls, hero: heroEls, voice: voiceEls, columns: columnsEls, end: endEls };

/**
 * @param {ReturnType<typeof import("../deck.js").buildDeck>[number]} s
 * @param {{text?:Object<string,string>, textBase?:Object<string,string>, org?:string, index?:number, total?:number}} [ctx]
 *   text·textBase: 사용자가 직접 고친 문구와 고칠 당시의 자동 문구(state.deckOverrides.bySlide[id]), org: 바닥글 기관명, index·total: 쪽 번호(없으면 생략)
 */
export function elementsFromAutoSlide(s, ctx = {}) {
  const t = (field, auto, legacy) => fieldText(ctx, field, auto, legacy);
  return [...(BY_TYPE[s.type] || chartEls)(s, t), ...foot(s, ctx)];
}
