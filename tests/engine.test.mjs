import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, commandById } from '../app/js/commands.js';
import { defaults, engineConfig, mergeSettings, validateSettings } from '../app/js/settings.js';
import { createEngine } from '../app/js/engine.js';
import { createBoardDoc, toPlain, BOLD, UNDERLINE } from '../app/js/board-doc.js';
import { normalize, displaySegments, applyDictionary } from '../app/js/text.js';

const text = (doc) => doc.lines.map((l) => l.text);
function setup(open = true, settings = defaults()) {
  const doc = createBoardDoc();
  const ran = [];
  const clock = { t: 0 };
  const e = createEngine({
    config: engineConfig(settings),
    now: () => clock.t,
    write: (t) => doc.insertText(applyDictionary(t, settings.dictionary)),
    execute(id) {
      ran.push(id);
      const [op, ...a] = commandById[id].op;
      if (op === 'symbol') doc.insertText(a[0]);
      else if (doc[op]) return { removed: doc[op](...a) };
      return {};
    },
  });
  e.ready();
  if (open) e.handleFinal('עגבנייה');
  return { doc, e, ran, clock, say: (...ts) => ts.map((t) => e.handleFinal(t)).at(-1) };
}

test('off and fault ignore everything', () => {
  const { e } = setup(false);
  e.powerOff(); assert.equal(e.handleFinal('עגבנייה').action, 'ignored');
  e.ready(); e.fault(); assert.equal(e.handleFinal('עגבנייה').action, 'ignored');
});

test('open word only when alone, with spelling, niqqud and punctuation variants', () => {
  for (const t of ['עגבנייה', 'עגבניה', ' עגבנייה. ', 'עַגְבָנִיָּה']) assert.equal(setup(false).say(t).action, 'open', t);
  for (const t of ['העגבנייה', 'קניתי עגבנייה', 'עגבנייה שורה חדשה', 'אבטיח', 'פקודה מחק שורה', 'בולד']) {
    const s = setup(false);
    assert.equal(s.say(t).action, 'standby', t);
    assert.deepEqual(text(s.doc), ['']); assert.deepEqual(s.ran, []);
  }
});

test('close alone, at end, in middle; text after is not written', () => {
  for (const [said, board] of [['אבטיח', ''], ['הכליה מסננת דם אבטיח', 'הכליה מסננת דם'], ['הכליה מסננת דם אבטיח, טוב תלמידים', 'הכליה מסננת דם']]) {
    const s = setup();
    assert.equal(s.say(said).action, 'close');
    assert.equal(s.e.state, 'standby');
    assert.deepEqual(text(s.doc), [board]);
  }
});

test('every command runs from each of its phrases, and prefixed ones only with prefix', () => {
  for (const c of COMMANDS) {
    for (const p of c.phrases) {
      const s = setup();
      const r = s.say(c.prefixed ? `פקודה ${p}` : p);
      assert.equal(r.action, 'command', p); assert.deepEqual(s.ran, [c.id]);
      const other = setup();
      other.say(c.prefixed ? p : `פקודה ${p}`);
      assert.deepEqual(other.ran, c.prefixed ? [] : [c.id], p);
      const inside = setup();
      inside.say(`אמרנו ${p} בכיתה`);
      assert.deepEqual(inside.ran, [], p);
    }
  }
});

test('prefix then pause: next phrase completes it, only for a few seconds', () => {
  const s = setup();
  s.say('טעות');
  assert.equal(s.say('פקודה').action, 'prefix');
  s.clock.t += 3000; s.say('מחק שורה');
  assert.deepEqual(text(s.doc), ['']);
  s.say('פקודה'); s.clock.t += 7000; s.say('מחק שורה');
  assert.deepEqual(text(s.doc), ['מחק שורה']);
  const c = setup();
  c.say('א', 'פקודה', 'ב', 'מחק שורה');
  assert.deepEqual(text(c.doc), ['א ב מחק שורה']);
  c.say('פקודה', 'אבטיח', 'עגבנייה', 'מחק שורה');
  assert.deepEqual(c.ran, []);
});

test('formatting: from now on, last word, whole line, selection', () => {
  const { doc, say } = setup();
  say('הורמון', 'בולד', 'ADH', 'בלי בולד', 'פועל');
  const f = (i) => doc.lines[0].fmt[doc.lines[0].text.indexOf(i)];
  assert.equal(doc.lines[0].text, 'הורמון ADH פועל');
  assert.equal(f('ADH'), BOLD); assert.equal(f('פועל'), 0); assert.equal(f('הורמון'), 0);
  say('מילה באדום', 'קו מתחת למילה');
  assert.equal(f('פועל'), UNDERLINE | 1); assert.equal(f('ADH'), BOLD);
  say('שורה בכחול');
  assert.equal(f('ADH'), BOLD | 2); assert.equal(f('פועל'), UNDERLINE | 2);
  say('צבע ירוק', 'קו תחתון', 'כתב רגיל'); assert.equal(doc.pen, 0);
  doc.select({ line: 0, col: 0 }, { line: 0, col: 6 }); say('בולד');
  assert.equal(doc.lines[0].fmt[5] & BOLD, BOLD); assert.equal(doc.lines[0].fmt[6] & BOLD, 0); assert.equal(doc.pen, 0);
});

test('symbols attach correctly', () => {
  const { doc, say } = setup();
  say('הורמון', 'פתח סוגריים', 'ADH', 'סגור סוגריים', 'שים נקודתיים', 'מים', 'שים חץ', 'דם', 'שים נקודה');
  assert.deepEqual(text(doc), ['הורמון (ADH): מים ← דם.']);
});

