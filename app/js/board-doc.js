// תוכן לוח אחד: שורות לוגיות, עיצוב לכל תו, הזחה, סמן, "עט" ובטל/החזר. בלי תלות במסך.
// שורות אינן משתנות במקומן: כל עריכה יוצרת שורה חדשה, ולכן צילום מצב לביטול הוא זול.

import { numberAtEnd, numberAtStart, scripts } from './text.js';

export const COLOR = 7;   // שלוש הסיביות הראשונות: 0 שחור, 1 אדום, 2 כחול, 3 ירוק
export const BOLD = 8;
export const UNDERLINE = 16;
export const SIZE = 224;  // שלוש סיביות: 0 רגיל, 1 עד 3 גדול יותר, 4 עד 6 קטן יותר
export const sizeStep = (f) => { const n = (f & SIZE) >> 5; return n > 3 ? 3 - n : n; };
const withStep = (f, step) => {
  const n = Math.max(-3, Math.min(3, step));
  return (f & ~SIZE) | ((n < 0 ? 3 - n : n) << 5);
};
export const FONT = 768;  // שתי סיביות: 0 הפונט של הלוח, 1 רוביק, 2 דוד, 3 אריאל
export const fontCode = (f) => (f & FONT) >> 8;
export const SUP = 1024;
export const SUB = 2048;
const SCRIPT = SUP | SUB;
const MAX_COLS = 8;
const MAX_INDENT = 8;
const HISTORY = 200;

// box: שורה מיוחדת שתאיה מופרדים בטאב. 't' שורת טבלה עם n תאים, 'f' תרשים לרוחב, 'v' תרשים לאורך.
// כך עיצוב, סמן, ביטול ושמירה פועלים בה כמו בכל שורה אחרת.
// 'i' תמונה: הטקסט של השורה הוא הכיתוב שמתחתיה, n הרוחב באחוזים, ו-pic שם הקובץ, המידות והיישור (s ימין, c מרכז, e שמאל).
const make = (text = '', fmt = [], indent = 0, box = '', n = 0, pic = null) => ({ text, fmt, indent, box, n, pic });
const cut = (l, from, to = l.text.length) => make(l.text.slice(from, to), l.fmt.slice(from, to), l.indent, l.box, l.n, l.pic);
const join = (a, b) => make(a.text + b.text, [...a.fmt, ...b.fmt], a.indent, a.box, a.n, a.pic);
const tabs = (t) => t.split('\t').length - 1;
const blankRow = (n) => make('\t'.repeat(n - 1), Array(n - 1).fill(0), 0, 't', n);
const isBlank = (l) => !l.text.trim() && !l.pic;
export const hasContent = (l) => !isBlank(l);
export const IMAGE_NAME = /^[a-z0-9-]{6,60}\.(png|jpg|gif)$/;
const MIN_WIDTH = 10;
const clampWidth = (n) => Math.max(MIN_WIDTH, Math.min(100, Math.round(n) || 50));
const makeImage = ({ id, w, h, a }, n, text = '', fmt = []) => make(text, fmt, 0, 'i', clampWidth(n),
  { id, w: Math.max(1, w | 0), h: Math.max(1, h | 0), a: ['s', 'c', 'e'].includes(a) ? a : 's' });

// בשורת טבלה יש תמיד בדיוק n תאים, גם אחרי מחיקה או הדבקה
function fixRow(l) {
  if (l.box !== 't') return l;
  let extra = tabs(l.text) - (l.n - 1);
  if (!extra) return l;
  if (extra < 0) return make(l.text + '\t'.repeat(-extra), [...l.fmt, ...Array(-extra).fill(0)], 0, 't', l.n);
  const chars = [...l.text.split('')];
  for (let i = chars.length - 1; extra; i--) if (chars[i] === '\t') { chars[i] = ' '; extra--; }
  return { ...l, text: chars.join('') };
}

// התאים של שורה מיוחדת: גבולות בתוך הטקסט
export function cells(l) {
  let at = 0;
  return l.text.split('\t').map((t) => { const c = { start: at, end: at + t.length }; at += t.length + 1; return c; });
}
const styled = (text, f) => make(text, Array(text.length).fill(f));
const patchFmt = (f, { set = 0, clear = 0, size = 0, setSize = null }) => {
  const g = (f & ~clear) | set;
  if (setSize !== null) return withStep(g, setSize); // גודל מדויק, לפי הדרגה
  return size ? withStep(g, sizeStep(g) + size) : g;
};
export const MAX_STEP = 3;
const NUMBER_WAIT = 8000;
const TIGHT = /[A-Za-z0-9)\]]$/; // CO ואחריו 2: בלי רווח ביניהם
const isSpace = (c) => /\s/.test(c);

