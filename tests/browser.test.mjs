// בדיקת הלוח ב-Chrome עם שירות זיהוי מדומה. מפעיל שרת נפרד עם תיקייה זמנית, ואינו נוגע בשיעורים האמיתיים.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire('C:/Users/Uri/claude-tools/playwright/package.json')('playwright');

const PORT = 20000 + (process.pid % 20000);
const URL_ = `http://localhost:${PORT}/`;
const DATA = mkdtempSync(join(tmpdir(), 'kolboard-'));
const files = () => readdirSync(DATA).filter((f) => /^lesson-.*json$/.test(f)).map((f) => JSON.parse(readFileSync(join(DATA, f), 'utf8')));
let server;
function startServer() {
  server = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('../tools/serve.ps1', import.meta.url))],
    { env: { ...process.env, KOLBOARD_PORT: String(PORT), KOLBOARD_DATA: DATA, KOLBOARD_NO_BROWSER: '1' }, stdio: 'ignore' });
  return waitServer();
}
async function waitServer() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${URL_}ping`)).ok) return; } catch { /* עוד לא עלה */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not start');
}
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let browser, ctx, page, errors, external;

before(async () => {
  await startServer();
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
});
after(async () => { await browser.close(); server.kill(); rmSync(DATA, { recursive: true, force: true }); });
beforeEach(async () => {
  for (const f of readdirSync(DATA)) { if (f !== 'תמונות') rmSync(join(DATA, f)); else for (const p of readdirSync(join(DATA, f))) rmSync(join(DATA, f, p)); }
  ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });
  page = await newPage();
  await page.goto(URL_);
});
async function newPage() {
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000); page.setDefaultNavigationTimeout(20000);
  errors = []; external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => !r.url().startsWith(URL_) && !/^(blob|data):/.test(r.url()) && external.push(r.url()));
  await page.addInitScript(() => {
    window.recs = []; window.beeps = [];
    window.failStart = null;
    const real = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () { const o = real.call(this); const s = o.start.bind(o); o.start = (t) => { window.beeps.push(o.frequency.value); s(t); }; return o; };
    window.webkitSpeechRecognition = window.SpeechRecognition = class {
      constructor() { window.recs.push(this); this.results = []; this.active = false; }
      start() {
        this.active = true;
        setTimeout(() => {
          if (!this.active) return;
          this.t0 = performance.now();
          this.onstart?.();
          if (window.failStart) this.fail(window.failStart);
        }, 5);
      }
      abort() { this.active = false; }
      stop() { this.end(); }
      end() { this.active = false; this.onend?.(); }
      fail(error) { this.onerror?.({ error }); this.end(); }
      emit(text, isFinal) {
        const i = this.results.findIndex((r) => !r.isFinal);
        const at = i === -1 ? this.results.length : i;
        const r = [{ transcript: text, confidence: 0.9 }]; r.isFinal = isFinal;
        this.results[at] = r;
        this.onresult?.({ resultIndex: at, results: this.results });
      }
    };
    window.rec = () => window.recs.at(-1);
    window.say = (t) => window.rec().emit(t, true);
  });
  return page;
}
afterEach(async () => {
  for (const p of ctx.pages()) await p.goto('about:blank').catch(() => {}); // השמירה האחרונה נשלחת ביציאה מהדף
  await new Promise((r) => setTimeout(r, 250));
  await ctx.close();
});

const state = () => page.evaluate(() => document.body.dataset.state);
const until = (s, timeout = 5000) => page.waitForFunction((x) => document.body.dataset.state === x, s, { timeout });
const say = (...ts) => page.evaluate((l) => l.forEach((t) => window.say(t)), ts);
const board = () => page.$$eval('.line', (l) => l.map((x) => x.textContent));
const log = () => page.evaluate(() => new Promise((r) => setTimeout(() => r(JSON.parse(localStorage.getItem('kol-board-log-v1') ?? '[]')), 1200)));
const start = async () => { await page.click('#power'); await until('standby'); };
const openLog = async () => { await page.click('.actions [data-panel=settings]'); await page.click('#panel-settings [data-panel=log]'); };
const press = (id) => page.click(`[data-command=${id}]`);
const shot = (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${n}.png` });
const clean = () => { assert.deepEqual(errors, []); assert.deepEqual(external, []); };

test('full flow: standby writes nothing, open, dictate, commands, close', async () => {
  await shot('1-off');
  assert.equal(await state(), 'off');
  await start();
  await say('בוקר טוב תלמידים', 'פקודה מחק שורה');
  assert.deepEqual(await board(), ['']);
  await shot('2-standby');
  await say('עגבנייה');
  assert.equal(await state(), 'writing');
  await say('ריכוז הגלוקוז בדם הוא 110 mg/dL', 'שורה חדשה', 'ההורמון ADH מגביר את החדירות בצינור המאסף',
    'שורה חדשה', 'קצב הסינון הכלייתי (GFR) הוא 90 מ״ל לדקה');
  await page.evaluate(() => window.rec().emit('ריכוז יוני Na+ בנוזל הבין תאי', false));
  await shot('3-writing');
  assert.equal((await page.textContent('#interim')).trim(), 'ריכוז יוני Na+ בנוזל הבין תאי');
  await say('טעות', 'שורה חדשה', 'עוד טעות', 'פקודה מחק שורה', 'תיקון אבטיח טוב מי מפריע');
  assert.equal(await state(), 'standby');
  assert.equal(await page.textContent('#interim'), '');
  const b = await board();
  assert.equal(b.at(-1), 'תיקון');
  assert.equal(b.length, 4);
  // 110 לפני mg/dL, משמאל לימין
  const run = await page.$eval('.line bdi', (e) => [e.textContent, getComputedStyle(e).direction]);
  assert.deepEqual(run, ['110 mg/dL', 'ltr']);
  assert.deepEqual(await page.evaluate(() => window.beeps), [523, 784, 659, 392]);
  clean();
});

