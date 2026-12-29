// המצבים והפקודות. מקבל רק תוצאות סופיות, ומחזיר תיאור של מה שקרה.
// Chrome מחבר לקטע אחד כל מה שנאמר בלי הפסקה של כשנייה וחצי, ולכן קטע אחד
// יכול להכיל טקסט ופקודות גם יחד. parse מפרק אותו לחלקים לפי הסדר.
import { normalize, splitAtPhrase, words } from './text.js';

const PREFIX_WAIT_MS = 6000;
const JOIN_WAIT_MS = 4500; // פקודה שנחתכה לשני קטעים: "הדגש", "שורה"

export function createEngine({ config: initial, execute, write, mark = () => null, retract = () => false, now = () => performance.now() }) {
  let config;
  let entries;
  let state = 'off'; // off | standby | writing | fault
  let resume = false;   // הכתיבה הייתה פתוחה כשהתחילה התקלה
  let pending = null;   // "פקודה" נאמרה ומחכים להמשך
  let held = null;      // פקודה מוחקת שנאמרה בלי "פקודה": לא נכתבת, ומחכה לאישור
  let last = null;      // הקטע האחרון שנכתב, למקרה שהוא חצי פקודה

  const split = (p) => normalize(p).split(' ').filter(Boolean);
  function configure(next) {
    config = next;
    entries = [];
    const add = (id, phrase, extra) => { const target = split(phrase); if (target.length) entries.push({ id, target, ...extra }); };
    for (const [id, phrases] of Object.entries(config.prefixed)) for (const p of phrases) add(id, p, { needsPrefix: true });
    for (const [id, phrases] of Object.entries(config.short)) {
      for (const p of phrases) add(id, p, { edge: config.edge(id, p) });
    }
    entries.sort((a, b) => b.target.length - a.target.length); // הביטוי הארוך קודם
  }
  configure(initial);
  const prefixes = () => config.prefix.map(split).filter((p) => p.length);

  // כללים: אחרי "פקודה" כל פקודה פועלת בכל מקום בקטע.
  // בלי "פקודה": פקודה רגילה פועלת בכל מקום, ופקודה שהיא גם צירוף טבעי ("צבע אדום") רק בתחילת הקטע או בסופו.
  // מחיקה, ביטול והחלפת לוח פועלים רק אחרי "פקודה".
  function parse(text, afterPrefix = false) {
    const tokens = words(text);
    const flat = [];
    tokens.forEach((t, index) => split(t).forEach((word) => flat.push({ word, index })));
    const at = (i, target) => i + target.length <= flat.length && target.every((w, k) => flat[i + k].word === w);

    const atStart = (i) => flat[i].index === from && !parts.some((p) => p.kind === 'text');
    const commandAt = (i, explicit) => entries.find((e) => at(i, e.target) && (explicit
      || (!e.needsPrefix && (!e.edge || atStart(i) || onlyCommands(i + e.target.length)))));
    function onlyCommands(i) {
      if (i >= flat.length) return true;
      const p = prefixes().find((x) => at(i, x));
      const start = p ? i + p.length : i;
      if (p && start >= flat.length) return true;
      return entries.some((e) => (p || !e.needsPrefix) && at(start, e.target) && onlyCommands(start + e.target.length));
    }

    const parts = [];
    let from = 0; // תחילת הטקסט שעוד לא שויך, לפי מילים במקור
    const flush = (to) => { const t = tokens.slice(from, to).join(' '); if (normalize(t)) parts.push({ kind: 'text', text: t }); };
    let i = 0;
    while (i < flat.length) {
      const p = prefixes().find((x) => at(i, x));
      if (p && i + p.length === flat.length) {
        flush(flat[i].index);
        parts.push({ kind: 'prefix', text: tokens.slice(flat[i].index).join(' ') });
        return parts;
      }
      let start = i;
      let hit = null;
      if (p) { start = i + p.length; hit = commandAt(start, true); }
      if (!hit) { start = i; hit = commandAt(i, afterPrefix && i === 0); }
      if (!hit) { i += 1; continue; }
      flush(flat[i].index);
      const end = start + hit.target.length;
      from = flat[end - 1].index + 1;
      parts.push({ kind: 'command', id: hit.id, explicit: start > i, text: tokens.slice(flat[i].index, from).join(' ') });
      i = end;
    }
    flush(tokens.length);
    return parts;
  }

  const single = (parts) => (parts.length === 1 && parts[0].kind === 'command' ? parts[0] : null);

  function dictate(text, alternatives = []) {
    const before = last;
    last = null;
    const waiting = pending && now() - pending.at < PREFIX_WAIT_MS ? pending : null;
    const owed = pending?.word ?? ''; // "פקודה" שהייתה בסוף משפט, ולא הגיעה אחריה פקודה
    pending = null;
    const asked = held && now() - held.at < PREFIX_WAIT_MS ? held : null;
    held = null;

    let parts = parse(text, Boolean(waiting));
    const plain = parts.length === 1 && parts[0].kind === 'text';

    // הסדר ההפוך: "בטל פקודה", או "מחק מילה" ואחריה "פקודה"
    const bare = entries.find((e) => e.needsPrefix && parts[0].kind !== 'prefix' && split(parts[0].text).join(' ') === e.target.join(' '));
    if (parts.length === 1 && parts[0].kind === 'prefix' && asked) parts = [{ kind: 'command', id: asked.id, text: `${asked.text} ${text}` }];
    else if (bare && parts.length === 2 && parts[1].kind === 'prefix') parts = [{ kind: 'command', id: bare.id, text }];
    else if (bare && plain && !owed) {
      held = { id: bare.id, text, at: now() };
      return [{ action: 'held', id: bare.id, text }];
    }

    if (plain && before && now() - before.at < JOIN_WAIT_MS) {
      const joined = single(parse(`${before.text} ${text}`));
      if (joined && retract(before.mark)) parts = [{ ...joined, note: 'joined' }];
    }
    const count = words(text).length;
    if (count <= 4 && parts.some((p) => p.kind === 'text')) {
      const alt = alternatives.filter((a) => words(a).length >= count)
        .map((a) => single(parse(a))).find((c) => c && !(c.id in config.prefixed));
      if (alt) parts = [{ ...alt, note: 'alternative', heard: text }];
    }
    if (owed && parts[0].kind === 'text') parts[0] = { ...parts[0], text: `${owed} ${parts[0].text}` };

    return parts.map((p, i) => {
      if (p.kind === 'command') {
        const r = execute(p.id);
        // "תא הבא" מחוץ לטבלה הוא סתם טקסט
        if (r.asText && !p.explicit) return { action: 'write', heard: p.text, text: write(p.text) };
        return { action: 'command', ...p, ...r };
      }
      if (p.kind === 'prefix') {
        pending = { at: now(), word: i ? p.text : '' };
        return { action: 'prefix', text: p.text };
      }
      const written = write(p.text);
      if (parts.length === 1 && words(text).length <= 3) last = { text, at: now(), mark: mark() };
      return { action: 'write', heard: p.text, text: written };
    });
  }

  function reset() { pending = null; held = null; last = null; }

  function handleFinal(text, alternatives = []) {
    if (!normalize(text)) return { action: 'ignored' };

    if (state === 'standby') {
      const opening = splitAtPhrase(text, config.open);
      // לבדה, בסוף דיבור, או בתחילת ההכתבה. באמצע משפט היא אינה פותחת.
      if (opening && !(opening.before && opening.after)) {
        state = 'writing';
        reset();
        return { action: 'open', before: opening.before, rest: opening.after ? handleFinal(opening.after) : null };
      }
      return { action: 'standby', text, words: words(text).length, containsOpen: Boolean(opening) };
    }

    if (state === 'writing') {
      const closing = splitAtPhrase(text, config.close);
      if (closing) {
        const parts = closing.before ? dictate(closing.before) : [];
        state = 'standby';
        reset();
        return { action: 'close', parts, after: closing.after };
      }
      return { action: 'dictation', parts: dictate(text, alternatives) };
    }
    return { action: 'ignored' };
  }

  return {
    get state() { return state; },
    configure,
    ready() { if (state === 'off') state = 'standby'; },
    powerOff() { state = 'off'; reset(); },
    fault() { if (state !== 'fault') resume = state === 'writing'; state = 'fault'; reset(); },
    // תקלה קצרה אינה קוטעת כתיבה. אחרי תקלה ממושכת חוזרים להמתנה.
    recovered(brief = false) { if (state === 'fault') state = brief && resume ? 'writing' : 'standby'; },
    // מקש או שלט במקום המילים
    openNow() { if (state !== 'standby') return false; state = 'writing'; reset(); return true; },
    closeNow() { if (state !== 'writing') return false; state = 'standby'; reset(); return true; },
    handleFinal,

    // מה הלוח הבין עד כה מהתוצאה הזמנית. לתצוגה בלבד, לא מבוצע דבר.
    preview(text) {
      if (state === 'writing') {
        const closing = splitAtPhrase(text, config.close);
        const waiting = pending && now() - pending.at < PREFIX_WAIT_MS;
        const parts = parse(closing ? closing.before : text, Boolean(waiting));
        return closing ? [...parts, { kind: 'close', text: config.close[0] }] : parts;
      }
      if (state === 'standby') {
        const opening = splitAtPhrase(text, config.open);
        if (opening && !opening.before) return [{ kind: 'open', text: config.open[0] }, ...(opening.after ? parse(opening.after) : [])];
      }
      return [];
    },
  };
}
