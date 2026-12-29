// קריאת קבצים מהמחשב לפני שהם נכנסים ללוח: תמונות, קובצי טקסט ומסמכי Word. בלי תלות בלוח ובלי ספריות.
import { BOLD, SUB, SUP, UNDERLINE } from './board-doc.js';

const MAX_SIDE = 2400;               // מספיק להקרנה חדה, בלי קבצים ענקיים
const MAX_PNG = 4 * 1024 * 1024;
const MAX_LINES = 600;
const MAX_COLS = 8;
const problem = (message) => Object.assign(new Error(message), { shown: true });

export const ACCEPT = 'image/*,.txt,.md,.docx';
export function kindOf(file) {
  if (file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name)) return 'image';
  if (/\.docx$/i.test(file.name)) return 'docx';
  if (/\.(txt|md)$/i.test(file.name) || file.type === 'text/plain') return 'text';
  return '';
}
export function refusal(file) {
  if (/\.doc$/i.test(file.name)) return 'קובץ doc ישן. שמרו אותו ב-Word כ-docx';
  if (/\.(pdf|pptx?)$/i.test(file.name)) return 'מ-PDF או ממצגת מצלמים מסך (Win+Shift+S) ומדביקים בלוח';
  return `הלוח אינו פותח קובץ כזה: ${file.name}`;
}

/* ---------- תמונה ---------- */

const toBlob = (canvas, type, q) => new Promise((resolve) => canvas.toBlob(resolve, type, q));

// מחזיר { blob, ext, w, h }. צילומים מוקטנים ונשמרים כ-JPEG, ציורים כ-PNG, והנפשת GIF נשארת כמות שהיא.
export async function readImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw problem(`Chrome אינו מצליח לפתוח את התמונה ${file.name}. שמרו אותה כ-JPG או PNG`); });
    const w0 = img.naturalWidth || 800;
    const h0 = img.naturalHeight || 600;
    if (file.type === 'image/gif') return { blob: file, ext: 'gif', w: w0, h: h0 };
    const k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k));
    const h = Math.max(1, Math.round(h0 * k));
    if (file.type === 'image/png' && k === 1 && file.size < MAX_PNG) return { blob: file, ext: 'png', w, h };
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0, w, h);
    if (file.type !== 'image/jpeg') {
      const png = await toBlob(canvas, 'image/png');
      if (png && png.size < MAX_PNG) return { blob: png, ext: 'png', w, h };
      g.globalCompositeOperation = 'destination-over'; // ל-JPEG אין שקיפות: הרקע לבן כמו הלוח
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
    }
    return { blob: await toBlob(canvas, 'image/jpeg', 0.9), ext: 'jpg', w, h };
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- טקסט ---------- */

const limit = (list) => {
  while (list.length && !list[0].b && !list[0].r.length) list.shift();
  while (list.length && !list.at(-1).b && !list.at(-1).r.length) list.pop();
  if (!list.length) throw problem('הקובץ ריק');
  if (list.length > MAX_LINES) throw problem(`הקובץ ארוך מדי ללוח (${list.length} שורות). העתיקו ממנו רק את הקטע שצריך`);
  return list;
};

export function decodeText(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1255').decode(b); } // עברית ישנה של Windows
}
export const readText = async (file) =>
  limit(decodeText(await file.arrayBuffer()).split(/\r\n?|\n/).map((t) => ({ r: t.trim() ? [[t.trimEnd(), 0]] : [] })));

/* ---------- Word ---------- */

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

// docx הוא קובץ zip. מחלצים ממנו רק את מה שצריך.
export async function unzip(buffer, names) {
  const v = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw problem('קובץ ה-Word פגום או מוגן בסיסמה');
  const out = {};
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const [n, x, c] = [28, 30, 32].map((o) => v.getUint16(at + o, true));
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, n));
    if (names.includes(name)) {
      const from = v.getUint32(at + 42, true);
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
      const data = new Blob([new Uint8Array(buffer, start, v.getUint32(at + 20, true))]);
      out[name] = v.getUint16(at + 10, true)
        ? await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : await data.text();
    }
    at += 46 + n + x + c;
  }
  return out;
}

const kids = (e, name) => [...(e?.children ?? [])].filter((c) => c.namespaceURI === W && c.localName === name);
const kid = (e, name) => kids(e, name)[0];
const val = (e) => e?.getAttributeNS(W, 'val') ?? null;
const isOn = (e) => Boolean(e) && !['0', 'false', 'off', 'none'].includes(val(e));