test('privacy: standby speech is logged as a word count unless test mode is on', async () => {
  await start();
  await say('סוד של תלמיד', 'קניתי עגבנייה בשוק', 'עגבנייה', 'טקסט אבטיח שיחה פרטית');
  await page.evaluate(() => window.rec().emit('זמני פרטי', false));
  assert.equal(await page.textContent('#interim'), '');
  await page.evaluate(() => window.rec().end());
  let raw = JSON.stringify(await log());
  for (const s of ['סוד', 'בשוק', 'פרטית', 'זמני']) assert.ok(!raw.includes(s), s);
  assert.ok(raw.includes('3 מילים') && raw.includes('מילת הפתיחה נאמרה בתוך דיבור'));
  await openLog(); await page.check('#testMode');
  await until('standby');
  await page.waitForFunction(() => window.recs.length === 2 && window.rec().onstart);
  await say('דיבור בזמן בדיקה');
  assert.ok(JSON.stringify(await log()).includes('דיבור בזמן בדיקה'));
  await page.reload();
  assert.equal(await page.isChecked('#testMode'), false);
  clean();
});

test('routine renewal keeps writing, no duplicates, stale session is ignored', async () => {
  await start();
  await say('עגבנייה', 'אחת');
  await page.evaluate(() => {
    const r = window.rec();
    r.onresult({ resultIndex: 0, results: r.results }); // Chrome שולח שוב תוצאות שכבר עובדו
    r.fail('no-speech');
  });
  await page.waitForFunction(() => window.recs.length === 2 && window.rec().active);
  await page.waitForTimeout(50);
  assert.equal(await state(), 'writing');
  await page.evaluate(() => { window.recs[0].emit('ישן', true); window.recs[0].onend(); });
  await say('שתיים');
  assert.deepEqual(await board(), ['אחת שתיים']);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.recs.filter((r) => r.active).length), 1);
  assert.deepEqual(await page.evaluate(() => window.beeps), [523, 784]);
  clean();
});

test('network fault: indication, one sound, growing delays, returns to standby', async () => {
  await start();
  await say('עגבנייה', 'לפני');
  await page.evaluate(() => { window.failStart = 'network'; window.rec().fail('network'); });
  await until('fault');
  await shot('4-fault');
  await page.waitForFunction(() => window.recs.length >= 3, null, { timeout: 8000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.failStart = null; });
  await until('standby', 15000);
  await say('לא להיכתב');
  assert.deepEqual(await board(), ['לפני']);
  await say('עגבנייה', 'אחרי');
  assert.deepEqual(await board(), ['לפני אחרי']);
  assert.equal(await page.evaluate(() => window.beeps.filter((f) => f === 196).length), 3);
  const l = await log();
  assert.equal(l.filter((e) => e.type === 'fault').length, 1);
  assert.ok(l.filter((e) => e.type === 'retry').length >= 1);
  clean();
});

test('five minute limit of Chrome: renewed in a quiet moment, never a fault', async () => {
  await page.clock.install();
  // הצפצופים של המיקרופון המדומה נספרים בשעון המואץ כדיבור שלא זוהה, ולכן כאן יש שקט
  await page.addInitScript(() => { for (const n of ['getFloatTimeDomainData', 'getByteTimeDomainData']) AnalyserNode.prototype[n] = (a) => a.fill(n[3] === 'B' ? 128 : 0); });
  await page.goto(URL_); // כדי שגם הבודק הפנימי ירוץ לפי השעון המדומה
  await page.click('#power');
  const run = async (sec) => { for (let i = 0; i < sec; i += 5) { await page.clock.runFor(5000); if (i % 50 === 0) await say('מילה'); } };
  await page.clock.runFor(200); await page.waitForFunction(() => window.recs.length === 1); await page.clock.runFor(200);
  await say('עגבנייה');
  await run(290);
  assert.equal(await page.evaluate(() => window.recs.length), 2);
  assert.equal(await state(), 'writing');
  await run(100);
  const age = () => page.evaluate(() => performance.now() - window.rec().t0);
  // מדבר בלי הפסקה, אין רגע שקט, ו-Chrome מנתק
  while (await age() < 275000) { await page.evaluate(() => window.rec().emit('מדבר בלי הפסקה', false)); await page.clock.runFor(5000); }
  assert.equal(await page.evaluate(() => window.recs.length), 2);
  await page.evaluate(() => window.rec().fail('network'));
  await page.clock.runFor(500);
  assert.equal(await state(), 'writing');
  assert.equal(await page.evaluate(() => window.beeps.filter((f) => f === 196).length), 0);
});

test('retries stop after the limit, and return of network revives', async () => {
  await page.clock.install();
  await page.click('#power');
  await page.clock.runFor(200);
  await page.waitForFunction(() => window.recs.length === 1);
  await page.clock.runFor(200);
  await page.evaluate(() => { window.failStart = 'network'; window.rec().fail('network'); });
  for (let i = 0; i < 60; i++) { await page.clock.runFor(5000); await page.evaluate(() => 0); }
  const n = await page.evaluate(() => window.recs.length);
  assert.equal(n, 9); // הפעלה אחת ועוד שמונה ניסיונות
  assert.match(await page.textContent('#modeHint'), /כבו והפעילו/);
  await page.evaluate(() => { window.failStart = null; dispatchEvent(new Event('online')); });
  for (let i = 0; i < 5; i++) { await page.clock.runFor(1000); await page.evaluate(() => 0); }
  assert.equal(await state(), 'standby');
});

test('offline event faults at once and online recovers', async () => {
  await start(); await say('עגבנייה');
  await ctx.setOffline(true);
  await until('fault', 2000);
  await ctx.setOffline(false);
  await until('writing', 8000); // תקלה קצרה: הכתיבה ממשיכה
});

test('blocked microphone: clear message, no retry loop', async () => {
  await start();
  await page.evaluate(() => window.rec().fail('not-allowed'));
  await until('fault');
  assert.match(await page.textContent('#modeHint'), /Chrome חסם את המיקרופון/);
  await page.waitForTimeout(2500);
  assert.equal(await page.evaluate(() => window.recs.length), 1);
});

test('service that closes immediately again and again becomes a fault', async () => {
  await start();
  await page.evaluate(() => {
    const C = window.webkitSpeechRecognition.prototype; const s = C.start;
    C.start = function () { s.call(this); setTimeout(() => this.active && this.end(), 30); };
    window.rec().end();
  });
  await until('fault', 8000);
});

