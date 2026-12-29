import { CONFIG } from './config.js';
import { createBoardDoc } from './board-doc.js';
import { createEngine } from './engine.js';
import { createRecognizer } from './recognizer.js';
import { createMic } from './mic.js';
import { createSounds } from './sounds.js';
import { createTestLog, eventName } from './test-log.js';
import { displaySegments, words } from './text.js';

const $ = (id) => document.getElementById(id);
const COMMAND_NAMES = { newLine: 'שורה חדשה', deleteLine: 'מחק שורה' };
const FAULTS = {
  network: 'אין קשר לשירות הזיהוי. בדקו את האינטרנט.',
  'audio-capture': 'לא נמצא מיקרופון. בדקו שהוא מחובר ונבחר ב-Windows.',
  'not-allowed': 'Chrome חסם את המיקרופון. לחצו על הסמל שמשמאל לכתובת ואשרו מיקרופון.',
  'service-not-allowed': 'שירות הזיהוי חסום במחשב או בדפדפן הזה.',
  'language-not-supported': 'שירות הזיהוי אינו תומך בעברית בדפדפן הזה.',
  unsupported: 'הדפדפן הזה אינו תומך בזיהוי דיבור. פתחו את הלוח ב-Chrome.',
  unstable: 'שירות הזיהוי נסגר שוב ושוב.',
  'start-failed': 'שירות הזיהוי לא נפתח.',
};
const MISSES = {
  'prefix-alone': 'המילה "פקודה" נאמרה לבדה ונכתבה',
  'missing-prefix': 'נאמרה בלי "פקודה" ונכתבה',
  'command-inside-text': 'הופיעה בתוך משפט ונכתבה',
};

const doc = createBoardDoc();
const engine = createEngine({ config: CONFIG, doc });
const sounds = createSounds();
const log = createTestLog({ onChange: renderLog });

let on = false;
let testMode = false;    // תמיד מתחיל כבוי, גם אחרי רענון
let faultInfo = null;
let lastVoiceAt = 0;
let lastInterimAt = 0;

/* ---------- זיהוי ---------- */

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
  lang: CONFIG.lang,
  async beforeStart() {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'network' });
    await mic.ensure();
  },
  onReady() {
    engine.ready();
    log.add('ready', { state: engine.state });
    renderState();
  },
  onInterim(text) {
    if (text) lastInterimAt = performance.now();
    renderInterim(engine.state === 'writing' ? text : '');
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
    if (first) sounds.play('fault');
    renderState();
  },
  onRecovered() {
    engine.recovered();
    faultInfo = null;
    log.add('recovered', { state: engine.state });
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
  const r = engine.handleFinal(text);
  if (r.action === 'ignored') return;

  const base = {
    state: stateBefore,
    confidence,
    voiceMs: lastVoiceAt ? Math.round(now - lastVoiceAt) : null,
    interimMs: lastInterimAt ? Math.round(now - lastInterimAt) : null,
  };
  const alt = testMode || stateBefore === 'writing' ? { alternatives } : {};

  const logWritten = (w) => {
    if (w.action === 'command') {
      log.add('command', {
        ...base, ...alt, id: w.id, text: w.text,
        detail: w.removed ? `נמחק: ${w.removed}` : '',
      });
      return;
    }
    const [kind, id] = (w.note ?? '').split(':');
    const detail = MISSES[kind] && (id ? `"${COMMAND_NAMES[id]}" ${MISSES[kind]}` : MISSES[kind]);
    log.add('write', { ...base, ...alt, text: w.text, detail });
  };

  if (r.action === 'standby') {
    const h = heard(r.text, false);
    const near = r.containsOpen ? 'מילת הפתיחה נאמרה בתוך דיבור ולא פתחה' : '';
    log.add('standby', { ...base, ...alt, ...h, detail: [h.detail, near].filter(Boolean).join('. ') });
    return;
  }
  if (r.action === 'open') {
    log.add('open', { ...base, ...alt, text: r.text });
    sounds.play('open');
  } else if (r.action === 'close') {
    if (r.before) logWritten(r.before);
    const after = r.after ? heard(r.after, false) : {};
    const said = after.text ?? after.detail;
    log.add('close', { ...base, detail: said ? `נאמר אחרי הסגירה ולא נכתב: ${said}` : '' });
    sounds.play('close');
  } else {
    logWritten(r);
  }
  renderState();
  renderBoard();
}

/* ---------- הפעלה וכיבוי ---------- */

function powerOn() {
  on = true;
  faultInfo = null;
  sounds.unlock();
  log.add('power-on', { state: 'off' });
  recognizer.start();
  keepAwake();
  renderState();
}

