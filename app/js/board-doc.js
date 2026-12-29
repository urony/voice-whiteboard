// תוכן לוח אחד: שורות לוגיות, עיצוב לכל תו, הזחה, סמן, "עט" ובטל/החזר. בלי תלות במסך.
// שורות אינן משתנות במקומן: כל עריכה יוצרת שורה חדשה, ולכן צילום מצב לביטול הוא זול.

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
const MAX_INDENT = 8;
const HISTORY = 200;

const make = (text = '', fmt = [], indent = 0) => ({ text, fmt, indent });
const cut = (l, from, to = l.text.length) => make(l.text.slice(from, to), l.fmt.slice(from, to), l.indent);
const join = (a, b) => make(a.text + b.text, [...a.fmt, ...b.fmt], a.indent);
const styled = (text, f) => make(text, Array(text.length).fill(f));
const patchFmt = (f, { set = 0, clear = 0, size = 0 }) => {
  const g = (f & ~clear) | set;
  return size ? withStep(g, sizeStep(g) + size) : g;
};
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

export const toPlain = (lines) => lines.map((l) => '\t'.repeat(l.indent) + l.text).join('\n');

export function parseLines(saved) {
  if (!Array.isArray(saved) || !saved.length) return [make()];
  return saved.map(({ i = 0, r = [] }) =>
    r.reduce((l, [text, f]) => join(l, styled(String(text), f | 0)), make('', [], i | 0)));
}

export function createBoardDoc(saved, { onChange = () => {}, font = null } = {}) {
  let lines = parseLines(saved);
  let sel = null;
  let pen = font ?? ((lines.at(-1).fmt.at(-1) ?? 0) & FONT); // הפונט ממשיך גם אחרי פתיחה מחדש
  let undo = [];
  let redo = [];
  let lastTag = null;
  let lastAt = 0;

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
    if (lines === before.lines && pen === before.pen) return result;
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
    const head = cut(lines[start.line], 0, start.col);
    const tail = cut(lines[end.line], end.col);
    const out = [...pieces];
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
    while (end > 0 && isSpace(t[end - 1])) end--;
    let start = end;
    while (start > 0 && !isSpace(t[start - 1])) start--;
    return start === end ? null : { line, start, end };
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
    get isEmpty() { return lines.every((l) => !l.text.trim()); },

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
        const lead = before && !/[\s([{]$/.test(before) && !/^[.,:;?!)\]}]/.test(text) ? ' ' : '';
        const tail = after && !/^[\s.,:;?!)\]}]/.test(after) && !/[([{]$/.test(text) ? ' ' : '';
        const leadFmt = lead ? (line.fmt[at.col - 1] & pen & ~(SIZE | FONT)) | (pen & (SIZE | FONT)) : 0;
        splice(at, at, [join(styled(lead, leadFmt), styled(text, pen))]);
        if (tail) {
          const c = { ...sel.focus };
          splice(c, c, [styled(tail, 0)]);
          setCursor(c);
        }
        return text;
      });
    },

    // הקלדה והדבקה: מחליפות טקסט מסומן, בלי נגיעה ברווחים
    type(raw, tag = 'type') {
      edit(() => {
        const [s, e] = ordered();
        const { fmt } = lines[s.line];
        const inside = s.col > 0 && s.col < fmt.length && fmt[s.col - 1] === fmt[s.col];
        const f = inside ? fmt[s.col] : pen;
        splice(s, e, String(raw).replace(/\r\n?/g, '\n').split('\n').map((part) => styled(part, f)));
      }, tag);
    },

    newLine({ trim = true } = {}) {
      edit(() => {
        const [s, e] = trim ? [ordered()[1], ordered()[1]] : ordered();
        const { indent } = lines[s.line];
        splice(s, e, [make(), make('', [], indent)]);
        if (!trim) return;
        const n = sel.focus.line;
        const prev = lines[n - 1];
        const next = lines[n];
        if (/\s$/.test(prev.text)) replaceLine(n - 1, cut(prev, 0, prev.text.trimEnd().length));
        if (/^\s/.test(next.text)) replaceLine(n, cut(next, next.text.length - next.text.trimStart().length));
      });
    },

    // טאב: קפיצה קדימה מהסמן אל הטור הבא
    tab() {
      edit(() => {
        const at = ordered()[1];
        splice(at, at, [styled('\t', pen & ~UNDERLINE)]);
      });
    },
    // מבטל את הטאב הקרוב שלפני הסמן, או הזחה של השורה משיעור ישן
    untab() {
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
          if (i < s.line || i > e.line) return l;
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
        const { text, indent } = lines[p.line];
        if (dir < 0) {
          if (p.col === 0) {
            if (unit === 'char' && indent) { replaceLine(p.line, { ...lines[p.line], indent: indent - 1 }); return; }
            if (p.line) splice({ line: p.line - 1, col: lines[p.line - 1].text.length }, p, [make()]);
            return;
          }
          const left = text.slice(0, p.col);
          const n = unit === 'char' ? [...left].at(-1).length
            : unit === 'word' ? left.match(/\S*\s*$/)[0].length : left.length;
          splice({ line: p.line, col: p.col - n }, p, [make()]);
        } else {
          if (p.col === text.length) {
            if (p.line < lines.length - 1) splice(p, { line: p.line + 1, col: 0 }, [make()]);
            return;
          }
          const right = text.slice(p.col);
          const n = unit === 'char' ? [...right][0].length
            : unit === 'word' ? right.match(/^\s*\S*/)[0].length : right.length;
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
        if (start === 0 && end < text.length) end++; // בתחילת שורה לא נשאר רווח מיותם
        else while (start > 0 && text[start - 1] === ' ') start--; // הטאב נשאר, כדי שהטור לא יזוז
        if (sel.focus.col > end && !text.slice(end).trim()) end = text.length;
        splice({ line: w.line, col: start }, { line: w.line, col: end }, [make()]);
        return removed;
      });
    },

    // מרוקן את השורה והסמן נשאר בה, כדי להכתיב אותה מחדש. שורה שכבר ריקה נמחקת.
    deleteLine() {
      return edit(() => {
        const { line } = sel.focus;
        const removed = lines[line].text;
        if (removed) {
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
    serialize: () => lines.map((l) => (l.indent ? { i: l.indent, r: lineRuns(l) } : { r: lineRuns(l) })),
  };
}
