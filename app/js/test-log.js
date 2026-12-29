// יומן הבדיקה. נשמר במחשב הזה בלבד, עד שמנקים אותו.
const KEY = 'kol-board-log-v1';
const LIMIT = 3000; // היומן אינו גדל בלי סוף בשימוש יומיומי

const EVENTS = {
  'power-on': 'האזנה הופעלה', 'power-off': 'האזנה כובתה', ready: 'מוכן',
  open: 'פתיחה', close: 'סגירה', write: 'נכתב', command: 'פקודה', standby: 'דיבור בהמתנה',
  fault: 'תקלה', retry: 'ניסיון חיבור נכשל', recovered: 'התאוששות',
  'session-start': 'חידוש האזנה', 'service-error': 'הודעת שגיאה מ-Chrome', recycle: 'אתחול האזנה תקועה',
  refresh: 'חידוש יזום לפני מגבלת 5 הדקות', held: 'פקודה בלי הקידומת, לא בוצעה ולא נכתבה', 'moved': 'הלוח עבר לחלון אחר',
  'lost-interim': 'טקסט זמני שאבד', device: 'מיקרופון', visibility: 'לשונית',
  'test-start': 'תחילת בדיקה', 'test-mode': 'רישום דיבור בהמתנה', prefix: 'ממתין להמשך הפקודה',
};
export const eventName = (type) => EVENTS[type] ?? type;

const cell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+@]/.test(s)) s = `'${s}`; // שלא יתפרש כנוסחה באקסל
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function createTestLog({ onChange }) {
  let entries = [];
  let saveTimer = null;
  let test = '';
  try {
    entries = JSON.parse(localStorage.getItem(KEY)) ?? [];
    test = entries.at(-1)?.test ?? '';
  } catch { entries = []; }

  // עותק בתיקייה "יומני בדיקה", כדי שאפשר יהיה לנתח בלי להוריד ידנית
  const copyToFolder = () => {
    copyTimer = null;
    fetch('/data/log', { method: 'PUT', headers: { 'X-Kol-Board': '1' }, body: JSON.stringify(entries) }).catch(() => {});
  };
  let copyTimer = entries.length ? setTimeout(copyToFolder, 500) : null;

  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch { /* אין מקום: היומן נשאר בזיכרון */ }
    copyTimer ??= setTimeout(copyToFolder, 5000);
  };
  addEventListener('pagehide', save);

  const add = (type, data = {}) => {
    entries.push({ at: Date.now(), test, type, ...data });
    if (entries.length > LIMIT) entries.splice(0, entries.length - LIMIT);
    saveTimer ??= setTimeout(save, 1000);
    onChange();
  };

  return {
    add,
    get test() { return test; },
    get entries() { return entries; },
    startTest(name) { test = name; add('test-start', { detail: name }); },
    clear() { entries = []; test = ''; save(); onChange(); },

    // ספירה מאז תחילת הבדיקה האחרונה
    summary() {
      const from = entries.findLastIndex((e) => e.type === 'test-start');
      const part = entries.slice(from + 1);
      const count = (f) => part.filter(f).length;
      const waits = part.filter((e) => ['open', 'close', 'command'].includes(e.type) && e.voiceMs > 0)
        .map((e) => e.voiceMs).sort((a, b) => a - b);
      return {
        open: count((e) => e.type === 'open'),
        close: count((e) => e.type === 'close'),
        command: count((e) => e.type === 'command'),
        deletions: count((e) => e.type === 'command' && /^delete/.test(e.id)),
        fault: count((e) => e.type === 'fault'),
        waitMs: waits.length ? waits[Math.floor(waits.length / 2)] : null,
      };
    },

    toCsv() {
      const head = ['תאריך', 'שעה', 'בדיקה', 'אירוע', 'מצב', 'טקסט', 'פרטים', 'חלופות', 'ביטחון',
        'אלפיות שנייה מסוף הדיבור', 'אלפיות שנייה מהעדכון הזמני האחרון'];
      const rows = entries.map((e) => {
        const d = new Date(e.at);
        const time = `${d.toLocaleTimeString('he-IL', { hour12: false })}.${String(d.getMilliseconds()).padStart(3, '0')}`;
        return [d.toLocaleDateString('he-IL'), time, e.test, eventName(e.type), e.state, e.text, e.detail,
          e.alternatives?.join(' | '), e.confidence?.toFixed?.(2), e.voiceMs, e.interimMs];
      });
      return '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
    },
  };
}