test('power off stops everything, restart works, no double start', async () => {
  await start(); await say('עגבנייה', 'א');
  await page.click('#power');
  assert.equal(await state(), 'off');
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.recs.filter((r) => r.active).length), 0);
  await page.click('#power'); await until('standby');
  await page.click('#power'); await page.click('#power'); await until('standby');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.recs.filter((r) => r.active).length), 1);
  assert.deepEqual(await board(), ['א']);
  clean();
});

test('log: counters per test, download, survives reload, long text scrolls', async () => {
  await openLog(); await page.click('#startTest'); await start();
  for (let i = 0; i < 3; i++) await say('עגבנייה', 'קצב הסינון הכלייתי GFR הוא 90 מ״ל לדקה', 'שורה חדשה', 'אבטיח');
  await page.waitForTimeout(200);
  const counts = await page.$$eval('#counts dd', (d) => d.map((x) => x.textContent));
  assert.deepEqual(counts.slice(0, 5), ['3', '3', '3', '0', '0']);
  await say('עגבנייה');
  for (let i = 0; i < 24; i++) await say('הכליות מסננות את הדם ומווסתות את מאזן המים והמלחים בגוף', 'שורה חדשה');
  await page.evaluate(() => window.rec().emit('טקסט זמני ארוך מאוד '.repeat(12) + 'סוף', false));
  await page.waitForTimeout(100);
  await shot('5-log');
  const seen = await page.evaluate(() => { const c = document.querySelector('.caret').getBoundingClientRect(); const b = document.querySelector('#board').getBoundingClientRect(); return c.height > 10 && c.top >= b.top && c.bottom <= b.bottom + 1; });
  assert.ok(seen, 'caret visible');
  const tail = await page.evaluate(() => { const s = document.querySelector('#interim span').getBoundingClientRect(); const b = document.querySelector('#interim').getBoundingClientRect(); return s.left >= b.left && s.right > b.right; });
  assert.ok(tail, 'end of long interim is visible');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
  const csv = readFileSync(await dl.path(), 'utf8');
  assert.ok(csv.startsWith('\uFEFFתאריך') && csv.includes('1. פתיחה וסגירה'));
  await page.waitForTimeout(1200);
  await page.reload();
  assert.ok((await log()).length > 20);
  clean();
});

test('keyboard: typing, dictation at the moved cursor, undo, formatting, paste, cut, erase', async () => {
  await page.click('.page');
  await page.keyboard.type('הדם נכנס');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await start(); await say('עגבנייה', 'העשיר');
  assert.deepEqual(await board(), ['הדם העשיר נכנס']);
  await page.click('.page'); await page.keyboard.press('Control+End');
  await page.keyboard.type(' לב'); await page.keyboard.press('Enter'); await page.keyboard.type('שורה');
  assert.deepEqual(await board(), ['הדם העשיר נכנס לב', 'שורה']);
  await page.keyboard.press('Backspace'); await page.keyboard.press('Control+Backspace'); await page.keyboard.press('Backspace');
  assert.deepEqual(await board(), ['הדם העשיר נכנס לב']);
  await page.keyboard.press('Control+z'); assert.equal((await board()).length, 2);
  await page.keyboard.press('Control+y'); assert.equal((await board()).length, 1);
  await page.keyboard.press('Control+a'); await page.keyboard.press('Control+b');
  assert.equal(await page.textContent('.line .b'), 'הדם העשיר נכנס לב');
  await page.keyboard.press('Control+x'); assert.deepEqual(await board(), ['']);
  await page.keyboard.press('Control+v'); assert.deepEqual(await board(), ['הדם העשיר נכנס לב']);
  await page.evaluate(() => navigator.clipboard.writeText('אחת\n\tשתיים'));
  await page.keyboard.press('Enter'); await page.keyboard.press('Control+v');
  assert.deepEqual(await board(), ['הדם העשיר נכנס לב', 'אחת', '\tשתיים']);
  await page.keyboard.press('Tab'); assert.equal((await board())[2], '\tשתיים\t'); await page.keyboard.press('Shift+Tab'); assert.equal((await board())[2], '\tשתיים');
  assert.equal(await page.evaluate(() => document.activeElement.className), 'page');
  clean();
});

test('caret sits at the left end of the line, also after English and on wrapped lines', async () => {
  await start(); await say('עגבנייה');
  await say('כתב גדול יותר', 'כתב גדול יותר', 'גדול', 'כתב רגיל', 'כתב קטן יותר', 'כתב קטן יותר', 'קטן', 'כתב רגיל');
  const sizes = await page.$$eval('.line span', (s) => s.map((x) => parseFloat(getComputedStyle(x).fontSize)));
  assert.ok(sizes[0] > 1.4 * 32 && sizes.at(-1) < 0.75 * 33, String(sizes));
  const end = await page.evaluate(() => { const c = document.querySelector('.caret').getBoundingClientRect(); const s = [...document.querySelectorAll('.line span')].at(-1).getBoundingClientRect(); return [Math.abs(c.right - s.left), c.height, s.height]; });
  assert.ok(end[0] < 6 && Math.abs(end[1] - end[2]) < 4, String(end));
  await shot('13-sizes');
  await say('שורה חדשה');
  for (const t of ['ההורמון ADH', 'ריכוז של 110 mg/dL', 'יוני Na+', 'הכליות מסננות את הדם '.repeat(9) + 'GFR']) {
    await say(t);
    const gap = await page.evaluate(() => {
      const line = [...document.querySelectorAll('.line')].at(-1);
      const r = document.createRange(); r.selectNodeContents(line);
      const rects = [...r.getClientRects()]; const low = Math.max(...rects.map((b) => b.bottom));
      const left = Math.min(...rects.filter((b) => b.bottom > low - 10).map((b) => b.left));
      const c = document.querySelector('.caret').getBoundingClientRect();
      return Math.abs(c.right - left) + Math.max(0, Math.abs(c.bottom - low) - 6);
    });
    assert.ok(gap < 6, `${t}: ${gap}`);
    await say('שורה חדשה');
  }
  clean();
});

