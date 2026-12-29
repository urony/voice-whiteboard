import { commandById } from './commands.js';
import { BOLD, COLOR, FONT, UNDERLINE, createBoardDoc, hasContent, parseLines, sizeStep } from './board-doc.js';
import { createBoardView } from './board-view.js';
import { createEngine } from './engine.js';
import { createRecognizer } from './recognizer.js';
import { createMic } from './mic.js';
import { createSounds } from './sounds.js';
import { createTestLog, eventName } from './test-log.js';
import { createStore, newLesson } from './store.js';
import { createSettingsPanel, renderLessons, renderStart, renderTools } from './panels.js';
import { addToDictionary, createQuickFix } from './quick-fix.js';
import { FONTS, SIZES, compactSettings, engineConfig, mergeSettings, spoken } from './settings.js';
import { appendText, copyLines, fmtClass, picturesReady, printBoards } from './render.js';
import { applyDictionary, words } from './text.js';
import { ACCEPT, kindOf, readDocx, readImage, readText, refusal } from './insert.js';
import { createImageTools } from './image-tools.js';

const $ = (id) => document.getElementById(id);
const FAULTS = {
  network: 'אין קשר לשירות הזיהוי. בדקו את האינטרנט.',
  'audio-capture': 'לא נמצא מיקרופון. בדקו שהוא מחובר ונבחר ב-Windows.',
  'not-allowed': 'Chrome חסם את המיקרופון. לחצו על הסמל שליד הכתובת ואשרו מיקרופון.',
  'service-not-allowed': 'שירות הזיהוי חסום במחשב או בדפדפן הזה.',
  'language-not-supported': 'שירות הזיהוי אינו תומך בעברית בדפדפן הזה.',
  unsupported: 'הדפדפן הזה אינו תומך בזיהוי דיבור. פתחו את הלוח ב-Chrome.',
  unstable: 'שירות הזיהוי נסגר שוב ושוב.',
  'start-failed': 'שירות הזיהוי לא נפתח.',
};
const BRIEF_FAULT_MS = 8000; // תקלת רשת קצרה מזה אינה קוטעת כתיבה
const SAVE = { pending: 'שומר', saved: 'נשמר', browser: 'נשמר בדפדפן בלבד' };

/* ---------- שיעור, לוחות ושמירה ---------- */

let saveTimer = null;
addEventListener('pagehide', () => { if (saveTimer) persist(); }); // לפני המאזין של store

const store = createStore({ onStatus(s) { $('saveState').textContent = SAVE[s]; } });
let settings = mergeSettings(store.localSettings());
let lesson = newLesson();
let docs = [];
let index = 0;
let stored = false; // שיעור ריק שלא נכתב בו דבר אינו נשמר
const doc = () => docs[index];

let imageTools = null;
const view = createBoardView($('board'), { onEdit: () => renderPen(), onSave: () => run('save'), onFiles: insertFiles, onRender: () => imageTools?.sync() });

function persist() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!stored && docs.every((d) => d.isEmpty)) return;
  stored = true;
  lesson = { ...lesson, boards: docs.map((d) => d.serialize()), current: index, updatedAt: Date.now() };
  store.putLesson(lesson);
}
const touch = () => { saveTimer ??= setTimeout(persist, 400); };

function openLesson(next, at = next.current ?? 0) {
  if (saveTimer) persist();
  lesson = next;
  stored = Boolean(store.lesson(next.id));
  docs = (next.boards.length ? next.boards : [[]]).map((b) => createBoardDoc(b, { onChange: touch }));
  index = Math.max(0, Math.min(at, docs.length - 1));
  sessionStorage.setItem('kol-current', next.id);
  $('start').hidden = true;
  $('saveState').textContent = stored ? SAVE.saved : '';
  showBoard();
}

function showBoard() {
  view.show(doc());
  $('boardPlace').textContent = `לוח ${index + 1} מתוך ${docs.length}`;
  $('boardPrev').disabled = index === 0;
  $('boardNext').disabled = index === docs.length - 1;
  renderPen();
  renderLessonsPanel();
}

function goBoard(by) {
  const to = index + by;
  if (!docs[to]) return { failed: by > 0 ? 'זה הלוח האחרון' : 'זה הלוח הראשון' };
  index = to;
  showBoard();
  return {};
}

