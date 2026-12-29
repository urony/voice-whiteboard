// תיקון מהיר: מסמנים מילה שגויה בלוח, כותבים את הנכונה, ובפעם הבאה הלוח כבר יכתוב אותה.
import { normalize, words } from './text.js';

export function addToDictionary(dictionary, from, to) {
  if (!normalize(from) || from === to) return dictionary;
  // מילה שהמילון עצמו כתב: מתקנים את הרשומה הקיימת
  const known = dictionary.findIndex((r) => normalize(r.from) === normalize(from) || r.to === from);
  if (known === -1) return [{ from, to }, ...dictionary];
  return dictionary.map((r, i) => (i === known ? { ...r, to } : r));
}

export function createQuickFix({ box, board, page, doc, onFix }) {
  const [ask, form] = box.children;
  const input = form.querySelector('input');
  let word = '';

  function place() {
    const r = getSelection().rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : null;
    const b = board.getBoundingClientRect();
    const at = r?.width ? r : board.querySelector('.caret').getBoundingClientRect();
    box.hidden = false;
    const { offsetWidth: w, offsetHeight: h } = box;
    box.style.left = `${Math.max(b.left + 8, Math.min(at.right - w, b.right - w - 8))}px`;
    box.style.top = `${at.bottom + 10 + h < b.bottom ? at.bottom + 10 : Math.max(b.top + 8, at.top - h - 10)}px`;
  }
  function hide() { box.hidden = true; form.hidden = true; ask.hidden = false; }
  function offer() {
    if (!form.hidden && !box.hidden) return;
    word = document.activeElement === page ? doc().selectedText.trim() : '';
    if (!word || words(word).length > 6) { hide(); return; }
    ask.hidden = false; form.hidden = true;
    place();
  }
  function edit() {
    word = doc().selectedText.trim();
    if (!word) return false;
    ask.hidden = true; form.hidden = false;
    form.querySelector('label').textContent = `במקום "${word}" לכתוב:`;
    input.value = word;
    place();
    input.focus(); input.select();
    return true;
  }
  function done(save) {
    const to = input.value.trim();
    hide();
    if (to) onFix(word, to, save);
    page.focus({ preventScroll: true });
  }

  ask.onpointerdown = (e) => e.preventDefault(); // הסימון נשאר
  ask.onclick = edit;
  form.onsubmit = (e) => { e.preventDefault(); done(true); };
  form.querySelector('[data-here]').onclick = () => done(false);
  form.onkeydown = (e) => { if (e.key === 'Escape') { hide(); page.focus({ preventScroll: true }); } };
  document.addEventListener('pointerup', (e) => { if (!box.contains(e.target)) setTimeout(offer); });
  document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift' || (!ask.hidden && !box.hidden)) offer(); });
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target)) hide(); });
  board.addEventListener('scroll', () => { if (form.hidden) hide(); });
  return { edit, hide };
}
