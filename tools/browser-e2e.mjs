// 브라우저 E2E (Edge/Chrome 헤드리스 + CDP): 샘플 불러오기 → 화면 캡처 → 브라우저 HWPX 생성
//   → 어두운 화면·툴팁 → 발표 모드(키보드·개요·노트·PDF) → 모바일 폭 → PWA(서비스워커·오프라인)
// 사전 조건: python -m http.server 8000 (저장소 루트)
// 사용: node tools/browser-e2e.mjs [샘플파일명]
//   --a11y 는 접근성 자동 검사만 실행(기본 실행에는 들어가지 않음).
//   E2E_PART=core|present|pwa|guided|a11y 로 한 구간만 실행(구간끼리 독립). 여러 구간을 동시에 돌릴 때는 E2E_CDP_PORT 를 서로 다르게 준다.
import { spawn, execFile } from "node:child_process";
import { mkdir, readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserPath } from "./lib/rasterize.mjs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8000/index.html";
const SAMPLE = process.argv.slice(2).find(a => !a.startsWith("--")) || "2026_진로탐색_사전사후.xlsx";
const PORT = Number(process.env.E2E_CDP_PORT || 9333);
const sleep = ms => new Promise(r => setTimeout(r, ms));
await mkdir("out/browser", { recursive: true });

// 서버 대기
for (let i = 0; ; i++) {
  try { if ((await fetch(BASE)).ok) break; } catch { /* 재시도 */ }
  if (i > 40) throw new Error(`웹서버 응답 없음: ${BASE}`);
  await sleep(250);
}

const exe = browserPath();
if (!exe) throw new Error("헤드리스로 띄울 Edge/Chrome을 찾지 못했습니다 — E2E_BROWSER_PATH(또는 CHROME_PATH) 환경변수로 실행파일 경로를 지정하세요");
const profile = await mkdtemp(join(tmpdir(), "e2e-"));
// --no-sandbox·--disable-dev-shm-usage: CI(ubuntu-latest) 컨테이너에서 크롬 샌드박스가 커널 권한 부족으로
// 조용히 실패해 CDP 연결 자체가 안 되던 문제(로컬 Windows 에서는 필요 없지만 켜 둬도 해가 없음)
const browser = spawn(exe, ["--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1400,1000", "about:blank"], { stdio: "ignore" });
// 브라우저 프로세스 트리 전체 종료(Windows 는 child.kill() 이 렌더러 등 자식 프로세스를 안 죽여 좀비로 남을 수 있음 — rasterize-cdp.mjs 와 같은 방식)
const killBrowserTree = () => new Promise(res => (process.platform === "win32"
  ? execFile("taskkill", ["/PID", String(browser.pid), "/T", "/F"], () => res())
  : (browser.kill("SIGKILL"), res())));
let wsUrl;
for (let i = 0; i < 60; i++) {
  try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const pg = list.find(t => t.type === "page"); if (pg) { wsUrl = pg.webSocketDebuggerUrl; break; } } catch { /* 대기 */ }
  await sleep(250);
}
if (!wsUrl) { await killBrowserTree(); throw new Error("CDP 연결 실패"); }