function addBoard() {
  if (docs.at(-1).isEmpty) {
    if (index === docs.length - 1) return { failed: 'הלוח הזה עדיין ריק' };
    index = docs.length - 1;
  } else {
    docs.push(createBoardDoc(null, { onChange: touch, font: doc().pen & FONT })); // הפונט ממשיך ללוח החדש
    index = docs.length - 1;
    touch();
  }
  showBoard();
  return {};
}

function change(next) {
  settings = { ...next, updatedAt: Date.now() };
  store.putSettings(compactSettings(settings));
  applySettings();
}

function applySettings() {
  engine.configure(engineConfig(settings));
  const root = document.documentElement.style;
  root.setProperty('--board-size', SIZES[settings.size]);
  root.setProperty('--board-font', FONTS[settings.font][1]);
  $('font').value = settings.font;
  $('sizeDown').disabled = settings.size === 0;
  $('sizeUp').disabled = settings.size === SIZES.length - 1;
  renderTools(settings, run);
  renderState();
}

/* ---------- ביצוע פקודות: מהקול, מארגז הפקודות ומהמקלדת ---------- */

const OUTSIDE = { failed: 'הסמן אינו בתוך טבלה או תרשים', asText: true };
const picture = (done, same) => (done === false ? { failed: 'אין תמונה בלוח' } : done === null ? { failed: same } : {});
const operations = {
  newLine: () => doc().newLine(),
  tab: () => { doc().tab(); },
  untab: () => (doc().untab() ? {} : { failed: 'אין טאב לפני הסמן' }),
  style(patch) {
    const was = doc().pen;
    const on = doc().style(patch);
    if (patch.size && on === 'pen' && doc().pen === was) return { failed: patch.size > 0 ? 'זה הגודל המרבי' : 'זה הגודל המזערי' };
    return {};
  },
  styleScope: (scope, patch) => { doc().styleScope(scope, patch); },
  symbol(s) { if (!(s === '←' && 'fv'.includes(doc().box || '-') && doc().nextCell())) doc().insertText(s); }, // בתרשים חץ פותח שלב
  styleTail: (patch) => (doc().styleTail(patch) ? {} : { failed: 'עכשיו אומרים את המספר' }),
  startTable: (n) => { doc().startTable(n); },
  startFlow: (kind) => { doc().startFlow(kind); },
  nextCell: () => (doc().nextCell() ? {} : OUTSIDE),
  prevCell: () => (doc().prevCell() ? {} : OUTSIDE),
  endBox: () => (doc().endBox() ? {} : OUTSIDE),
  addColumn: () => (doc().addColumn() ? {} : { failed: doc().box === 't' ? 'זה מספר העמודות המרבי' : OUTSIDE.failed, asText: doc().box !== 't' }),
  addRow: () => (doc().addRow() ? {} : { failed: OUTSIDE.failed }),
  startNumbering: () => (doc().startNumbering() ? {} : { failed: 'אי אפשר להתחיל מספור בתוך טבלה או תרשים' }),
  endNumbering: () => (doc().endNumbering() ? {} : { failed: 'המספור לא היה פתוח' }),
  renumber: () => (doc().renumber() ? {} : { failed: 'הסמן אינו בשורה ממוספרת' }),
  deleteColumn: () => (doc().deleteColumn() ? {} : { failed: OUTSIDE.failed }),
  deleteBox: () => (doc().deleteBox() ? {} : { failed: OUTSIDE.failed }),
  fixWord() {
    if (!doc().selectedText && !doc().selectWord()) return { failed: 'אין מילה לתקן' };
    view.render(); view.focus();
    setTimeout(quickFix.edit);
    return {};
  },
  resizeImage: (by) => picture(doc().resizeImage(by, imageTools.id), by > 0 ? 'זה הגודל המרבי' : 'זה הגודל המזערי'),
  alignImage: (a) => picture(doc().alignImage(a, imageTools.id), 'התמונה כבר שם'),
  deleteImage: () => picture(doc().deleteImage(imageTools.id)),
  size(by) {
    const size = settings.size + by;
    if (!SIZES[size]) return { failed: by > 0 ? 'זה הגודל המרבי' : 'זה הגודל המזערי' };
    change({ ...settings, size });
    return {};
  },
  undo: () => (doc().undo() ? {} : { failed: 'אין מה לבטל' }),
  redo: () => (doc().redo() ? {} : { failed: 'אין מה להחזיר' }),
  deleteWord: () => ({ removed: doc().deleteWord() }),
  deleteLine: () => ({ removed: doc().deleteLine() }),
  boardNew: addBoard,
  boardGo: goBoard,
  save() { persist(); store.flush(); return {}; },
};