export function lineRuns(line) {
  const runs = [];
  for (let i = 0; i < line.text.length; i++) {
    const last = runs.at(-1);
    if (last && last[1] === line.fmt[i]) last[0] += line.text[i];
    else runs.push([line.text[i], line.fmt[i]]);
  }
  return runs;
}

export const toPlain = (lines) => lines.map((l) => '\t'.repeat(l.indent)
  + (l.box === 'f' || l.box === 'v' ? l.text.replace(/\t/g, ' ← ') : l.pic ? `[תמונה${l.text.trim() ? `: ${l.text.trim()}` : ''}]` : l.text)).join('\n');

export function parseLines(saved) {
  if (!Array.isArray(saved) || !saved.length) return [make()];
  return saved.map(({ i = 0, r = [], b = '', n = 0, p = null }) => {
    if (b === 'i' && IMAGE_NAME.test(p?.id)) return r.reduce((l, [text, f]) => join(l, styled(String(text).replace(/\t/g, ' '), f | 0)), makeImage(p, n));
    const box = ['t', 'f', 'v'].includes(b) ? b : '';
    const cols = box === 't' ? Math.max(1, Math.min(MAX_COLS, n | 0)) : 0;
    return fixRow(r.reduce((l, [text, f]) => join(l, styled(String(text), f | 0)), make('', [], i | 0, box, cols)));
  });
}

