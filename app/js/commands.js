// ארגז הפקודות. phrases הם ביטויי ברירת המחדל. את כולם אפשר לשנות במסך ההגדרות.
// prefixed: מוחקת או מחליפה תצוגה, ולכן נאמרת רק אחרי "פקודה".
// edge: גם צירוף טבעי במשפט, ולכן בלי "פקודה" היא פועלת רק בתחילת קטע הדיבור או בסופו. true לכל הפקודה, או רשימת ביטויים.
// heard: מה ש-Chrome שומע בטעות במקום הפקודה, לפי היומנים. לא מוצג בהגדרות, ופועל רק בתחילת קטע או בסופו.
// heardAny: כמו heard, אבל בכל מקום בקטע. רק לצירופים שאינם נאמרים בשיעור.
import { BOLD, COLOR, FONT, SIZE, SUB, SUP, UNDERLINE } from './board-doc.js';

const COLORS = [['Red', 'אדום', 1], ['Blue', 'כחול', 2], ['Green', 'ירוק', 3], ['Black', 'שחור', 0]];
const NOW = 'עיצוב של מה שייכתב מעכשיו';
const count = (n, he) => ['טבלה', 'טבלה של', 'טבלה עם'].flatMap((t) => he.concat(String(n)).map((w) => `${t} ${w} עמודות`));
const color = (n) => ({ clear: COLOR, set: n });