function execute(id) {
  const [op, ...args] = commandById[id].op;
  const result = operations[op](...args) ?? {};
  view.render();
  renderPen();
  flash(result.failed ?? settings.phrases[id][0]);
  return result;
}
function run(id) { execute(id); }

const quickFix = createQuickFix({
  box: $('fix'), board: $('board'), page: view.page, doc,
  onFix(from, to, save) {
    doc().replaceSelection(to);
    view.render();
    if (save) change({ ...settings, dictionary: addToDictionary(settings.dictionary, from, to) });
    if (!$('panel-settings').hidden) settingsPanel.render();
    flash(save ? 'תוקן ונשמר במילון' : 'תוקן');
  },
});

/* ---------- זיהוי ---------- */

const engine = createEngine({
  config: engineConfig(settings),
  execute,
  write(text) {
    const written = doc().insertText(applyDictionary(text, settings.dictionary));
    view.render();
    return written;
  },
  mark: () => doc().mark,
  retract: (m) => doc().retract(m),
});
const sounds = createSounds();
const log = createTestLog({ onChange: () => renderLog() });

let on = false;
let testMode = false;    // תמיד מתחיל כבוי, גם אחרי רענון
let faultInfo = null;
let faultAt = 0;
let lastVoiceAt = 0;
let lastInterimAt = 0;

const mic = createMic({
  onLevel({ level, voice }) {
    $('meterFill').style.transform = `scaleX(${level.toFixed(3)})`;
    if (voice) { lastVoiceAt = performance.now(); recognizer.voice(100); }
  },
  onLost: () => recognizer.fail('audio-capture'),
  onDevice(name) {
    $('mic').hidden = false;
    $('micName').textContent = name;
    log.add('device', { state: engine.state, detail: name });
  },
});

const recognizer = createRecognizer({
  lang: 'he-IL',
  async beforeStart() {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'network' });
    await mic.ensure();
  },
  onReady() {
    engine.ready();
    if (openWhenReady) { openWhenReady = false; openByKey(); }
    log.add('ready', { state: engine.state });
    renderState();
  },
  onInterim(text) {
    if (text) lastInterimAt = performance.now();
    renderInterim(text);
  },
  onFinal: handleFinal,
  onFault(info) {
    const first = engine.state !== 'fault';
    engine.fault();
    faultInfo = info;
    log.add(first ? 'fault' : 'retry', {
      state: 'fault',
      detail: `${info.code}${info.willRetry ? `, ניסיון נוסף בעוד ${info.delay / 1000} שניות` : ', ללא ניסיון נוסף'}`,
    });
    if (first) { faultAt = performance.now(); sounds.play('fault'); }
    flash('');
    renderState();
  },
  onRecovered() {
    engine.recovered(faultInfo?.code === 'network' && performance.now() - faultAt < BRIEF_FAULT_MS);
    faultInfo = null;
    log.add('recovered', { state: engine.state });
    if (engine.state === 'writing') { sounds.play('open'); flash('ההאזנה חזרה, ממשיכים לכתוב', 4000); }
    renderState();
  },
  onInfo(type, data) {
    const entry = { state: engine.state };
    if (type === 'session-start') {
      if (data.gapMs === null) return;
      entry.detail = `הפסקה של ${data.gapMs} אלפיות שנייה`;
    } else if (type === 'lost-interim') {
      Object.assign(entry, heard(data.text, engine.state === 'writing'));
    } else {
      entry.detail = data.code ?? data.reason;
    }
    log.add(type, entry);
  },
});

// פרטיות: דיבור שלא נועד ללוח נרשם כמספר מילים בלבד, אלא אם מצב הבדיקה פעיל.
function heard(text, dictated) {
  return dictated || testMode ? { text } : { detail: `${words(text).length} מילים` };
}