test('tab columns line up on screen, caret follows, Word copy keeps tabs', async () => {
  await start(); await say('עגבנייה', 'הורמון טאב בלוטה טאב ריכוז שורה חדשה', 'אינסולין טאב לבלב טאב 110 mg/dL שורה חדשה', 'ADH טאב היפופיזה');
  const right = (line, word) => page.evaluate(([line, word]) => {
    const w = document.createTreeWalker(document.querySelectorAll('.line')[line], NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const i = w.currentNode.data.indexOf(word); if (i > -1) { const r = document.createRange(); r.setStart(w.currentNode, i); r.setEnd(w.currentNode, i + word.length); return r.getBoundingClientRect().right; } }
    return null;
  }, [line, word]);
  const near = (a, b) => assert.ok(a !== null && Math.abs(a - b) < 3, `${a} ${b}`);
  const second = await right(0, 'בלוטה'); near(await right(1, 'לבלב'), second); near(await right(2, 'היפופיזה'), second);
  near(await right(1, '110 mg/dL'), await right(0, 'ריכוז')); assert.ok(second < await right(0, 'הורמון'));
  const caret = () => page.evaluate(() => document.querySelector('.caret').getBoundingClientRect().right);
  const was = await caret(); await say('טאב'); near(await caret(), await right(0, 'ריכוז')); assert.ok(await caret() < was);
  await shot('12-columns');
  await page.click('.actions [data-panel=lessons]'); await page.click('#copyBoard');
  assert.match(await page.textContent('#modeHint'), /הועתק/);
  const plain = await page.evaluate(() => navigator.clipboard.readText()); assert.match(plain, /הורמון\tבלוטה\tריכוז/);
  await page.evaluate(() => { window.print = () => {}; }); await page.click('#printBoard');
  await page.pdf({ preferCSSPageSize: true, path: SHOTS ? `${SHOTS}/columns.pdf` : undefined });
  clean();
});

test('toolbox: buttons and voice format the board; font and size are remembered', async () => {
  await start(); await say('עגבנייה', 'בולד', 'מאזן המים', 'כתב רגיל', 'שורה חדשה', 'טאב', 'ההורמון', 'פתח סוגריים', 'צבע אדום', 'ADH', 'כתב רגיל', 'סגור סוגריים', 'שים חץ', 'ספיגת מים', 'קו מתחת למילה');
  await page.click('.actions [data-panel=tools]');
  await page.dblclick('.line:nth-child(2) .c-red');
  await press('colorBlue');
  assert.equal(await page.textContent('.page .c-blue'), 'ADH');
  assert.equal(await page.textContent('.page .u'), 'מים');
  assert.equal(await page.textContent('.page .b'), 'מאזן המים');
  assert.equal((await board())[1], '\tההורמון (ADH) ← ספיגת מים');
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.page')).fontSize));
  const first = await size(); assert.ok(first > 30 && first < 36, String(first));
  await say('כתב גדול יותר'); assert.equal(await size(), first); await say('גודל רגיל', 'כל הלוח גדול יותר'); assert.ok(await size() > first);
  await shot('6-tools');
  await page.click('.actions [data-panel=settings]'); await page.selectOption('#font', 'david');
  await page.waitForTimeout(1300); await page.reload();
  assert.ok(await size() > first);
  assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('.page')).fontFamily), /David/);
  assert.equal((await board()).length, 2);
  clean();
});

test('fonts change only from now on: screen, new board, reload, copy, PDF', async () => {
  await start(); await say('עגבנייה', 'בפונט הרגיל פונט דוד מכאן דוד', 'פונט אריאל', 'וכאן אריאל');
  const fonts = () => page.$$eval('.line span', (s) => s.map((x) => [x.textContent.trim(), getComputedStyle(x).fontFamily.split(',')[0].replaceAll('"', '')]));
  const base = await page.evaluate(() => getComputedStyle(document.querySelector('.page')).fontFamily); assert.match(base, /^Rubik/);
  assert.deepEqual(await fonts(), [['מכאן דוד', 'David Libre'], ['וכאן אריאל', 'Arial']]);
  assert.ok(await page.evaluate(() => document.fonts.check('30px "David Libre"')));
  const gap = () => page.evaluate(() => { const s = [...document.querySelectorAll('.line span')].at(-1).getBoundingClientRect(); return Math.abs(document.querySelector('.caret').getBoundingClientRect().right - s.left); });
  assert.ok(await gap() < 4, String(await gap()));
  await shot('14-fonts');
  await page.click('.actions [data-panel=lessons]'); await page.click('#copyBoard');
  const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text());
  assert.match(html, /font-family:\s*David/);
  await say('פקודה לוח חדש', 'לוח שני'); assert.deepEqual(await fonts(), [['לוח שני', 'Arial']]);
  await page.waitForTimeout(1300); await page.reload();
  assert.deepEqual(await fonts(), [['לוח שני', 'Arial']]);
  await page.evaluate(() => { window.print = () => {}; }); await page.click('.actions [data-panel=lessons]'); await page.click('#printLesson, #printBoard');
  await page.pdf({ preferCSSPageSize: true, path: SHOTS ? `${SHOTS}/fonts.pdf` : undefined });
  clean();
});

