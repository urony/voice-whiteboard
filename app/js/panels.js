// הפאנלים שבצד: ארגז הפקודות, שיעורים, הגדרות.
import { COMMANDS, commandById } from './commands.js';
import { FONTS, defaults, spoken, validateSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, data);
  node.append(...kids);
  return node;
};
const groups = () => Map.groupBy(COMMANDS, (c) => c.group);
const when = (t) => new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric' });

export function renderTools(settings, run) {
  $('tools').replaceChildren(...[...groups()].flatMap(([name, list]) => [
    el('h2', { textContent: name }),
    el('div', { className: 'tool-group' }, ...list.map((c) => {
      const b = el('button', { type: 'button', textContent: spoken(settings, c.id), data: { command: c.id } });
      b.onpointerdown = (e) => e.preventDefault(); // הסימון והסמן בלוח נשארים במקומם
      b.onclick = () => run(c.id);
      return b;
    })),
  ]));
}

export function renderLessons({ lesson, previews, index, lessons, on }) {
  if (document.activeElement !== $('lessonName')) $('lessonName').value = lesson.name;
  $('boards').replaceChildren(...previews.map((text, i) => {
    const open = el('button', { type: 'button', className: 'open', textContent: `${i + 1}. ${text || 'לוח ריק'}`, onclick: () => on.board(i) });
    open.setAttribute('aria-current', String(i === index));
    const li = el('li', {}, open);
    if (previews.length > 1) li.append(el('button', { type: 'button', textContent: 'מחיקה', ariaLabel: `מחיקת לוח ${i + 1}`, onclick: () => on.deleteBoard(i) }));
    return li;
  }));
  const others = lessons.filter((l) => l.id !== lesson.id);
  const alive = others.filter((l) => !l.deleted);
  const gone = others.filter((l) => l.deleted);
  $('lessonList').replaceChildren(...alive.map((l) => el('li', {},
    el('button', { type: 'button', className: 'open', textContent: l.name, title: `${when(l.updatedAt)}, ${l.boards.length} לוחות`, onclick: () => on.open(l.id) }),
    el('button', { type: 'button', textContent: 'מחיקה', ariaLabel: `מחיקת ${l.name}`, onclick: () => on.remove(l.id) }))));
  $('deletedBox').hidden = !gone.length;
  $('deletedList').replaceChildren(...gone.map((l) => el('li', {},
    el('span', { className: 'open', textContent: l.name }),
    el('button', { type: 'button', textContent: 'שחזור', ariaLabel: `שחזור ${l.name}`, onclick: () => on.restore(l.id) }))));
}

export function renderStart(lessons, open) {
  $('startList').replaceChildren(...lessons.slice(0, 8).map((l) => el('li', {},
    el('button', { type: 'button', className: 'open', textContent: `המשך: ${l.name}`, onclick: () => open(l.id) }))));
}

/* ---------- הגדרות ---------- */

const KEYWORDS = [['open', 'פתיחת כתיבה'], ['close', 'סגירת כתיבה'], ['prefix', 'לפני מחיקה, ביטול והחלפת לוח']];
const splitList = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);

export function createSettingsPanel({ get, change }) {
  const field = (id, label, value) => el('div', { className: 'field' },
    el('label', { htmlFor: id, textContent: label }),
    el('input', { type: 'text', id, value: value.join(', '), autocomplete: 'off' }));

  const pair = ({ from, to } = { from: '', to: '' }) => {
    const row = el('div', { className: 'pair' },
      el('input', { type: 'text', value: from, placeholder: 'מה זוהה', ariaLabel: 'מה זוהה' }),
      el('input', { type: 'text', value: to, placeholder: 'מה ייכתב', ariaLabel: 'מה ייכתב' }),
      el('button', { type: 'button', textContent: 'מחיקה', onclick: () => { row.remove(); collect(); } }));
    return row;
  };

  const countDictionary = () => { $('dictCount').textContent = get().dictionary.length; };

  function collect() {
    const next = structuredClone(get());
    for (const [key] of KEYWORDS) next[key] = splitList($(`word-${key}`).value);
    for (const c of COMMANDS) next.phrases[c.id] = splitList($(`phrase-${c.id}`).value);
    next.dictionary = [...$('dictionary').children]
      .map((r) => ({ from: r.children[0].value.trim(), to: r.children[1].value.trim() }))
      .filter((r) => r.from && r.to);
    const problems = validateSettings(next);
    $('problems').hidden = !problems.length;
    $('problems').replaceChildren(...problems.map((p) => el('li', { textContent: p })));
    $('settingsState').textContent = problems.length ? 'השינוי לא נשמר. צריך לתקן:' : 'נשמר.';
    if (!problems.length) { change(next); countDictionary(); }
  }

  function render() {
    const s = get();
    $('font').replaceChildren(...Object.entries(FONTS).map(([id, [name]]) => el('option', { value: id, textContent: name, selected: id === s.font })));
    $('dictionary').replaceChildren(...s.dictionary.map(pair));
    countDictionary();
    $('toggleKey').textContent = s.toggleKey;
    $('keywords').replaceChildren(...KEYWORDS.map(([key, label]) => field(`word-${key}`, label, s[key])));
    $('phrases').replaceChildren(...[...groups()].flatMap(([name, list]) => [
      el('h2', { textContent: name }),
      ...list.map((c) => field(`phrase-${c.id}`, `${commandById[c.id].phrases[0]}${c.prefixed ? ' (עם קידומת)' : ''}`, s.phrases[c.id])),
    ]));
    $('problems').hidden = true;
    $('settingsState').textContent = 'כל שינוי נשמר מיד.';
  }

  for (const id of ['dictionary', 'keywords', 'phrases']) $(id).addEventListener('change', collect);
  $('dictAdd').onclick = () => { $('dictionary').prepend(pair()); $('dictionary').scrollTop = 0; $('dictionary').firstChild.children[0].focus(); };
  $('font').onchange = (e) => change({ ...get(), font: e.target.value });
  // המקש הבא שיילחץ, במקלדת או בשלט, הוא שיפתח ויסגור כתיבה
  $('toggleKey').onclick = () => {
    $('toggleKey').textContent = 'לחצו עכשיו על המקש';
    document.body.dataset.learning = '1';
    const learn = (e) => {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      removeEventListener('keydown', learn, true);
      delete document.body.dataset.learning;
      const key = e.code || e.key;
      if (!['Escape', 'Tab', 'Enter', 'Backspace', 'PageUp', 'PageDown'].includes(key)) change({ ...get(), toggleKey: key });
      $('toggleKey').textContent = get().toggleKey;
    };
    addEventListener('keydown', learn, true);
  };
  $('resetSettings').onclick = () => {
    if (!confirm('להחזיר את כל המילים והפקודות למקור? המילון והשיעורים יישארו.')) return;
    change({ ...defaults(), dictionary: get().dictionary });
    render();
  };
  return { render };
}
