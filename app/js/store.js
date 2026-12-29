// שמירה: מיד בדפדפן, ואחריה כקובץ בתיקיית "שיעורים" (שמסתנכרנת ב-OneDrive).
// להחלפה עתידית בענן אחר מחליפים רק את הקובץ הזה. מחיקת שיעור היא סימון בלבד, ואפשר לשחזר.
const L = 'kol-lesson:';
const S = 'kol-settings';

const call = (path, options = {}) =>
  fetch(`/data/${path}`, { cache: 'no-store', ...options, headers: { 'X-Kol-Board': '1' } })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; });

export function createStore({ onStatus }) {
  const lessons = new Map();
  const dirty = new Map(); // מה שעוד לא הגיע לתיקייה: שם -> תוכן
  let timer = null;
  let busy = null;
  let retry = null;

  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(L)) continue;
    try { const l = JSON.parse(localStorage.getItem(key)); if (l?.id) lessons.set(l.id, l); } catch { /* רשומה פגומה */ }
  }
  navigator.storage?.persist?.();

  function local(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }

  async function push() {
    clearTimeout(timer); timer = null;
    if (busy) { await busy; if (dirty.size) return push(); return !dirty.size; }
    if (!dirty.size) return true;
    clearTimeout(retry);
    busy = (async () => {
      for (const [name, body] of [...dirty]) {
        await call(name, { method: 'PUT', body });
        if (dirty.get(name) === body) dirty.delete(name);
      }
    })();
    try {
      await busy;
      busy = null;
    } catch {
      busy = null;
      onStatus('browser');
      retry = setTimeout(push, 15000);
      return false;
    }
    if (dirty.size) return push();
    onStatus('saved');
    return true;
  }

  function queue(name, value) {
    dirty.set(name, JSON.stringify(value));
    onStatus('pending');
    timer ??= setTimeout(push, 800);
  }

  addEventListener('pagehide', () => {
    for (const [name, body] of dirty) {
      fetch(`/data/${name}`, { method: 'PUT', body, keepalive: true, headers: { 'X-Kol-Board': '1' } }).catch(() => {});
    }
  });

  return {
    get lessons() { return [...lessons.values()].sort((a, b) => b.updatedAt - a.updatedAt); },
    lesson: (id) => lessons.get(id),
    flush: push,

    putLesson(lesson) {
      lessons.set(lesson.id, lesson);
      local(L + lesson.id, lesson);
      queue(`lesson-${lesson.id}`, lesson);
    },

    // תמונה נשמרת כקובץ בתיקייה "שיעורים/תמונות", ובשיעור עצמו נרשם רק שמה
    async putImage(blob, ext) {
      const id = `${new Date().toLocaleDateString('sv-SE').replaceAll('-', '')}-${crypto.randomUUID().slice(0, 13)}.${ext}`;
      await call(`image/${id}`, { method: 'PUT', body: blob });
      return id;
    },

    localSettings() {
      try { return JSON.parse(localStorage.getItem(S)); } catch { return null; }
    },
    putSettings(settings) { local(S, settings); queue('settings', settings); },

    // מיזוג עם התיקייה: הגרסה החדשה יותר קובעת. מחזיר אילו שיעורים התעדכנו מבחוץ.
    async sync() {
      try {
        const [text, saved] = await Promise.all([
          call('lessons').then((r) => r.text()), call('settings').then((r) => r.text())]);
        const changed = [];
        const remote = new Map();
        for (const row of text.split('\n')) {
          let l;
          try { l = JSON.parse(row); } catch { continue; }
          if (!l?.id || !Array.isArray(l.boards)) continue;
          if (!(remote.get(l.id)?.updatedAt >= l.updatedAt)) remote.set(l.id, l);
        }
        for (const l of remote.values()) {
          if (lessons.get(l.id)?.updatedAt >= l.updatedAt) continue;
          lessons.set(l.id, l); local(L + l.id, l); dirty.delete(`lesson-${l.id}`);
          changed.push(l.id);
        }
        for (const l of lessons.values()) {
          if (!(remote.get(l.id)?.updatedAt >= l.updatedAt)) queue(`lesson-${l.id}`, l);
        }
        let settings = null;
        try { settings = JSON.parse(saved); } catch { /* אין עדיין קובץ הגדרות */ }
        const mine = this.localSettings();
        if (settings && !(mine?.updatedAt >= settings.updatedAt)) local(S, settings);
        else { if (mine && !(settings?.updatedAt >= mine.updatedAt)) queue('settings', mine); settings = null; }
        if (!dirty.size) onStatus('saved');
        return { ok: true, changed, settings };
      } catch {
        onStatus('browser');
        return { ok: false, changed: [], settings: null };
      }
    },
  };
}

export function newLesson() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  return {
    id: `${day}-${two(now.getHours())}${two(now.getMinutes())}-${Math.random().toString(36).slice(2, 7)}`,
    name: `שיעור ${now.getDate()}.${now.getMonth() + 1}.${now.getFullYear()}, ${two(now.getHours())}:${two(now.getMinutes())}`,
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
    current: 0,
    boards: [[]],
  };
}