test('tables and diagrams: grid, caret in every cell, typing, copy, PDF', async () => {
  await start(); await say('עגבנייה', 'כתב גדול יותר הורמונים כתב רגיל שורה חדשה טבלה שלוש עמודות הורמון תא הבא בלוטה תא הבא השפעה שורה הבאה אינסולין תא הבא לבלב תא הבא מוריד את רמת הגלוקוז בדם 110 mg/dL שורה הבאה ADH');
  const caretIn = () => page.evaluate(() => { const c = document.querySelector('.caret').getBoundingClientRect(); const x = c.left + 2; const y = c.top + c.height / 2;
    return [...document.querySelectorAll('.cell')].findIndex((e) => { const b = e.getBoundingClientRect(); return x >= b.left - 4 && x <= b.right + 2 && y > b.top && y < b.bottom; }); });
  assert.equal(await caretIn(), 6, 'c1');
  await say('תא הבא'); assert.equal(await caretIn(), 7, 'c2'); await say('תא הבא'); assert.equal(await caretIn(), 8, 'c3');
  const edges = await page.$$eval('.box-t', (rows) => rows.map((r) => [...r.children].map((c) => Math.round(c.getBoundingClientRect().right))));
  assert.deepEqual(edges[0], edges[1]); assert.deepEqual(edges[0], edges[2]);
  // מקלדת: לחיצה בתא ריק, הקלדה, Tab ו-Shift+Tab, מחיקה שאינה שוברת תא
  await page.click('.box-t:nth-child(4) .cell:nth-child(2)'); await page.waitForTimeout(150); assert.equal(await caretIn(), 7, 'c4');
  await page.keyboard.type('היפופיזה'); await page.keyboard.press('Tab'); await page.keyboard.type('חוסך מים');
  assert.equal((await board())[3], 'ADH\tהיפופיזה\tחוסך מים');
  await page.keyboard.press('Shift+Tab'); assert.equal(await caretIn(), 7, 'c5');
  for (let i = 0; i < 12; i++) await page.keyboard.press('Backspace');
  assert.equal((await board())[3], 'A\t\tחוסך מים'.replace('A', 'ADH'.slice(0, 'ADH'.length + Math.min(0, 8 + 1 - 12)))); // 8 אותיות, מעבר תא אחד, 3 אותיות
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
  await say('סוף טבלה', 'תרשים זרימה עלייה בגלוקוז חץ הפרשת אינסולין חץ ירידה בגלוקוז סוף תרשים', 'תרשים לאורך כליה שלב הבא שופכן שלב הבא שלפוחית');
  assert.equal(await page.$$eval('.box-f .cell', (c) => c.length), 3); assert.equal(await page.$$eval('.box-v .cell', (c) => c.length), 3);
  await say('שורה חדשה', 'ריכוז CO2 ו Na+ בדם'); assert.equal(await page.textContent('.sub'), '2'); assert.equal(await page.textContent('.sup'), '+');
  await shot('16-tables');
  await say('הוסף המודע'); assert.match((await board()).at(-1), /הוסף המודע$/); // מחוץ לטבלה זה סתם טקסט
  await page.click('.actions [data-panel=lessons]'); await page.click('#copyBoard');
  const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text());
  assert.equal(html.match(/<table/g).length, 3); assert.match(html, /<sub>2<\/sub>/);
  if (SHOTS) writeFileSync(`${SHOTS}/word.html`, html);
  await page.evaluate(() => { window.print = () => {}; }); await page.click('#printBoard');
  await page.pdf({ preferCSSPageSize: true, path: SHOTS ? `${SHOTS}/tables.pdf` : undefined });
  clean();
});

test('full flow of a new version: loads by itself when off, only announces while listening', async () => {
  let v = 'a'; await page.route('**/version', (r) => r.fulfill({ body: v })); await page.reload(); await start(); await say('עגבנייה', 'נשמר');
  await page.evaluate(() => { window.sameLoad = true; }); v = 'b';
  const show = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await show(); await page.waitForFunction(() => document.body.innerText.includes('יש גרסה חדשה')); assert.equal(await page.evaluate(() => window.sameLoad), true);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'כיבוי האזנה').click());
  await Promise.all([page.waitForEvent('load'), show()]);
  await page.waitForFunction(() => document.querySelector('.line')?.textContent === 'נשמר'); assert.equal(await page.evaluate(() => window.sameLoad), undefined);
  await page.unroute('**/version'); assert.match(await page.evaluate(() => fetch('/version').then((r) => r.text())), /^\d{8}-\d{6}$/);
});