function powerOff() {
  on = false;
  recognizer.stop();
  engine.powerOff();
  mic.release();
  $('mic').hidden = true;
  wakeLock?.release();
  wakeLock = null;
  log.add('power-off', { state: 'off' });
  renderInterim('');
  renderState();
}

let wakeLock = null;
async function keepAwake() {
  if (!on || document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (on) wakeLock = lock; else lock.release();
  } catch { /* חיסכון בסוללה עלול לחסום. ההאזנה עצמה ממשיכה */ }
}

document.addEventListener('visibilitychange', () => {
  if (on) log.add('visibility', { state: engine.state, detail: document.visibilityState === 'visible' ? 'חזרה לתצוגה' : 'הוסתרה' });
  keepAwake();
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

function renderState() {
  const s = engine.state;
  document.body.dataset.state = s;
  const connecting = on && s === 'off';
  $('modeName').textContent = connecting ? 'מתחבר' : { off: 'כבוי', standby: 'ממתין', writing: 'כותב', fault: 'תקלה' }[s];
  $('modeHint').textContent = connecting ? 'אם Chrome מבקש מיקרופון, לחצו על אישור'
    : s === 'off' ? 'הלוח אינו מאזין'
    : s === 'standby' ? `לפתיחה אומרים: ${CONFIG.open[0]}`
    : s === 'writing' ? `לסגירה אומרים: ${CONFIG.close[0]}`
    : `${FAULTS[faultInfo?.code] ?? 'הזיהוי אינו זמין.'} ${faultInfo?.willRetry ? 'מנסה להתחבר שוב.' : 'כבו והפעילו את ההאזנה כדי לנסות שוב.'}`;
  $('power').textContent = on ? 'כיבוי האזנה' : 'הפעלת האזנה';
}

function renderInterim(text) {
  const box = $('interim');
  box.replaceChildren();
  if (!text) return;
  const span = document.createElement('span');
  appendText(span, text);
  box.append(span);
  box.classList.add('fits');
  box.classList.toggle('fits', span.offsetWidth <= box.clientWidth - 88);
}

function appendText(parent, text) {
  for (const seg of displaySegments(text)) {
    if (!seg.ltr) { parent.append(seg.text); continue; }
    const bdi = document.createElement('bdi');
    bdi.dir = 'ltr';
    bdi.textContent = seg.text;
    parent.append(bdi);
  }
}

function renderBoard() {
  const { line: at, col } = doc.cursor;
  const caret = document.createElement('span');
  caret.className = 'caret';
  $('board').replaceChildren(...doc.lines.map((text, i) => {
    const div = document.createElement('div');
    div.className = 'line';
    if (i !== at) { appendText(div, text); return div; }
    appendText(div, text.slice(0, col));
    div.append(caret);
    appendText(div, text.slice(col));
    return div;
  }));
  caret.scrollIntoView({ block: 'nearest' });
}

let logFrame = 0;
function renderLog() {
  if ($('logPanel').hidden || logFrame) return;
  logFrame = requestAnimationFrame(() => {
    logFrame = 0;
    const s = log.summary();
    $('summaryTitle').textContent = log.test ? `ספירה: ${log.test}` : 'ספירה';
    $('counts').replaceChildren(...[
      ['פתיחות', s.open], ['סגירות', s.close], ['שורה חדשה', s.newLine], ['מחק שורה', s.deleteLine], ['תקלות', s.fault],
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

/* ---------- כפתורים ---------- */

$('power').onclick = () => (on ? powerOff() : powerOn());
$('fullscreen').onclick = () =>
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
document.addEventListener('fullscreenchange', () => {
  $('fullscreen').textContent = document.fullscreenElement ? 'יציאה ממסך מלא' : 'מסך מלא';
});
$('logToggle').onclick = () => {
  const panel = $('logPanel');
  panel.hidden = !panel.hidden;
  $('logToggle').setAttribute('aria-expanded', String(!panel.hidden));
  $('logToggle').textContent = panel.hidden ? 'יומן בדיקה' : 'סגירת היומן';
  renderLog();
};
$('startTest').onclick = () => log.startTest($('testName').value);
$('testMode').checked = false;
$('testMode').onchange = (e) => {
  testMode = e.target.checked;
  $('testNotice').hidden = !testMode;
  log.add('test-mode', { state: engine.state, detail: testMode ? 'הופעל' : 'כובה' });
};
$('clearBoard').onclick = () => { doc.clear(); log.add('board-clear', { state: engine.state }); renderBoard(); };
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

// השרת המקומי נסגר מעצמו כשהלוח כבר אינו פתוח
const ping = () => fetch('/ping', { cache: 'no-store' }).catch(() => {});
setInterval(ping, 30000);

renderBoard();
renderState();
renderLog();
