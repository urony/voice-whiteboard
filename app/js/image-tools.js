// כלים לתמונה שלוחצים עליה: ידית גרירה לשינוי גודל, וסרגל קטן להזזה, ליישור, לכיתוב ולמחיקה.
export function createImageTools({ scroller, page, tools, doc, act, focus }) {
  const frame = document.createElement('div');
  frame.className = 'pic-frame';
  frame.hidden = true;
  const grip = document.createElement('div');
  grip.className = 'pic-grip';
  grip.title = 'גרירה לשינוי הגודל';
  frame.append(grip);
  scroller.append(frame);
  let id = null;

  const node = () => (id ? [...page.querySelectorAll('.pic')].find((n) => n.dataset.pic === id) : null);
  function sync() {
    const pic = node();
    if (!pic) { id = null; frame.hidden = true; tools.hidden = true; return; }
    const r = pic.getBoundingClientRect();
    const b = scroller.getBoundingClientRect();
    frame.hidden = false;
    Object.assign(frame.style, {
      left: `${r.left - b.left + scroller.scrollLeft}px`, top: `${r.top - b.top + scroller.scrollTop}px`, width: `${r.width}px`, height: `${r.height}px`,
    });
    const align = doc().image(id).align;
    frame.dataset.align = align;
    for (const x of tools.querySelectorAll('[data-align]')) x.setAttribute('aria-pressed', String(x.dataset.align === align));
    tools.hidden = r.bottom < b.top || r.top > b.bottom;
    const { offsetWidth: w, offsetHeight: h } = tools;
    tools.style.left = `${Math.max(b.left + 8, Math.min(r.right - w, b.right - w - 8))}px`;
    const above = r.top - h - 8;
    tools.style.top = `${above >= b.top + 4 ? above : r.bottom + 20 + h <= b.bottom ? r.bottom + 20 : b.top + 8}px`;
  }
  const pick = (next) => { id = next; sync(); };

  page.addEventListener('mousedown', (e) => {
    const pic = e.target.closest?.('.pic');
    if (!pic) return;
    e.preventDefault(); // הסמן נשאר במקומו, וההכתבה ממשיכה לאותו מקום
    focus();
    pick(pic.dataset.pic);
  });
  document.addEventListener('pointerdown', (e) => {
    if (id && !frame.contains(e.target) && !tools.contains(e.target) && !e.target.closest?.('.pic, [data-command]')) pick(null);
  });
  page.addEventListener('keydown', (e) => {
    if (!id) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); act(() => doc().deleteImage(id)); }
    else if (e.key === 'Escape' || (e.key.length === 1 && !e.ctrlKey) || e.key.startsWith('Arrow') || e.key === 'Enter') pick(null);
  }, true);

  tools.addEventListener('pointerdown', (e) => e.preventDefault());
  tools.addEventListener('click', (e) => {
    const { pic, align } = e.target.closest('button')?.dataset ?? {};
    if (align) act(() => doc().alignImage(align, id));
    else if (pic === 'bigger') act(() => doc().resizeImage(1, id));
    else if (pic === 'smaller') act(() => doc().resizeImage(-1, id));
    else if (pic === 'up') act(() => doc().moveImage(-1, id));
    else if (pic === 'down') act(() => doc().moveImage(1, id));
    else if (pic === 'delete') act(() => doc().deleteImage(id));
    else if (pic === 'caption') { const { line, caption } = doc().image(id); pick(null); act(() => doc().select({ line, col: caption.length })); focus(); }
  });

  // גרירה: הרוחב באחוזים מרוחב הלוח, ולכן התמונה נראית אותו דבר בכל מסך
  grip.addEventListener('pointerdown', (e) => {
    const pic = node();
    if (!pic) return;
    e.preventDefault(); e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    const from = e.clientX;
    const width = pic.getBoundingClientRect().width;
    const full = pic.parentElement.clientWidth;
    const { align } = doc().image(id);
    const dir = align === 'e' ? 1 : -1;
    const speed = align === 'c' ? 2 : 1; // במרכז שני הצדדים זזים
    let n = null;
    const move = (m) => {
      n = Math.round(Math.max(10, Math.min(100, (width + (m.clientX - from) * dir * speed) / full * 100)));
      pic.style.width = `${n}%`;
      sync();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      if (n) act(() => doc().setImageWidth(n, id));
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });

  scroller.addEventListener('scroll', () => { if (id) sync(); });
  new ResizeObserver(() => { if (id) sync(); }).observe(page);
  return { sync, pick, get id() { return id; } };
}