test('quick fix: select, correct, remembered next time; or only here', async () => {
  await start(); await say('עגבנייה', 'תפקיד הנפרון בכליה');
  assert.equal(await page.isVisible('#fix'), false);
  const pt = await page.evaluate(() => { const n = document.querySelector('.line').firstChild; const r = document.createRange(); r.setStart(n, 6); r.setEnd(n, 12); const b = r.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
  await page.mouse.dblclick(...pt); await page.waitForSelector('#fix:not([hidden])');
  await page.click('#fix > button'); await shot('17-fix');
  await page.keyboard.type('Nephron'); await page.keyboard.press('Enter');
  assert.deepEqual(await board(), ['תפקיד Nephron בכליה']);
  await say('הנפרון', 'תקן במילון'); await page.waitForSelector('#fix form:not([hidden])');
  await page.keyboard.type('NEPHRON'); await page.click('#fix [data-here]');
  await say('הנפרון'); assert.match((await board())[0], /NEPHRON.*Nephron|Nephron.*NEPHRON/);
  assert.equal(await page.isVisible('#fix'), false);
  clean();
});

test('keyboard and presenter remote: open, close mid-sentence, boards, learn a key', async () => {
  await page.keyboard.press('F2'); await until('writing');
  await say('ראשון'); await page.evaluate(() => { const r = window.rec(); r.emit('סוף המשפט', false); r.stop = () => { r.emit('סוף המשפט', true); r.end(); }; });
  await page.keyboard.press('F2'); await until('standby');
  assert.deepEqual(await board(), ['ראשון סוף המשפט']);
  await page.waitForFunction(() => window.recs.length === 2 && window.rec().active);
  await page.keyboard.press('F2'); await until('writing'); await say('פקודה לוח חדש', 'שני');
  await page.keyboard.press('PageUp'); assert.deepEqual(await board(), ['ראשון סוף המשפט']);
  await page.keyboard.press('PageDown'); assert.deepEqual(await board(), ['שני']);
  await page.click('.actions [data-panel=settings]'); await page.click('#toggleKey'); await page.keyboard.press('.');
  assert.equal(await page.textContent('#toggleKey'), 'Period');
  await page.keyboard.press('.'); await until('standby');
  await page.click('.page'); await page.keyboard.type('.'); assert.deepEqual(await board(), ['שני.']); assert.equal(await state(), 'standby');
  clean();
});

test('live strip marks understood commands before they run; missing prefix explains itself', async () => {
  await start(); await say('עגבנייה');
  await page.evaluate(() => window.rec().emit('הדם זורם אל הלב שורה חדשה', false));
  assert.equal(await page.textContent('#interim .chip'), 'שורה חדשה');
  assert.deepEqual(await board(), ['']);
  await shot('11-live');
  await say('הדם זורם אל הלב שורה חדשה', 'מחק שורה');
  assert.deepEqual(await board(), ['הדם זורם אל הלב', '']);
  assert.match(await page.textContent('#modeHint'), /פקודה מחק שורה/);
  await say('הדגש', 'שורה');
  assert.deepEqual(await board(), ['הדם זורם אל הלב', '']);
  clean();
});

test('log is copied to the folder', async () => {
  await start(); await say('עגבנייה', 'שלום אבטיח');
  await page.waitForTimeout(6500);
  const name = readdirSync(DATA).find((f) => f.startsWith('log-'));
  assert.ok(JSON.parse(readFileSync(join(DATA, name), 'utf8')).some((e) => e.type === 'close'));
  clean();
});

test('boards by voice, limits, undo stays in its board, delete board', async () => {
  await start(); await say('עגבנייה', 'פקודה לוח חדש');
  assert.equal(await page.textContent('#boardPlace'), 'לוח 1 מתוך 1');
  assert.match(await page.textContent('#modeHint'), /ריק/);
  await say('ראשון', 'פקודה לוח חדש', 'שני', 'פקודה לוח קודם');
  assert.deepEqual(await board(), ['ראשון']);
  await say('פקודה בטל'); assert.deepEqual(await board(), ['']);
  await say('פקודה החזר', 'פקודה לוח הבא'); assert.deepEqual(await board(), ['שני']);
  await say('פקודה לוח הבא'); assert.match(await page.textContent('#modeHint'), /האחרון/);
  await say('פקודה'); assert.match(await page.textContent('#modeHint'), /איזו פקודה/);
  await say('לוח קודם'); assert.deepEqual(await board(), ['ראשון']);
  page.on('dialog', (d) => d.accept());
  await page.click('.actions [data-panel=lessons]'); await page.click('#boards li:nth-child(2) button:last-child');
  assert.equal(await page.textContent('#boardPlace'), 'לוח 1 מתוך 1');
  clean();
});

test('saving: file on disk, restore after browser data is wiped, start screen, delete and restore', async () => {
  assert.equal(await page.isVisible('#start'), false);
  await page.waitForTimeout(700); assert.equal(files().length, 0);
  await start(); await say('עגבנייה', 'צבע ירוק', 'הלב', 'פקודה לוח חדש', 'הריאות', 'פקודה שמור');
  await page.waitForFunction(() => document.querySelector('#saveState').textContent === 'נשמר');
  await page.click('.actions [data-panel=lessons]');
  await page.fill('#lessonName', 'מחזור הדם'); await page.press('#lessonName', 'Enter');
  await page.waitForTimeout(1300);
  assert.equal(files().length, 1); assert.equal(files()[0].name, 'מחזור הדם'); assert.equal(files()[0].boards.length, 2);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('about:blank'); await page.goto(URL_);
  await page.waitForSelector('#start:not([hidden])');
  await shot('7-start');
  await page.click('#startList button');
  assert.deepEqual(await board(), ['הריאות']);
  await page.click('#boardPrev'); assert.equal(await page.textContent('.c-green'), 'הלב');
  await page.click('.actions [data-panel=lessons]'); await page.click('#lessonNew');
  await page.click('.page'); await page.keyboard.type('חדש'); await page.waitForTimeout(600);
  await page.click('#lessonList li button:last-child');
  await page.waitForTimeout(1200);
  assert.equal(files().find((l) => l.name === 'מחזור הדם').deleted, true);
  await page.click('#deletedBox summary'); await page.click('#deletedList button');
  assert.equal(await page.textContent('#lessonList .open'), 'מחזור הדם');
  await shot('8-lessons');
  clean();
});

test('another computer: newer file wins, broken file is skipped, foreign requests refused', async () => {
  await page.click('.page'); await page.keyboard.type('מקומי');
  await page.waitForTimeout(1500);
  const l = files()[0];
  writeFileSync(join(DATA, `lesson-${l.id}.json`), JSON.stringify({ ...l, boards: [[{ r: [['מהלפטופ', 0]] }]], updatedAt: Date.now() + 5 }));
  writeFileSync(join(DATA, 'lesson-broken.json'), '{"id": "x", ');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelector('.line').textContent === 'מהלפטופ');
  const code = (path, o) => fetch(URL_ + path, o).then((r) => r.status);
  assert.equal(await code('data/lessons'), 403);
  assert.equal(await code('data/lessons', { headers: { 'X-Kol-Board': '1', Origin: 'https://evil.example' } }), 403);
  assert.equal(await code('data/lesson-..%5Cx', { method: 'PUT', body: '{}', headers: { 'X-Kol-Board': '1' } }) >= 400, true);
  assert.equal(await code('data/other', { method: 'PUT', body: '{}', headers: { 'X-Kol-Board': '1' } }), 400);
  assert.deepEqual(readdirSync(DATA).filter((f) => !/^(lesson-|settings|log-|תמונות)/.test(f)), []);
  clean();
});

test('server gone: keeps working in the browser and saves to the folder when it returns', async () => {
  await page.click('.page'); await page.keyboard.type('לפני'); await page.waitForTimeout(1300);
  server.kill(); await new Promise((r) => setTimeout(r, 500));
  await page.keyboard.type(' אחרי');
  await page.waitForFunction(() => /בלבד/.test(document.querySelector('#saveState').textContent), null, { timeout: 8000 });
  await startServer();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelector('#saveState').textContent === 'נשמר', null, { timeout: 8000 });
  assert.equal(files()[0].boards[0][0].r[0][0], 'לפני אחרי');
  assert.deepEqual(readdirSync(DATA).filter((f) => f.endsWith('.tmp')), []);
});

