// ארגז הפקודות. phrases הם ביטויי ברירת המחדל. את כולם אפשר לשנות במסך ההגדרות.
// prefixed: מוחקת או מחליפה תצוגה, ולכן נאמרת רק אחרי "פקודה".
// edge: גם צירוף טבעי במשפט, ולכן בלי "פקודה" היא פועלת רק בתחילת קטע הדיבור או בסופו. true לכל הפקודה, או רשימת ביטויים.
import { BOLD, COLOR, FONT, SIZE, UNDERLINE } from './board-doc.js';

const COLORS = [['Red', 'אדום', 1], ['Blue', 'כחול', 2], ['Green', 'ירוק', 3], ['Black', 'שחור', 0]];
const color = (n) => ({ clear: COLOR, set: n });

export const COMMANDS = [
  { id: 'newLine', group: 'שורות', phrases: ['שורה חדשה'], op: ['newLine'] },
  { id: 'indent', group: 'שורות', phrases: ['טאב', 'tab'], op: ['tab'] },
  { id: 'outdent', group: 'שורות', phrases: ['טאב אחורה', 'tab אחורה'], op: ['untab'] },

  { id: 'bold', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['בולד', 'bold', 'כתב מודגש', 'עם הדגשה'], op: ['style', { set: BOLD }] },
  { id: 'boldOff', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['בלי בולד', 'בלי bold', 'בלי הדגשה'], op: ['style', { clear: BOLD }] },
  { id: 'underline', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['קו תחתון', 'כתב תחתון', 'עם קו תחתון', 'שים קו תחתון', 'אנדרליין', 'underline'], op: ['style', { set: UNDERLINE }] },
  { id: 'underlineOff', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['בלי קו תחתון', 'בלי כתב תחתון', 'בלי אנדרליין', 'בלי underline'], op: ['style', { clear: UNDERLINE }] },
  ...COLORS.map(([k, he, n]) => (
    { id: `color${k}`, group: 'עיצוב של מה שייכתב מעכשיו', phrases: [`צבע ${he}`], edge: true, op: ['style', color(n)] })),
  { id: 'plain', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['כתב רגיל'], op: ['style', { clear: BOLD | UNDERLINE | COLOR | SIZE }] },
  { id: 'bigger', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['כתב גדול יותר'], op: ['style', { size: 1 }] },
  { id: 'smaller', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['כתב קטן יותר'], op: ['style', { size: -1 }] },
  { id: 'sizeNormal', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['גודל רגיל'], op: ['style', { clear: SIZE }] },
  { id: 'fontRubik', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['פונט רוביק'], op: ['style', { clear: FONT, set: 1 << 8 }] },
  { id: 'fontDavid', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['פונט דוד', 'פונט דויד'], op: ['style', { clear: FONT, set: 2 << 8 }] },
  { id: 'fontArial', group: 'עיצוב של מה שייכתב מעכשיו', phrases: ['פונט אריאל'], op: ['style', { clear: FONT, set: 3 << 8 }] },

  { id: 'boldWord', group: 'עיצוב של המילה האחרונה', phrases: ['הדגש מילה'], op: ['styleScope', 'word', { set: BOLD }] },
  { id: 'underlineWord', group: 'עיצוב של המילה האחרונה', phrases: ['קו מתחת למילה'], op: ['styleScope', 'word', { set: UNDERLINE }] },
  ...COLORS.map(([k, he, n]) => (
    { id: `word${k}`, group: 'עיצוב של המילה האחרונה', phrases: [`מילה ב${he}`], edge: true, op: ['styleScope', 'word', color(n)] })),

  { id: 'boldLine', group: 'עיצוב של כל השורה', phrases: ['הדגש שורה'], op: ['styleScope', 'line', { set: BOLD }] },
  { id: 'underlineLine', group: 'עיצוב של כל השורה', phrases: ['קו מתחת לשורה'], op: ['styleScope', 'line', { set: UNDERLINE }] },
  { id: 'lineBigger', group: 'עיצוב של כל השורה', phrases: ['שורה גדולה יותר'], op: ['styleScope', 'line', { size: 1 }] },
  { id: 'lineSmaller', group: 'עיצוב של כל השורה', phrases: ['שורה קטנה יותר'], op: ['styleScope', 'line', { size: -1 }] },
  ...COLORS.map(([k, he, n]) => (
    { id: `line${k}`, group: 'עיצוב של כל השורה', phrases: [`שורה ב${he}`], edge: true, op: ['styleScope', 'line', color(n)] })),

  { id: 'boardBigger', group: 'כל הלוח', phrases: ['כל הלוח גדול יותר'], op: ['size', 1] },
  { id: 'boardSmaller', group: 'כל הלוח', phrases: ['כל הלוח קטן יותר'], op: ['size', -1] },

  ...[['period', ['נקודה', 'שים נקודה'], '.', ['נקודה']], ['comma', ['פסיק', 'שים פסיק'], ','],
    ['colon', ['נקודתיים', 'שים נקודתיים'], ':'], ['question', ['סימן שאלה', 'שים סימן שאלה'], '?', ['סימן שאלה']],
    ['exclamation', ['סימן קריאה', 'שים סימן קריאה'], '!'], ['dash', ['מקף', 'שים מקף'], '-'], ['arrow', ['חץ', 'שים חץ'], '←'],
    ['openParen', ['פתח סוגריים'], '('], ['closeParen', ['סגור סוגריים'], ')'],
  ].map(([id, phrases, symbol, edge]) => ({ id, group: 'סימנים', phrases, edge, op: ['symbol', symbol] })),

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
