// הפיכת שורות לתצוגה: משותף ללוח, להדפסה ולהעתקה.
import { BOLD, COLOR, UNDERLINE, fontCode, lineRuns, sizeStep, toPlain } from './board-doc.js';
import { displaySegments } from './text.js';

const COLORS = ['black', 'red', 'blue', 'green'];
const POINTS = { '-3': 8, '-2': 9.5, '-1': 11.5, 0: 14, 1: 17.5, 2: 22, 3: 27 }; // בהעתקה ל-Word
const FONT_CLASS = ['', 'f-rubik', 'f-david', 'f-arial'];
const FONT_NAME = ['', 'Rubik', 'David', 'Arial']; // בהעתקה ל-Word
const HEX = ['#14181f', '#c4161c', '#1747c4', '#0b6b3f'];

export const fmtClass = (f) =>
  [f & COLOR && `c-${COLORS[f & COLOR] ?? 'black'}`, f & BOLD && 'b', f & UNDERLINE && 'u', sizeStep(f) && `size${sizeStep(f)}`, FONT_CLASS[fontCode(f)]].filter(Boolean).join(' ');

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

export function renderLine(line) {
  const div = document.createElement('div');
  div.className = 'line';
  if (line.indent) div.style.paddingInlineStart = `${line.indent * 1.8}em`;
  if (line.text) appendText(div, line.text, line.fmt);
  else div.append(document.createElement('br'));
  return div;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const toHtml = (lines) => `<div dir="rtl" style="text-align:right">${lines.map((l) =>
  `<p dir="rtl" style="margin:0;font-size:14pt${l.indent ? `;margin-right:${l.indent * 1.2}cm` : ''}">${lineRuns(l).map(([t, f]) => {
    const style = [f & COLOR && `color:${HEX[f & COLOR]}`, f & BOLD && 'font-weight:bold', f & UNDERLINE && 'text-decoration:underline', sizeStep(f) && `font-size:${POINTS[sizeStep(f)]}pt`, fontCode(f) && `font-family:${FONT_NAME[fontCode(f)]}`].filter(Boolean).join(';');
    // Word מזהה טאב בהדבקה רק עם הסימון הזה
    const html = esc(t).replace(/\t/g, '<span style="mso-tab-count:1">&#9;</span>');
    return style ? `<span style="${style}">${html}</span>` : html;
  }).join('') || '&nbsp;'}</p>`).join('')}</div>`;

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
  window.print();
}