export const COMMANDS = [
  { id: 'newLine', group: 'שורות', phrases: ['שורה חדשה', 'שורה הבאה'], op: ['newLine'] },
  { id: 'indent', group: 'שורות', phrases: ['טאב', 'tab'], op: ['tab'] },
  { id: 'outdent', group: 'שורות', phrases: ['טאב אחורה', 'tab אחורה'], op: ['untab'] },

  { id: 'numStart', group: 'מספור', phrases: ['התחל מספור', 'התחלת מספור', 'מספור'], op: ['startNumbering'] },
  { id: 'numEnd', group: 'מספור', phrases: ['סיים מספור', 'סיום מספור', 'הפסק מספור'], op: ['endNumbering'] },
  { id: 'numAgain', group: 'מספור', phrases: ['מספר מחדש', 'מספור מחדש'], op: ['renumber'] },

  { id: 'bold', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['בולד', 'bold', 'כתב מודגש', 'עם הדגשה'], op: ['style', { set: BOLD }] },
  { id: 'boldOff', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['בלי בולד', 'בלי bold', 'בלי הדגשה'], op: ['style', { clear: BOLD }] },
  { id: 'underline', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['קו תחתון', 'כתב תחתון', 'עם קו תחתון', 'שים קו תחתון', 'אנדרליין', 'underline'], op: ['style', { set: UNDERLINE }] },
  { id: 'underlineOff', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['בלי קו תחתון', 'בלי כתב תחתון', 'בלי אנדרליין', 'בלי underline'], op: ['style', { clear: UNDERLINE }] },
  ...COLORS.map(([k, he, n]) => (
    { id: `color${k}`, group: 'עיצוב של מה שייכתב מעכשיו', phrases: [`צבע ${he}`], edge: true, op: ['style', color(n)] })),
  { id: 'plain', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['כתב רגיל'], op: ['style', { clear: BOLD | UNDERLINE | COLOR | SIZE | SUP | SUB }] },
  { id: 'bigger', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['הגדל פונט', 'כתב גדול יותר'], op: ['style', { size: 1 }] },
  { id: 'smaller', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['הקטן פונט', 'כתב קטן יותר'], op: ['style', { size: -1 }] },
  { id: 'sizeNormal', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['גודל רגיל'], op: ['style', { clear: SIZE }] },
  ...['אחת', 'שתיים', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע'].map((he, i) => (
    { id: `size${i + 1}`, group: NOW, phrases: [`גודל ${he}`, `גודל ${i + 1}`, `פונט גודל ${he}`, `פונט גודל ${i + 1}`], edge: true, op: ['style', { setSize: i - 3 }] })),
  { id: 'fontRubik', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['פונט רוביק'], op: ['style', { clear: FONT, set: 1 << 8 }] },
  { id: 'fontDavid', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['פונט דוד', 'פונט דויד'], op: ['style', { clear: FONT, set: 2 << 8 }] },
  { id: 'fontArial', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['פונט אריאל'], op: ['style', { clear: FONT, set: 3 << 8 }] },
  { id: 'sup', group: NOW, phrases: ['כתב עילי', 'כתב עליון'], op: ['style', { clear: SUB, set: SUP }] },
  { id: 'sub', group: NOW, phrases: ['כתב תחתי'], op: ['style', { clear: SUP, set: SUB }] },

  { id: 'supTail', group: 'עיצוב של המילה האחרונה', phrases: ['מספר למעלה', 'מספר עילי'], op: ['styleTail', { clear: SUB, set: SUP }] },
  { id: 'subTail', group: 'עיצוב של המילה האחרונה', phrases: ['מספר למטה', 'מספר תחתי'], op: ['styleTail', { clear: SUP, set: SUB }] },
  { id: 'wordBigger', group: 'עיצוב של המילה האחרונה', phrases: ['הגדל מילה'], op: ['styleScope', 'word', { size: 1 }] },
  { id: 'wordSmaller', group: 'עיצוב של המילה האחרונה', phrases: ['הקטן מילה'], op: ['styleScope', 'word', { size: -1 }] },
  { id: 'boldWord', group: 'עיצוב של המילה האחרונה', phrases: ['הדגש מילה', 'הדגשת מילה'], op: ['styleScope', 'word', { set: BOLD }] },
  { id: 'underlineWord', group: 'עיצוב של המילה האחרונה', phrases: ['קו מתחת למילה'], op: ['styleScope', 'word', { set: UNDERLINE }] },
  ...COLORS.map(([k, he, n]) => (
    { id: `word${k}`, group: 'עיצוב של המילה האחרונה', phrases: [`מילה ב${he}`], edge: true, op: ['styleScope', 'word', color(n)] })),

  { id: 'boldLine', group: 'עיצוב של כל השורה', phrases: ['הדגש שורה'], op: ['styleScope', 'line', { set: BOLD }] },
  { id: 'underlineLine', group: 'עיצוב של כל השורה', phrases: ['קו מתחת לשורה'], op: ['styleScope', 'line', { set: UNDERLINE }] },
  { id: 'lineBigger', group: 'עיצוב של כל השורה', phrases: ['הגדל שורה', 'שורה גדולה יותר'], op: ['styleScope', 'line', { size: 1 }] },
  { id: 'lineSmaller', group: 'עיצוב של כל השורה', phrases: ['הקטן שורה', 'שורה קטנה יותר'], op: ['styleScope', 'line', { size: -1 }] },
  ...COLORS.map(([k, he, n]) => (
    { id: `line${k}`, group: 'עיצוב של כל השורה', phrases: [`שורה ב${he}`], edge: true, op: ['styleScope', 'line', color(n)] })),

  ...[[2, ['שתי', 'שני']], [3, ['שלוש', 'שלושה']], [4, ['ארבע', 'ארבעה']], [5, ['חמש', 'חמישה']], [6, ['שש', 'שישה']]].map(([n, he]) => (
    { id: `table${n}`, group: 'טבלה', phrases: count(n, he), op: ['startTable', n] })),
  { id: 'cellNext', group: 'טבלה', phrases: ['עבור תא', 'תעבור תא', 'עבור לתא הבא', 'התא הבא', 'תא הבא', 'עמודה הבאה'],
    heardAny: ['תאבה', 'התאבה', 'התא הבאה', 'אתה הבא', 'עבור תה', 'עבור טא'], heard: ['התאווה', 'תאווה', 'אתה בא', 'התעבה'], op: ['nextCell'] },
  { id: 'cellPrev', group: 'טבלה', phrases: ['חזור תא', 'תחזור תא', 'חזור לתא הקודם', 'התא הקודם', 'תא קודם', 'עמודה קודמת'],
    heardAny: ['חזור תה', 'חזור טא', 'אתה הקודם'], op: ['prevCell'] },
  { id: 'columnAdd', group: 'טבלה', phrases: ['הוסף עמודה', 'הוספת עמודה', 'תוסיף עמודה', 'עוד עמודה', 'עמודה חדשה'],
    heard: ['הוסף המודע', 'הוסף המודה', 'הוסף המודעה', 'אוסף המודע', 'אוסף המודה', 'אוסף המודעה', 'אוסף עמודה', 'אוסף העמודה', 'הוסף העמודה'], op: ['addColumn'] },
  { id: 'rowAdd', group: 'טבלה', phrases: ['הוסף שורה', 'הוספת שורה', 'תוסיף שורה', 'עוד שורה'], heard: ['אוסף שורה'], op: ['addRow'] },
  { id: 'tableEnd', group: 'טבלה', phrases: ['סוף טבלה', 'סוף הטבלה', 'סיום טבלה', 'צא מהטבלה'], op: ['endBox'] },
  { id: 'columnDelete', prefixed: true, group: 'טבלה', phrases: ['מחק עמודה'], op: ['deleteColumn'] },
  { id: 'tableDelete', prefixed: true, group: 'טבלה', phrases: ['מחק טבלה', 'מחק תרשים'], op: ['deleteBox'] },

  { id: 'flow', group: 'תרשים זרימה', phrases: ['תרשים זרימה', 'תרשים לרוחב'], edge: true, op: ['startFlow', 'f'] },
  { id: 'flowDown', group: 'תרשים זרימה', phrases: ['תרשים לאורך', 'תרשים זרימה לאורך'], edge: true, op: ['startFlow', 'v'] },
  { id: 'step', group: 'תרשים זרימה', phrases: ['שלב הבא', 'השלב הבא'], op: ['nextCell'] },
  { id: 'flowEnd', group: 'תרשים זרימה', phrases: ['סוף תרשים', 'סוף התרשים', 'סיום תרשים', 'צא מהתרשים'], op: ['endBox'] },

  { id: 'picBigger', group: 'תמונה', phrases: ['הגדל תמונה', 'תמונה גדולה יותר'], op: ['resizeImage', 1] },
  { id: 'picSmaller', group: 'תמונה', phrases: ['הקטן תמונה', 'תמונה קטנה יותר'], op: ['resizeImage', -1] },
  { id: 'picRight', group: 'תמונה', phrases: ['תמונה לימין'], op: ['alignImage', 's'] },
  { id: 'picCenter', group: 'תמונה', phrases: ['תמונה למרכז', 'תמונה באמצע'], op: ['alignImage', 'c'] },
  { id: 'picLeft', group: 'תמונה', phrases: ['תמונה לשמאל'], op: ['alignImage', 'e'] },
  { id: 'picDelete', prefixed: true, group: 'תמונה', phrases: ['מחק תמונה'], op: ['deleteImage'] },

  { id: 'boardBigger', group: 'כל הלוח', phrases: ['כל הלוח גדול יותר'], op: ['size', 1] },
  { id: 'boardSmaller', group: 'כל הלוח', phrases: ['כל הלוח קטן יותר'], op: ['size', -1] },

  ...[['period', ['נקודה', 'שים נקודה'], '.', ['נקודה']], ['comma', ['פסיק', 'שים פסיק'], ','],
    ['colon', ['נקודתיים', 'שים נקודתיים'], ':'], ['question', ['סימן שאלה', 'שים סימן שאלה'], '?', ['סימן שאלה']],
    ['exclamation', ['סימן קריאה', 'שים סימן קריאה'], '!'], ['dash', ['מקף', 'שים מקף'], '-'], ['arrow', ['חץ', 'שים חץ'], '←'],
    ['openParen', ['פתח סוגריים'], '('], ['closeParen', ['סגור סוגריים'], ')'],
  ].map(([id, phrases, symbol, edge]) => ({ id, group: 'סימנים', phrases, edge, op: ['symbol', symbol] })),

  { id: 'fixWord', group: 'תיקון', phrases: ['תקן במילון', 'הוסף למילון'], op: ['fixWord'] },
  { id: 'undo', prefixed: true, group: 'תיקון', phrases: ['בטל'], op: ['undo'] },
  { id: 'redo', prefixed: true, group: 'תיקון', phrases: ['החזר'], op: ['redo'] },
  { id: 'deleteWord', prefixed: true, group: 'תיקון', phrases: ['מחק מילה'], op: ['deleteWord'] },
  { id: 'deleteLine', prefixed: true, group: 'תיקון', phrases: ['מחק שורה'], op: ['deleteLine'] },

  { id: 'boardNew', prefixed: true, group: 'לוחות', phrases: ['לוח חדש'], op: ['boardNew'] },
  { id: 'boardPrev', prefixed: true, group: 'לוחות', phrases: ['לוח קודם'], op: ['boardGo', -1] },
  { id: 'boardNext', prefixed: true, group: 'לוחות', phrases: ['לוח הבא'], op: ['boardGo', 1] },
  { id: 'save', prefixed: true, group: 'לוחות', phrases: ['שמור'], op: ['save'] },
];

export const commandById = Object.fromEntries(COMMANDS.map((c) => [c.id, c]));
export const commandName = (id) => commandById[id]?.phrases[0] ?? id;
