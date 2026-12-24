// 슬라이드 요소 편집 키("deck:...") 파싱/생성 — 순수 문자열 처리(main.js 의 focusout 처리와
// render-custom.js 의 편집용 마크업 생성이 이 형식을 공유함).
// 형식: "deck:<슬라이드id>.<필드>"(자동 슬라이드 문구, 기존) | "deck:<슬라이드id>.el:<요소id>"(요소 전체 텍스트)
//      | "deck:<슬라이드id>.el:<요소id>.b<문단순번>"(richtext 문단·글머리) | "...el:<요소id>.td<행>-<열>"(표 칸)

export function parseDeckKey(key) {
  const rest = key.slice(5); // "deck:" 제거
  const [slideId, field = ""] = rest.split(/\.(.+)/);
  if (!field.startsWith("el:")) return { slideId, scope: "field", field };
  const elField = field.slice(3);
  const [elId, sub] = elField.split(/\.(.+)/);
  if (!sub) return { slideId, scope: "element", elId };
  let m;
  if ((m = /^b(\d+)$/.exec(sub))) return { slideId, scope: "block", elId, blockIdx: +m[1] };
  if ((m = /^td(\d+)-(\d+)$/.exec(sub))) return { slideId, scope: "cell", elId, row: +m[1], col: +m[2] };
  return { slideId, scope: "element", elId };
}

export const fieldKey = (slideId, field) => `deck:${slideId}.${field}`;
export const elKey = (slideId, elId) => `deck:${slideId}.el:${elId}`;
export const blockKey = (slideId, elId, blockIdx) => `deck:${slideId}.el:${elId}.b${blockIdx}`;
export const cellKey = (slideId, elId, row, col) => `deck:${slideId}.el:${elId}.td${row}-${col}`;

/** 자동 슬라이드 문구에 직접 고친 값을 얹음. legacy: 예전 버전이 순번으로 저장한 필드(stats.0.label) —
 *  고칠 당시의 자동 문구가 지금과 같을 때만 씀(타일이 늘거나 줄면 순번이 다른 타일을 가리키므로) */
export function fieldText(entry, field, auto, legacy) {
  const t = entry?.text;
  if (t?.[field] !== undefined) return t[field];
  if (legacy && t?.[legacy] !== undefined && entry.textBase?.[legacy] === auto) return t[legacy];
  return auto;
}
export const statField = (st, i, part) => [`stats.${st.id ?? i}.${part}`, st.id ? `stats.${i}.${part}` : undefined];

/** 자동 슬라이드에서 고칠 수 있는 문구 [필드, 자동 문구] */
export function autoFields(s) {
  return [["title", s.title], s.subtitle && ["subtitle", s.subtitle],
    ...(s.stats || []).flatMap((st, i) => ["label", "value", "sub"].map(p => [statField(st, i, p)[0], st[p] || ""])),
    s.hero && ["hero.value", s.hero.value], s.hero && ["hero.caption", s.hero.caption],
    ...(s.type === "columns" ? s.columns.map((c, i) => [`columns.${i}.title`, c.title]) : [])].filter(Boolean);
}
/** 고친 뒤 근거 수치가 바뀌어 지금 자동 문구와 어긋난 것 [{field, text, auto}] */
export const staleFields = (s, entry) => autoFields(s)
  .filter(([f, auto]) => entry?.text?.[f] !== undefined && entry.textBase?.[f] !== undefined && entry.textBase[f] !== auto && entry.text[f] !== auto)
  .map(([field, auto]) => ({ field, text: entry.text[field], auto }));
