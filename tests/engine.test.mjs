import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../app/js/config.js';
import { createEngine } from '../app/js/engine.js';
import { createBoardDoc } from '../app/js/board-doc.js';
import { normalize, displaySegments } from '../app/js/text.js';

function setup(open = true) {
  const doc = createBoardDoc();
  const e = createEngine({ config: CONFIG, doc });
  e.ready();
  if (open) e.handleFinal('עגבנייה');
  return { doc, e };
}

test('off and fault ignore everything', () => {
  const doc = createBoardDoc();
  const e = createEngine({ config: CONFIG, doc });
  assert.equal(e.handleFinal('עגבנייה').action, 'ignored');
  e.ready(); e.fault();
  assert.equal(e.handleFinal('עגבנייה').action, 'ignored');
  assert.equal(e.state, 'fault');
});

test('open word only when alone, with spelling, niqqud and punctuation variants', () => {
  for (const t of ['עגבנייה', 'עגבניה', ' עגבנייה. ', 'עַגְבָנִיָּה']) {
    const { e } = setup(false);
    assert.equal(e.handleFinal(t).action, 'open', t);
  }
  for (const t of ['העגבנייה', 'עגבניות', 'קניתי עגבנייה', 'עגבנייה שורה חדשה', 'אבטיח', 'פקודה מחק שורה']) {
    const { e, doc } = setup(false);
    assert.equal(e.handleFinal(t).action, 'standby', t);
    assert.deepEqual(doc.lines, ['']);
  }
  const { e } = setup(false);
  assert.equal(e.handleFinal('קניתי עגבנייה בשוק').containsOpen, true);
});

test('close alone, at end, in middle; text after is not written', () => {
  for (const [said, board] of [
    ['אבטיח', ''], ['הכליה מסננת דם אבטיח', 'הכליה מסננת דם'],
    ['הכליה מסננת דם אבטיח, טוב תלמידים', 'הכליה מסננת דם'],
  ]) {
    const { e, doc } = setup();
    assert.equal(e.handleFinal(said).action, 'close');
    assert.equal(e.state, 'standby');
    assert.deepEqual(doc.lines, [board]);
  }
  const { e } = setup();
  assert.equal(e.handleFinal('האבטיחים').action, 'write');
  assert.equal(e.state, 'writing');
});

test('command before close is executed, not written', () => {
  const { e, doc } = setup();
  e.handleFinal('א'); e.handleFinal('שורה חדשה אבטיח');
  assert.deepEqual(doc.lines, ['א', '']);
});

test('new line only when alone', () => {
  const { e, doc } = setup();
  e.handleFinal('ראשון'); e.handleFinal('שורה חדשה.'); e.handleFinal('זו שורה חדשה בטבלה');
  assert.deepEqual(doc.lines, ['ראשון', 'זו שורה חדשה בטבלה']);
});

test('delete needs prefix; keeps cursor on the emptied line', () => {
  const { e, doc } = setup();
  e.handleFinal('ראשון'); e.handleFinal('שורה חדשה'); e.handleFinal('טעות');
  const r = e.handleFinal('פקודה מחק שורה');
  assert.equal(r.removed, 'טעות');
  e.handleFinal('תיקון');
  assert.deepEqual(doc.lines, ['ראשון', 'תיקון']);
  assert.equal(e.handleFinal('מחק שורה').note, 'missing-prefix:deleteLine');
  assert.deepEqual(doc.lines, ['ראשון', 'תיקון מחק שורה']);
});

test('deleting an empty line returns to previous line; never below one line', () => {
  const { e, doc } = setup();
  e.handleFinal('א'); e.handleFinal('שורה חדשה');
  e.handleFinal('פקודה מחק שורה');
  assert.deepEqual(doc.lines, ['א']);
  assert.deepEqual(doc.cursor, { line: 0, col: 1 });
  e.handleFinal('פקודה מחק שורה'); e.handleFinal('פקודה מחק שורה');
  assert.deepEqual(doc.lines, ['']);
});

test('recovery from fault returns to standby, not to writing', () => {
  const { e, doc } = setup();
  e.fault(); e.recovered();
  assert.equal(e.state, 'standby');
  e.handleFinal('לא להיכתב');
  assert.deepEqual(doc.lines, ['']);
});

test('dictated text keeps its punctuation; normalize only for comparison', () => {
  const { e, doc } = setup();
  const s = 'קצב הסינון הכלייתי (GFR) הוא 90 מ״ל לדקה';
  e.handleFinal(s);
  assert.deepEqual(doc.lines, [s]);
  assert.equal(normalize('מ״ל לדקה!'), 'מל לדקה');
});

test('display keeps number and English unit together', () => {
  const runs = (t) => displaySegments(t).filter((s) => s.ltr).map((s) => s.text);
  assert.deepEqual(runs('ריכוז הגלוקוז בדם הוא 110 mg/dL'), ['110 mg/dL']);
  assert.deepEqual(runs('יוני Na+ בתא'), ['Na+']);
  assert.deepEqual(runs('הוא 90 מ״ל'), []);
  for (const t of ['הוא 110 mg/dL ועוד', 'ADH']) assert.equal(displaySegments(t).map((s) => s.text).join(''), t);
});
