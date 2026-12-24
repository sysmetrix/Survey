// 보기마다 열이 하나씩인 복수응답("좋았던 활동_카약" 0/1, "이용공간_북카페" O, "분야 - 미술" 미술)을 한 열로 모은다.
// 그대로 두면 열마다 따로 읽혀 모든 보기가 100%가 되거나 엉뚱한 집단 비교가 된다.
import { isBlank } from "../core/util.js";

const FORMS = [/^(.*?\S)\s*\[([^\]]+)\]$/, /^(.*\S)\s*_\s*(.+)$/, /^(.*\S)\s+[-–—]\s+(.+)$/, /^(.*\S)\s*\(([^()]+(?:\([^()]*\))?)\)$/];
const TIME_WORD = /^\W*(사전|사후|이전|현재|참여\s*전|참여\s*후|pre|post)\W*$/i;
const ASKS_MULTI = /복수|중복|모두|전부|\d\s*(개|가지)|select\s*all|check\s*all/i;
const MARK = /^(1|o|ㅇ|○|●|◯|v|✓|✔|√|☑|true)$/i, OFF = /^(0|false)$/i;
const bare = s => String(s).replace(/^\s*(\d{1,2}\s*[.)]|[①-⑳])\s*/, "").trim(), squash = s => bare(s).replace(/\s/g, "");
const isEtc = name => /^기타/.test(name);

function split(header, form) {
  const m = String(header).match(FORMS[form]);
  return m && bare(m[2]) && !TIME_WORD.test(m[1]) && !TIME_WORD.test(m[2]) ? [m[1].trim(), bare(m[2])] : null;
}

/** 이어진 열 묶음이 '보기를 골랐는지'만 담고 있으면 행마다 고른 보기 목록을, 아니면 null 을 돌려준다 */
function readPicks(cols, rows) {
  let on = 0, off = 0, blank = 0;
  const picks = rows.map(r => {
    const got = [];
    for (const { i, name } of cols) {
      const v = r[i];
      if (isBlank(v)) { blank++; continue; }
      const s = String(v).trim();
      if (OFF.test(s)) { off++; continue; }
      if (MARK.test(s) || squash(s) === squash(name) || isEtc(name)) { on++; got.push(name); } else return null;
    }
    return got;
  });
  // 고르지 않은 칸이 있어야 보기 열이다(모두 같은 값인 척도 문항과 구분)
  return on && off + blank >= (on + off + blank) * 0.2 ? picks : null;
}

/** @returns {object} 묶은 시트. folded: [{header, n}] 한 문항으로 모은 열 */
export function foldOptionColumns(sheet) {
  const { headers, rows } = sheet, gone = new Set(), at = new Map(), folded = [];
  if (rows.length < 3) return sheet;
  for (let i = 0; i < headers.length; i++) {
    for (let f = 0; f < FORMS.length; f++) {
      const first = split(headers[i], f);
      if (!first) continue;
      const cols = [{ i, name: first[1] }];
      for (let j = i + 1; j < headers.length; j++) { const p = split(headers[j], f); if (!p || p[0] !== first[0]) break; cols.push({ i: j, name: p[1] }); }
      if (cols.length < 3 || new Set(cols.map(c => c.name)).size < cols.length) continue;
      const picks = readPicks(cols, rows);
      if (!picks) continue;
      // '기타' 칸에 직접 쓴 글이 있으면 그 열은 따로 남긴다
      const written = c => isEtc(c.name) && rows.some(r => !isBlank(r[c.i]) && !MARK.test(String(r[c.i]).trim()) && !OFF.test(String(r[c.i]).trim()) && squash(r[c.i]) !== squash(c.name));
      const same = headers.indexOf(first[0]);
      if (same >= 0) {
        // 고른 보기를 한 칸에 모은 열이 이미 있으면 겹치는 열만 뺀다
        if (rows.filter((r, k) => picks[k].every(o => squash(r[same] ?? "").includes(squash(o)) || isEtc(o))).length < rows.length * 0.95) continue;
      } else at.set(i, { header: ASKS_MULTI.test(first[0]) ? first[0] : `${first[0]} (복수응답)`, picks });
      cols.filter(c => !written(c)).forEach(c => gone.add(c.i));
      folded.push({ header: same >= 0 ? first[0] : at.get(i).header, n: cols.length });
      i = cols.at(-1).i;
      break;
    }
  }
  if (!folded.length) return sheet;
  const out = [], body = rows.map(() => []);
  headers.forEach((h, i) => {
    const g = at.get(i);
    if (g) { out.push(g.header); g.picks.forEach((p, k) => body[k].push(p.length ? p.join("\n") : null)); }
    if (!gone.has(i)) { out.push(h); rows.forEach((r, k) => body[k].push(r[i])); }
  });
  return { ...sheet, headers: out, rows: body, folded };
}
