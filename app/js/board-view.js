// הלוח על המסך: מציג את המסמך, ומתרגם מקלדת ועכבר לפעולות עליו.
// רכיב עצמאי: צריך רק אלמנט ריק ומסמך, ולכן אפשר יהיה להטמיע אותו במצגת.
import { BOLD, UNDERLINE, cells, toPlain } from './board-doc.js';
import { renderLine, toHtml } from './render.js';

export function createBoardView(scroller, { onEdit, onSave, onFiles = () => {}, onRender = () => {} }) {
  const page = document.createElement('div');
  page.className = 'page';
  page.contentEditable = 'true';
  page.spellcheck = false;
  page.setAttribute('role', 'textbox');
  page.setAttribute('aria-multiline', 'true');
  page.setAttribute('aria-label', 'הלוח');
  const caret = document.createElement('div');
  caret.className = 'caret';
  scroller.append(page, caret);

  let doc = null;
  let shown = [];

  // האזור שבו נמצא הסמן: השורה כולה, או תא אחד בטבלה ובתרשים
  function area({ line, col }) {
    const l = doc.lines[line];
    const div = page.children[line];
    if (!l.box) return { el: div, start: 0, end: l.text.length };
    const all = cells(l);
    const i = all.findIndex((c) => col <= c.end);
    return { el: div.querySelectorAll(':scope > .cell')[i], ...all[i] };
  }

  /* מיקום במסמך <-> מיקום בדף */
  function toDom(pos) {
    const { el: div, start, end } = area(pos);
    if (start === end) return [div, 0];
    const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT);
    let left = pos.col - start;
    let last = null;
    while (walker.nextNode()) {
      last = walker.currentNode;
      if (left <= last.length) return [last, left];
      left -= last.length;
    }
    return last ? [last, last.length] : [div, 0];
  }
  function toModel(node, offset) {
    if (node === page) {
      if (offset < page.children.length) return { line: offset, col: 0 };
      const line = page.children.length - 1;
      return { line, col: page.children[line].textContent.length };
    }
    let div = node;
    while (div && div.parentNode !== page) div = div.parentNode;
    if (!div) return null;
    if (node.classList?.contains('cell')) { // לא מעבר למפריד הנסתר
      const sep = [...node.childNodes].findIndex((n) => n.classList?.contains('sep'));
      if (sep !== -1) offset = Math.min(offset, sep);
    }
    const r = document.createRange();
    r.setStart(div, 0);
    r.setEnd(node, offset);
    return { line: [...page.children].indexOf(div), col: r.toString().length };
  }

  function readSelection() {
    const s = getSelection();
    if (!s.rangeCount || !page.contains(s.anchorNode) || !page.contains(s.focusNode)) return;
    const a = toModel(s.anchorNode, s.anchorOffset);
    const f = toModel(s.focusNode, s.focusOffset);
    if (a && f) doc.select(a, f);
  }
  function writeSelection() {
    if (document.activeElement !== page) return;
    const { anchor, focus } = doc.selection;
    getSelection().setBaseAndExtent(...toDom(anchor), ...toDom(focus));
  }

  function placeCaret(scroll) {
    if (!scroller.offsetWidth) return; // מוסתר בזמן הדפסה
    const [node, offset] = toDom(doc.cursor);
    const base = scroller.getBoundingClientRect();
    const { el: div, start, end } = area(doc.cursor);
    let x;
    let top;
    let height;
    const r = document.createRange();
    if (end > start && doc.cursor.col === end) {
      // סוף שורה: תמיד בקצה השמאלי, גם אחרי מילה באנגלית
      r.selectNodeContents(div);
      const rects = [...r.getClientRects()];
      const low = rects.reduce((a, b) => (b.bottom > a.bottom ? b : a));
      const row = rects.filter((b) => (b.top + b.bottom) / 2 > low.top); // גדלים שונים באותה שורה
      ({ left: x, top, height } = row.reduce((a, b) => (b.left < a.left ? b : a)));
    } else if (node.nodeType === 3) {
      r.setStart(node, offset);
      let rect = r.getClientRects()[0];
      if (!rect && offset > 0) {
        r.setStart(node, offset - 1); r.setEnd(node, offset);
        const b = r.getClientRects()[0];
        if (b) rect = { left: node.parentElement.closest('bdi') ? b.right : b.left, top: b.top, height: b.height };
      }
      if (rect) ({ left: x, top, height } = rect);
    }
    if (x === undefined) {
      const b = div.getBoundingClientRect();
      const css = getComputedStyle(div);
      x = b.right - parseFloat(css.paddingRight) - parseFloat(css.borderRightWidth);
      height = parseFloat(css.fontSize) * 1.2;
      top = b.top + parseFloat(css.paddingTop) + parseFloat(css.borderTopWidth) + (parseFloat(css.lineHeight) - height) / 2;
    }
    caret.style.transform = `translate(${x - base.left + scroller.scrollLeft}px, ${top - base.top + scroller.scrollTop}px)`;
    caret.style.height = `${height}px`;
    caret.hidden = !doc.collapsed;
    if (scroll) {
      const pad = height * 0.6;
      if (top + height + pad > base.bottom) scroller.scrollTop += top + height + pad - base.bottom;
      else if (top - pad < base.top) scroller.scrollTop -= base.top - top + pad;
    }
    caret.classList.remove('blink'); void caret.offsetWidth; caret.classList.add('blink');
  }

  function render({ scroll = true } = {}) {
    const { lines } = doc;
    while (page.children.length > lines.length) page.lastChild.remove();
    lines.forEach((l, i) => {
      if (page.children[i] && shown[i] === l) return;
      const div = renderLine(l);
      if (page.children[i]) page.children[i].replaceWith(div); else page.append(div);
    });
    shown = lines;
    writeSelection();
    placeCaret(scroll);
    onRender();
  }

  const did = () => { render(); onEdit(); };

  page.addEventListener('beforeinput', (e) => {
    if (e.isComposing || !e.cancelable) return;
    e.preventDefault();
    readSelection();
    const data = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
    const run = {
      insertText: () => doc.type(data),
      insertReplacementText: () => doc.type(data),
      insertFromPaste: () => doc.type(data, 'paste'),
      insertParagraph: () => doc.newLine({ trim: false }),
      insertLineBreak: () => doc.newLine({ trim: false }),
      deleteContentBackward: () => doc.erase('char', -1),
      deleteContentForward: () => doc.erase('char', 1),
      deleteWordBackward: () => doc.erase('word', -1),
      deleteWordForward: () => doc.erase('word', 1),
      deleteSoftLineBackward: () => doc.erase('line', -1),
      deleteHardLineBackward: () => doc.erase('line', -1),
      deleteSoftLineForward: () => doc.erase('line', 1),
      deleteHardLineForward: () => doc.erase('line', 1),
      deleteByCut: () => doc.erase('char', -1),
    }[e.inputType];
    if (run) { run(); did(); }
  });

  // קלט שאי אפשר לעצור מראש (לוח אימוג'י, מקלדות הרכבה): קוראים את מה שנכתב בשורה
  function absorb() {
    const line = [...page.children].findIndex((d, i) => d.textContent !== (doc.lines[i]?.text ?? null));
    if (line === -1 || page.children.length !== doc.lines.length) { shown = []; render(); return; }
    const now = page.children[line].textContent;
    const was = doc.lines[line].text;
    let a = 0;
    while (a < now.length && a < was.length && now[a] === was[a]) a++;
    let b = 0;
    while (b < now.length - a && b < was.length - a && now.at(-1 - b) === was.at(-1 - b)) b++;
    doc.select({ line, col: a }, { line, col: was.length - b });
    doc.type(now.slice(a, now.length - b));
    shown = [];
    did();
  }
  page.addEventListener('compositionend', () => setTimeout(absorb));
  page.addEventListener('input', (e) => { if (!e.isComposing) absorb(); });

  function toClipboard(e) {
    if (doc.collapsed) return;
    e.preventDefault();
    const part = doc.selectedLines();
    e.clipboardData.setData('text/plain', toPlain(part));
    e.clipboardData.setData('text/html', toHtml(part));
  }
  page.addEventListener('copy', toClipboard);
  page.addEventListener('cut', (e) => {
    if (doc.collapsed) return;
    toClipboard(e);
    doc.erase('char', -1);
    did();
  });
  page.addEventListener('dragstart', (e) => e.preventDefault());
  page.addEventListener('drop', (e) => e.preventDefault());
  // צילום מסך או קובץ שהועתק. Word מצרף לטקסט גם תמונה שלו, ולכן כשיש טקסט מדביקים אותו
  page.addEventListener('paste', (e) => {
    const files = [...e.clipboardData.files];
    if (!files.length || e.clipboardData.getData('text/plain').trim()) return;
    e.preventDefault();
    readSelection();
    onFiles(files);
  });

  page.addEventListener('keydown', (e) => {
    readSelection();
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (!doc.collapsed) doc.indent(e.shiftKey ? -1 : 1); else if (e.shiftKey) doc.untab(); else doc.tab(); did(); return; }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const run = {
      KeyZ: () => (e.shiftKey ? doc.redo() : doc.undo()),
      KeyY: () => doc.redo(),
      KeyB: () => doc.toggle(BOLD),
      KeyU: () => doc.toggle(UNDERLINE),
    }[e.code];
    if (run) { e.preventDefault(); run(); did(); }
    else if (e.code === 'KeyS') { e.preventDefault(); onSave(); }
  });

  document.addEventListener('selectionchange', () => {
    if (!doc || document.activeElement !== page) return;
    readSelection();
    placeCaret(false);
  });
  page.addEventListener('focus', () => setTimeout(() => { if (doc && !getSelection().rangeCount) writeSelection(); }));
  scroller.addEventListener('mousedown', (e) => {
    if (e.target !== scroller) return;
    e.preventDefault();
    page.focus();
    const line = doc.lines.length - 1;
    doc.select({ line, col: doc.lines[line].text.length });
    writeSelection(); placeCaret(false);
  });
  new ResizeObserver(() => { if (doc) placeCaret(true); }).observe(scroller);
  new ResizeObserver(() => { if (doc) placeCaret(false); }).observe(page);

  return {
    show(next) {
      doc = next;
      shown = [];
      page.replaceChildren();
      render();
    },
    render,
    page,
    focus() { page.focus({ preventScroll: true }); writeSelection(); },
  };
}