function handleFinal({ text, confidence, alternatives }) {
  const now = performance.now();
  const stateBefore = engine.state;
  const r = engine.handleFinal(text, alternatives);
  if (closing) setTimeout(closeByKey); // המקש נלחץ באמצע משפט, והמשפט הגיע
  if (r.action === 'ignored') return;

  const base = {
    state: stateBefore,
    confidence,
    voiceMs: lastVoiceAt ? Math.round(now - lastVoiceAt) : null,
    interimMs: lastInterimAt ? Math.round(now - lastInterimAt) : null,
  };
  const alt = testMode || stateBefore === 'writing' ? { alternatives } : {};

  const logWritten = (w) => {
    if (w.action === 'prefix') { log.add('prefix', { ...base, ...alt, text: w.text }); return; }
    if (w.action === 'command') {
      const detail = [w.removed && `נמחק: ${w.removed}`, w.failed, w.note === 'joined' && 'חוברה משני קטעים',
        w.note === 'alternative' && `לפי החלופה של Chrome. נשמע: ${w.heard}`].filter(Boolean).join('. ');
      log.add('command', { ...base, ...alt, id: w.id, text: w.text, detail });
      return;
    }
    if (w.action === 'held') { log.add('held', { ...base, ...alt, id: w.id, text: w.text }); return; }
    log.add('write', { ...base, ...alt, text: w.text, detail: w.text !== w.heard ? `נשמע: ${w.heard}` : '' });
  };

  if (r.action === 'standby') {
    const h = heard(r.text, false);
    const near = r.containsOpen ? 'מילת הפתיחה נאמרה בתוך דיבור ולא פתחה' : '';
    log.add('standby', { ...base, ...alt, ...h, detail: [h.detail, near].filter(Boolean).join('. ') });
    if (r.containsOpen) flash(`שמעתי "${settings.open[0]}" באמצע משפט. אמרו אותה שוב`, 4000);
    return;
  }
  if (r.action === 'open') {
    const h = r.before ? heard(r.before, false) : {};
    log.add('open', { ...base, detail: r.before ? `לפני הפתיחה נאמר: ${h.text ?? h.detail}` : '' });
    $('start').hidden = true;
    flash('');
    sounds.play('open');
    if (r.rest) report(r.rest);
  } else {
    report(r);
  }
  renderState();

  function report(x) {
    x.parts?.forEach(logWritten);
    if (x.action === 'close') {
      const h = x.after ? heard(x.after, false) : {};
      log.add('close', { ...base, detail: x.after ? `נאמר אחרי הסגירה ולא נכתב: ${h.text ?? h.detail}` : '' });
      flash('');
      sounds.play('close');
      return;
    }
    const end = x.parts?.at(-1);
    if (end?.action === 'prefix') flash('איזו פקודה?', 6000);
    else if (end?.action === 'held') flash(`לביצוע אומרים: ${spoken(settings, end.id)}`, 6000);
    else if (end?.action === 'write') flash('');
  }
}

/* ---------- הפעלה וכיבוי ---------- */

/* גרסה חדשה של הלוח: נטענת לבד כשההאזנה כבויה, ובזמן האזנה רק מודיעים */
const readVersion = () => fetch('/version', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''), () => '');
let loadedVersion = '';
readVersion().then((v) => { loadedVersion = v; });
async function checkVersion() {
  const now = await readVersion();
  if (!loadedVersion || !now || now === loadedVersion) return;
  if (on) { flash('יש גרסה חדשה של הלוח. לטעינה: F5', 8000); return; }
  if (saveTimer) persist();
  if (await store.flush() && !on) location.reload();
}

function powerOn() {
  on = true;
  faultInfo = null;
  sounds.unlock();
  log.add('power-on', { state: 'off', detail: `גרסה ${loadedVersion || 'לא ידועה'}` });
  checkVersion();
  recognizer.start();
  keepAwake();
  renderState();
}

function powerOff() {
  on = false;
  openWhenReady = false;
  clearTimeout(closing); closing = null;
  recognizer.stop();
  engine.powerOff();
  mic.release();
  $('mic').hidden = true;
  wakeLock?.release();
  wakeLock = null;
  log.add('power-off', { state: 'off' });
  flash('');
  renderInterim('');
  renderState();
}

/* ---------- מקלדת ושלט ---------- */

let openWhenReady = false;
let closing = null;