export function parseDocx(files) {
  const xml = (name) => (files[name] ? new DOMParser().parseFromString(files[name], 'application/xml') : null);
  const all = (d, name) => [...(d?.getElementsByTagNameNS(W, name) ?? [])];
  const body = all(xml('word/document.xml'), 'body')[0];
  if (!body) throw problem('לא נמצא טקסט בקובץ ה-Word');

  const styles = all(xml('word/styles.xml'), 'style');
  const styleLists = new Map(styles.map((s) => [s.getAttributeNS(W, 'styleId'), kid(kid(s, 'pPr'), 'numPr')])); // רשימה שמוגדרת בסגנון
  const headings = new Set(styles
    .filter((s) => /^(heading \d|title)$/i.test(val(kid(s, 'name')) ?? '')).map((s) => s.getAttributeNS(W, 'styleId')));
  const numbering = xml('word/numbering.xml');
  const abstract = new Map(all(numbering, 'abstractNum').map((a) => [a.getAttributeNS(W, 'abstractNumId'), a]));
  const lists = new Map(kids(numbering?.documentElement, 'num').map((n) => [n.getAttributeNS(W, 'numId'), abstract.get(val(kid(n, 'abstractNumId')))]));
  const counters = new Map();
  function label(p) {
    const pr = kid(p, 'pPr');
    const num = kid(pr, 'numPr') ?? styleLists.get(val(kid(pr, 'pStyle')));
    const id = val(kid(num, 'numId'));
    if (!num || !id || id === '0') return '';
    const level = val(kid(num, 'ilvl')) ?? '0';
    const format = val(kid(kids(lists.get(id), 'lvl').find((l) => l.getAttributeNS(W, 'ilvl') === level), 'numFmt'));
    if (!format || format === 'bullet' || format === 'none') return '• ';
    const count = counters.get(id) ?? [];
    count.length = Number(level) + 1; // רמה פנימית מתחילה מחדש
    count[level] = (count[level] ?? 0) + 1;
    counters.set(id, count);
    return `${count[level]}. `;
  }

  function runs(p, flat = false) {
    const head = headings.has(val(kid(kid(p, 'pPr'), 'pStyle')) ?? '') ? BOLD : 0;
    const r = [];
    const mark = label(p);
    if (mark) r.push([mark, head]);
    for (const run of p.getElementsByTagNameNS(W, 'r')) {
      let owner = run.parentElement;
      while (owner.localName !== 'p' || owner.namespaceURI !== W) owner = owner.parentElement;
      if (owner !== p) continue; // תיבת טקסט בתוך הפסקה
      const pr = kid(run, 'rPr');
      const bold = isOn(kid(pr, isOn(kid(pr, 'rtl')) ? 'bCs' : 'b')); // בעברית Word שומר בולד בשדה נפרד
      const vert = val(kid(pr, 'vertAlign'));
      const f = head | (bold ? BOLD : 0) | (isOn(kid(pr, 'u')) ? UNDERLINE : 0) | (vert === 'superscript' ? SUP : vert === 'subscript' ? SUB : 0);
      let text = '';
      for (const c of run.children) {
        if (c.localName === 't') text += c.textContent;
        else if (c.localName === 'tab') text += flat ? ' ' : '\t';
        else if (c.localName === 'br' || c.localName === 'cr') text += flat ? ' ' : '\n';
        else if (c.localName === 'noBreakHyphen') text += '-';
      }
      if (text) r.push([flat ? text.replace(/\s/g, ' ') : text, f]);
    }
    return r;
  }
  // מעבר שורה בתוך פסקה פותח שורה חדשה בלוח
  function paragraph(p) {
    const rows = [{ r: [] }];
    for (const [text, f] of runs(p)) {
      text.split('\n').forEach((part, i) => { if (i) rows.push({ r: [] }); if (part) rows.at(-1).r.push([part, f]); });
    }
    return rows;
  }
  function table(t) {
    const rows = kids(t, 'tr').map((tr) => kids(tr, 'tc').map((tc) => kids(tc, 'p').map((p) => runs(p, true)).filter((r) => r.length)
      .flatMap((r, i) => (i ? [[' ', 0], ...r] : r))));
    const n = Math.max(0, ...rows.map((r) => r.length));
    if (!n) return [];
    const sep = n > MAX_COLS ? ' | ' : '\t';
    return rows.map((r) => ({
      ...(n <= MAX_COLS && { b: 't', n }),
      r: Array.from({ length: n }, (_, i) => r[i] ?? []).flatMap((c, i) => (i ? [[sep, 0], ...c] : c)),
    }));
  }
  const out = [];
  (function walk(parent) {
    for (const e of parent.children) {
      if (e.localName === 'p') out.push(...paragraph(e));
      else if (e.localName === 'tbl') { if (out.at(-1)?.b) out.push({ r: [] }); out.push(...table(e)); }
      else if (e.localName === 'sdt') { const c = kid(e, 'sdtContent'); if (c) walk(c); }
    }
  }(body));
  return limit(out);
}
export const readDocx = async (file) =>
  parseDocx(await unzip(await file.arrayBuffer(), ['word/document.xml', 'word/styles.xml', 'word/numbering.xml']));