const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0;
const pending = new Map(), problems = [];
let offlinePhase = false;
// 익명 이용 통계(Supabase)는 E2E 실행이 실제 운영 통계에 섞이지 않도록 탐색 전에 차단한다 — 차단으로 생긴 네트워크 오류 로그는 문제로 세지 않음
const BLOCKED_URLS = ["*supabase.co*"], BLOCKED_RE = /supabase\.co/i;
ws.onmessage = ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === "Runtime.exceptionThrown") problems.push(`예외: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
  if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(msg.params.type)) problems.push(`console.${msg.params.type}: ${msg.params.args.map(a => a.value ?? a.description).join(" ")}`);
  if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error" && !offlinePhase && !BLOCKED_RE.test(msg.params.entry.url || "")) problems.push(`로그: ${msg.params.entry.text} ${msg.params.entry.url || ""}`);
};
const cdp = (method, params = {}, ms = 60000) => new Promise((res, rej) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); rej(new Error(`${method}: CDP 응답 시간 초과`)); }, ms);
  pending.set(id, m => { clearTimeout(timer); if (m.error) rej(new Error(`${method}: ${m.error.message}`)); else res(m.result); });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression, awaitPromise = false) => {
  const r = await cdp("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
// 페이지 새로고침 중에는 실행 컨텍스트가 사라져 평가가 실패·지연될 수 있으므로 짧은 제한시간으로 재시도
const waitFor = async (expr, ms = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await cdp("Runtime.evaluate", { expression: expr, returnByValue: true }, 3000);
      if (!r.exceptionDetails && r.result.value) return true;
    } catch { /* 이동 중 — 재시도 */ }
    await sleep(200);
  }
  throw new Error(`대기 시간 초과: ${expr}`);
};
const shot = async (name, ms = 60000) => {
  const { data } = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, ms);
  await writeFile(`out/browser/${name}.png`, Buffer.from(data, "base64"));
};
const KEYS = { ArrowRight: 39, ArrowLeft: 37, Enter: 13, Escape: 27, Digit4: 52, KeyO: 79, KeyN: 78, KeyT: 84 };
const press = async code => {
  const key = code.startsWith("Digit") ? code.slice(5) : code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
  const base = { key, code, windowsVirtualKeyCode: KEYS[code] };
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...(key.length === 1 ? { text: key } : {}) });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...base });
};
const results = [];
const PARTS = ["core", "present", "pwa", "guided", "a11y"], ONLY = process.env.E2E_PART || (process.argv.includes("--a11y") ? "a11y" : "");
if (ONLY && !PARTS.includes(ONLY)) { ws.close(); await killBrowserTree(); throw new Error(`E2E_PART 는 ${PARTS.join("·")} 중 하나`); }
const part = name => (ONLY ? ONLY === name : name !== "a11y"); // 접근성 구간은 앞 구간의 설정이 섞이지 않게 따로 실행

try {
  await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Log.enable");
  await cdp("Network.enable"); await cdp("Network.setBlockedURLs", { urls: BLOCKED_URLS });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true }); // 헤드리스에서도 focus/blur 이벤트 발생
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.navigate", { url: `${BASE}?sw=1#/load` });
  await waitFor(`!!document.querySelector('.sample') && document.fonts.status === 'loaded'`);
  await sleep(300);
  await shot("1-load");

  await evaluate(`document.querySelector('[data-file="${SAMPLE}"]').click()`);
  await waitFor(`location.hash === '#/setup' && !!document.querySelector('.setup-workspace .column-workspace')`);
  await shot("2-setup");

  if (part("core")) {
  // 같은 화면 안에서 설정 방식을 바꾸거나 문항을 선택해도 본문이 맨 위로 튀면 안 된다.
  const setupScrollBefore = await evaluate(`(() => {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (max < 40) throw new Error('스크롤 보존을 검증할 수 있을 만큼 데이터 설정 화면이 길지 않습니다 (' + max + 'px)');
    window.scrollTo(0, Math.min(240, max));
    return scrollY;
  })()`);
  // 전체 표 편집은 페이지가 아닌 표 본문만 스크롤되어야 한다. 긴 문항 목록에서
  // 필터·다음 단계 버튼이 밀리거나, 스크롤 중 표 헤더/설정 버튼을 잃는 회귀를 막는다.
  await evaluate(`document.querySelector('[data-act="setup-mode"][data-mode="table"]').click()`);
  await waitFor(`!!document.querySelector('.setup-table-wrap .setup-grid')`);
  await sleep(80);
  const setupScrollAfterMode = await evaluate(`scrollY`);
  if (Math.abs(setupScrollAfterMode - setupScrollBefore) > 2) {
    throw new Error(`설정 방식 전환 뒤 본문 스크롤이 바뀌었습니다 (${setupScrollBefore}px → ${setupScrollAfterMode}px)`);
  }
  const tableCheck = await evaluate(`(() => {
    const wrap = document.querySelector('.setup-table-wrap');
    // sticky 속성은 thead 컨테이너가 아니라 각 th 셀에 적용된다.
    const header = wrap.querySelector('thead th:nth-child(3)');
    const edit = wrap.querySelector('[data-act="column-select"]');
    const style = getComputedStyle(wrap);
    if (!header || !edit) throw new Error('전체 표의 헤더 또는 설정 버튼이 없습니다');
    const before = header.getBoundingClientRect().top;
    const maxScroll = wrap.scrollHeight - wrap.clientHeight;
    if (maxScroll <= 8) throw new Error('전체 표 본문에 독립 스크롤이 없습니다 (' + wrap.scrollHeight + '/' + wrap.clientHeight + ')');
    if (!['auto', 'scroll'].includes(style.overflowY)) throw new Error('전체 표 세로 스크롤 설정이 올바르지 않습니다 (' + style.overflowY + ')');
    wrap.scrollTop = Math.min(180, maxScroll);
    const after = header.getBoundingClientRect().top;
    if (wrap.scrollTop < 8) throw new Error('전체 표 본문이 실제로 스크롤되지 않습니다');
    if (Math.abs(after - before) > 2) throw new Error('전체 표 헤더가 본문 스크롤 중 고정되지 않습니다');
    return { clientHeight: wrap.clientHeight, scrollHeight: wrap.scrollHeight, scrollTop: wrap.scrollTop };
  })()`);
  const selectedTableKey = await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('.setup-table-wrap [data-act="column-select"]')];
    const target = buttons[Math.min(10, buttons.length - 1)];
    if (!target) throw new Error('전체 표에서 설정할 문항이 없습니다');
    target.click();
    return target.dataset.key;
  })()`);
  await waitFor(`!!document.querySelector('.setup-grid-detail-body input[data-change="col"]')`);
  await sleep(100);
  const setupScrollAfterSelect = await evaluate(`scrollY`);
  if (Math.abs(setupScrollAfterSelect - setupScrollBefore) > 2) {
    throw new Error(`문항 선택 뒤 본문 스크롤이 바뀌었습니다 (${setupScrollBefore}px → ${setupScrollAfterSelect}px)`);
  }
  const tableCenterDistance = await evaluate(`(() => {
    const key = ${JSON.stringify(selectedTableKey)};
    const wrap = document.querySelector('.setup-table-wrap');
    const button = [...wrap.querySelectorAll('[data-act="column-select"]')].find(el => el.dataset.key === key);
    const row = button?.closest('tr');
    if (!row) throw new Error('선택한 문항 행을 찾을 수 없습니다');
    const wrapBox = wrap.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const distance = Math.abs((rowBox.top + rowBox.height / 2) - (wrapBox.top + wrap.clientHeight / 2));
    if (distance > Math.max(14, wrap.clientHeight * .15)) throw new Error('설정한 문항이 표 본문 중앙에 오지 않습니다 (' + Math.round(distance) + 'px)');
    return Math.round(distance);
  })()`);
  await shot("2c-setup-table-scroll");
  await evaluate(`document.querySelector('[data-act="setup-mode"][data-mode="quick"]').click()`);
  await waitFor(`!!document.querySelector('.setup-workspace .column-workspace')`);
  results.push(`전체 표: 본문 독립 스크롤 ${tableCheck.clientHeight}px/${tableCheck.scrollHeight}px, 고정 헤더·설정 패널 접근 OK, 본문 스크롤 ${setupScrollBefore}px 유지`);
  if (await evaluate(`!!document.querySelector('[data-act="toggle-labels"]')`)) {
    await evaluate(`document.querySelector('[data-act="toggle-labels"]').click()`);
    await waitFor(`!!document.querySelector('.labelpanel')`);
    await evaluate(`document.querySelector('.labelpanel').scrollIntoView({block:'center'})`);
    await sleep(200);
    await shot("2b-label-panel");
  }

  for (const [hash, name, sel] of [["#/business", "3-business", ".kpi-tab-panel[data-panel=\"quick\"]"], ["#/dash", "4-dash", ".cards"], ["#/dash/사전·사후 성과 변화", "4b-dash-prepost", ".paper"], ["#/report", "5-report", "#reportPaper"]]) {
    await evaluate(`location.hash = ${JSON.stringify(hash)}`);
    await waitFor(`!!document.querySelector(${JSON.stringify(sel)})`);
    await sleep(300);
    await shot(name);
  }

  // 문장 직접 편집 흐름: 요약 첫 문장 수정
  const edited = await evaluate(`(() => { const el = document.querySelector('#reportPaper [data-edit]'); el.focus(); el.textContent = '브라우저에서 고친 요약 문장'; el.blur(); return true; })()`);
  await waitFor(`!!document.querySelector('[data-act="reset-all"]')`, 8000).catch(() => { throw new Error('문장 수정이 저장되지 않음(수정 모두 되돌리기 버튼 없음)'); });
  await waitFor(`document.querySelector('#reportPaper').textContent.includes('브라우저에서 고친 요약 문장')`);

  // 되돌리기(Ctrl+Z)·다시 실행(Ctrl+Y)
  const ctrlKey = async (code, key, vk) => {
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, modifiers: 2 });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, modifiers: 2 });
  };
  await evaluate(`document.activeElement?.blur(); document.body.focus()`);
  await waitFor(`!document.getElementById('undoBtn').disabled`, 8000).catch(async e => {
    const diag = await evaluate(`(async () => { const [m, s] = await Promise.all([import('./js/ui/history/manager.js'), import('./js/ui/store.js')]); return JSON.stringify({ canUndo: m.canUndo(), overrides: Object.keys(s.state.overrides).length, codebook: !!s.state.codebook, disabled: document.getElementById('undoBtn').disabled, track: m.trackChange() }); })()`, true);
    throw new Error(`${e.message} / 진단: ${diag}`);
  });
  await ctrlKey("KeyZ", "z", 90);
  await waitFor(`!document.querySelector('#reportPaper').textContent.includes('브라우저에서 고친 요약 문장')`);
  await ctrlKey("KeyY", "y", 89);
  await waitFor(`document.querySelector('#reportPaper').textContent.includes('브라우저에서 고친 요약 문장')`);

  // 한글 문서 서식: 도구모음 팝오버를 연 뒤 글꼴 조합 칩을 눌러 미리보기 반영
  await evaluate(`document.querySelector('[data-act="format-toggle"]').click()`);
  await waitFor(`!!document.querySelector('[data-act="doc-preset"][data-id="gov"]')`);
  await evaluate(`document.querySelector('[data-act="doc-preset"][data-id="gov"]').click()`);
  await waitFor(`(document.getElementById('reportPaper').getAttribute('style') || '').includes('HY헤드라인M')`);
  await sleep(300);
  await shot("5b-report-font");

  // 작업 내역: 불러오기·자동 저장 기록 → 비교
  await sleep(3500);
  await evaluate(`location.hash = '#/history'`);
  await waitFor(`document.querySelectorAll('.timeline .tl-item').length >= 2`, 15000);
  await evaluate(`document.querySelector('[data-act="hist-diff"]').click()`);
  await waitFor(`!!document.querySelector('.diff')`);
  await sleep(200);
  await shot("5c-history");
  const nVersions = await evaluate(`document.querySelectorAll('.timeline .tl-item').length`);

  // 성과지표(선택): 빠른 추가·사업정보 선택 섹션
  await evaluate(`location.hash = '#/business'`);
  await waitFor(`!!document.querySelector('.quick-kpis') && !!document.querySelector('.logic')`);
  await shot("3b-business-optional");
  await evaluate(`location.hash = '#/report'`);
  await waitFor(`!!document.querySelector('#reportPaper')`);
  results.push(`되돌리기·다시 실행 OK, 글꼴 프리셋 미리보기 OK, 작업 내역 버전 ${nVersions}개·비교 OK, 성과지표 선택 화면 OK`);

  // 브라우저에서 HWPX 생성 (canvas 래스터화 경로)
  const t0 = Date.now();
  const b64 = await evaluate(`(async () => {
    const [m, s, t, r, j] = await Promise.all([import('./js/report/render-hwpx.js'), import('./js/ui/store.js'), import('./js/report/hwpx/template-parts.js'), import('./js/charts/rasterize.js'), import('./js/ui/jszip-loader.js')]);
    const JSZip = await j.loadJSZip(); // 실제 화면과 같은 지연 로딩 경로(vendor/jszip-*.min.js 동적 삽입) 사용
    const blocks = s.reportBlocks();
    const bytes = await m.renderHwpx(blocks, { parts: t.TEMPLATE_PARTS, JSZip, title: blocks[0].text, doc: { fontPreset: 'gov', baseSize: 11, lineSpacing: 160 }, rasterize: (svg, w, h) => r.svgToPng(svg, w, h, 2.5) });
    const z = await JSZip.loadAsync(bytes);
    const header = await z.file('Contents/header.xml').async('string'), section = await z.file('Contents/section0.xml').async('string');
    if (!header.includes('face="HY헤드라인M"') || !header.includes('face="휴먼명조"')) throw new Error('HWPX 글꼴 설정 누락');
    if (!/<hp:tbl [^>]*pageBreak="TABLE"/.test(section) || /<hp:tbl [\\s\\S]*?<hp:pos treatAsChar="1"/.test(section.replace(/<hp:pic [\\s\\S]*?<\\/hp:pic>/g, ''))) throw new Error('HWPX 표가 여러 쪽 나눔 설정이 아님');
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  })()`, true);
  const out = `out/browser/e2e_${SAMPLE.replace(/\.[^.]+$/, "")}.hwpx`;
  await writeFile(out, Buffer.from(b64, "base64"));
  results.push(`화면 5종 캡처, 문장 편집=${edited}, 브라우저 HWPX ${Math.round(b64.length * 0.75 / 1024)}KB (${((Date.now() - t0) / 1000).toFixed(1)}s) → ${out}`);

  // 같은 설문, 새 자료: 보관된 작업의 설정을 이어받아 문구가 바뀐 새 파일을 연다
  await evaluate(`location.hash = '#/load'`);
  await waitFor(`!!document.querySelector('.ld-carry-btn')`);
  await evaluate(`document.querySelector('.ld-carry-btn').click()`);
  await waitFor(`document.getElementById('ld-carry').matches(':popover-open')`, 5000);
  await sleep(200);
  await shot("5a-carry-pick");
  await evaluate(`document.querySelector('[data-act="carry-pick"]').click()`);
  await waitFor(`document.querySelector('.ld-hint')?.textContent.includes('이어받을 준비')`);
  if (await evaluate(`!!document.querySelector(':popover-open')`)) throw new Error("작업을 고른 뒤 이어받기 창이 닫히지 않음");
  await evaluate(`(async () => {
    const { state } = await import('./js/ui/store.js');
    const s = state.dataset.sheets.find(x => /사후/.test(x.name)) || state.dataset.sheets[0];
    const pre = state.dataset.sheets.find(x => /사전/.test(x.name));
    const XLSX = window.XLSX, wb = XLSX.utils.book_new();
    const add = (sh, name) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([sh.headers.map((h, i) => i === sh.headers.length - 1 ? '새로 바꾼 마지막 문항' : h), ...sh.rows.slice(0, 40)]), name);
    if (pre) add(pre, pre.name); add(s, s.name);
    const file = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], '올해_응답.xlsx');
    const dt = new DataTransfer(); dt.items.add(file);
    const input = document.getElementById('fileInput'); input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`, true);
  await waitFor(`location.hash === '#/setup' && !!document.querySelector('.carry-card')`);
  await sleep(300);
  await evaluate(`document.querySelector('.carry-card').scrollIntoView({ block: 'start' })`);
  await shot("5b-carry-card");
  const carry = await evaluate(`(async () => { const m = await import('./js/ui/store.js'), s = m.carryStatus(); return { exact: s.exact.length, missing: s.missing.length, added: s.added.length, title: m.state.settings.reportTitle, edits: Object.keys(m.state.overrides).length }; })()`, true);
  if (!carry.exact || !carry.missing || !carry.added || carry.title || carry.edits) throw new Error(`이어받기 결과가 예상과 다름 ${JSON.stringify(carry)}`);
  await evaluate(`(() => { const s = document.querySelector('[data-change="carry-link"]'); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`import('./js/ui/store.js') && document.querySelectorAll('.carry-missing li').length === ${carry.missing - 1}`);
  results.push(`같은 설문·새 자료 이어받기 OK (이어짐 ${carry.exact} · 누락 ${carry.missing} · 추가 ${carry.added}, 직접 잇기 확인)`);
  // 지난 결과와 비교: 원자료 없이 집계값만 남고, 분석 결과·발표에 비교가 들어간다
  await evaluate(`document.querySelector('[data-act="past-carry"]').click()`);
  await waitFor(`!!document.querySelector('.carry-card [data-act="goto"][data-to="dash"]')`);
  await evaluate(`document.querySelector('.carry-card [data-act="goto"][data-to="dash"]').click()`);
  await waitFor(`document.querySelector('.tab.on')?.dataset.sub === '지난 조사와 비교' && !!document.querySelector('.paper.view table')`);
  await shot("5c-past-compare");
  const past = await evaluate(`(async () => { const m = await import('./js/ui/store.js'), r = m.compute().past; return { rows: r.rows.length, raw: JSON.stringify(m.state.past).includes('"rows"'), slide: m.deckSlides().some(s => s.id === 'past') }; })()`, true);
  if (!past.rows || past.raw || !past.slide) throw new Error(`지난 조사 비교가 예상과 다름 ${JSON.stringify(past)}`);
  results.push(`지난 조사와 비교 OK (문항 ${past.rows}개, 집계값만 저장, 발표 슬라이드 포함)`);
  // 제목이 바뀐 문항을 직접 잇는다
  const linkState = `import('./js/ui/store.js').then(m => m.state.past.linked?.length || 0)`, linkedBefore = await evaluate(linkState, true);
  if (!linkedBefore) throw new Error("이어받을 때 직접 이은 문항이 지난 조사 비교에 반영되지 않음");
  await evaluate(`document.querySelector('[data-act="past-unlink"]').click()`);
  await waitFor(`document.querySelectorAll('[data-act="past-unlink"]').length < ${linkedBefore} && !!document.querySelector('[data-change="past-link"]')`);
  await evaluate(`(() => { const s = document.querySelector('[data-change="past-link"]'); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`document.querySelectorAll('[data-act="past-unlink"]').length === ${linkedBefore}`);
  results.push(`제목이 바뀐 문항 잇기 OK (취소 뒤 다시 이어 ${await evaluate(linkState, true)}개)`);
  // 성과지표 화면과 보고서에 지난 실적이 나온다
  await evaluate(`location.hash = '#/business'`);
  await waitFor(`document.querySelectorAll('.tbl.kpi .k-past').length > 0`);
  await shot("5d-past-kpi");
  const pastKpi = await evaluate(`(async () => { const m = await import('./js/ui/store.js'); return { shown: document.querySelectorAll('.tbl.kpi .k-past').length, rows: (m.reportBlocks().find(b => b.caption === '지난 조사 대비 성과지표 실적')?.rows.length || 0) - 1 }; })()`, true);
  if (pastKpi.rows < 1 || pastKpi.shown !== pastKpi.rows) throw new Error(`성과지표 지난 실적이 예상과 다름 ${JSON.stringify(pastKpi)}`);
  results.push(`성과지표 지난 실적 OK (화면·보고서 ${pastKpi.rows}개)`);
  // 주관식 분류를 직접 고치면 건수와 보고서에 반영된다
  await evaluate(`location.hash = '#/dash/__text'`);
  await waitFor(`document.querySelectorAll('.tx-row').length > 0`);
  const textState = `import('./js/ui/store.js').then(m => { const t = m.compute().analysis.text[0]; return { negative: t.types.negative, reviewed: t.nReviewed, note: JSON.stringify(m.reportBlocks()).includes('건의 분류를 고쳤음') }; })`, textBefore = await evaluate(textState, true);
  await evaluate(`(() => { const s = [...document.querySelectorAll('[data-change="tx-type"]')].find(x => x.value === 'positive'); s.value = 'negative'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`!!document.querySelector('[data-act="tx-reset"]')`);
  await shot("5e-text-review");
  const textAfter = await evaluate(textState, true);
  if (textBefore.reviewed || !textAfter.reviewed || textAfter.negative !== textBefore.negative + textAfter.reviewed || !textAfter.note) throw new Error(`주관식 분류 고치기가 예상과 다름 ${JSON.stringify([textBefore, textAfter])}`);
  await evaluate(`document.querySelector('[data-act="tx-reset"]').click()`);
  await waitFor(`!document.querySelector('[data-act="tx-reset"]')`);
  results.push(`주관식 분류 고치기 OK (같은 글 ${textAfter.reviewed}건에 적용, 보고서 반영, 되돌림)`);

  }

  if (part("present")) {
  // 어두운 화면: 테마 버튼(시스템 → 밝게 → 어둡게)
  await evaluate(`document.getElementById('themeBtn').click()`);
  await evaluate(`document.getElementById('themeBtn').click()`);
  await waitFor(`document.documentElement.dataset.theme === 'dark'`);
  await evaluate(`location.hash = '#/dash/사전·사후 성과 변화'`);
  await waitFor(`!!document.querySelector('.paper.view svg')`);
  const darkSvg = await evaluate(`document.querySelector('.paper.view svg').innerHTML.includes('#1a1a19')`);
  if (!darkSvg) throw new Error("어두운 화면에서 차트가 어두운 테마로 그려지지 않음");
  // 툴팁: 첫 표시 요소 위로 포인터 이동
  const pt = await evaluate(`(() => { const g = document.querySelector('.paper.view .viz-mark'); g.scrollIntoView({ block: 'center' }); const r = g.getBoundingClientRect(); return { x: r.x + r.width * 0.6, y: r.y + r.height / 2 }; })()`);
  await sleep(150);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y });
  await waitFor(`!!document.querySelector('.viz-tip') && !document.querySelector('.viz-tip').hidden && document.querySelector('.viz-tip strong').textContent.length > 0`, 5000)
    .catch(async e => { throw new Error(`${e.message} / 좌표 ${JSON.stringify(pt)} 아래 요소: ${await evaluate(`(document.elementFromPoint(${pt.x}, ${pt.y})?.outerHTML || '없음').slice(0, 160)`)}`); });
  await shot("6-dash-dark-tooltip");
  results.push(`어두운 화면 차트·툴팁 OK ("${(await evaluate(`document.querySelector('.viz-tip').textContent`)).slice(0, 40)}")`);

  // 발표 모드
  await evaluate(`document.getElementById('presentBtn').click()`);
  await waitFor(`location.hash === '#/present/1' && !!document.querySelector('.p-stage .slide.t-cover')`);
  await sleep(700);
  await shot("7a-present-cover");
  await press("ArrowRight");
  await waitFor(`location.hash === '#/present/2' && !!document.querySelector('.p-stage .slide.t-stats')`);
  await sleep(700);
  await shot("7b-present-stats");
  await press("Digit4"); await press("Enter");
  await waitFor(`location.hash === '#/present/4'`);
  await sleep(900);
  await shot("7c-present-slide4-dark");
  await press("KeyT"); // 무대: 화면 테마 따름 → 밝은 무대
  await waitFor(`!!document.querySelector('.p-stage .slide.light')`);
  await sleep(900);
  await shot("7d-present-slide4-light");
  const total = await evaluate(`Number(document.querySelector('.p-count').textContent.split('/')[1])`);
  for (let i = 5; i <= total; i++) {
    await press("ArrowRight");
    await waitFor(`location.hash === '#/present/${i}'`);
    await sleep(850);
    await shot(`7e-present-${String(i).padStart(2, "0")}`);
  }
  await press("KeyN");
  await waitFor(`!!document.querySelector('.p-notes')`);
  await shot("7f-present-notes");
  await press("KeyN");
  await press("KeyO");
  await waitFor(`!!document.querySelector('.p-ov-grid')`);
  await sleep(300);
  await shot("7g-present-overview");
  await press("Escape");
  await waitFor(`!document.querySelector('.p-overview')`);
  // PDF 인쇄: beforeprint → 인쇄용 전체 슬라이드 → Page.printToPDF(16:9 쪽 크기)
  await evaluate(`window.dispatchEvent(new Event('beforeprint'))`);
  await waitFor(`!!document.querySelector('.p-print .slide')`);
  const nPrint = await evaluate(`document.querySelectorAll('.p-print .slide').length`);
  await sleep(500); // 인쇄용 슬라이드 전체(차트 SVG 포함)가 다 그려질 시간을 줌
  // 헤드리스 브라우저의 인쇄 파이프라인이 막 발표 모드로 전환한 직후 "Printing is not available"로 일시적으로
  // 실패할 때가 있음(내부 프린트 프로세스 준비 지연으로 보임) — 몇 차례 짧게 재시도
  let pdf;
  for (let attempt = 1; ; attempt++) {
    try { ({ data: pdf } = await cdp("Page.printToPDF", { preferCSSPageSize: true, printBackground: true }, 120000)); break; }
    catch (e) {
      if (attempt >= 4 || !/Printing is not available/.test(e.message)) throw e;
      await sleep(1000 * attempt);
    }
  }
  const pdfBuf = Buffer.from(pdf, "base64");
  await writeFile("out/browser/present-deck.pdf", pdfBuf);
  const pages = (pdfBuf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  await evaluate(`window.dispatchEvent(new Event('afterprint'))`);
  await waitFor(`!document.querySelector('.p-print .slide')`); // 인쇄용 전체 슬라이드 DOM(차트 다수)이 실제로 걷힌 뒤에 진행 — 안 그러면 직후 캡처가 CDP 응답 지연으로 넘어감
  if (pages !== nPrint) throw new Error(`발표 PDF 쪽수 ${pages} ≠ 슬라이드 ${nPrint}`);
  results.push(`발표 모드 ${total}장: 키보드 이동·숫자 이동·무대 전환·노트·개요 OK, PDF ${pages}쪽 → out/browser/present-deck.pdf`);

  // 모바일 폭(400px)
  await cdp("Emulation.setDeviceMetricsOverride", { width: 400, height: 860, deviceScaleFactor: 2, mobile: true });
  await sleep(500);
  await shot("8a-mobile-present", 90000);
  await press("Escape");
  await waitFor(`location.hash === '#/dash'`);
  await evaluate(`location.hash = '#/load'`);
  await waitFor(`!!document.querySelector('.sample')`);
  await sleep(300);
  const overflow = await evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  await shot("8b-mobile-load");
  if (overflow > 1) throw new Error(`모바일 폭에서 가로 스크롤 ${overflow}px`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

  }

  if (part("pwa")) {
  // PWA: 매니페스트·서비스워커·오프라인 동작
  const pwa = await evaluate(`(async () => {
    const m = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 20000))]);
    const keys = await caches.keys();
    const shell = keys.find(k => k.startsWith('survey-shell-'));
    const n = shell ? (await (await caches.open(shell)).keys()).length : 0;
    return { icons: m.icons.length, active: !!reg?.active, controlled: !!navigator.serviceWorker.controller, shell, n };
  })()`, true);
  if (!pwa.active || !pwa.shell || pwa.n < 50) throw new Error(`서비스워커 준비 안 됨: ${JSON.stringify(pwa)}`);
  offlinePhase = true;
  await cdp("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await cdp("Page.navigate", { url: `${BASE}?sw=1#/load` }, 20000).catch(e => { throw new Error(`오프라인 이동 실패: ${e.message}`); });
  await sleep(1000);
  await waitFor(`document.readyState === 'complete' && !!document.querySelector('.sample')`, 20000);
  await waitFor(`!document.getElementById('net').hidden`, 5000);
  await evaluate(`document.querySelector('[data-file="${SAMPLE}"]').click()`);
  await waitFor(`location.hash === '#/setup' && !!document.querySelector('.setup-workspace .column-workspace')`, 15000);
  await shot("9-offline-setup");
  await cdp("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  offlinePhase = false;
  results.push(`PWA: 아이콘 ${pwa.icons}개, 서비스워커 활성=${pwa.active}, 사전 캐시 ${pwa.n}개(${pwa.shell}), 오프라인 새로고침 후 샘플 분석 OK`);

  }

  if (part("guided")) {
  // 일반 이용자가 로컬 설정에서 직접 켜는 경로 그대로 검증한다(측정도구 묶음 → 카드형 설정이 함께 켜짐).
  await evaluate(`location.hash='#/settings'`);
  await waitFor(`!!document.querySelector('[data-change="local-feature"][data-id="measurement"]')`);
  await evaluate(`document.querySelector('[data-change="local-feature"][data-id="measurement"]').click()`);
  await waitFor(`document.querySelector('[data-change="local-feature"][data-id="guided"]').checked`);
  await evaluate(`location.hash='#/business'`);
  await waitFor(`!!document.querySelector('[data-change="kpi-purpose"]')`);
  await evaluate(`document.querySelector('[data-change="kpi-purpose"][data-id="change"]').click()`);
  await evaluate(`document.querySelector('[data-act="kpi-quick"][data-id="diff"]').click()`);
  await waitFor(`!!document.querySelector('article.kpi-editor-card select[data-field="targetRef"]')`);
  const guided = await evaluate(`(async () => {
    const {state,compute}=await import('./js/ui/store.js');
    const before=state.kpis.at(-1);
    if(before.target!==null || !compute().evaluation.results.at(-1).error) throw Error('목표 기본값/문항 미선택 검증 실패');
    const select=[...document.querySelectorAll('article.kpi-editor-card select[data-field="targetRef"]')].at(-1);
    select.value=[...select.options].find(o=>o.value.startsWith('@item:')).value;
    select.dispatchEvent(new Event('change',{bubbles:true}));
    const result=compute().evaluation.results.at(-1);
    if(result.judgment!=='목표 미설정' || !Number.isFinite(result.actualValue)) throw Error('명시적 문항 선택 계산 실패');
    return {value:result.actualValue, judgment:result.judgment};
  })()`,true);
  await shot('10-guided-kpi');
  await evaluate(`document.querySelector('[data-act="kpi-tab"][data-tab="admin"]').click()`);
  await waitFor(`!!document.querySelector('[data-panel="admin"]')`);
  await evaluate(`document.querySelector('[data-act="improvement-add"]').click()`);
  await waitFor(`!!document.querySelector('[data-change="improvement-edit"]')`);
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await shot('10b-guided-mobile');
  await cdp('Emulation.clearDeviceMetricsOverride');
  // 전체 공개된 기능은 로그아웃 뒤에도 보일 수 있다. 그 경우에도 관리자 경로 자체는
  // 반드시 로그인 화면으로 막혀야 한다. 기능 플래그와 권한 경계를 혼동하지 않는다.
  await evaluate(`(async()=>{(await import('./js/auth/session.js')).clearSession(); location.hash='#/admin';})()`,true);
  // 클라우드 로그인이 닫힌 뒤에는 입력칸 대신 '관리자 로그인 종료' 안내로 막힌다.
  await waitFor(`!!document.querySelector('[data-act="login-back"]') && !document.querySelector('#loginEmail') && !document.querySelector('[aria-label="관리자 메뉴"]')`);
  await shot('11-login-closed');
  results.push('간편 KPI: 목적 필터·목표 미설정·명시적 문항 선택·개선 과제·모바일 캡처 OK / 로그아웃 뒤 관리자 경로 차단(로그인 종료 안내) OK '+JSON.stringify(guided));

  // 보기에서 고르는 문항: 예전에 주관식으로 읽은 작업은 단추로 바꾸고, 보기별 비율이 보고서와 발표에 실린다
  await evaluate(`(async () => { const m = await import('./js/ui/store.js'); const act = ['직업 체험', '직업 체험', '멘토링', '캠프'];
    m.loadDataset({ fileName: '선택형.xlsx', source: 'file', sheets: [{ name: '응답', headers: ['성별', '가장 좋았던 활동은 무엇인가요?', '만족한다', '유익했다'], rows: Array.from({ length: 60 }, (_, i) => [i % 2 ? '남' : '여', act[i % 4], 3 + i % 3, 2 + i % 4]) }] });
    const c = m.state.codebook.columns[1]; c.role = c.auto.role = 'text'; m.invalidate(); location.hash = '#/load'; })()`, true);
  await sleep(300);
  await evaluate(`location.hash = '#/setup'`);
  await waitFor(`!!document.querySelector('[data-act="choice-apply"]')`);
  await evaluate(`document.querySelector('[data-act="choice-apply"]').click()`);
  await waitFor(`!document.querySelector('[data-act="choice-apply"]')`);
  await evaluate(`location.hash = '#/dash/' + encodeURIComponent('선택 문항 분석')`);
  await waitFor(`!!document.querySelector('.paper.view svg') && document.querySelector('.paper.view table')?.textContent.includes('직업 체험')`);
  await shot("5f-choice");
  if (!await evaluate(`import('./js/ui/store.js').then(m => m.deckSlides().some(s => s.id === 'choice-s0c1'))`, true)) throw new Error("선택 문항이 발표 자료에 없음");
  results.push("선택형 문항 OK (주관식으로 읽은 문항 바꾸기, 보고서 표·그래프, 발표)");

  // 보기 선택 비율 지표: 문항과 보기를 고르면 실적이 계산된다
  await evaluate(`(async () => { const m = await import('./js/ui/store.js'); m.state.kpis = [{ id: 'K1', name: '직업 체험 선호', stage: '단기성과', metric: 'optionRate', targetRef: '@item:s0c1', options: [], target: 40, direction: 'up', unit: '%' }]; m.invalidate(); location.hash = '#/business'; })()`, true);
  await waitFor(`!!document.querySelector('[data-act="kpi-tab"][data-tab="quick"]')`);
  await evaluate(`document.querySelector('[data-act="kpi-tab"][data-tab="quick"]').click()`);
  await waitFor(`document.querySelectorAll('.kpi-opts input').length === 3`);
  await evaluate(`document.querySelector('.kpi-opts input[value="직업 체험"]').click()`);
  await waitFor(`document.querySelector('.kpi-result-strip b')?.textContent === '50%'`);
  await waitFor(`document.querySelector('.kpi-opts input[value="직업 체험"]')?.checked`);
  results.push("보기 선택 비율 지표 OK (보기 고르기, 실적 계산)");

  // 보기마다 열이 나뉜 복수응답 파일은 한 문항으로 모이고, 데이터 설정에서 알려 준다
  await evaluate(`(async () => { const m = await import('./js/ui/store.js'), { matrixToSheet } = await import('./js/io/parse.js');
    const rows = Array.from({ length: 40 }, (_, i) => [i % 2 ? '남' : '여', i % 2, i % 3 ? 0 : 1, i % 4 ? 0 : 1, 3 + i % 3]);
    m.loadDataset({ fileName: '나뉜열.xlsx', source: 'file', sheets: [matrixToSheet('응답', [['성별', '좋았던 활동(모두 선택)_카약', '좋았던 활동(모두 선택)_캠프', '좋았던 활동(모두 선택)_별보기', '만족한다'], ...rows])] }); location.hash = '#/load'; })()`, true);
  await sleep(300);
  await evaluate(`location.hash = '#/setup'`);
  await waitFor(`document.querySelector('.warnings')?.textContent.includes('한 문항으로 모았습니다')`);
  if (!await evaluate(`import('./js/ui/store.js').then(m => m.compute().analysis.multi.length === 1 && m.compute().analysis.cross.length === 1)`, true)) throw new Error("나뉜 열이 한 문항으로 모이지 않음");
  results.push("보기마다 나뉜 열 모으기 OK");

  // 부정적으로 묻는 문항은 뒤집고 이유를 보여 주며, 한 번에 되돌릴 수 있다. 척도 범위를 바꾸면 보기 점수도 따라간다
  await evaluate(`(async () => { const m = await import('./js/ui/store.js'), { matrixToSheet } = await import('./js/io/parse.js');
    const word = ['전혀 그렇지 않다', '그렇지 않다', '그렇다', '매우 그렇다'], rows = Array.from({ length: 40 }, (_, i) => [2 + i % 4, 2 + (i + 1) % 4, 5 - i % 4, i % 9 === 8 ? '그런 편이다' : word[i % 4], i % 8 ? '남' : '남자']);
    m.loadDataset({ fileName: '방향.xlsx', source: 'file', sheets: [matrixToSheet('응답', [['내용에 만족한다', '강사가 친절했다', '활동이 지루했다', '안전하다고 느꼈다', '성별'], ...rows])] }); location.hash = '#/load'; })()`, true);
  await sleep(300);
  await evaluate(`location.hash = '#/setup'`);
  await waitFor(`document.querySelector('.warnings')?.textContent.includes('부정적으로 묻는 문항 1개') && document.querySelector('.warnings').textContent.includes('남자→남')`);
  await evaluate(`document.querySelector('[data-act="setup-mode"][data-mode="quick"]')?.click()`);
  await evaluate(`document.querySelector('[data-act="column-select"][data-key="s0c2"]').click()`);
  await waitFor(`!!document.querySelector('.review-box [data-act="col-flip"]')`);
  const pick = `import('./js/ui/store.js').then(m => { const c = m.state.codebook.columns, A = m.compute().analysis; return [c[2].reverse, !!c[2].checked, c[3].scale.max, A.items[3].n, A.items[3].invalid]; })`;
  if (!(await evaluate(pick, true))[0]) throw new Error("부정 문항이 뒤집히지 않음");
  await evaluate(`document.querySelector('.review-box [data-act="col-flip"]').click()`);
  await waitFor(`!document.querySelector('.review-box [data-act="col-flip"]')`);
  await evaluate(`document.querySelector('[data-act="column-select"][data-key="s0c3"]').click()`);
  await waitFor(`!!document.querySelector('[data-key="s0c3"][data-field="max"]')`);
  await evaluate(`(() => { const el = document.querySelector('[data-key="s0c3"][data-field="max"]'); el.value = document.querySelector('[data-key="s0c3"][data-field="max"]').value === '5' ? '4' : '5'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(300);
  const after = await evaluate(pick, true);
  if (after[0] || !after[1] || after[3] !== 40 || after[4]) throw new Error("점수 방향·척도 범위 고치기가 맞지 않음: " + JSON.stringify(after));
  results.push("부정 문항 뒤집기·되돌리기, 척도 범위에 맞춘 보기 점수, 같은 답 합치기 OK");

  // 세 가지 보기는 3점, 100점 만점 문항은 100점 척도로 읽고, 다른 문항과 반대로 움직이는 문항은 뒤집기 전에 확인을 받는다
  await evaluate(`(async () => { const m = await import('./js/ui/store.js'), { matrixToSheet } = await import('./js/io/parse.js');
    const w = ['불만족', '보통', '만족'], rows = Array.from({ length: 48 }, (_, i) => { const k = i % 4; return [2 + k, 2 + (k + (i % 5 === 0)) % 4, 2 + k, 5 - k, 55 + k * 15, w[i % 3]]; });
    m.loadDataset({ fileName: '세단계.xlsx', source: 'file', sheets: [matrixToSheet('응답', [['내용이 알찼다', '강사가 친절했다', '또 오고 싶다', '시간이 아까웠다', '안전 관리 (100점 만점)', '식사'], ...rows])] }); location.hash = '#/load'; })()`, true);
  await sleep(300);
  await evaluate(`location.hash = '#/setup'`);
  await waitFor(`document.querySelector('.warnings')?.textContent.includes('3점 척도로 계산') && document.querySelector('.warnings').textContent.includes('다른 문항의 점수가 높을수록 낮습니다')`);
  await evaluate(`document.querySelector('[data-act="column-select"][data-key="s0c3"]').click()`);
  await waitFor(`!!document.querySelector('.review-box [data-act="col-flip"][data-key="s0c3"]')`);
  await evaluate(`document.querySelector('.review-box [data-act="col-flip"][data-key="s0c3"]').click()`);
  await waitFor(`!document.querySelector('.warnings')?.textContent.includes('다른 문항의 점수가 높을수록 낮습니다')`);
  const kinds = await evaluate(`import('./js/ui/store.js').then(m => { const c = m.state.codebook.columns, A = m.compute().analysis; return [c[3].reverse, c[4].scale.max, A.items[4].top2, c[5].scale.max, Math.round(A.items[5].top2)]; })`, true);
  if (JSON.stringify(kinds) !== "[true,100,50,3,33]") throw new Error("3점·100점 문항 읽기가 맞지 않음: " + JSON.stringify(kinds));
  results.push("3점·100점 문항 읽기, 반대로 움직이는 문항 확인 OK");
  }

  if (part("a11y")) {
  // 접근성 자동 검사(axe): 주요 화면을 넓은 화면·휴대폰 폭, 밝은·어두운 화면에서 모두 확인. 위반이 하나라도 있으면 실패
  const axe = await readFile("node_modules/axe-core/axe.min.js", "utf8");
  const screens = [["load", ".sample"], ["setup", ".setup-workspace"], ["business", ".quick-kpis"], ["dash", ".cards"], ["dash/사전·사후 성과 변화", ".paper"], ["dash/__quality", ".tbl"], ["dash/__text", "main"], ["report", "#reportPaper"], ["history", ".timeline"], ["settings", "main"], ["references", "main"], ["updates", "main"], ["present/2", ".p-stage .slide"]];
  const found = new Map();
  await evaluate(`${axe};0`);
  const check = async (route, theme, width) => {
    const list = await evaluate(`axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"], resultTypes: ["violations"] }).then(r => r.violations.flatMap(v => v.nodes.map(n => ({ id: v.id, help: v.help, at: n.target.join(" "), html: n.html.slice(0, 140) }))))`, true);
    list.forEach(v => { const k = `${v.id} ${v.at}`; if (!found.has(k)) found.set(k, `${v.id} — ${v.help}\n    ${theme} ${width}px #/${route} ${v.at}\n    ${v.html}`); });
  };
  for (const [theme, width, mobile] of [["light", 1400, false], ["dark", 1400, false], ["light", 390, true], ["dark", 390, true]]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height: mobile ? 844 : 1000, deviceScaleFactor: 1, mobile });
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }] });
    for (const [route, sel] of screens) {
      await evaluate(`location.hash = ${JSON.stringify(`#/${route}`)}`);
      await waitFor(`!!document.querySelector(${JSON.stringify(sel)})`);
      await sleep(350);
      await check(route, theme, width);
    }
  }
  // 측정도구 기능을 켠 성과지표 화면(카드형 설정)
  await evaluate(`location.hash = '#/settings'`);
  await waitFor(`!!document.querySelector('[data-change="local-feature"][data-id="measurement"]')`);
  await evaluate(`document.querySelector('[data-change="local-feature"][data-id="measurement"]').click(); location.hash = '#/business'`);
  await waitFor(`!!document.querySelector('[data-change="kpi-purpose"]')`);
  await sleep(350);
  await check("business(측정도구)", "dark", 390);
  if (found.size) throw new Error(`접근성 위반 ${found.size}건\n  ${[...found.values()].slice(0, 25).join("\n  ")}`);
  results.push(`접근성 자동 검사: 화면 ${screens.length}개 × 폭·밝기 4가지 + 측정도구 화면 위반 0건`);
  }

  console.log(results.map(r => `OK ${r}`).join("\n"));
} catch (e) {
  await shot(`error${ONLY && `-${ONLY}`}`).catch(() => {});
  if (results.length) console.log(results.map(r => `OK ${r}`).join("\n"));
  console.error("E2E 실패:", e.message);
  process.exitCode = 1;
} finally {
  if (problems.length) { console.log(`브라우저 경고/오류 ${problems.length}건:`); problems.slice(0, 20).forEach(p => console.log("  " + p)); }
  ws.close(); await killBrowserTree();
}