function openByKey() {
  if (recognizer.pending) recognizer.recycle('key'); // מה שנאמר לפני הלחיצה אינו להכתבה
  if (!engine.openNow()) return;
  log.add('open', { state: 'standby', detail: 'במקש' });
  $('start').hidden = true;
  flash('');
  sounds.play('open');
  renderState();
}
function closeByKey() {
  clearTimeout(closing);
  closing = null;
  if (!engine.closeNow()) return;
  log.add('close', { state: 'writing', detail: 'במקש' });
  renderInterim('');
  flash('');
  sounds.play('close');
  renderState();
}
function toggleWriting() {
  if (!on) { openWhenReady = true; powerOn(); return; }
  if (engine.state === 'standby') openByKey();
  else if (engine.state === 'writing' && !closing) {
    if (!recognizer.pending) { closeByKey(); return; }
    closing = setTimeout(closeByKey, 2500);
    flash('מסיים לכתוב', 2500);
    recognizer.finishNow();
  }
}

function pageKey(by) {
  const b = $('board');
  const room = by > 0 ? b.scrollHeight - b.clientHeight - b.scrollTop : b.scrollTop;
  if (room > 4) b.scrollBy({ top: by * b.clientHeight * 0.85 });
  else run(by > 0 ? 'boardNext' : 'boardPrev');
}

addEventListener('keydown', (e) => {
  if (document.body.dataset.learning || $('moved').open || e.ctrlKey || e.altKey || e.metaKey) return;
  const field = e.target.closest?.('input, select, textarea');
  if (field) return;
  const key = e.code || e.key;
  if (key === settings.toggleKey && !(e.key.length === 1 && document.activeElement === view.page)) {
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) toggleWriting();
  } else if (key === 'PageDown' || key === 'PageUp') {
    e.preventDefault(); e.stopPropagation();
    pageKey(key === 'PageDown' ? 1 : -1);
  }
}, true);

let wakeLock = null;
async function keepAwake() {
  if (!on || document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (on) wakeLock = lock; else lock.release();
  } catch { /* חיסכון בסוללה עלול לחסום. ההאזנה עצמה ממשיכה */ }
}

document.addEventListener('visibilitychange', () => {
  const visible = document.visibilityState === 'visible';
  if (on) log.add('visibility', { state: engine.state, detail: visible ? 'חזרה לתצוגה' : 'הוסתרה' });
  keepAwake();
  if (visible) { syncNow(); checkVersion(); }
});
addEventListener('offline', () => recognizer.fail('network'));
addEventListener('online', () => recognizer.kick());
navigator.mediaDevices?.addEventListener('devicechange', async () => {
  if (!on) return;
  if (await mic.defaultChanged()) {
    mic.release();
    recognizer.recycle('default-microphone-changed');
  }
  recognizer.kick();
});

/* ---------- תצוגה ---------- */

let flashText = '';
let flashTimer = null;
function flash(text, ms = 2500) {
  clearTimeout(flashTimer);
  flashText = text;
  if (text) flashTimer = setTimeout(() => { flashText = ''; renderState(); }, ms);
  renderState();
}

function renderState() {
  const s = engine.state;
  document.body.dataset.state = s;
  const connecting = on && s === 'off';
  $('modeName').textContent = connecting ? 'מתחבר' : { off: 'כבוי', standby: 'ממתין', writing: 'כותב', fault: 'תקלה' }[s];
  $('modeHint').textContent = flashText || (connecting ? 'אם Chrome מבקש מיקרופון, לחצו על אישור'
    : s === 'off' ? 'הלוח אינו מאזין. אפשר לכתוב במקלדת'
    : s === 'standby' ? `לפתיחה אומרים: ${settings.open[0]}`
    : s === 'writing' ? `לסגירה אומרים: ${settings.close[0]}`
    : `${FAULTS[faultInfo?.code] ?? 'הזיהוי אינו זמין.'} ${faultInfo?.willRetry ? 'מנסה להתחבר שוב.' : 'כבו והפעילו את ההאזנה כדי לנסות שוב.'}`);
  $('power').textContent = on ? 'כיבוי האזנה' : 'הפעלת האזנה';
}

