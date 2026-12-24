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
  if (picks.includes(null)) return null;   // 고른 표시가 아닌 값이 하나라도 있으면 보기 열이 아니다
  // 고르지 않은 칸이 있어야 보기 열이다(모두 같은 값인 척도 문항과 구분)
  return on && off + blank >= (on + off + blank) * 0.2 ? picks : null;
}

const RANK_VALUE = /^(\d{1,2})\s*(순위|위|번째|등)?$/;
/**
 * 보기마다 순위를 적은 열("임금" 1, "복지" 3)을 순위마다 고른 보기로 바꾼다. 그대로 두면 1위가 가장 낮은 점수로 읽힌다.
 * 한 사람이 적은 수가 1부터 겹치지 않고 이어질 때만 순위로 본다
 * @returns {{picks:(string|null)[][], doubled:number}|null} picks[순위-1][행] = 보기
 */
function readRanks(cols, rows, stem) {
  let answered = 0, full = 0, valid = 0, doubled = 0, named = false;
  const byRow = [];
  for (const r of rows) {
    const got = new Map(), twice = new Set();
    for (const { i, name } of cols) {
      const s = isBlank(r[i]) ? "" : String(r[i]).trim();
      if (!s || OFF.test(s)) continue;
      const m = s.match(RANK_VALUE), no = m ? +m[1] : 0;
      if (!no || no > cols.length) return null;
      if (m[2]) named = true;
      if (got.has(no)) twice.add(no); else got.set(no, name);
    }
    byRow.push(got);
    if (!got.size) continue;
    answered++; if (got.size > 1) full++;
    if (!twice.size && Math.max(...got.keys()) === got.size) valid++;
    if (twice.size) { doubled++; twice.forEach(no => got.delete(no)); }
  }
  const says = named || /순위|순서|우선/.test(stem);
  if (answered < (says ? 3 : 10) || full < answered * 0.5 || valid < answered * 0.9) return null;
  const depth = Math.max(...byRow.flatMap(g => [...g.keys()]));
  return { picks: Array.from({ length: depth }, (_, k) => byRow.map(g => g.get(k + 1) ?? null)), doubled };
}

/** @returns {object} 묶은 시트. folded: [{header, n}] 한 문항으로 모은 열, 순위를 적은 열이면 rank(몇 순위까지)·doubled(같은 순위를 겹쳐 적은 사람) */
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
      if (!picks) {
        const ranks = readRanks(cols, rows, first[0]), name = k => `${first[0]} (${k + 1}순위)`;
        if (!ranks || ranks.picks.length < 2 || ranks.picks.some((_, k) => headers.includes(name(k)))) continue;
        at.set(i, ranks.picks.map((p, k) => ({ header: name(k), values: p })));
        cols.forEach(c => gone.add(c.i));
        folded.push({ header: first[0], n: cols.length, rank: ranks.picks.length, ...(ranks.doubled ? { doubled: ranks.doubled } : {}) });
        i = cols.at(-1).i;
        break;
      }
      // '기타' 칸에 직접 쓴 글이 있으면 그 열은 따로 남긴다
      const written = c => isEtc(c.name) && rows.some(r => !isBlank(r[c.i]) && !MARK.test(String(r[c.i]).trim()) && !OFF.test(String(r[c.i]).trim()) && squash(r[c.i]) !== squash(c.name));
      const same = headers.indexOf(first[0]);
      if (same >= 0) {
        // 고른 보기를 한 칸에 모은 열이 이미 있으면 겹치는 열만 뺀다
        if (rows.filter((r, k) => picks[k].every(o => squash(r[same] ?? "").includes(squash(o)) || isEtc(o))).length < rows.length * 0.95) continue;
      } else at.set(i, [{ header: ASKS_MULTI.test(first[0]) ? first[0] : `${first[0]} (복수응답)`, values: picks.map(p => (p.length ? p.join("\n") : null)) }]);
      cols.filter(c => !written(c)).forEach(c => gone.add(c.i));
      folded.push({ header: same >= 0 ? first[0] : at.get(i)[0].header, n: cols.length });
      i = cols.at(-1).i;
      break;
    }
  }
  if (!folded.length) return sheet;
  const out = [], body = rows.map(() => []);
  headers.forEach((h, i) => {
    for (const g of at.get(i) || []) { out.push(g.header); g.values.forEach((v, k) => body[k].push(v)); }
    if (!gone.has(i)) { out.push(h); rows.forEach((r, k) => body[k].push(r[i])); }
  });
  return { ...sheet, headers: out, rows: body, folded };
}