test('one window only: a new window saves the old one and takes over', async () => {
  const old = page; const seen = errors;
  await start(); await say('עגבנייה', 'נכתב ממש עכשיו');
  page = await newPage(); await page.goto(URL_);
  await page.waitForSelector('#startList button');
  await until('off');
  if (!old.isClosed()) {
    await old.waitForSelector('#moved[open]').catch(() => {});
    if (!old.isClosed()) assert.equal(await old.evaluate(() => document.body.dataset.state), 'off');
  }
  await page.waitForFunction(() => document.querySelector('#startList button')); await page.click('#start:not([hidden]) #startList button').catch(async () => { await page.click('.actions [data-panel=lessons]'); await page.click('#lessonList .open'); });
  assert.deepEqual(await board(), ['נכתב ממש עכשיו']);
  assert.deepEqual(seen, []); clean();
});

test('settings: change a word, reject duplicates, dictionary', async () => {
  await page.click('.actions [data-panel=settings]');
  await page.fill('#word-open', 'מלפפון'); await page.press('#word-open', 'Tab');
  assert.equal(await page.isVisible('#dictionary'), false); await shot('9-settings');
  await page.click('#dictBox summary');
  for (let i = 0; i < 30; i++) { await page.click('#dictAdd'); await page.fill('.pair:first-child input:nth-child(1)', i ? `מונח ${i}` : 'נפרון'); await page.fill('.pair:first-child input:nth-child(2)', i ? `T${i}` : 'Nephron'); await page.press('.pair:first-child input:nth-child(2)', 'Tab'); }
  assert.equal(await page.textContent('#dictCount'), '33');
  assert.ok(await page.evaluate(() => document.querySelector('#dictionary').clientHeight < innerHeight * .4));
  await shot('15-dictionary');
  await page.click('#panel-settings details:not(#dictBox) summary'); await page.fill('#phrase-bold', 'טאב'); await page.press('#phrase-bold', 'Tab');
  assert.match(await page.textContent('#problems'), /רשום פעמיים/);
  await start(); await say('עגבנייה'); assert.equal(await state(), 'standby');
  await say('מלפפון', 'בולד', 'ה נפרון. 110 מיליגרם לדציליטר');
  assert.deepEqual(await board(), ['ה Nephron. 110 mg/dL']); assert.equal(await page.isVisible('.line .b'), true);
  clean();
});

test('export: PDF pages without controls, copy keeps formatting', async () => {
  await page.evaluate(() => { window.print = () => { window.printed = document.title; }; });
  await start(); await say('עגבנייה', 'בולד', 'ריכוז הגלוקוז הוא 110 mg/dL', 'פקודה לוח חדש', 'צבע אדום', 'לוח שני');
  await page.click('.actions [data-panel=lessons]'); await page.click('#printLesson');
  assert.match(await page.evaluate(() => window.printed), /^שיעור /);
  assert.equal(await page.$$eval('#print section', (s) => s.length), 2);
  const pdf = await page.pdf({ preferCSSPageSize: true, path: SHOTS ? `${SHOTS}/lesson.pdf` : undefined });
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length, 2);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.isVisible('.status'), false); assert.equal(await page.isVisible('.foot'), false);
  await shot('10-print');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  await page.click('#copyLesson'); await page.waitForTimeout(200);
  const [plain, html] = await page.evaluate(async () => { const [i] = await navigator.clipboard.read(); return Promise.all(['text/plain', 'text/html'].map(async (t) => (await i.getType(t)).text())); });
  assert.equal(plain.replace(/\r/g, ''), 'ריכוז הגלוקוז הוא 110 mg/dL\n\nלוח שני');
  assert.match(html, /font-weight:\s*(bold|700)/); assert.match(html, /color:/);
  clean();
});

