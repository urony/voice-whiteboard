// בדיקת הלוח ב-Chrome עם שירות זיהוי מדומה. דורש שהלוח יהיה פעיל (http://localhost:8765).
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire('C:/Users/Uri/claude-tools/playwright/package.json')('playwright');

const URL_ = 'http://localhost:8765/';
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let browser, ctx, page, errors, external;

before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
});
after(() => browser.close());
beforeEach(async () => {
  ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, permissions: ['microphone'] });
  page = await ctx.newPage();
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
  await page.goto(URL_);
});
afterEach(async () => { await ctx.close(); });

const state = () => page.evaluate(() => document.body.dataset.state);
const until = (s, timeout = 5000) => page.waitForFunction((x) => document.body.dataset.state === x, s, { timeout });
const say = (...ts) => page.evaluate((l) => l.forEach((t) => window.say(t)), ts);
const board = () => page.$$eval('.line', (l) => l.map((x) => x.textContent));
const log = () => page.evaluate(() => new Promise((r) => setTimeout(() => r(JSON.parse(localStorage.getItem('kol-board-log-v1') ?? '[]')), 1200)));
const start = async () => { await page.click('#power'); await until('standby'); };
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
  assert.equal(await page.textContent('#interim'), 'ריכוז יוני Na+ בנוזל הבין תאי');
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
  await page.click('#logToggle'); await page.check('#testMode');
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
  await until('standby', 8000);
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
  await page.click('#logToggle'); await page.click('#startTest'); await start();
  for (let i = 0; i < 3; i++) await say('עגבנייה', 'קצב הסינון הכלייתי GFR הוא 90 מ״ל לדקה', 'שורה חדשה', 'אבטיח');
  await page.waitForTimeout(200);
  const counts = await page.$$eval('#counts dd', (d) => d.map((x) => x.textContent));
  assert.deepEqual(counts.slice(0, 5), ['3', '3', '3', '0', '0']);
  await say('עגבנייה');
  for (let i = 0; i < 14; i++) await say('הכליות מסננות את הדם ומווסתות את מאזן המים והמלחים בגוף', 'שורה חדשה');
  await page.evaluate(() => window.rec().emit('טקסט זמני ארוך מאוד '.repeat(12) + 'סוף', false));
  await page.waitForTimeout(100);
  await shot('5-log');
  const seen = await page.evaluate(() => { const c = document.querySelector('.caret').getBoundingClientRect(); const b = document.querySelector('#board').getBoundingClientRect(); return c.top >= b.top && c.bottom <= b.bottom + 1; });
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
