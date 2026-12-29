// מודול הזיהוי. כל מה שתלוי ב-Chrome נמצא כאן בלבד, כדי שאפשר יהיה להחליף מנוע.
// הבחנה מרכזית: חידוש שגרתי (Chrome סוגר האזנה מדי פעם) אינו תקלה ואינו משנה מצב.

export const RETRY_MS = [1000, 2000, 4000, 8000, 15000, 30000, 30000, 30000];
const HARD = new Set(['network', 'audio-capture', 'not-allowed', 'service-not-allowed', 'language-not-supported']);
const NO_RETRY = new Set(['not-allowed', 'service-not-allowed', 'language-not-supported', 'unsupported']);

export function createRecognizer({
  lang, beforeStart, onReady, onInterim, onFinal, onFault, onRecovered, onInfo,
}) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let wanted = false;
  let session = null;      // רק הסשן הנוכחי רשאי לדווח. אירועים מסשן ישן נזרקים.
  let retryTimer = null;
  let ready = false;
  let faulted = false;
  let attempts = 0;
  let quickEnds = 0;
  let lastEndAt = 0;
  let lastEventAt = 0;
  let voicedMs = 0;
  let seq = 0;

  const touch = () => { lastEventAt = performance.now(); voicedMs = 0; };

  function schedule(ms) {
    clearTimeout(retryTimer);
    retryTimer = wanted ? setTimeout(open, ms) : null;
  }

  function drop() {
    const s = session;
    session = null;
    if (!s) return;
    clearTimeout(s.stableTimer);
    clearTimeout(s.steadyTimer);
    clearTimeout(s.errorTimer);
    try { s.rec?.abort(); } catch { /* כבר נסגר */ }
  }

  function fault(code) {
    lastEndAt = 0;
    faulted = true;
    const willRetry = !NO_RETRY.has(code) && attempts < RETRY_MS.length;
    const delay = willRetry ? RETRY_MS[attempts] : null;
    attempts += 1;
    onFault({ code, willRetry, delay, attempt: attempts });
    if (willRetry) schedule(delay);
    else clearTimeout(retryTimer);
  }

  function recovered() {
    if (!faulted) return;
    faulted = false;
    if (!ready) { ready = true; onReady(); }
    onRecovered();
  }

  async function open() {
    retryTimer = null;
    if (!wanted || session) return;
    const s = { id: ++seq, rec: null, startedAt: 0, finals: new Set(), error: null, pending: '', gotResult: false };
    session = s;
    const live = () => session === s;

    try {
      await beforeStart();
    } catch (err) {
      if (!live()) return;
      session = null;
      fault(err.code || 'audio-capture');
      return;
    }
    if (!live() || !wanted) return;

    const finish = () => {
      if (!live()) return;
      session = null;
      clearTimeout(s.stableTimer);
      clearTimeout(s.steadyTimer);
      clearTimeout(s.errorTimer);
      if (s.pending) {
        onInterim('');
        onInfo('lost-interim', { text: s.pending });
      }
      if (HARD.has(s.error)) { fault(s.error); return; }
      const duration = s.startedAt ? performance.now() - s.startedAt : 0;
      const quick = !s.gotResult && duration < 1000;
      quickEnds = quick ? quickEnds + 1 : 0;
      if (quickEnds >= 5) { quickEnds = 0; fault('unstable'); return; }
      lastEndAt = performance.now();
      schedule(quick ? 500 : 50);
    };

    const rec = new Recognition();
    s.rec = rec;
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;

    rec.onstart = () => {
      if (!live()) return;
      s.startedAt = performance.now();
      touch();
      onInfo('session-start', { session: s.id, gapMs: lastEndAt ? Math.round(s.startedAt - lastEndAt) : null });
      if (!faulted && !ready) { ready = true; onReady(); }
      s.stableTimer = setTimeout(() => { if (live() && !s.error) recovered(); }, 3000);
      s.steadyTimer = setTimeout(() => { if (live() && !s.error) attempts = 0; }, 20000);
    };
    rec.onsoundstart = rec.onspeechstart = () => { if (live()) touch(); };
    rec.onresult = (e) => {
      if (!live()) return;
      touch();
      s.gotResult = true;
      attempts = 0;
      recovered();
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (s.finals.has(i)) continue;
        if (r.isFinal) {
          s.finals.add(i);
          s.pending = '';
          onFinal({
            text: r[0].transcript.trim(),
            confidence: r[0].confidence,
            alternatives: Array.from(r).slice(1).map((a) => a.transcript.trim()),
          });
          if (!live()) return;
        } else {
          interim += r[0].transcript;
        }
      }
      s.pending = interim.trim();
      onInterim(s.pending);
    };
    rec.onerror = (e) => {
      if (!live()) return;
      s.error = e.error;
      if (e.error !== 'no-speech') onInfo('service-error', { code: e.error });
      s.errorTimer = setTimeout(finish, 2000); // למקרה ש-Chrome לא שולח end אחרי שגיאה
    };
    rec.onend = finish;

    try {
      rec.start();
    } catch {
      session = null;
      fault('start-failed');
    }
  }

  function recycle(reason) {
    if (!wanted || !session) return;
    if (session.pending) onInfo('lost-interim', { text: session.pending });
    onInterim('');
    onInfo('recycle', { reason });
    drop();
    lastEndAt = performance.now();
    schedule(400);
  }

  // האזנה "תקועה": הקול נקלט במד אבל Chrome אינו מדווח דבר, או שקט מוחלט מצד השירות.
  setInterval(() => {
    if (!session?.startedAt) return;
    if (voicedMs > 12000) { touch(); recycle('voice-without-results'); }
    else if (performance.now() - lastEventAt > 120000) { touch(); recycle('silent-service'); }
  }, 1000);

  return {
    start() {
      if (wanted) return;
      wanted = true;
      ready = false; faulted = false; attempts = 0; quickEnds = 0; lastEndAt = 0;
      if (!Recognition) { fault('unsupported'); return; }
      open();
    },
    stop() {
      wanted = false;
      clearTimeout(retryTimer);
      drop();
      onInterim('');
    },
    // תקלה שזוהתה מחוץ ל-Chrome: רשת נותקה, מיקרופון נשלף
    fail(code) {
      if (!wanted || (faulted && !session)) return;
      drop();
      onInterim('');
      fault(code);
    },
    // הרשת או המיקרופון חזרו: לנסות מיד
    kick() {
      if (!wanted || session) return;
      attempts = 0;
      schedule(200);
    },
    recycle,
    voice(ms) { voicedMs += ms; },
  };
}