test('pen tools: color, bold, underline and size next to the sample, on a selection or on what comes next', async () => {
  await page.click('.page'); await page.keyboard.type('הדם נכנס ללב');
  assert.equal(await page.inputValue('#penSize'), '4');
  await page.evaluate(() => { const t = document.querySelector('.page .line').firstChild; const r = document.createRange(); r.setStart(t, 4); r.setEnd(t, 8); const g = getSelection(); g.removeAllRanges(); g.addRange(r); });
  await page.waitForTimeout(100);
  await page.click('#penTools [data-color="1"]'); await page.click('#penBold'); await page.click('#penBigger');
  assert.equal(await page.textContent('.page .c-red.b'), 'נכנס');
  assert.equal(await page.getAttribute('#penBold', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#penTools [data-color="1"]', 'aria-pressed'), 'true');
  assert.equal(await page.inputValue('#penSize'), '5');
  await page.fill('#penSize', '2'); await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('#penSize'), '2');
  assert.ok(await page.$('.page .size-2'), 'size -2 is shown as a smaller class');
  await page.click('#penUnderline'); assert.equal(await page.textContent('.page .u'), 'נכנס');
  await page.click('.page'); await page.keyboard.press('Control+End');
  await page.click('#penTools [data-color="2"]'); await page.click('#penSmaller');
  await page.keyboard.type(' חדש');
  assert.equal((await page.textContent('.page .c-blue')).trim(), 'חדש');
  assert.equal(await page.inputValue('#penSize'), '3');
  await page.keyboard.press('Control+z');
  clean();
});

const fixture = (n) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const images = () => readdirSync(join(DATA, 'תמונות'));
const pics = (n) => page.waitForFunction((k) => { const p = [...document.querySelectorAll('.page .pic img')]; return p.length === k && p.every((i) => i.complete && i.naturalWidth); }, n);

test('add button: images are saved as files, shown, resized, moved, captioned, copied, printed, kept on reload', async () => {
  await start(); await say('עגבנייה', 'מבנה הנפרון');
  await page.setInputFiles('#addFile', [fixture('drawing.png'), fixture('photo.jpg')]); await pics(2);
  await say('המשך ההכתבה'); assert.deepEqual(await board(), ['מבנה הנפרון', '', '', 'המשך ההכתבה']);
  assert.equal(images().length, 2); assert.ok(images().some((f) => f.endsWith('.jpg')) && images().some((f) => f.endsWith('.png')));
  assert.equal(await page.$eval('.pic img[src$=jpg]', (i) => i.naturalWidth), 2400);
  await shot('20-images');
  const first = page.locator('.page .pic').first(); const width = async () => (await first.boundingBox()).width;
  await first.scrollIntoViewIfNeeded(); await first.click(); assert.ok(await page.isVisible('#picTools'));
  const w = await width(); await page.click('[data-pic=bigger]'); assert.ok(await width() > w); await page.click('[data-pic=smaller]');
  await shot('21-picked');
  const g = await page.locator('.pic-grip').boundingBox();
  await page.mouse.move(g.x + 14, g.y + 14); await page.mouse.down(); await page.mouse.move(g.x + 214, g.y + 60, { steps: 4 }); await page.mouse.up();
  assert.ok(Math.abs(w - 200 - await width()) < 20, `drag: ${w} -> ${await width()}`);
  await page.click('[data-align=c]'); assert.equal(await page.getAttribute('.box-i', 'data-align'), 'c');
  await page.click('[data-pic=up]'); assert.deepEqual(await board(), ['', 'מבנה הנפרון', '', 'המשך ההכתבה']);
  await page.click('[data-pic=caption]'); await page.keyboard.type('איור 1'); assert.equal((await board())[0], 'איור 1');
  assert.equal(await page.isVisible('#picTools'), false); await shot('22-caption');
  await say('הגדל תמונה'); await page.waitForTimeout(1500);
  await page.reload(); await pics(2); assert.equal((await board())[0], 'איור 1'); assert.equal(await page.getAttribute('.box-i', 'data-align'), 'c');
  await page.click('.actions [data-panel=lessons]');
  await ctx.route('**/image/*', async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); }); // רשת איטית: ההעתקה מחכה לתמונות
  await page.reload(); await pics(2); await page.click('.actions [data-panel=lessons]'); await page.click('#copyBoard');
  await page.waitForFunction(() => /הועתק/.test(document.querySelector('#modeHint').textContent)); await ctx.unroute('**/image/*');
  const html = await page.evaluate(async () => { const [i] = await navigator.clipboard.read(); return (await i.getType('text/html')).text(); });
  assert.equal((html.match(/src="data:image\/(png|jpeg);base64/g) ?? []).length, 2);
  if (SHOTS) writeFileSync(`${SHOTS}/copy.html`, `<meta charset=utf-8>${html}`);
  await page.evaluate(() => { window.print = () => { window.ready = [...document.querySelectorAll('#print img')].every((i) => i.complete && i.naturalWidth); }; });
  await page.click('#printBoard'); await page.waitForFunction(() => window.ready === true);
  if (SHOTS) await page.pdf({ preferCSSPageSize: true, path: `${SHOTS}/images.pdf` });
  await page.evaluate(() => dispatchEvent(new Event('afterprint'))); await page.click('.actions [data-panel=lessons]');
  await first.click(); await page.keyboard.press('Delete'); await pics(1); await page.keyboard.press('Control+z'); await pics(2);
  clean();
});

test('add button: Word and text files, pasted screenshot, dropped file, refusals', async () => {
  await page.click('.page'); await page.setInputFiles('#addFile', fixture('sample.docx'));
  await page.waitForFunction(() => document.querySelector('.box-t'));
  assert.deepEqual(await board(), ['מבנה הנפרון', 'הדם מסתנן בפקעית ומכיל CO2', '1. סינון', '2. ספיגה חוזרת', '• הפרשה', 'חלק\tתפקיד\tחומר', 'לולאת הנלה\tריכוז השתן\tNa+', 'סיכום']);
  assert.equal(await page.textContent('.line:nth-child(2) .b'), 'פקעית'); assert.equal(await page.textContent('.line:nth-child(2) .sub'), '2');
  await shot('23-word'); await page.keyboard.type(' ועוד'); assert.equal((await board()).at(-1), 'סיכום ועוד');
  const old = Buffer.from([0xf9, 0xec, 0xe5, 0xed]); // "שלום" בקידוד הישן של Windows
  await page.setInputFiles('#addFile', { name: 'a.txt', mimeType: 'text/plain', buffer: old });
  await page.waitForFunction(() => [...document.querySelectorAll('.line')].at(-1).textContent === 'שלום');
  const give = (type, target) => page.evaluate(async ([t, sel]) => {
    const c = Object.assign(document.createElement('canvas'), { width: 60, height: 40 }); c.getContext('2d').fillRect(0, 0, 60, 40);
    const d = new DataTransfer(); d.items.add(new File([await new Promise((r) => c.toBlob(r))], 'image.png', { type: 'image/png' }));
    const e = t === 'paste' ? new ClipboardEvent(t, { clipboardData: d, bubbles: true, cancelable: true }) : new DragEvent(t, { dataTransfer: d, bubbles: true, cancelable: true });
    document.querySelector(sel).dispatchEvent(e); return e.defaultPrevented;
  }, [type, target]);
  assert.ok(await give('paste', '.page')); await pics(1); assert.ok(await give('drop', '.page')); await pics(2); assert.ok(await give('drop', '.status')); await pics(3);
  for (const [name, why] of [['a.pdf', /Win\+Shift\+S/], ['a.doc', /docx/], ['a.docx', /פגום/], ['a.png', /אינו מצליח/], ['e.txt', /ריק/]]) {
    await page.setInputFiles('#addFile', { name, mimeType: '', buffer: Buffer.from(name === 'e.txt' ? ' ' : 'nothing useful in this file') });
    await page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#modeHint').textContent), why.source);
  }
  await pics(3); clean();
});

test('images: the server accepts only the board itself and only valid names', async () => {
  const put = (name, headers = { 'X-Kol-Board': '1' }) => fetch(`${URL_}data/image/${name}`, { method: 'PUT', body: 'x', headers }).then((r) => r.status);
  assert.equal(await put('abc-123.png', {}), 403); assert.equal(await put('abc-123.png', { 'X-Kol-Board': '1', Origin: 'http://evil.example' }), 403);
  assert.equal(await put('abc-123.exe'), 400); assert.equal(await put('..%5Cabc-123.png'), 400); assert.equal(await put('abc-123.png'), 200);
  assert.equal((await fetch(`${URL_}image/abc-123.png`)).status, 200); assert.equal((await fetch(`${URL_}image/..%5Csettings.json`)).status, 404); assert.equal((await fetch(`${URL_}image/none-000.png`)).status, 404);
  assert.deepEqual(images(), ['abc-123.png']);
});