function renderPen() {
  const f = doc().format;
  $('penSample').className = fmtClass(f);
  document.querySelectorAll('#penTools [data-color]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.color) === (f & COLOR))));
  $('penBold').setAttribute('aria-pressed', String(Boolean(f & BOLD)));
  $('penUnderline').setAttribute('aria-pressed', String(Boolean(f & UNDERLINE)));
  if (document.activeElement !== $('penSize')) $('penSize').value = 4 + sizeStep(f);
}

// כלי העיצוב ליד הדוגמה: פועלים על הסימון, ובלי סימון על מה שייכתב מעכשיו
const penAct = (fn) => { fn(); view.render(); renderPen(); };
$('penTools').addEventListener('pointerdown', (e) => { if (!e.target.closest('input')) e.preventDefault(); }); // הסימון והסמן נשארים
$('penTools').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.color) penAct(() => doc().style({ clear: COLOR, set: Number(b.dataset.color) }));
  else if (b.id === 'penBold') penAct(() => doc().toggle(BOLD));
  else if (b.id === 'penUnderline') penAct(() => doc().toggle(UNDERLINE));
  else if (b.id === 'penBigger') penAct(() => doc().style({ size: 1 }));
  else if (b.id === 'penSmaller') penAct(() => doc().style({ size: -1 }));
});
$('penSize').addEventListener('change', () => {
  const n = Math.max(1, Math.min(7, Math.round(Number($('penSize').value) || 4)));
  penAct(() => doc().style({ setSize: n - 4 }));
  $('penSize').value = n;
  view.focus();
});
$('penSize').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('penSize').dispatchEvent(new Event('change')); } });
document.addEventListener('selectionchange', () => { if (document.activeElement === view.page) renderPen(); });

/* ---------- הוספה מהמחשב: כפתור, גרירה והדבקה ---------- */

imageTools = createImageTools({
  scroller: $('board'), page: view.page, tools: $('picTools'), doc, focus: () => view.focus(),
  act(fn) { fn(); view.render({ scroll: false }); renderPen(); },
});

// רוחב התחלתי: עד 60% מרוחב הלוח ועד 60% מגובהו, ובלי להגדיל תמונה קטנה יותר מפי 1.5
function startWidth({ w, h }) {
  const full = view.page.clientWidth - 72;
  const px = Math.min(full * 0.6, $('board').clientHeight * 0.6 * w / h, w * 1.5);
  return Math.max(10, Math.round(px / full * 100));
}

async function insertFiles(files) {
  const target = doc(); // גם אם עוברים לוח בזמן הטעינה, הקובץ נכנס ללוח שבו ביקשו אותו
  const problems = [];
  let done = 0;
  flash('מוסיף ללוח', 20000);
  for (const file of files) {
    const kind = kindOf(file);
    try {
      if (!kind) { problems.push(refusal(file)); continue; }
      if (kind === 'image') {
        const { blob, ext, w, h } = await readImage(file);
        let id;
        try { id = await store.putImage(blob, ext); } catch { problems.push('התמונה לא נשמרה. סגרו את הלוח, הפעילו אותו שוב ונסו עוד פעם'); continue; }
        target.insertImage({ id, w, h }, startWidth({ w, h }));
      } else target.insertLines(await (kind === 'docx' ? readDocx : readText)(file));
      done += 1;
    } catch (e) {
      problems.push(e.shown ? e.message : `לא הצלחתי לקרוא את הקובץ ${file.name}`);
    }
  }
  $('start').hidden = true;
  view.render();
  view.focus();
  renderPen();
  if (problems.length) flash(problems.join('. '), 9000);
  else flash(done > 1 ? `נוספו ${done} קבצים` : 'נוסף ללוח');
}

