// נרמול להשוואת פקודות בלבד. הטקסט שנכתב על הלוח אינו עובר כאן.
export function normalize(text) {
  return String(text)
    .normalize('NFC')
    .replace(/[\u05BE\-\u2010-\u2015/]/g, ' ')          // מקף ומקף עברי מפרידים מילים
    .replace(/[\u0591-\u05C7]/g, '')                     // ניקוד וטעמים
    .replace(/["'\u05F3\u05F4\u2018-\u201F`]/g, '')      // גרש וגרשיים נעלמים בתוך מילה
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
const LTR_RUN = /\d[\d.,]*\s?[A-Za-zµμ%][A-Za-z0-9µμ%²³/]*|[A-Za-z][A-Za-z0-9]*(?:[+]+|-(?=\s|$))/g;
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
