// הפיכת שורות לתצוגה: משותף ללוח, להדפסה ולהעתקה.
import { BOLD, COLOR, SUB, SUP, UNDERLINE, cells, fontCode, lineRuns, sizeStep, toPlain } from './board-doc.js';
import { displaySegments } from './text.js';

const COLORS = ['black', 'red', 'blue', 'green'];
const POINTS = { '-3': 8, '-2': 9.5, '-1': 11.5, 0: 14, 1: 17.5, 2: 22, 3: 27 }; // בהעתקה ל-Word
const FONT_CLASS = ['', 'f-rubik', 'f-david', 'f-arial'];
const FONT_NAME = ['', 'Rubik', 'David', 'Arial']; // בהעתקה ל-Word
const HEX = ['#14181f', '#c4161c', '#1747c4', '#0b6b3f'];

export const fmtClass = (f) =>
  [f & COLOR && `c-${COLORS[f & COLOR] ?? 'black'}`, f & BOLD && 'b', f & UNDERLINE && 'u', sizeStep(f) && `size${sizeStep(f)}`, FONT_CLASS[fontCode(f)], f & SUP && 'sup', f & SUB && 'sub'].filter(Boolean).join(' ');

export function appendText(parent, text, fmt = null) {
  let at = 0;
  for (const seg of displaySegments(text)) {
    let target = parent;
    if (seg.ltr) {
      target = document.createElement('bdi');
      target.dir = 'ltr';
      parent.append(target);
    }
    const piece = { text: seg.text, fmt: fmt ? fmt.slice(at, at + seg.text.length) : Array(seg.text.length).fill(0) };
    for (const [t, f] of lineRuns(piece)) {
      if (!f) { target.append(t); continue; }
      const span = document.createElement('span');
      span.className = fmtClass(f);
      span.textContent = t;
      target.append(span);
    }
    at += seg.text.length;
  }
}

// הנתונים של תמונות שכבר הוצגו, כדי שההעתקה ל-Word תכלול את התמונה עצמה ולא קישור
const picData = new Map();
const picLoading = new Map();
function keepData(id) {
  if (picData.has(id)) return null;
  if (!picLoading.has(id)) {
    picLoading.set(id, (async () => {
      try {
        const r = await fetch(`/image/${id}`);
        if (!r.ok) return;
        const reader = new FileReader();
        const read = new Promise((resolve) => { reader.onloadend = resolve; });
        reader.readAsDataURL(await r.blob());
        await read;
        if (reader.result) picData.set(id, reader.result);
      } catch { /* יישאר קישור */ } finally { picLoading.delete(id); }
    })());
  }
  return picLoading.get(id);
}
// לפני העתקה: מחכים לתמונות שעוד נטענות, עד שלוש שניות (Chrome מרשה להעתיק רק זמן קצר אחרי הלחיצה)
export const picturesReady = (lines) => Promise.race([
  Promise.all(lines.filter((l) => l.pic).map((l) => keepData(l.pic.id))), new Promise((r) => setTimeout(r, 3000))]);

function renderImage(div, line) {
  const { id, w, h, a } = line.pic;
  div.classList.add('box', 'box-i');
  div.dataset.align = a;
  const pic = document.createElement('div');
  pic.className = 'pic';
  pic.dataset.pic = id;
  pic.contentEditable = 'false';
  pic.style.width = `${line.n}%`;
  const img = document.createElement('img');
  Object.assign(img, { alt: line.text.trim() || 'תמונה', draggable: false, width: w, height: h });
  img.onload = () => keepData(id);
  img.onerror = () => { pic.classList.add('missing'); pic.title = 'קובץ התמונה עוד לא הגיע למחשב הזה. OneDrive אולי עדיין מסנכרן'; };
  img.src = `/image/${id}`;
  pic.append(img);
  const cell = document.createElement('div');
  cell.className = line.text ? 'cell' : 'cell blank';
  if (line.text) appendText(cell, line.text, line.fmt); else cell.append(document.createElement('br'));
  div.append(pic, cell);
  return div;
}