$('addFile').accept = ACCEPT;
let wasFull = false;
$('add').onpointerdown = (e) => e.preventDefault(); // הסמן נשאר במקומו
$('add').onclick = () => { wasFull = Boolean(document.fullscreenElement); $('addFile').click(); };
$('addFile').onchange = () => {
  const files = [...$('addFile').files];
  $('addFile').value = ''; // כדי שאפשר יהיה לבחור שוב את אותו קובץ
  if (wasFull && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (files.length) insertFiles(files);
};
// קובץ שנגרר לחלון נכנס ללוח, ולעולם אינו מחליף את הדף
const dragsFiles = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragover', (e) => { if (dragsFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; $('board').classList.add('dropping'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('board').classList.remove('dropping'); });
addEventListener('drop', (e) => {
  $('board').classList.remove('dropping');
  if (!dragsFiles(e)) return;
  e.preventDefault();
  insertFiles([...e.dataTransfer.files]);
});

function renderInterim(text) {
  const box = $('interim');
  box.replaceChildren();
  if (!text) return;
  const parts = engine.preview(text);
  if (!parts.length) return;
  // מילים שהובנו כפקודה מוצגות מיד בתווית כהה, עוד לפני שהן מתבצעות
  const span = document.createElement('span');
  for (const p of parts) {
    if (p.kind === 'text') appendText(span, applyDictionary(p.text, settings.dictionary));
    else {
      const chip = document.createElement('b');
      chip.className = 'chip';
      chip.textContent = p.text;
      span.append(chip);
    }
    span.append(' ');
  }
  box.append(span);
  box.classList.toggle('fits', span.offsetWidth <= box.clientWidth - 72);
}

let logFrame = 0;
function renderLog() {
  if ($('panel-log').hidden || logFrame) return;
  logFrame = requestAnimationFrame(() => {
    logFrame = 0;
    const s = log.summary();
    $('summaryTitle').textContent = log.test ? `ספירה: ${log.test}` : 'ספירה';
    $('counts').replaceChildren(...[
      ['פתיחות', s.open], ['סגירות', s.close], ['פקודות', s.command], ['מתוכן מחיקות', s.deletions], ['תקלות', s.fault],
      ['זמן תגובה חציוני למילת פקודה', s.waitMs === null ? 'אין עדיין' : `${(s.waitMs / 1000).toFixed(1)} שניות`],
    ].flatMap(([k, v]) => {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      return [dt, dd];
    }));
    $('events').replaceChildren(...log.entries.slice(-60).reverse().map((e) => {
      const li = document.createElement('li');
      const time = document.createElement('time');
      time.textContent = new Date(e.at).toLocaleTimeString('he-IL', { hour12: false });
      const name = document.createElement('strong');
      name.textContent = eventName(e.type);
      li.append(time, name);
      if (e.text) { li.append(': '); appendText(li, e.text); }
      if (e.detail) li.append(` (${e.detail})`);
      return li;
    }));
  });
}

/* ---------- פאנלים ---------- */

const settingsPanel = createSettingsPanel({ get: () => settings, change });

function openPanel(name) {
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.id !== `panel-${name}`;
  for (const b of document.querySelectorAll('.actions [data-panel]')) b.setAttribute('aria-expanded', String(b.dataset.panel === name));
  if (name === 'lessons') { renderLessonsPanel(); syncNow(); }
  if (name === 'settings') settingsPanel.render();
  if (name === 'log') renderLog();
}
for (const b of document.querySelectorAll('[data-panel]')) {
  b.onclick = () => openPanel($(`panel-${b.dataset.panel}`).hidden ? b.dataset.panel : null);
}

function renderLessonsPanel() {
  if ($('panel-lessons').hidden) return;
  renderLessons({
    lesson, index, lessons: store.lessons,
    previews: docs.map((d) => { const l = d.lines.find(hasContent); return l ? l.text.trim() || 'תמונה' : ''; }),
    on: {
      board(i) { index = i; showBoard(); },
      deleteBoard(i) {
        if (!docs[i].isEmpty && !confirm(`למחוק את לוח ${i + 1}? אי אפשר לשחזר אותו.`)) return;
        docs.splice(i, 1);
        if (index > i || index === docs.length) index -= 1;
        touch();
        showBoard();
      },
      open: (id) => openLesson(store.lesson(id)),
      remove(id) { store.putLesson({ ...store.lesson(id), deleted: true, updatedAt: Date.now() }); renderLessonsPanel(); },
      restore(id) { store.putLesson({ ...store.lesson(id), deleted: false, updatedAt: Date.now() }); renderLessonsPanel(); },
    },
  });
}

$('lessonName').onchange = (e) => {
  const name = e.target.value.trim();
  if (!name) { e.target.value = lesson.name; return; }
  lesson = { ...lesson, name };
  stored = true;
  persist();
};
$('lessonNew').onclick = $('startNew').onclick = () => { openLesson(newLesson()); view.focus(); };
$('boardPrev').onclick = () => goBoard(-1);
$('boardNext').onclick = () => goBoard(1);
$('boardNew').onclick = () => run('boardNew');
$('sizeUp').onclick = () => run('boardBigger');
$('sizeDown').onclick = () => run('boardSmaller');

const allBoards = () => docs.map((d, i) => ({ number: i + 1, lines: d.lines })).filter((b) => b.lines.some(hasContent));
const thisBoard = () => [{ number: index + 1, lines: doc().lines }];
const exportOr = (boards, fn) => (boards.some((b) => b.lines.some(hasContent)) ? fn(boards) : flash('אין עדיין מה להוציא'));
async function copyBoards(boards) {
  const lines = boards.flatMap((b, i) => (i ? [...parseLines(null), ...b.lines] : b.lines));
  await picturesReady(lines);
  return copyLines(lines);
}
const copy = (boards) => copyBoards(boards)
  .then(() => flash('הועתק. אפשר להדביק ב-Word'), () => flash('ההעתקה לא הצליחה. לחצו שוב'));
$('printBoard').onclick = () => exportOr(thisBoard(), (b) => printBoards(lesson.name, b));
$('printLesson').onclick = () => exportOr(allBoards(), (b) => printBoards(lesson.name, b));
$('copyBoard').onclick = () => exportOr(thisBoard(), copy);
$('copyLesson').onclick = () => exportOr(allBoards(), copy);

$('power').onclick = () => (on ? powerOff() : powerOn());
$('fullscreen').onclick = () =>
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
document.addEventListener('fullscreenchange', () => {
  $('fullscreen').textContent = document.fullscreenElement ? 'יציאה ממסך מלא' : 'מסך מלא';
});

$('startTest').onclick = () => log.startTest($('testName').value);
$('testMode').checked = false;
$('testMode').onchange = (e) => {
  testMode = e.target.checked;
  $('testNotice').hidden = !testMode;
  log.add('test-mode', { state: engine.state, detail: testMode ? 'הופעל' : 'כובה' });
};
$('clearLog').onclick = () => {
  if (confirm('למחוק את כל היומן מהמחשב? אם עוד לא הורדתם אותו, הוא יאבד.')) log.clear();
};
$('download').onclick = () => {
  const stamp = new Date().toLocaleString('sv-SE').replace(/[: ]/g, '-');
  const url = URL.createObjectURL(new Blob([log.toCsv()], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `יומן לוח קולי ${stamp}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

/* ---------- התחלה ---------- */

const living = () => store.lessons.filter((l) => !l.deleted);
function refreshStart() { renderStart(living(), (id) => { openLesson(store.lesson(id)); view.focus(); }); }

async function syncNow() {
  const { changed, settings: newer } = await store.sync();
  if (newer) { settings = mergeSettings(newer); applySettings(); }
  // השיעור הפתוח עודכן במחשב אחר, ואין כאן שינוי שממתין
  if (changed.includes(lesson.id) && !saveTimer) openLesson(store.lesson(lesson.id), index);
  renderLessonsPanel();
  refreshStart();
}

const resume = store.lesson(sessionStorage.getItem('kol-current'));
openLesson(resume && !resume.deleted ? resume : newLesson());
applySettings();
// הפונטים נטענים מראש, וכשפונט מסיים להיטען הסמן ממוקם מחדש
document.fonts.addEventListener('loadingdone', () => view.render({ scroll: false }));
for (const name of ['Rubik', '"David Libre"']) for (const weight of [400, 700]) document.fonts.load(`${weight} 20px ${name}`, 'אבג').catch(() => {});
// רענון באמצע שיעור ממשיך מיד. פתיחה רגילה שואלת איזה שיעור.
function offerStart() {
  if (!stored && docs.every((d) => d.isEmpty) && engine.state === 'off' && !on && living().length) $('start').hidden = false;
}
syncNow().then(offerStart);

// לוח אחד בלבד: חלון חדש שומר וסוגר את הקודם, כדי ששני חלונות לא יאזינו ויכתבו יחד
const channel = new BroadcastChannel('kol-board');
channel.onmessage = async ({ data }) => {
  if (data === 'saved') { syncNow().then(offerStart); return; }
  if (data !== 'opened') return;
  if (on) powerOff();
  if (saveTimer) persist();
  log.add('moved', { state: 'off' });
  $('moved').showModal();
  await store.flush();
  channel.postMessage('saved');
  window.close(); // אם Chrome אינו מרשה, נשארת ההודעה
};
channel.postMessage('opened');
$('moved').oncancel = (e) => e.preventDefault();
$('takeBack').onclick = () => location.reload();

// השרת המקומי נסגר מעצמו כשהלוח כבר אינו פתוח
setInterval(() => fetch('/ping', { cache: 'no-store' }).catch(() => {}), 30000);