export function createBoardDoc(saved, { onChange = () => {}, font = null } = {}) {
  let lines = parseLines(saved);
  let sel = null;
  let pen = font ?? ((lines.at(-1).fmt.at(-1) ?? 0) & FONT); // הפונט ממשיך גם אחרי פתיחה מחדש
  let undo = [];
  let redo = [];
  let lastTag = null;
  let lastAt = 0;
  let numbering = false;
  let awaiting = null; // "מספר למעלה" נאמר לפני המספר עצמו

  const endPos = () => ({ line: lines.length - 1, col: lines.at(-1).text.length });
  const setCursor = (p) => { sel = { anchor: { ...p }, focus: { ...p } }; };
  setCursor(endPos());

  const ordered = () => {
    const { anchor: a, focus: f } = sel;
    return a.line < f.line || (a.line === f.line && a.col <= f.col) ? [a, f] : [f, a];
  };
  const collapsed = () => sel.anchor.line === sel.focus.line && sel.anchor.col === sel.focus.col;
  const snapshot = () => ({ lines, sel, pen });

  // כל פעולה היא צעד ביטול אחד. הקלדה רצופה מתאחדת לצעד אחד.
  function edit(fn, tag = null) {
    const before = snapshot();
    const result = fn();
    if (lines !== before.lines && lines.some((l) => fixRow(l) !== l)) lines = lines.map(fixRow);
    if (lines === before.lines && pen === before.pen) return result;
    awaiting = null;
    const now = Date.now();
    if (!(tag && tag === lastTag && now - lastAt < 1500 && undo.length)) {
      undo.push(before);
      if (undo.length > HISTORY) undo.shift();
    }
    lastTag = tag;
    lastAt = now;
    redo = [];
    onChange();
    return result;
  }

  function splice(start, end, pieces) {
    // סימון שנגמר בתחילת שורה של תמונה אינו כולל את התמונה עצמה
    if (start.line !== end.line && !end.col && lines[end.line].pic) end = { line: end.line - 1, col: lines[end.line - 1].text.length };
    let head = cut(lines[start.line], 0, start.col);
    let tail = cut(lines[end.line], end.col);
    const out = [...pieces];
    const many = start.line !== end.line;
    if (many && head.box && !start.col && (!lines[end.line].box || isBlank(tail))) head = make(); // הטבלה כולה סומנה
    if (many && !head.box && isBlank(tail)) tail = make();
    // מחיקה או החלפה של כמה תאים בשורה אחת מרוקנת אותם ואינה מזיזה את האחרים
    const kept = !many && head.box === 't' ? tabs(lines[start.line].text.slice(start.col, end.col)) : 0;
    tail = join(styled('\t'.repeat(kept), 0), tail);
    out[0] = join(head, out[0]);
    const cursor = { line: start.line + out.length - 1, col: out.at(-1).text.length };
    out[out.length - 1] = join(out.at(-1), tail);
    lines = [...lines.slice(0, start.line), ...out, ...lines.slice(end.line + 1)];
    setCursor(cursor);
  }
  const replaceLine = (i, line) => { lines = lines.map((l, n) => (n === i ? line : l)); };

  // המילה שהסמן נוגע בה, או האחרונה שלפניו
  function wordAtCursor() {
    const { line, col } = sel.focus;
    const t = lines[line].text;
    let end = col;
    if (end > 0 && !isSpace(t[end - 1])) while (end < t.length && !isSpace(t[end])) end++;
    const from = lines[line].box ? t.lastIndexOf('\t', col - 1) + 1 : 0;
    while (end > (col ? from : 0) && isSpace(t[end - 1])) end--;
    let start = end;
    while (start > 0 && !isSpace(t[start - 1])) start--;
    return start === end ? null : { line, start, end };
  }

  /* טבלאות ותרשימים */
  const here = () => lines[sel.focus.line];
  function group(at = sel.focus.line) {
    let a = at;
    let b = at;
    if (lines[at].box === 't') {
      while (a > 0 && lines[a - 1].box === 't' && lines[a - 1].n === lines[at].n) a--;
      while (b < lines.length - 1 && lines[b + 1].box === 't' && lines[b + 1].n === lines[at].n) b++;
    }
    return [a, b];
  }
  const swap = (a, b, list) => { lines = [...lines.slice(0, a), ...list, ...lines.slice(b + 1)]; };
  // סוף התא שמתחיל ב-col
  const cellEnd = (line, col) => { const i = lines[line].text.indexOf('\t', col); return { line, col: i === -1 ? lines[line].text.length : i }; };
  function nextRow() {
    const { line } = sel.focus;
    if (lines[line + 1]?.box !== 't') {
      if (isBlank(lines[line]) && lines[line - 1]?.box === 't') return;
      swap(line, line, [lines[line], blankRow(lines[line].n)]);
    }
    setCursor(cellEnd(line + 1, 0));
  }
  // הסמן עובר לשורה רגילה שאחרי הטבלה או התרשים. שורות טבלה ריקות בסוף נמחקות.
  function leave() {
    let [a, b] = group();
    if (lines[a].box === 't') {
      let last = b;
      while (last > a && isBlank(lines[last])) last--;
      swap(last + 1, b, []);
      b = last;
    }
    if (a === b && isBlank(lines[a])) { swap(a, a, [make()]); b = a - 1; }
    const next = lines[b + 1];
    if (!next || next.box || !isBlank(next)) swap(b + 1, b, [make()]);
    setCursor({ line: b + 1, col: lines[b + 1].text.length });
  }
  function insertBox(list) {
    if (here().box) leave();
    let { line } = sel.focus;
    const fresh = isBlank(lines[line]);
    if (!fresh) line += 1;
    const out = [...list];
    if (list[0].box === 't' && lines[line - 1]?.box === 't') { out.unshift(make()); }
    const first = line + out.length - list.length;
    const after = lines[fresh ? line + 1 : line];
    if (!after || after.box) out.push(make()); // תמיד יש לאן לצאת
    swap(line, fresh ? line : line - 1, out);
    setCursor({ line: first, col: 0 });
  }

  /* מספור: "1. ", "2. " כטקסט רגיל בתחילת שורה. הוספה באמצע ממספרת מחדש את ההמשך. */
  const NUM = /^(\d+)\. /;
  const numOf = (l) => (l && !l.box ? Number(NUM.exec(l.text)?.[1] ?? 0) : 0);
  const prefixLen = (l) => NUM.exec(l.text)?.[0].length ?? 0;
  // נותן לשורה את המספר n (מוסיף או מחליף את הקידומת), והעיצוב של הקידומת כעיצוב התו הראשון
  function setNumber(i, n) {
    const l = lines[i];
    const f = (l.fmt[0] ?? pen) & ~UNDERLINE;
    const label = `${n}. `;
    const old = prefixLen(l);
    if (old && l.text.slice(0, old) === label) return old;
    replaceLine(i, make(label + l.text.slice(old), [...Array(label.length).fill(f), ...l.fmt.slice(old)], l.indent));
    return label.length;
  }
  // ממספר מחדש את הרצף הצמוד שמתחיל בשורה from, לפי המספר שבשורה שלפניה
  function renumberFrom(from) {
    let n = numOf(lines[from - 1]);
    for (let i = from; i < lines.length && numOf(lines[i]); i++) setNumber(i, ++n);
  }

  /* תמונות */
  // לפי שם. בלי שם: התמונה שהסמן בה, אחריה האחרונה שלפניו, ואחריה הראשונה שאחריו
  function findImage(id) {
    if (id) return lines.findIndex((l) => l.pic?.id === id);
    for (let i = sel.focus.line; i >= 0; i--) if (lines[i].pic) return i;
    return lines.findIndex((l) => l.pic);
  }
  function patchImage(id, fn) {
    const i = findImage(id);
    if (i === -1) return false;
    const was = lines[i];
    const next = fn(was);
    if (next.n === was.n && next.pic.a === was.pic.a) return null; // נמצאה, ואין מה לשנות
    return edit(() => { replaceLine(i, next); return true; });
  }
  function dropImage(i) {
    const { line } = sel.focus;
    const at = { ...sel.focus };
    swap(i, i, lines.length === 1 ? [make()] : []);
    if (line === i) { const to = Math.min(i, lines.length - 1); setCursor({ line: to, col: 0 }); }
    else setCursor(line > i ? { ...at, line: line - 1 } : at);
  }

  function restore(from, to) {
    if (!from.length) return false;
    to.push(snapshot());
    ({ lines, sel, pen } = from.pop());
    lastTag = null;
    onChange();
    return true;
  }

  return {
    get lines() { return lines; },
    get selection() { return structuredClone(sel); },
    get cursor() { return { ...sel.focus }; },
    get pen() { return pen; },
    get collapsed() { return collapsed(); },
    get isEmpty() { return lines.every(isBlank); },

    select(anchor, focus = anchor) {
      const fix = (p) => {
        const line = Math.max(0, Math.min(p.line, lines.length - 1));
        return { line, col: Math.max(0, Math.min(p.col, lines[line].text.length)) };
      };
      sel = { anchor: fix(anchor), focus: fix(focus) };
    },

    // טקסט מהכתבה: דואג לרווחים, ואינו מוחק טקסט מסומן
    insertText(raw) {
      const text = String(raw).replace(/\s+/g, ' ').trim();
      if (!text) return '';
      return edit(() => {
        const at = ordered()[1];
        const line = lines[at.line];
        const before = line.text.slice(0, at.col);
        const after = line.text.slice(at.col);
        const number = awaiting && Date.now() - awaiting.at < NUMBER_WAIT ? numberAtStart(text) : null;
        const lead = before && !(number && TIGHT.test(before)) && !/[\s([{]$/.test(before) && !/^[.,:;?!)\]}]/.test(text) ? ' ' : '';
        const tail = after && !/^[\s.,:;?!)\]}]/.test(after) && !/[([{]$/.test(text) ? ' ' : '';
        const { text: rest, marks } = scripts(number ? text.slice(number.length) : text);
        const shownText = (number?.value ?? '') + rest;
        const body = join(styled(number?.value ?? '', number ? patchFmt(pen, awaiting.patch) : 0),
          make(rest, marks.map((m) => (pen & SCRIPT ? pen : pen | [0, SUP, SUB][m]))));
        const leadFmt = lead ? (line.fmt[at.col - 1] & pen & ~(SIZE | FONT)) | (pen & (SIZE | FONT)) : 0;
        splice(at, at, [join(styled(lead, leadFmt), body)]);
        if (tail) {
          const c = { ...sel.focus };
          splice(c, c, [styled(tail, 0)]);
          setCursor(c);
        }
        return shownText;
      });
    },

    // הקלדה והדבקה: מחליפות טקסט מסומן, בלי נגיעה ברווחים
    type(raw, tag = 'type') {
      edit(() => {
        const [s, e] = ordered();
        const { fmt } = lines[s.line];
        const inside = s.col > 0 && s.col < fmt.length && fmt[s.col - 1] === fmt[s.col];
        const f = inside ? fmt[s.col] : pen;
        const text = String(raw).replace(/\r\n?/g, '\n');
        const parts = lines[s.line].box ? [text.replace(/\n$/, '').replace(/[\n\t]/g, ' ')] : text.split('\n');
        splice(s, e, parts.map((part) => styled(part, f)));
      }, tag);
    },

    // בטבלה: השורה הבאה. בתרשים: יציאה לשורה רגילה.
    newLine({ trim = true } = {}) {
      edit(() => {
        if (here().box) { if (here().box === 't') nextRow(); else leave(); return; }
        const [s, e] = trim ? [ordered()[1], ordered()[1]] : ordered();
        const { indent } = lines[s.line];
        splice(s, e, [make(), make('', [], indent)]);
        const n = sel.focus.line;
        if (trim) {
          const prev = lines[n - 1];
          const next = lines[n];
          if (/\s$/.test(prev.text)) replaceLine(n - 1, cut(prev, 0, prev.text.trimEnd().length));
          if (/^\s/.test(next.text)) replaceLine(n, cut(next, next.text.length - next.text.trimStart().length));
        }
        if (!numbering) return;
        if (/^\d+\.\s*$/.test(lines[n - 1].text)) { // שורה ממוספרת ריקה ואחריה שורה חדשה: המספור נגמר
          replaceLine(n - 1, make('', [], lines[n - 1].indent));
          numbering = false;
        } else if (numOf(lines[n - 1])) {
          setCursor({ line: n, col: setNumber(n, numOf(lines[n - 1]) + 1) });
          renumberFrom(n + 1);
        }
      });
    },

    // טאב: קפיצה קדימה מהסמן אל הטור הבא
    tab() {
      if (here().box) return this.nextCell();
      return edit(() => {
        const at = ordered()[1];
        splice(at, at, [styled('\t', pen & ~UNDERLINE)]);
      });
    },
    // מבטל את הטאב הקרוב שלפני הסמן, או הזחה של השורה משיעור ישן
    untab() {
      if (here().box) return this.prevCell();
      const { line, col } = sel.focus;
      const i = lines[line].text.lastIndexOf('\t', col - 1);
      if (!col || i === -1) return this.indent(-1);
      return edit(() => {
        const { text } = lines[line];
        const gap = i > 0 && i + 1 < text.length && !isSpace(text[i - 1]) && !isSpace(text[i + 1]) ? ' ' : '';
        splice({ line, col: i }, { line, col: i + 1 }, [styled(gap, 0)]);
        setCursor({ line, col: col - 1 + gap.length });
        return true;
      });
    },

    // הזזה של שורות שלמות: רק כשמסמנים כמה שורות ולוחצים Tab
    indent(by) {
      return edit(() => {
        const [s, e] = ordered();
        const next = lines.map((l, i) => {
          if (i < s.line || i > e.line || l.box) return l;
          const indent = Math.max(0, Math.min(MAX_INDENT, l.indent + by));
          return indent === l.indent ? l : { ...l, indent };
        });
        if (next.every((l, i) => l === lines[i])) return false;
        lines = next;
        return true;
      });
    },

    // מקשי מחיקה
    erase(unit, dir) {
      edit(() => {
        if (!collapsed()) { const [s, e] = ordered(); splice(s, e, [make()]); return; }
        const p = sel.focus;
        const { text, indent, box } = lines[p.line];
        const edge = dir < 0 ? p.col === 0 : p.col === text.length;
        const beside = lines[p.line + dir];
        if (box === 'i' && edge) { if (!text) dropImage(p.line); return; } // כיתוב ריק: התמונה עצמה נמחקת
        if (box === 't' && (edge || text[dir < 0 ? p.col - 1 : p.col] === '\t')) {
          if (dir > 0) return; // תא אינו נמחק, רק תוכנו
          if (!edge) { setCursor({ line: p.line, col: p.col - 1 }); return; }
          if (isBlank(lines[p.line])) {
            swap(p.line, p.line, lines.length === 1 || !beside ? [make()] : []);
            setCursor(beside ? { line: p.line - 1, col: beside.text.length } : { line: 0, col: 0 });
          }
          return;
        }
        if (edge && box && dir < 0) { if (isBlank(lines[p.line])) { swap(p.line, p.line, [make()]); setCursor({ line: p.line, col: 0 }); } return; }
        if (edge && beside?.box && !(dir < 0 && indent)) {
          if (dir > 0) return;
          const end = { line: p.line - 1, col: beside.text.length };
          if (!text && lines.length > p.line + 1) swap(p.line, p.line, []);
          setCursor(end);
          return;
        }
        if (dir < 0) {
          if (p.col === 0) {
            if (unit === 'char' && indent) { replaceLine(p.line, { ...lines[p.line], indent: indent - 1 }); return; }
            if (p.line) splice({ line: p.line - 1, col: lines[p.line - 1].text.length }, p, [make()]);
            return;
          }
          const left = text.slice(0, p.col);
          const n = unit === 'char' ? [...left].at(-1).length
            : unit === 'word' ? left.match(box ? /[^\s]*[^\S\t]*$/ : /\S*\s*$/)[0].length : left.length - (box ? left.lastIndexOf('\t') + 1 : 0);
          splice({ line: p.line, col: p.col - n }, p, [make()]);
        } else {
          if (p.col === text.length) {
            if (p.line < lines.length - 1) splice(p, { line: p.line + 1, col: 0 }, [make()]);
            return;
          }
          const right = text.slice(p.col);
          const n = unit === 'char' ? [...right][0].length
            : unit === 'word' ? right.match(box ? /^[^\S\t]*\S*/ : /^\s*\S*/)[0].length : (box && right.includes('\t') ? right.indexOf('\t') : right.length);
          splice(p, { line: p.line, col: p.col + n }, [make()]);
        }
      }, `erase${unit}${dir}`);
    },

    deleteWord() {
      return edit(() => {
        const w = wordAtCursor();
        if (!w) return '';
        const { text } = lines[w.line];
        const removed = text.slice(w.start, w.end);
        let { start } = w;
        let { end } = w;
        if ((start === 0 || text[start - 1] === '\t') && text[end] === ' ') end++; // בתחילת שורה או תא לא נשאר רווח מיותם
        else while (start > 0 && text[start - 1] === ' ') start--; // הטאב נשאר, כדי שהטור לא יזוז
        if (!lines[w.line].box && sel.focus.col > end && !text.slice(end).trim()) end = text.length;
        splice({ line: w.line, col: start }, { line: w.line, col: end }, [make()]);
        return removed;
      });
    },

    // מרוקן את השורה והסמן נשאר בה, כדי להכתיב אותה מחדש. שורה שכבר ריקה נמחקת.
    deleteLine() {
      return edit(() => {
        const { line } = sel.focus;
        const { box, n } = lines[line];
        const removed = lines[line].text.replace(/\t/g, ' ').trim() && lines[line].text;
        if (box === 'i') { // קודם הכיתוב, ואחריו התמונה
          if (removed) { replaceLine(line, cut(lines[line], 0, 0)); setCursor({ line, col: 0 }); } else dropImage(line);
          return removed || 'תמונה';
        }
        if (box) {
          if (box === 't' && removed) swap(line, line, [blankRow(n)]);
          else if (box === 't' && group()[0] !== group()[1]) swap(line, line, []);
          else swap(line, line, [make()]);
          const to = lines[line]?.box || !lines[line - 1]?.box || removed ? line : line - 1;
          setCursor({ line: Math.min(to, lines.length - 1), col: 0 });
          return removed.replace(/\t/g, ' | ');
        }
        if (removed || lines[line].text) {
          replaceLine(line, make('', [], lines[line].indent));
          setCursor({ line, col: 0 });
        } else if (lines.length > 1) {
          lines = lines.filter((_, i) => i !== line);
          const to = Math.max(0, line - 1);
          setCursor({ line: to, col: lines[to].text.length });
        }
        return removed;
      });
    },

    // טקסט מסומן מעוצב מיד. בלי סימון, העיצוב חל על מה שייכתב מכאן.
    style(patch) {
      return edit(() => {
        if (collapsed()) { pen = patchFmt(pen, patch); return 'pen'; }
        const [s, e] = ordered();
        lines = lines.map((l, i) => (i < s.line || i > e.line ? l : {
          ...l,
          fmt: l.fmt.map((f, c) =>
            ((i === s.line && c < s.col) || (i === e.line && c >= e.col) || l.text[c] === '\t' ? f : patchFmt(f, patch))),
        }));
        return 'selection';
      });
    },
    toggle(bit) {
      const [s] = ordered();
      const now = collapsed() ? pen : lines[s.line].fmt[s.col] ?? 0;
      return this.style(now & bit ? { clear: bit } : { set: bit });
    },
    get box() { return here().box; },
    startTable(n) { return edit(() => { insertBox([blankRow(n), blankRow(n)]); return true; }); },
    startFlow(kind) { return edit(() => { insertBox([make('', [], 0, kind)]); return true; }); },
    nextCell() {
      if (!here().box || here().pic) return false;
      return edit(() => {
        const { line, col } = sel.focus;
        const { text, box } = lines[line];
        const next = text.indexOf('\t', col);
        if (next !== -1) setCursor(cellEnd(line, next + 1));
        else if (box === 't') nextRow();
        else if (text.slice(text.lastIndexOf('\t') + 1).trim()) {
          replaceLine(line, join(lines[line], styled('\t', 0)));
          setCursor({ line, col: text.length + 1 });
        }
        return true;
      });
    },
    prevCell() {
      if (!here().box || here().pic) return false;
      const { line, col } = sel.focus;
      const i = col ? lines[line].text.lastIndexOf('\t', col - 1) : -1;
      if (i !== -1) setCursor({ line, col: i });
      else if (here().box === 't' && lines[line - 1]?.box === 't') setCursor({ line: line - 1, col: lines[line - 1].text.length });
      return true;
    },
    endBox() { return here().box ? edit(() => { leave(); return true; }) : false; },
    addColumn() {
      if (here().box !== 't' || here().n >= MAX_COLS) return false;
      return edit(() => {
        const [a, b] = group();
        const { line } = sel.focus;
        lines = lines.map((l, i) => (i < a || i > b ? l : make(`${l.text}\t`, [...l.fmt, 0], 0, 't', l.n + 1)));
        setCursor({ line, col: lines[line].text.length });
        return true;
      });
    },
    deleteColumn() {
      if (here().box !== 't' || here().n < 2) return false;
      return edit(() => {
        const [a, b] = group();
        const { line, col } = sel.focus;
        const k = tabs(lines[line].text.slice(0, col));
        lines = lines.map((l, i) => {
          if (i < a || i > b) return l;
          const c = cells(l)[k];
          const from = k ? c.start - 1 : 0;
          const to = k ? c.end : c.end + 1;
          return make(l.text.slice(0, from) + l.text.slice(to), [...l.fmt.slice(0, from), ...l.fmt.slice(to)], 0, 't', l.n - 1);
        });
        setCursor({ line, col: cells(lines[line])[Math.max(0, k - 1)].end });
        return true;
      });
    },
    // שורה חדשה אחרי השורה הנוכחית. בטבלה: שורת טבלה חדשה מתחתיה, ובמספור: השורה הממוספרת הבאה.
    addRow() {
      if (here().box === 't') {
        return edit(() => {
          const { line } = sel.focus;
          swap(line, line, [lines[line], blankRow(lines[line].n)]);
          setCursor(cellEnd(line + 1, 0));
          return true;
        });
      }
      if (here().box && !here().pic) return false;
      setCursor({ line: sel.focus.line, col: here().text.length });
      this.newLine({ trim: false });
      return true;
    },
    get numbering() { return numbering; },
    startNumbering() {
      if (here().box) return false;
      return edit(() => {
        numbering = true;
        const { line, col } = sel.focus;
        if (numOf(lines[line])) return true;
        const had = prefixLen(lines[line]);
        const len = setNumber(line, numOf(lines[line - 1]) + 1);
        setCursor({ line, col: Math.max(len, col + len - had) });
        renumberFrom(line + 1);
        return true;
      });
    },
    endNumbering() {
      const was = numbering;
      numbering = false;
      return edit(() => {
        const { line } = sel.focus;
        if (/^\d+\. *$/.test(lines[line].text)) { replaceLine(line, make('', [], lines[line].indent)); setCursor({ line, col: 0 }); }
        return was;
      });
    },
    // הרצף הממוספר שהסמן בו יתחיל שוב מ-1 וימשיך ברצף
    renumber() {
      if (!numOf(here())) return false;
      return edit(() => {
        let a = sel.focus.line;
        while (a > 0 && numOf(lines[a - 1])) a--;
        const col = sel.focus.col - prefixLen(here());
        const first = lines[a];
        replaceLine(a, make(first.text.replace(NUM, '0. '), first.fmt, first.indent));
        for (let i = a, n = 0; i < lines.length && (i === a || numOf(lines[i])); i++) setNumber(i, ++n);
        setCursor({ line: sel.focus.line, col: Math.max(0, col) + prefixLen(here()) });
        return true;
      });
    },
    // העיצוב שמוצג בכלי: של הכתב הבא, או של התו שבתחילת הסימון
    get format() {
      if (collapsed()) return pen;
      const [s] = ordered();
      return lines[s.line].fmt[s.col] ?? pen;
    },
    /* תמונות וטקסט מקובץ */
    // נכנסת בשורה משלה, והסמן עובר לשורה שאחריה כדי שההכתבה תימשך
    insertImage(pic, n) {
      return edit(() => { insertBox([makeImage(pic, n)]); leave(); return true; });
    },
    insertLines(saved) {
      return edit(() => {
        const list = parseLines(saved).map((l) => ({ ...l, fmt: l.fmt.map((f) => f | (pen & FONT)) }));
        if (here().box) leave();
        const { line } = sel.focus;
        const fresh = isBlank(lines[line]);
        const first = fresh ? line : line + 1;
        if (list[0].box === 't' && lines[first - 1]?.box === 't') list.unshift(make());
        let end = first + list.length - 1;
        const after = lines[line + 1];
        if (list.at(-1).box) { end += 1; if (!after || after.box || !isBlank(after)) list.push(make()); }
        swap(first, line, list); // בשורה כתובה: first גדול מ-line, ולכן שום שורה אינה מוחלפת
        setCursor({ line: end, col: lines[end].text.length });
        return true;
      });
    },
    image(id) {
      const line = findImage(id);
      if (line === -1) return null;
      const { pic, n, text } = lines[line];
      return { ...pic, line, width: n, align: pic.a, caption: text };
    },
    setImageWidth: (n, id) => patchImage(id, (l) => ({ ...l, n: clampWidth(n) })),
    resizeImage: (by, id) => patchImage(id, (l) => ({ ...l, n: clampWidth(l.n + by * 10) })),
    alignImage: (a, id) => patchImage(id, (l) => ({ ...l, pic: { ...l.pic, a } })),
    deleteImage(id) {
      const i = findImage(id);
      return i !== -1 && edit(() => { dropImage(i); return true; });
    },
    // שורה אחת למעלה או למטה. טבלה עוברים בבת אחת.
    moveImage(dir, id) {
      const i = findImage(id);
      if (i === -1 || !lines[i + dir]) return false;
      return edit(() => {
        const [a, b] = group(i + dir);
        const { col } = sel.focus;
        const cursorLine = lines[sel.focus.line];
        swap(Math.min(a, i), Math.max(b, i), dir < 0 ? [lines[i], ...lines.slice(a, b + 1)] : [...lines.slice(a, b + 1), lines[i]]);
        if (lines.at(-1).box) lines = [...lines, make()];
        setCursor({ line: lines.indexOf(cursorLine), col });
        return true;
      });
    },
    deleteBox() {
      if (!here().box) return false;
      return edit(() => { const [a, b] = group(); swap(a, b, [make()]); setCursor({ line: a, col: 0 }); return true; });
    },

    // הטקסט המסומן, אם הוא בתוך שורה ותא אחד
    get selectedText() {
      const [s, e] = ordered();
      const t = s.line === e.line ? lines[s.line].text.slice(s.col, e.col) : '';
      return t.includes('\t') ? '' : t;
    },
    selectWord() {
      const w = wordAtCursor();
      if (!w) return false;
      const t = lines[w.line].text;
      while (w.end - 1 > w.start && /[.,:;?!)\]}]/.test(t[w.end - 1])) w.end--;
      while (w.start < w.end - 1 && /[([{]/.test(t[w.start])) w.start++;
      sel = { anchor: { line: w.line, col: w.start }, focus: { line: w.line, col: w.end } };
      return true;
    },
    // תיקון מילה מסומנת: העיצוב שלה נשמר
    replaceSelection(raw) {
      return edit(() => {
        const [s, e] = ordered().map((p) => ({ ...p })); // לחיצה כפולה ב-Windows מסמנת גם את הרווח
        const { text: t } = lines[s.line];
        while (s.col < e.col && isSpace(t[s.col])) s.col++;
        while (e.col > s.col && isSpace(t[e.col - 1])) e.col--;
        const base = lines[s.line].fmt[s.col] & ~SCRIPT;
        const { text, marks } = scripts(String(raw).trim());
        splice(s, e, [make(text, marks.map((m) => base | [0, SUP, SUB][m]))]);
      });
    },

    // המספר שבסוף המילה האחרונה: CO2, Na+, או "CO שתיים". אם עוד לא נאמר מספר, הוא הדבר הבא שייאמר.
    styleTail(patch) {
      const done = edit(() => {
        const w = wordAtCursor();
        if (!w) return false;
        const { text, fmt } = lines[w.line];
        const first = text.lastIndexOf('\t', w.start) + 1;
        const body = text.slice(first, w.end).replace(/[.,:;?!)]+$/, '');
        const alone = numberAtEnd(body);
        const size = alone?.length ?? body.match(/[\d+-]+$/)?.[0].length ?? 0;
        const end = first + body.length;
        const from = end - size;
        if (!size || fmt.slice(from, end).every((f) => patchFmt(f, patch) === f)) return false;
        const value = alone?.value ?? text.slice(from, end);
        const start = alone && TIGHT.test(text.slice(first, from - alone.gap)) ? from - alone.gap : from;
        const { col } = sel.focus;
        splice({ line: w.line, col: start }, { line: w.line, col: end }, [styled(value, patchFmt(fmt[from], patch))]);
        if (col > end) setCursor({ line: w.line, col: col + value.length - (end - start) });
        return true;
      });
      if (!done) awaiting = { patch, at: Date.now() };
      return done;
    },

    styleScope(scope, patch) {
      return edit(() => {
        const { line } = sel.focus;
        const w = scope === 'line' ? { line, start: 0, end: lines[line].text.length } : wordAtCursor();
        if (!w || w.start === w.end) return false;
        replaceLine(line, { ...lines[line], fmt: lines[line].fmt.map((f, c) => (c >= w.start && c < w.end && lines[line].text[c] !== '\t' ? patchFmt(f, patch) : f)) });
        return true;
      });
    },

    selectedLines() {
      const [s, e] = ordered();
      return lines.slice(s.line, e.line + 1).map((l, i, all) =>
        cut(l, i === 0 ? s.col : 0, i === all.length - 1 ? e.col : undefined));
    },

    // לביטול כתיבה של חצי פקודה: רק אם שום דבר לא השתנה מאז
    get mark() { return lines; },
    retract(mark) {
      if (mark !== lines || !undo.length) return false;
      ({ lines, sel, pen } = undo.pop());
      lastTag = null;
      onChange();
      return true;
    },

    undo: () => restore(undo, redo),
    redo: () => restore(redo, undo),
    serialize: () => lines.map((l) => ({
      ...(l.indent && { i: l.indent }), ...(l.box && { b: l.box }), ...(l.n && { n: l.n }), ...(l.pic && { p: l.pic }), r: lineRuns(l),
    })),
  };
}