export function renderLine(line) {
  const div = document.createElement('div');
  div.className = 'line';
  if (line.pic) return renderImage(div, line);
  if (line.box) {
    div.classList.add('box', `box-${line.box}`);
    if (line.box === 't') div.style.setProperty('--n', line.n);
    div.append(...cells(line).map(({ start, end }) => {
      const cell = document.createElement('div');
      cell.className = 'cell';
      if (end > start) appendText(cell, line.text.slice(start, end), line.fmt.slice(start, end));
      else cell.append(document.createElement('br'));
      if (end < line.text.length) { // המפריד נשאר בדף, מוסתר, כדי שהמיקום בטקסט ובדף יהיה זהה
        const sep = document.createElement('span');
        sep.className = 'sep';
        sep.textContent = '\t';
        cell.append(sep);
      }
      return cell;
    }));
    return div;
  }
  if (line.indent) div.style.paddingInlineStart = `${line.indent * 1.8}em`;
  if (line.text) appendText(div, line.text, line.fmt);
  else div.append(document.createElement('br'));
  return div;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Word אינו מכיר bdi: קטע שנכתב משמאל לימין מסומן בכיוון משלו, כדי ש-110 mg/dL ו-CO2 לא יתהפכו
function runsHtml(l) {
  let at = 0;
  return displaySegments(l.text).map((seg) => {
    const html = formatHtml({ text: seg.text, fmt: l.fmt.slice(at, at += seg.text.length) });
    return seg.ltr ? `<span dir="ltr" lang="en-US">${html}</span>` : html;
  }).join('') || '&nbsp;';
}
function formatHtml(l) {
  return lineRuns(l).map(([t, f]) => {
    const style = [f & COLOR && `color:${HEX[f & COLOR]}`, f & BOLD && 'font-weight:bold', f & UNDERLINE && 'text-decoration:underline', sizeStep(f) && `font-size:${POINTS[sizeStep(f)]}pt`, fontCode(f) && `font-family:${FONT_NAME[fontCode(f)]}`].filter(Boolean).join(';');
    // Word מזהה טאב בהדבקה רק עם הסימון הזה
    let html = esc(t).replace(/\t/g, '<span style="mso-tab-count:1">&#9;</span>');
    if (f & (SUP | SUB)) html = f & SUP ? `<sup>${html}</sup>` : `<sub>${html}</sub>`;
    return style ? `<span style="${style}">${html}</span>` : html;
  }).join('');
}
const P = 'margin:0;font-size:14pt';
const TABLE = '<table dir="rtl" cellspacing="0" cellpadding="6" style="border-collapse:collapse">';
const EDGE = 'border:1pt solid #14181f;padding:4pt 8pt';
const cellHtml = (l, { start, end }, style) => `<td style="${style}"><p dir="rtl" style="${P}">${
  runsHtml({ text: l.text.slice(start, end), fmt: l.fmt.slice(start, end) })}</p></td>`;

// ב-Word טבלה היא טבלה אמיתית, ותרשים הוא תאים עם מסגרת וחצים ביניהם
export function toHtml(lines) {
  let out = '';
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    if (l.box && !l.pic && prev?.box && !prev.pic && !(l.box === 't' && prev.box === 't')) out += `<p style="margin:0;font-size:6pt">&nbsp;</p>`; // אחרת Word מדביק אותן
    if (l.box === 't') {
      const first = lines[i - 1]?.box !== 't';
      if (first) out += TABLE;
      out += `<tr>${cells(l).map((c) => cellHtml(l, c, EDGE + (first ? ';background:#e6eaf0;font-weight:bold' : ''))).join('')}</tr>`;
      if (lines[i + 1]?.box !== 't') out += '</table>';
    } else if (l.pic) {
      const w = Math.round(l.n * 6); // רוחב הטקסט בדף A4 הוא כ-600 פיקסלים
      const align = { s: 'right', c: 'center', e: 'left' }[l.pic.a];
      const src = picData.get(l.pic.id) || `${location.origin}/image/${l.pic.id}`;
      out += `<p dir="rtl" align="${align}" style="margin:0;text-align:${align}"><img src="${src}" width="${w}" height="${Math.round(w * l.pic.h / l.pic.w)}" alt="${esc(l.text.trim())}"></p>`;
      if (l.text.trim()) out += `<p dir="rtl" align="${align}" style="${P};text-align:${align}">${runsHtml(l)}</p>`;
    } else if (l.box) {
      const arrow = `<td align="center"><p style="${P}">${l.box === 'f' ? '←' : '↓'}</p></td>`;
      const list = cells(l).map((c) => cellHtml(l, c, EDGE));
      out += `${TABLE}${l.box === 'f' ? `<tr>${list.join(arrow)}</tr>` : `<tr>${list.join(`</tr><tr>${arrow}</tr><tr>`)}</tr>`}</table>`;
    } else {
      out += `<p dir="rtl" style="${P}${l.indent ? `;margin-right:${l.indent * 1.2}cm` : ''}">${runsHtml(l)}</p>`;
    }
  });
  return `<div dir="rtl" style="text-align:right">${out}</div>`;
}

export function copyLines(lines) {
  // דרך אירוע copy ולא דרך navigator.clipboard, שמוחק את סימוני הטאב של Word
  return new Promise((resolve, reject) => {
    const put = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      e.clipboardData.setData('text/plain', toPlain(lines));
      e.clipboardData.setData('text/html', toHtml(lines));
      resolve();
    };
    document.addEventListener('copy', put, { capture: true, once: true });
    document.execCommand('copy');
    document.removeEventListener('copy', put, { capture: true });
    reject(new Error('copy blocked')); // אין השפעה אם ההעתקה כבר הצליחה
  });
}

// מדפיס דרך הדפדפן. בחלון ההדפסה בוחרים "שמירה כ-PDF".
export function printBoards(name, boards) {
  const root = document.getElementById('print');
  root.replaceChildren(...boards.map(({ number, lines }) => {
    const page = document.createElement('section');
    const head = document.createElement('header');
    head.textContent = `${name} | לוח ${number}`;
    page.append(head, ...lines.map(renderLine));
    return page;
  }));
  const title = document.title;
  document.title = name.replace(/[\\/:*?"<>|]/g, '-');
  addEventListener('afterprint', () => { document.title = title; root.replaceChildren(); }, { once: true });
  const pics = [...root.querySelectorAll('img')];
  if (pics.length) Promise.allSettled(pics.map((i) => i.decode())).then(() => window.print()); // לא מדפיסים לפני שהתמונות נטענו
  else window.print();
}
