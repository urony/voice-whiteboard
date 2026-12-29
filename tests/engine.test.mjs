import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, commandById } from '../app/js/commands.js';
import { compactSettings, defaults, engineConfig, mergeSettings, validateSettings } from '../app/js/settings.js';
import { createEngine } from '../app/js/engine.js';
import { createBoardDoc, fontCode, sizeStep, toPlain, BOLD, SUB, SUP, UNDERLINE } from '../app/js/board-doc.js';
import { normalize, displaySegments, applyDictionary, scripts } from '../app/js/text.js';
import { addToDictionary } from '../app/js/quick-fix.js';

const text = (doc) => doc.lines.map((l) => l.text);
function setup(open = true, settings = defaults()) {
  const doc = createBoardDoc();
  const ran = [];
  const clock = { t: 0 };
  const e = createEngine({
    config: engineConfig(settings),
    now: () => clock.t,
    write: (t) => doc.insertText(applyDictionary(t, settings.dictionary)),
    mark: () => doc.mark,
    retract: (m) => doc.retract(m),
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

test('deleting command without the prefix is neither run nor written, and the prefix may follow', () => {
  const s = setup(); s.say('כל התנך פחד');
  assert.equal(s.say('מחק מילה').parts[0].action, 'held'); assert.deepEqual(text(s.doc), ['כל התנך פחד']);
  s.say('פקודה'); assert.deepEqual(text(s.doc), ['כל התנך']);
  s.say('בטל פקודה'); assert.deepEqual(text(s.doc), ['כל התנך פחד']);
  s.say('שורה חדשה', 'המשך'); s.say('בטל'); s.clock.t += 7000; s.say('פקודה', 'מחק מילה'); assert.deepEqual(text(s.doc), ['כל התנך פחד', '']);
  s.say('בטל', 'טקסט אחר', 'פקודה', 'חשובה'); assert.deepEqual(text(s.doc), ['כל התנך פחד', 'טקסט אחר חשובה']);
});

test('second trial: underline and arrow anywhere in speech', () => {
  const s = setup(); s.say('קו תחתון לוחמים למדו חליל', 'כתב רגיל', 'אה פספסת כתב תחתון לא יפה', 'בלי כתב תחתון', 'גלוקוז חץ אינסולין');
  assert.deepEqual(text(s.doc), ['לוחמים למדו חליל אה פספסת לא יפה גלוקוז ← אינסולין']);
  const f = (w) => s.doc.lines[0].fmt[s.doc.lines[0].text.indexOf(w)] & UNDERLINE;
  assert.deepEqual(['לוחמים', 'פספסת', 'לא יפה', 'גלוקוז'].map((w) => f(w) > 0), [true, false, true, false]);
});

test('short fault resumes writing, long fault or standby returns to standby', () => {
  for (const [open, brief, state] of [[true, true, 'writing'], [true, false, 'standby'], [false, true, 'standby']]) {
    const { e } = setup(open); e.fault(); e.fault(); e.recovered(brief); assert.equal(e.state, state);
  }
});

test('off and fault ignore everything', () => {
  const { e } = setup(false);
  e.powerOff(); assert.equal(e.handleFinal('עגבנייה').action, 'ignored');
  e.ready(); e.fault(); assert.equal(e.handleFinal('עגבנייה').action, 'ignored');
});

test('open word only when alone, with spelling, niqqud and punctuation variants', () => {
  for (const t of ['עגבנייה', 'עגבניה', ' עגבנייה. ', 'עַגְבָנִיָּה']) assert.equal(setup(false).say(t).action, 'open', t);
  for (const t of ['העגבנייה', 'קניתי עגבנייה בשוק', 'אבטיח', 'פקודה מחק שורה', 'בולד']) {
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

test('every command runs from each phrase: alone, at the end of speech, and after the prefix', () => {
  for (const c of COMMANDS) {
    for (const p of c.phrases) {
      const edge = c.edge === true || c.edge?.includes?.(p);
      const cases = [
        [p, !c.prefixed], [`פקודה ${p}`, true],
        [`הדם זורם ${p}`, !c.prefixed], [`הדם זורם פקודה ${p}`, true], [`הדם זורם פקודה ${p} אל הלב`, true],
        [`הדם זורם ${p} אל הלב`, !c.prefixed && !edge], [`${p} הדם זורם`, !c.prefixed],
      ];
      for (const [said, runs] of cases) {
        const s = setup(); s.say(said);
        assert.deepEqual(s.ran, runs ? [c.id] : [], said);
      }
    }
  }
});

test('real sentences from the first trial', () => {
  const run = (...said) => { const s = setup(); s.say(...said); return [text(s.doc), s.ran, s.doc]; };
  assert.deepEqual(run('יופי עכשיו אני רואה שזה עובד כמו שצריך שורה חדשה').slice(0, 2), [['יופי עכשיו אני רואה שזה עובד כמו שצריך', ''], ['newLine']]);
  assert.deepEqual(run('מעולה שורה חדשה').slice(0, 2), [['מעולה', ''], ['newLine']]);
  assert.deepEqual(run('שלום', 'פסיק שורה חדשה').slice(0, 2), [['שלום,', ''], ['comma', 'newLine']]);
  assert.deepEqual(run('שלום', 'נקודה')[0], ['שלום.']);
  assert.deepEqual(run('בולד', 'מגניב פקודה', 'בלי הדגשה מה קורה כשזה כותב עכשיו').slice(0, 2), [['מגניב מה קורה כשזה כותב עכשיו'], ['bold', 'boldOff']]);
  assert.deepEqual(run('בלי הדגשה שורה חדשה')[1], ['boldOff', 'newLine']);
  const [t, ran, d] = run('לא עובד טוב בכלל צבע ירוק', 'ועכשיו כן');
  assert.deepEqual([t, ran], [['לא עובד טוב בכלל ועכשיו כן'], ['colorGreen']]); assert.equal(d.lines[0].fmt.at(-1), 3);
  const [t2, ran2, d2] = run('יופי מצויין תמשיך לכתוב הדגש שורה');
  assert.deepEqual([t2, ran2], [['יופי מצויין תמשיך לכתוב'], ['boldLine']]); assert.equal(d2.lines[0].fmt[0], BOLD);
  for (const plain of ['ולמה זה לא בצבע ירוק', 'למה זה לא כותב בכתב רגיל', 'האם זה כותב בבולד עכשיו', 'לדם יש צבע אדום בהיר בעורקים', 'זו נקודה חשובה', 'זו פקודה חשובה']) {
    assert.deepEqual(run(plain).slice(0, 2), [[plain], []]);
  }
});

test('a command cut into two results is joined, only when nothing changed between', () => {
  const s = setup(); s.say('טקסט'); s.clock.t += 9000;
  s.say('הדגש'); assert.deepEqual(text(s.doc), ['טקסט הדגש']);
  s.clock.t += 2000; s.say('שורה');
  assert.deepEqual(text(s.doc), ['טקסט']); assert.deepEqual(s.ran, ['boldLine']);
  const late = setup(); late.say('הדגש'); late.clock.t += 6000; late.say('שורה');
  assert.deepEqual(text(late.doc), ['הדגש שורה']);
  const typed = setup(); typed.say('הדגש'); typed.doc.type('!'); typed.say('שורה');
  assert.deepEqual(typed.ran, []);
});

test('alternative heard by Chrome helps short commands, never deletion or undo', () => {
  const s = setup(); s.say('שלום');
  s.e.handleFinal('סים נקודה', ['שים נקודה', 'ס נקודה']); assert.deepEqual(text(s.doc), ['שלום.']);
  s.e.handleFinal('נקודה מחק שורה', ['פקודה מחק שורה']); assert.ok(!s.ran.includes('deleteLine'));
});

test('opening: alone, ending speech, or starting the dictation; not in mid-sentence', () => {
  const a = setup(false); a.say('עגבנייה הדם זורם שורה חדשה'); assert.deepEqual(text(a.doc), ['הדם זורם', '']);
  const b = setup(false); assert.equal(b.say('טוב בואו נכתוב עגבנייה').action, 'open'); assert.deepEqual(text(b.doc), ['']);
  const c = setup(false); assert.equal(c.say('קניתי עגבנייה בשוק').action, 'standby'); assert.equal(c.e.state, 'standby');
  const d = setup(false); d.say('עגבנייה הלב אבטיח שקט בבקשה'); assert.deepEqual(text(d.doc), ['הלב']); assert.equal(d.e.state, 'standby');
});

test('preview shows what was understood and changes nothing', () => {
  const s = setup();
  assert.deepEqual(s.e.preview('הדם זורם שורה חדשה').map((p) => p.kind), ['text', 'command']);
  assert.deepEqual(s.e.preview('הדם אבטיח').map((p) => p.kind), ['text', 'close']);
  assert.deepEqual(text(s.doc), ['']); assert.deepEqual(s.ran, []);
  const w = setup(false); assert.deepEqual(w.e.preview('שיחה פרטית'), []); assert.equal(w.e.preview('עגבנייה הלב')[0].kind, 'open');
});

test('prefix then pause: next phrase completes it, only for a few seconds', () => {
  const s = setup();
  s.say('טעות');
  assert.equal(s.say('פקודה').parts[0].action, 'prefix');
  s.clock.t += 3000; s.say('מחק שורה');
  assert.deepEqual(text(s.doc), ['']);
  s.say('פקודה'); s.clock.t += 7000; s.say('מחק שורה');
  assert.deepEqual(text(s.doc), ['']);
  const c = setup();
  c.say('א', 'פקודה', 'ב', 'מחק שורה');
  assert.deepEqual(text(c.doc), ['א ב']);
  c.clock.t += 7000; c.say('פקודה', 'אבטיח', 'עגבנייה', 'מחק שורה');
  assert.deepEqual(c.ran, []);
  const kept = setup(); kept.say('המוח שולח פקודה', 'אל השריר');
  assert.deepEqual(text(kept.doc), ['המוח שולח פקודה אל השריר']);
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
  assert.equal(toPlain(doc.lines), 'אבג\n\tדא ב\n\tג'); assert.equal(doc.lines[2].text, '\tג');
  doc.select({ line: 0, col: 1 }, { line: 2, col: 0 }); doc.erase('char', -1);
  assert.deepEqual(text(doc), ['א\tג']);
  doc.select({ line: 0, col: 0 }, { line: 0, col: 1 }); doc.style({ set: BOLD });
  const again = createBoardDoc(JSON.parse(JSON.stringify(doc.serialize())));
  assert.deepEqual(again.lines, doc.lines);
  assert.equal(doc.indent(-1), false);
});

test('tab jumps forward from the current word and builds columns', () => {
  const { doc, say } = setup();
  say('הורמון טאב בלוטה טאב השפעה שורה חדשה אינסולין טאב לבלב טאב 110 mg/dL');
  assert.deepEqual(text(doc), ['הורמון\tבלוטה\tהשפעה', 'אינסולין\tלבלב\t110 mg/dL']);
  assert.ok(doc.lines.every((l) => l.indent === 0));
  say('פקודה מחק מילה', 'פקודה מחק מילה', 'גבוה'); assert.equal(text(doc)[1], 'אינסולין\tלבלב\tגבוה');
  say('קו מתחת לשורה'); assert.equal(doc.lines[1].fmt['אינסולין'.length], 0); assert.equal(doc.lines[1].fmt[0], UNDERLINE);
  say('טאב אחורה'); assert.equal(text(doc)[1], 'אינסולין\tלבלב גבוה');
  say('פקודה בטל'); assert.equal(text(doc)[1], 'אינסולין\tלבלב\tגבוה');
});

test('size applies from now on, within limits, and to a line or selection', () => {
  const { doc, say } = setup();
  say('כותרת כתב קטן יותר הסבר', 'כתב קטן יותר פרט', 'גודל רגיל', 'סיום');
  const step = (w) => sizeStep(doc.lines[0].fmt[doc.lines[0].text.indexOf(w)]);
  assert.deepEqual(['כותרת', 'הסבר', 'פרט', 'סיום'].map(step), [0, -1, -2, 0]);
  say('כתב גדול יותר', 'כתב גדול יותר', 'כתב גדול יותר', 'כתב גדול יותר'); assert.equal(sizeStep(doc.pen), 3);
  say('צבע אדום', 'בולד'); assert.equal(sizeStep(doc.pen), 3);
  say('כתב רגיל'); assert.equal(doc.pen, 0);
  say('שורה גדולה יותר'); assert.deepEqual(['כותרת', 'הסבר', 'פרט'].map(step), [1, 0, -1]);
  const again = createBoardDoc(doc.serialize()); assert.deepEqual(again.lines, doc.lines);
});

test('font applies from now on, survives regular text, reopening and erasing', () => {
  const { doc, say } = setup();
  say('רגיל פונט דוד הגדרה', 'בולד', 'מודגש כתב רגיל', 'המשך', 'פונט אריאל', 'דוגמה', 'פונט רוביק', 'סוף');
  const font = (w) => fontCode(doc.lines[0].fmt[doc.lines[0].text.indexOf(w)]);
  assert.equal(doc.lines[0].text, 'רגיל הגדרה מודגש המשך דוגמה סוף');
  assert.deepEqual(['רגיל', 'הגדרה', 'מודגש', 'המשך', 'דוגמה', 'סוף'].map(font), [0, 2, 2, 2, 3, 1]);
  const again = createBoardDoc(doc.serialize()); assert.deepEqual(again.lines, doc.lines); assert.equal(fontCode(again.pen), 1);
  say('פקודה בטל', 'פקודה בטל'); assert.equal(fontCode(doc.pen), 3);
});

test('color at the start of a sentence, as said in class', () => {
  const { doc, say, ran } = setup();
  say('צבע אדום אנמיה חרמשית היא אנמיה', 'שורה חדשה צבע שחור מוטציה');
  assert.deepEqual(text(doc), ['אנמיה חרמשית היא אנמיה', 'מוטציה']);
  assert.deepEqual(ran, ['colorRed', 'newLine', 'colorBlack']); assert.equal(doc.lines[0].fmt[0], 1);
});

test('table by voice in one breath, next row grows, end cleans up', () => {
  const s = setup();
  s.say('הורמונים שורה חדשה טבלה 3 עמודות הורמון תא הבא בלוטה תא הבא השפעה שורה הבאה אינסולין תא הבא לבלב', 'תא הבא', 'מוריד סוכר תא הבא גלוקגון', 'שורה חדשה', 'סוף טבלה המשך');
  assert.deepEqual(text(s.doc), ['הורמונים', 'הורמון\tבלוטה\tהשפעה', 'אינסולין\tלבלב\tמוריד סוכר', 'גלוקגון\t\t', 'המשך']);
  assert.deepEqual(s.doc.lines.map((l) => l.box), ['', 't', 't', 't', '']);
  assert.deepEqual(createBoardDoc(s.doc.serialize()).lines, s.doc.lines);
  assert.equal(toPlain(s.doc.lines).split('\n')[2], 'אינסולין\tלבלב\tמוריד סוכר');
});

test('table keeps its shape: erase, select across cells, delete line, columns, undo', () => {
  const s = setup(); const { doc } = s;
  s.say('טבלה שתי עמודות א תא הבא ב שורה הבאה ג תא הבא ד');
  const shape = () => doc.lines.filter((l) => l.box === 't').every((l) => l.text.split('\t').length === l.n);
  doc.select({ line: 1, col: 2 }); doc.erase('char', -1); assert.deepEqual(text(doc).slice(0, 2), ['א\tב', 'ג\tד']); assert.equal(doc.cursor.col, 1);
  doc.erase('char', 1); doc.select({ line: 0, col: 0 }); doc.erase('char', -1); assert.deepEqual(text(doc).slice(0, 2), ['א\tב', 'ג\tד']);
  doc.select({ line: 0, col: 0 }, { line: 0, col: 3 }); doc.type('x'); assert.equal(doc.lines[0].text, 'x\t'); assert.equal(doc.cursor.col, 1);
  doc.undo(); assert.equal(doc.lines[0].text, 'א\tב');
  doc.select({ line: 0, col: 2 }, { line: 1, col: 1 }); doc.type('y'); assert.ok(shape()); doc.undo();
  doc.select({ line: 0, col: 1 }); doc.type('1\n2\t3'); assert.equal(doc.lines[0].text, 'א1 2 3\tב'); doc.undo();
  s.say('הוסף עמודה חדש'); assert.equal(doc.lines[0].text, 'א\tב\tחדש'); assert.ok(shape());
  s.say('תא קודם', 'פקודה מחק עמודה'); assert.deepEqual(text(doc).slice(0, 2), ['א\tחדש', 'ג\t']);
  s.say('פקודה מחק שורה'); assert.deepEqual(text(doc).slice(0, 2), ['\t', 'ג\t']);
  s.say('פקודה מחק שורה'); assert.deepEqual(text(doc), ['ג\t', '']);
  s.say('פקודה בטל', 'פקודה בטל', 'פקודה מחק טבלה'); assert.deepEqual(text(doc), ['', '']);
  s.say('פקודה בטל'); assert.equal(doc.lines[0].text, 'א\tחדש');
  doc.select({ line: 0, col: 0 }, { line: doc.lines.length - 1, col: 0 }); doc.erase('char', -1); assert.deepEqual(doc.lines.map((l) => [l.text, l.box]), [['', '']]);
});

test('every edit on random boards keeps rows whole and the cursor inside', () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let round = 0; round < 60; round++) {
    const doc = createBoardDoc();
    let i = 0;
    const acts = [
      () => doc.insertText('מילה CO2'), () => doc.type('a b'), () => doc.type('x\ny\tz'), () => doc.newLine(), () => doc.newLine({ trim: false }), () => doc.tab(), () => doc.untab(),
      () => doc.startTable(2 + rnd(4)), () => doc.startFlow(rnd(2) ? 'f' : 'v'), () => doc.nextCell(), () => doc.prevCell(), () => doc.endBox(), () => doc.addColumn(), () => doc.deleteColumn(), () => doc.deleteBox(),
      () => doc.erase(['char', 'word', 'line'][rnd(3)], rnd(2) ? 1 : -1), () => doc.erase('char', -1), () => doc.deleteWord(), () => doc.deleteLine(), () => doc.undo(), () => doc.redo(), () => doc.indent(1), () => doc.style({ set: BOLD }),
      () => { if (doc.lines.filter((l) => l.pic).length < 3) doc.insertImage({ id: `pic-${round}-${i}a.png`, w: 400, h: 300 }, 40); }, () => doc.moveImage(rnd(2) ? 1 : -1), () => doc.resizeImage(1), () => doc.alignImage('c'), () => doc.deleteImage(),
      () => doc.insertLines([{ r: [['קובץ', 0]] }, { b: 't', n: 2, r: [['א\tב', 0]] }]), () => doc.addRow(),
      () => { const p = () => { const line = rnd(doc.lines.length); return { line, col: rnd(doc.lines[line].text.length + 1) }; }; if (rnd(2)) doc.select(p()); else doc.select(p(), p()); },
    ];
    for (i = 0; i < 200; i++) {
      const k = rnd(acts.length); acts[k]();
      for (const l of doc.lines) {
        assert.equal(l.text.length, l.fmt.length, `${round}/${i}/${k}`);
        if (l.box === 't') assert.equal(l.text.split('\t').length, l.n, `${round}/${i}/${k}`);
      }
      const { line, col } = doc.cursor; assert.ok(doc.lines[line] && col >= 0 && col <= doc.lines[line].text.length, `${round}/${i}/${k} ${line},${col}`);
      for (const l of doc.lines) assert.equal(l.box === 'i', Boolean(l.pic), `${round}/${i}/${k}`);
    }
    assert.deepEqual(createBoardDoc(doc.serialize()).lines, doc.lines);
  }
});

test('flow diagram: steps, exit with new line, words outside a table stay text', () => {
  const s = setup();
  s.say('תרשים זרימה עלייה בגלוקוז שלב הבא הפרשת אינסולין', 'שלב הבא', 'ירידה בגלוקוז', 'שורה חדשה', 'סיכום');
  assert.deepEqual(text(s.doc), ['עלייה בגלוקוז\tהפרשת אינסולין\tירידה בגלוקוז', 'סיכום']); assert.equal(s.doc.lines[0].box, 'f');
  assert.equal(toPlain(s.doc.lines).split('\n')[0], 'עלייה בגלוקוז ← הפרשת אינסולין ← ירידה בגלוקוז');
  s.say('שורה חדשה', 'בסוף עובר תרשים זרימה של הדם'); assert.equal(s.doc.box, '');
});

test('formulas get small digits by themselves, other terms do not', () => {
  const m = (t) => { const r = scripts(t); return [r.text, r.marks.join('')]; };
  assert.deepEqual(m('co2'), ['CO2', '002']); assert.deepEqual(m('Ca2+'), ['Ca2+', '0011']); assert.deepEqual(m('hco3-,'), ['HCO3-,', '000210']);
  assert.deepEqual(m('ה-H2O'), ['ה-H2O', '00020']); assert.deepEqual(m('וCO2'), ['וCO2', '0002']);
  for (const t of ['P53 B12 H1N1 T3 110 mg/dL COVID-19']) assert.ok(!/[12]/.test(m(t)[1]), t);
  const s = setup(); s.say('ריכוז CO2 בדם', 'VEGF2', 'מספר למטה', 'כתב עילי', 'א', 'כתב רגיל', 'ב');
  const f = s.doc.lines[0].fmt; const { text: t } = s.doc.lines[0];
  assert.equal(f[t.indexOf('2')], SUB); assert.equal(f[t.indexOf('VEGF2') + 4], SUB); assert.equal(f.at(-3), SUP); assert.equal(f.at(-1), 0);
});

test('number up or down: words become digits, before or after the command', () => {
  const run = (...said) => { const s = setup(); s.say(...said); const l = s.doc.lines[0]; return [l.text, [...l.text].filter((c, i) => l.fmt[i] & SUP).join(''), [...l.text].filter((c, i) => l.fmt[i] & SUB).join('')]; };
  assert.deepEqual(run('עכשיו ארבע', 'מספר למעלה'), ['עכשיו 4', '4', '']);
  assert.deepEqual(run('עכשיו בוא נכתוב מספר למעלה ארבע'), ['עכשיו בוא נכתוב 4', '4', '']);
  assert.deepEqual(run('סי', 'מספר למטה', 'שתיים', 'ועוד'), ['סי 2 ועוד', '', '2']);
  assert.deepEqual(run('ריכוז XO שתיים', 'מספר למטה', 'בדם'), ['ריכוז XO2 בדם', '', '2']);
  assert.deepEqual(run('XO מספר למטה שתיים בדם'), ['XO2 בדם', '', '2']);
  assert.deepEqual(run('עכשיו', 'מספר למעלה', 'ארבע', 'מספר למעלה', 'שש'), ['עכשיו 46', '46', '']);
  assert.deepEqual(run('10 שש מספר למעלה'), ['106', '6', '']);
  assert.deepEqual(run('X שתיים פלוס', 'מספר למעלה'), ['X2+', '2+', '']);
  assert.deepEqual(run('VEGF2,', 'מספר למטה'), ['VEGF2,', '', '2']);
  assert.deepEqual(run('שלום', 'מספר למטה', 'ארבעים תאים'), ['שלום ארבעים תאים', '', '']);
  assert.deepEqual(run('שלום', 'מספר למטה', 'תאים', 'ארבע'), ['שלום תאים ארבע', '', '']);
  const s = setup(); s.say('XO שתיים', 'מספר למטה', 'פקודה בטל'); assert.equal(text(s.doc)[0], 'XO שתיים');
  s.clock.t += 9000; s.say('שורה חדשה', 'טבלה שתי עמודות א התא הבא X שלוש מספר למטה'); assert.equal(s.doc.lines.find((l) => l.box).text, 'א\tX3');
});

test('what Chrome heard instead of the command works in a table', () => {
  const s = setup(); s.say('טבלה שתי עמודות', 'הוסף המודע'); assert.equal(s.doc.lines[0].n, 3); s.say('אוסף עמודה'); assert.equal(s.doc.lines[0].n, 4);
  const rows = s.doc.lines.filter((l) => l.box).length; s.say('אוסף שורה'); assert.equal(s.doc.lines.filter((l) => l.box).length, rows + 1);
  assert.deepEqual(validateSettings(defaults()), []);
  assert.ok(!JSON.stringify(defaults()).includes('המודע'));
});

test('third trial, replayed as Chrome heard it: moving between cells and sizes by number', () => {
  const s = setup();
  s.say('טבלה שלוש עמודות', 'עמודה ראשונה', 'אתה בא עמודה שניה', 'התאווה', 'עמודה שלישית שורה הבאה אינסולין התאבה לבלב עבור תא סוכר');
  assert.deepEqual(text(s.doc).slice(0, 2), ['עמודה ראשונה\tעמודה שניה\tעמודה שלישית', 'אינסולין\tלבלב\tסוכר']);
  s.say('חזור תא', 'חזור תא', 'וגלוקגון'); assert.equal(s.doc.lines[1].text, 'אינסולין וגלוקגון\tלבלב\tסוכר');
  s.say('סופ טבלה', 'גודל שש גדול', 'גודל ארבע', 'רגיל', 'מספר למטה שלוש');
  const l = s.doc.lines.at(-1); assert.equal(l.text, 'גדול רגיל 3'); assert.equal(sizeStep(l.fmt[0]), 2); assert.equal(sizeStep(l.fmt[6]), 0); assert.ok(l.fmt.at(-1) & SUB);
  s.say('שורה חדשה', 'הלב הוא בגודל שש סנטימטר ויש גודל שלוש נוסף'); assert.equal(s.doc.lines.at(-1).text, 'הלב הוא בגודל שש סנטימטר ויש גודל שלוש נוסף');
});

test('quick fix: replaces with its format, dictionary updated once', () => {
  const s = setup(); s.say('בולד', 'הנפרון,', 'כתב רגיל');
  assert.ok(s.doc.selectWord()); assert.equal(s.doc.selectedText, 'הנפרון'); s.doc.replaceSelection('Nephron');
  assert.equal(text(s.doc)[0], 'Nephron,'); assert.equal(s.doc.lines[0].fmt[0], BOLD);
  let d = addToDictionary([], 'נפרון', 'Nefron'); d = addToDictionary(d, 'Nefron', 'Nephron'); assert.deepEqual(d, [{ from: 'נפרון', to: 'Nephron' }]);
  assert.deepEqual(addToDictionary(d, '...', 'x'), d);
});

test('key opens and closes only from the right state', () => {
  const s = setup(false); assert.equal(s.e.closeNow(), false); assert.ok(s.e.openNow()); assert.equal(s.e.openNow(), false); assert.ok(s.e.closeNow()); assert.equal(s.e.state, 'standby');
});

test('dictionary: whole words, longest first, punctuation kept, commands come first', () => {
  const d = [{ from: 'גלוקוז', to: 'Glucose' }, { from: 'גלוקוז בדם', to: 'BG' }, { from: 'מיליגרם לדציליטר', to: 'mg/dL' }, { from: 'טאב', to: 'X' }];
  assert.equal(applyDictionary('ריכוז גלוקוז בדם הוא 110 מיליגרם לדציליטר.', d), 'ריכוז BG הוא 110 mg/dL.');
  assert.equal(applyDictionary('הגלוקוז (גלוקוז) עלה', d), 'הגלוקוז (Glucose) עלה');
  assert.equal(applyDictionary('בלי שינוי', d), 'בלי שינוי');
  const { doc, say } = setup(true, { ...defaults(), dictionary: d });
  say('טאב'); assert.equal(doc.lines[0].text, '\t');
});

test('settings: defaults valid, duplicates and closing word rejected, merge fills gaps', () => {
  assert.deepEqual(validateSettings(defaults()), []);
  const dup = defaults(); dup.phrases.bold = ['טאב']; assert.equal(validateSettings(dup).length, 1);
  const shut = defaults(); shut.phrases.bold = ['בולד אבטיח']; assert.equal(validateSettings(shut).length, 1);
  const empty = defaults(); empty.open = ['']; assert.ok(validateSettings(empty).length);
  const m = mergeSettings({ open: ['מלפפון'], phrases: { bold: ['עבה'] }, size: 99 });
  assert.deepEqual(m.open, ['מלפפון']); assert.deepEqual(m.phrases.bold, ['עבה']);
  assert.deepEqual(m.phrases.tab, undefined); assert.deepEqual(m.phrases.newLine, defaults().phrases.newLine); assert.equal(m.size, 3);
  const old = { ...defaults(), phrases: { ...defaults().phrases, period: ['שים נקודה'], bold: ['עבה'] } };
  assert.deepEqual(mergeSettings(old).phrases.period, defaults().phrases.period);
  assert.deepEqual(mergeSettings(old).phrases.bold, ['עבה']);
  assert.deepEqual(compactSettings(mergeSettings(old)).phrases, { bold: ['עבה'] });
  const only = { ...defaults(), version: 2, phrases: { period: ['שים נקודה'] } };
  assert.deepEqual(mergeSettings(only).phrases.period, ['שים נקודה']);
  const s = setup(false, m); assert.equal(s.say('עגבנייה').action, 'standby'); assert.equal(s.say('מלפפון').action, 'open');
});

test('display and normalize', () => {
  const runs = (t) => displaySegments(t).filter((s) => s.ltr).map((s) => s.text);
  assert.deepEqual(runs('ריכוז הגלוקוז בדם הוא 110 mg/dL'), ['110 mg/dL']);
  assert.deepEqual(runs('יוני Na+ בתא'), ['Na+']);
  assert.equal(normalize('מ״ל לדקה!'), 'מל לדקה');
});

test('table: add row below the current row, add column by several phrasings, next/previous cell by "התא"', () => {
  const s = setup(); s.say('טבלה שתי עמודות', 'א', 'התא הבא', 'ב', 'הוסף שורה', 'ג', 'התא הבא', 'ד');
  assert.deepEqual(text(s.doc), ['א\tב', 'ג\tד', '\t', '']);
  s.say('התא הקודם', 'הוספת עמודה', 'ה');
  assert.deepEqual(text(s.doc).slice(0, 3), ['א\tב\t', 'ג\tד\tה', '\t\t']);
  assert.ok(s.ran.includes('rowAdd') && s.ran.includes('cellPrev') && s.ran.includes('columnAdd'));
  for (const p of ['עוד עמודה', 'תוסיף עמודה', 'עמודה חדשה']) assert.equal(s.e.handleFinal(p).parts[0].id, 'columnAdd', p);
});

test('add row in the middle of a table, outside a table it adds a line', () => {
  const s = setup(); s.say('טבלה שתי עמודות', 'א', 'התא הבא', 'ב', 'שורה הבאה', 'ג', 'התא הבא', 'ד');
  s.doc.select({ line: 0, col: 0 }); s.say('הוסף שורה');
  assert.deepEqual(text(s.doc).slice(0, 3), ['א\tב', '\t', 'ג\tד']);
  const t = setup(); t.say('שלום'); t.say('הוסף שורה', 'עולם'); assert.deepEqual(text(t.doc), ['שלום', 'עולם']);
});

test('numbering: starts, continues on new line, insertion in the middle renumbers, empty item ends it', () => {
  const s = setup(); s.say('התחל מספור', 'א', 'שורה חדשה', 'ב', 'שורה חדשה', 'ג');
  assert.deepEqual(text(s.doc), ['1. א', '2. ב', '3. ג']);
  s.doc.select({ line: 0, col: 4 }); s.say('הוסף שורה', 'חדש');
  assert.deepEqual(text(s.doc), ['1. א', '2. חדש', '3. ב', '4. ג']);
  s.doc.select({ line: 3, col: 6 }); s.say('שורה חדשה', 'שורה חדשה', 'רגיל');
  assert.deepEqual(text(s.doc), ['1. א', '2. חדש', '3. ב', '4. ג', '', 'רגיל']);
  assert.equal(s.doc.numbering, false);
  const t = setup(); t.say('התחל מספור', 'א', 'שורה חדשה', 'סיים מספור', 'טקסט');
  assert.deepEqual(text(t.doc), ['1. א', 'טקסט']);
  const u = setup(); u.say('התחל מספור', 'א', 'שורה חדשה', 'ב', 'שורה חדשה', 'ג');
  u.doc.select({ line: 1, col: 0 }); u.doc.erase('char', -1); u.doc.erase('char', -1); u.doc.erase('char', -1); u.doc.erase('char', -1);
  u.doc.select({ line: 0, col: 2 }); u.say('מספר מחדש');
  assert.equal(text(u.doc).every((x, i) => !/^\d+\. /.test(x) || x.startsWith(`${i + 1}. `)), true);
});

test('font size: bigger/smaller by "פונט", by word, exact value, shown format follows the selection', () => {
  const s = setup(); s.say('הגדל פונט', 'הגדל פונט', 'שלום'); assert.equal(sizeStep(s.doc.format), 2);
  s.say('הקטן מילה'); assert.equal(sizeStep(s.doc.lines[0].fmt.at(-1)), 1);
  s.doc.select({ line: 0, col: 0 }, { line: 0, col: 2 }); assert.equal(sizeStep(s.doc.format), 1);
  s.doc.style({ setSize: -2 }); assert.equal(sizeStep(s.doc.lines[0].fmt[0]), -2); assert.equal(sizeStep(s.doc.lines[0].fmt.at(-1)), 1);
  s.doc.select({ line: 0, col: 4 }); s.doc.style({ setSize: 3 }); assert.equal(sizeStep(s.doc.pen), 3);
  for (const p of ['הגדל פונט', 'הקטן פונט', 'הגדל מילה', 'הקטן מילה', 'הגדל שורה', 'הקטן שורה', 'כתב גדול יותר']) assert.ok(s.e.handleFinal(p).parts[0].id, p);
});

const PIC = { id: '20261229-abc123.png', w: 400, h: 300 };
test('image: own line, dictation goes on after it, caption, voice commands, undo, save', () => {
  const s = setup(); s.say('לפני');
  s.doc.insertImage(PIC, 40); s.say('אחרי');
  assert.deepEqual(text(s.doc), ['לפני', '', 'אחרי']); assert.equal(s.doc.lines[1].pic.id, PIC.id);
  s.say('הגדל תמונה', 'תמונה למרכז'); assert.equal(s.doc.image().width, 50); assert.equal(s.doc.image().align, 'c');
  assert.equal(s.doc.alignImage('c'), null);
  s.doc.select({ line: 1, col: 0 }); s.say('הנפרון'); assert.equal(s.doc.image().caption, 'הנפרון');
  assert.equal(toPlain(s.doc.lines), 'לפני\n[תמונה: הנפרון]\nאחרי');
  assert.deepEqual(createBoardDoc(JSON.parse(JSON.stringify(s.doc.serialize()))).lines, s.doc.lines);
  s.say('שורה חדשה', 'עוד'); assert.deepEqual(text(s.doc), ['לפני', 'הנפרון', 'עוד', 'אחרי']);
  s.doc.moveImage(-1); assert.deepEqual(text(s.doc), ['הנפרון', 'לפני', 'עוד', 'אחרי']); assert.equal(s.doc.cursor.line, 2);
  s.say('פקודה מחק תמונה'); assert.deepEqual(text(s.doc), ['לפני', 'עוד', 'אחרי']); assert.equal(s.doc.deleteImage(), false);
  s.say('פקודה בטל'); assert.equal(s.doc.lines[0].pic.id, PIC.id);
});
test('image: backspace, delete line, selections and bad saved data', () => {
  const doc = createBoardDoc(); doc.insertImage(PIC, 40); assert.equal(doc.isEmpty, false);
  doc.erase('char', -1); assert.equal(doc.cursor.line, 0); assert.ok(doc.lines[0].pic); doc.erase('char', -1); assert.ok(doc.isEmpty);
  doc.type('א'); doc.insertImage(PIC, 40); doc.type('ב');
  doc.select({ line: 0, col: 0 }, { line: 1, col: 0 }); doc.erase('char', -1); assert.ok(doc.lines[1].pic, 'a selection ending where the image starts keeps it');
  doc.select({ line: 0, col: 0 }, { line: 2, col: 1 }); doc.erase('char', -1); assert.ok(doc.isEmpty);
  const bad = createBoardDoc([{ b: 'i', n: 40, p: { id: '../x.png' }, r: [['כיתוב', 0]] }]); assert.equal(bad.lines[0].box, ''); assert.equal(text(bad)[0], 'כיתוב');
});
test('text from a file: whole lines after the cursor line, one undo step, tables stay apart', () => {
  const s = setup(); s.say('ראשון'); s.doc.insertLines([{ r: [['א', 0]] }, { r: [] }, { r: [['ב', BOLD]] }]); s.say('המשך');
  assert.deepEqual(text(s.doc), ['ראשון', 'א', '', 'ב המשך']); s.doc.undo(); s.doc.undo(); assert.deepEqual(text(s.doc), ['ראשון']);
  s.doc.insertLines([{ b: 't', n: 2, r: [['x\ty', 0]] }]); s.doc.insertLines([{ b: 't', n: 2, r: [['z\tw', 0]] }]);
  assert.deepEqual(text(s.doc), ['ראשון', 'x\ty', '', 'z\tw', '']); assert.equal(s.doc.cursor.line, 4);
});