test('undo and redo: one dictation or command per step', () => {
  const { doc, say } = setup();
  say('אחת', 'שתיים', 'פקודה מחק שורה', 'פקודה בטל');
  assert.deepEqual(text(doc), ['אחת שתיים']);
  say('פקודה בטל'); assert.deepEqual(text(doc), ['אחת']);
  say('פקודה החזר'); assert.deepEqual(text(doc), ['אחת שתיים']);
  say('שלוש', 'פקודה החזר'); assert.deepEqual(text(doc), ['אחת שתיים שלוש']);
  say('צבע אדום'); assert.equal(doc.pen, 1); say('פקודה בטל'); assert.equal(doc.pen, 0);
  say('פקודה בטל', 'פקודה בטל', 'פקודה בטל', 'פקודה בטל', 'פקודה בטל'); assert.deepEqual(text(doc), ['']);
});

test('delete word and line relative to cursor', () => {
  const { doc, say } = setup();
  say('אחת שתיים שלוש'); say('פקודה מחק מילה'); assert.deepEqual(text(doc), ['אחת שתיים']);
  doc.select({ line: 0, col: 2 }); say('פקודה מחק מילה'); assert.deepEqual(text(doc), ['שתיים']);
  say('פקודה מחק מילה'); assert.deepEqual(text(doc), ['שתיים']);
  say('פקודה מחק שורה', 'תיקון'); assert.deepEqual(text(doc), ['תיקון']);
});

test('dictation enters at the cursor and never deletes a selection', () => {
  const { doc, say } = setup();
  say('הדם נכנס'); doc.select({ line: 0, col: 3 }); say('העשיר');
  assert.deepEqual(text(doc), ['הדם העשיר נכנס']);
  doc.select({ line: 0, col: 0 }, { line: 0, col: 3 }); say('הזה');
  assert.deepEqual(text(doc), ['הדם הזה העשיר נכנס']);
});

test('typing, erasing, indent, paste, serialize', () => {
  const doc = createBoardDoc();
  for (const c of 'אבג') doc.type(c);
  doc.undo(); assert.deepEqual(text(doc), ['']); doc.redo();
  doc.newLine({ trim: false }); doc.indent(1); doc.type('דה');
  doc.newLine({ trim: false }); assert.equal(doc.lines[2].indent, 1);
  doc.erase('char', -1); assert.equal(doc.lines[2].indent, 0);
  doc.erase('char', -1); assert.equal(doc.lines.length, 2);
  doc.erase('char', -1); assert.equal(doc.lines[1].text, 'ד');
  doc.type('א ב\n\tג', 'paste');
  assert.equal(toPlain(doc.lines), 'אבג\n\tדא ב\n\tג');
  doc.select({ line: 0, col: 1 }, { line: 2, col: 0 }); doc.erase('char', -1);
  assert.deepEqual(text(doc), ['אג']);
  doc.select({ line: 0, col: 0 }, { line: 0, col: 1 }); doc.style({ set: BOLD });
  const again = createBoardDoc(JSON.parse(JSON.stringify(doc.serialize())));
  assert.deepEqual(again.lines, doc.lines);
  assert.equal(doc.indent(-1), false);
});

test('dictionary: whole words, longest first, punctuation kept, commands come first', () => {
  const d = [{ from: 'גלוקוז', to: 'Glucose' }, { from: 'גלוקוז בדם', to: 'BG' }, { from: 'מיליגרם לדציליטר', to: 'mg/dL' }, { from: 'טאב', to: 'X' }];
  assert.equal(applyDictionary('ריכוז גלוקוז בדם הוא 110 מיליגרם לדציליטר.', d), 'ריכוז BG הוא 110 mg/dL.');
  assert.equal(applyDictionary('הגלוקוז (גלוקוז) עלה', d), 'הגלוקוז (Glucose) עלה');
  assert.equal(applyDictionary('בלי שינוי', d), 'בלי שינוי');
  const { doc, say } = setup(true, { ...defaults(), dictionary: d });
  say('טאב'); assert.equal(doc.lines[0].indent, 1); assert.equal(doc.lines[0].text, '');
});

test('settings: defaults valid, duplicates and closing word rejected, merge fills gaps', () => {
  assert.deepEqual(validateSettings(defaults()), []);
  const dup = defaults(); dup.phrases.bold = ['טאב']; assert.equal(validateSettings(dup).length, 1);
  const shut = defaults(); shut.phrases.bold = ['בולד אבטיח']; assert.equal(validateSettings(shut).length, 1);
  const empty = defaults(); empty.open = ['']; assert.ok(validateSettings(empty).length);
  const m = mergeSettings({ open: ['מלפפון'], phrases: { bold: ['עבה'] }, size: 99 });
  assert.deepEqual(m.open, ['מלפפון']); assert.deepEqual(m.phrases.bold, ['עבה']);
  assert.deepEqual(m.phrases.tab, undefined); assert.deepEqual(m.phrases.newLine, ['שורה חדשה']); assert.equal(m.size, 3);
  const s = setup(false, m); assert.equal(s.say('עגבנייה').action, 'standby'); assert.equal(s.say('מלפפון').action, 'open');
});

test('display and normalize', () => {
  const runs = (t) => displaySegments(t).filter((s) => s.ltr).map((s) => s.text);
  assert.deepEqual(runs('ריכוז הגלוקוז בדם הוא 110 mg/dL'), ['110 mg/dL']);
  assert.deepEqual(runs('יוני Na+ בתא'), ['Na+']);
  assert.equal(normalize('מ״ל לדקה!'), 'מל לדקה');
});
