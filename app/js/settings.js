import { COMMANDS, commandById, commandName } from './commands.js';
import { normalize, splitAtPhrase } from './text.js';

export const SIZES = [1, 1.2, 1.45, 1.7, 2, 2.4, 2.9, 3.5]; // אחוזים מרוחב המסך
export const FONTS = { rubik: ['רוביק', 'Rubik'], david: ['דוד', '"David Libre", David'], arial: ['אריאל', 'Arial'] };

export const defaults = () => ({
  updatedAt: 0,
  open: ['עגבנייה', 'עגבניה'],
  close: ['אבטיח'],
  prefix: ['פקודה'],
  phrases: Object.fromEntries(COMMANDS.map((c) => [c.id, [...c.phrases]])),
  dictionary: [
    { from: 'מיליגרם לדציליטר', to: 'mg/dL' },
    { from: 'איי די אייץ', to: 'ADH' },
    { from: "ג'י אף אר", to: 'GFR' },
  ],
  toggleKey: 'F2',
  size: 3,
  font: 'rubik',
});

// ברירות המחדל של גרסה 1 שהשתנו. מי ששמר אותן בלי לשנות מקבל את החדשות.
const OLD = {
  period: 'שים נקודה', comma: 'שים פסיק', colon: 'שים נקודתיים', question: 'שים סימן שאלה',
  exclamation: 'שים סימן קריאה', bold: 'בולד,bold,כתב מודגש',
};

// נשמר רק מה ששונה מברירת המחדל, כדי ששיפורים עתידיים בפקודות יגיעו גם למי שכבר שמר הגדרות
export function compactSettings(s) {
  const d = defaults();
  return { ...s, version: 2, phrases: Object.fromEntries(Object.entries(s.phrases).filter(([id, p]) => String(p) !== String(d.phrases[id]))) };
}

const list = (v, fallback) => (Array.isArray(v) && v.some((x) => normalize(x)) ? v.map(String) : fallback);

// הגדרות שמורות מעל ברירת המחדל. פקודה שנוספה בגרסה חדשה מקבלת את הביטוי שלה.
export function mergeSettings(saved) {
  const d = defaults();
  if (!saved || typeof saved !== 'object') return d;
  const kept = (id) => (saved.version !== 2 && OLD[id] === String(saved.phrases?.[id]) ? null : saved.phrases?.[id]);
  return {
    updatedAt: Number(saved.updatedAt) || 0,
    open: list(saved.open, d.open),
    close: list(saved.close, d.close),
    prefix: list(saved.prefix, d.prefix),
    phrases: Object.fromEntries(COMMANDS.map((c) => [c.id, list(kept(c.id), d.phrases[c.id])])),
    dictionary: Array.isArray(saved.dictionary)
      ? saved.dictionary.filter((r) => r && normalize(r.from)).map((r) => ({ from: String(r.from), to: String(r.to ?? '') }))
      : d.dictionary,
    toggleKey: typeof saved.toggleKey === 'string' && saved.toggleKey ? saved.toggleKey : d.toggleKey,
    size: SIZES[saved.size] ? saved.size : d.size,
    font: FONTS[saved.font] ? saved.font : d.font,
  };
}

// אין שתי פקודות עם אותו ביטוי, ומילת הסגירה אינה חלק משום פקודה.
export function validateSettings(s) {
  const problems = [];
  const owner = new Map();
  const claim = (phrases, name) => {
    if (!phrases.some((p) => normalize(p))) problems.push(`חסרות מילים עבור: ${name}`);
    for (const p of phrases) {
      const n = normalize(p);
      if (!n) continue;
      if (owner.has(n) && owner.get(n) !== name) problems.push(`"${p}" רשום פעמיים: ${owner.get(n)}, ${name}`);
      else owner.set(n, name);
    }
  };
  claim(s.open, 'מילת הפתיחה');
  claim(s.close, 'מילת הסגירה');
  claim(s.prefix, 'המילה שלפני מחיקה והחלפת לוח');
  for (const c of COMMANDS) claim(s.phrases[c.id], `הפקודה "${commandName(c.id)}"`);
  for (const phrases of [s.open, ...COMMANDS.map((c) => s.phrases[c.id])]) {
    for (const p of phrases) {
      if (splitAtPhrase(p, s.close) && !s.close.some((c) => normalize(c) === normalize(p))) {
        problems.push(`"${p}" מכיל את מילת הסגירה, ולכן יסגור את הכתיבה`);
      }
    }
  }
  return problems;
}

export function engineConfig(s) {
  const pick = (prefixed) => Object.fromEntries(
    Object.entries(s.phrases).filter(([id]) => Boolean(commandById[id].prefixed) === prefixed)
      .map(([id, phrases]) => [id, [...phrases, ...(commandById[id].heard ?? []), ...(commandById[id].heardAny ?? [])]]));
  const edge = (id, phrase) => {
    if (commandById[id].heard?.includes(phrase)) return true;
    const e = commandById[id].edge;
    return Array.isArray(e) ? e.includes(phrase) : Boolean(e);
  };
  return { open: s.open, close: s.close, prefix: s.prefix, short: pick(false), prefixed: pick(true), edge };
}

export const spoken = (s, id) => (commandById[id].prefixed ? `${s.prefix[0]} ` : '') + s.phrases[id][0];
