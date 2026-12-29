// נרמול להשוואת פקודות בלבד. הטקסט שנכתב על הלוח אינו עובר כאן.
export function normalize(text) {
  return String(text)
    .normalize('NFC')
    .replace(/[\u05BE\-\u2010-\u2015/]/g, ' ')          // מקף ומקף עברי מפרידים מילים
    .replace(/[\u0591-\u05C7]/g, '')                     // ניקוד וטעמים
    .replace(/["'\u05F3\u05F4\u2018-\u201F`]/g, '')      // גרש וגרשיים נעלמים בתוך מילה
    .replace(/[ךםןףץ]/g, (c) => 'כמנפצ'['ךםןףץ'.indexOf(c)]) // Chrome כותב לפעמים "סופ תרשים"
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export const words = (text) => String(text).trim().split(/\s+/).filter(Boolean);

// מחפש ביטוי שלם (בגבולות מילה) בתוך הטקסט המקורי ומחזיר את מה שלפניו ואחריו.
export function splitAtPhrase(text, variants) {
  const tokens = words(text);
  const flat = [];
  tokens.forEach((token, index) => {
    for (const word of normalize(token).split(' ').filter(Boolean)) flat.push({ word, index });
  });
  for (let start = 0; start < flat.length; start++) {
    for (const variant of variants) {
      const target = normalize(variant).split(' ').filter(Boolean);
      if (!target.length || start + target.length > flat.length) continue;
      if (!target.every((w, i) => flat[start + i].word === w)) continue;
      return {
        before: tokens.slice(0, flat[start].index).join(' '),
        after: tokens.slice(flat[start + target.length - 1].index + 1).join(' '),
      };
    }
  }
  return null;
}

// לתצוגה בלבד: מספר עם יחידה באנגלית, או סימן כמו Na+, חייבים להישאר יחד משמאל לימין.
const LTR_RUN = /\d[\d.,]*[ \u00A0]?[A-Za-zµμ%][A-Za-z0-9µμ%²³/]*|[A-Za-z][A-Za-z0-9]*(?:[+]+|-(?=[\s.,;:)\]]|$))|[A-Za-z]+\d[A-Za-z0-9]*/g;
export function displaySegments(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(LTR_RUN)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), ltr: false });
    out.push({ text: m[0], ltr: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), ltr: false });
  return out;
}

// נוסחאות מוכרות מקבלות מספרים קטנים מעצמן: CO₂, Na⁺, Ca²⁺. רשימה סגורה, כדי ש-P53 או B12 לא ישתנו.
const FORMULAS = new Map(('H2O H2O2 CO2 O2 N2 H2 NH3 NH4+ NO2 SO2 H2CO3 HCO3- HCO3 NaHCO3 CaCO3 PO4 H2SO4 C6H12O6 '
  + 'Na+ K+ H+ Cl- OH- Ca2+ Mg2+ Fe2+ Fe3+ Zn2+ PaCO2 PaO2 PCO2 PO2 SpO2 SaO2 VO2').split(' ').map((f) => [f.toLowerCase(), f]));
FORMULAS.set('ca++', 'Ca2+').set('mg++', 'Mg2+').set('fe++', 'Fe2+');

// marks לכל תו: 0 רגיל, 1 עילי, 2 תחתי
export function scripts(text) {
  let out = '';
  const marks = [];
  const put = (t, m = 0) => { out += t; for (let i = 0; i < t.length; i++) marks.push(m); };
  for (const token of String(text).split(/(\s+)/)) {
    const [, lead, core, tail] = token.match(/^((?:[([{"']*(?:[א-ת]{1,3}[-־]?)?)?)([A-Za-z][A-Za-z0-9]*[+-]*)([.,:;?!)\]}"']*)$/) ?? [];
    const f = core && FORMULAS.get(core.toLowerCase());
    if (!f) { put(token); continue; }
    put(lead);
    const ion = /^[A-Z][a-z]?\d?[+-]$/.test(f); // ביון פשוט גם המספר הוא חלק מהמטען
    for (const c of f) put(c, /[+-]/.test(c) || (ion && /\d/.test(c)) ? 1 : /\d/.test(c) ? 2 : 0);
    put(tail);
  }
  return { text: out, marks };
}

// Chrome כותב "ארבע" ולא 4. בפקודות "מספר למעלה" ו"מספר למטה" המילה הופכת לספרה.
const NUMBER_WORDS = {
  אפס: '0', אחת: '1', אחד: '1', שתיים: '2', שתים: '2', שניים: '2', שלוש: '3', שלושה: '3', ארבע: '4', ארבעה: '4',
  חמש: '5', חמישה: '5', שש: '6', שישה: '6', שבע: '7', שבעה: '7', שמונה: '8', תשע: '9', תשעה: '9', עשר: '10', עשרה: '10',
  פלוס: '+', מינוס: '-',
};
const DIGIT = `(?:\\d+|${Object.keys(NUMBER_WORDS).filter((w) => /\d/.test(NUMBER_WORDS[w])).join('|')})`;
const SIGN = '(?:[+-]+|פלוס|מינוס)';
const NUMBER = `(?:${DIGIT}(?:\\s*${SIGN})?|${SIGN})`;
const HEAD = new RegExp(`^${NUMBER}(?=[\\s.,:;?!)]|$)`);
const TAIL = new RegExp(`(^|\\s+)(${NUMBER})$`);
const toDigits = (t) => t.match(/\d+|[+-]+|[א-ת]+/g).map((w) => NUMBER_WORDS[w] ?? w).join('');

// מספר שעומד לבדו בתחילת הטקסט או בסופו: הערך, וכמה תווים הוא תופס
export const numberAtStart = (text) => { const m = text.match(HEAD); return m && { value: toDigits(m[0]), length: m[0].length }; };
export const numberAtEnd = (text) => { const m = text.match(TAIL); return m && { value: toDigits(m[2]), length: m[2].length, gap: m[1].length }; };

// מילון ההחלפות: ביטוי שלם בלבד, הארוך ביותר קודם, והפיסוק שמסביב נשמר.
export function applyDictionary(text, dictionary) {
  const rules = dictionary
    .map(({ from, to }) => ({ target: normalize(from).split(' ').filter(Boolean), to }))
    .filter((r) => r.target.length)
    .sort((a, b) => b.target.length - a.target.length);
  if (!rules.length) return text;
  const tokens = words(text);
  const norm = tokens.map(normalize);
  const out = [];
  for (let i = 0; i < tokens.length;) {
    const hit = rules.map((r) => {
      let end = i;
      let got = '';
      const want = r.target.join(' ');
      while (end < tokens.length && got.length < want.length) got = `${got} ${norm[end++]}`.trim();
      return got === want ? { r, end } : null;
    }).find(Boolean);
    if (!hit) { out.push(tokens[i++]); continue; }
    const lead = tokens[i].match(/^[([{"']*/)[0];
    const tail = tokens[hit.end - 1].match(/[.,:;?!)\]}]*$/)[0];
    out.push(lead + hit.r.to + tail);
    i = hit.end;
  }
  return out.join(' ').trim();
}
