// המצבים והפקודות. מקבל רק תוצאות סופיות, ומחזיר תיאור של מה שקרה.
import { normalize, splitAtPhrase, words } from './text.js';

const PREFIX_WAIT_MS = 6000;

export function createEngine({ config: initial, execute, write, now = () => performance.now() }) {
  let config = initial;
  let state = 'off'; // off | standby | writing | fault
  let prefixAt = -Infinity; // "פקודה" נאמרה לבדה ומחכים להמשך

  const matches = (text, variants) => {
    const n = normalize(text);
    return n !== '' && variants.some((v) => normalize(v) === n);
  };
  const find = (text, table) => Object.keys(table).find((id) => matches(text, table[id])) ?? null;

  // הקידומת חובה לפקודות שמוחקות או מחליפות תצוגה, ומותרת גם לפני האחרות
  function afterPrefix(text) {
    const split = splitAtPhrase(text, config.prefix);
    return split && !split.before && split.after ? split.after : null;
  }
  const findAny = (text) => find(text, config.prefixed) ?? find(text, config.short);

  // דברים שקרוב לוודאי נאמרו כפקודה אך נכתבו כטקסט. ליומן בלבד.
  function nearMiss(text) {
    const id = find(text, config.prefixed);
    if (id) return `missing-prefix:${id}`;
    for (const table of [config.prefixed, config.short]) {
      for (const [cid, variants] of Object.entries(table)) {
        const long = variants.filter((v) => words(v).length > 1);
        if (splitAtPhrase(text, long)) return `command-inside-text:${cid}`;
      }
    }
    return null;
  }

  function writeOrCommand(text) {
    const waiting = now() - prefixAt < PREFIX_WAIT_MS;
    prefixAt = -Infinity;
    if (matches(text, config.prefix)) {
      prefixAt = now();
      return { action: 'prefix', text };
    }
    const rest = afterPrefix(text);
    const id = (rest && findAny(rest)) ?? (waiting ? findAny(text) : null) ?? find(text, config.short);
    if (id) return { action: 'command', id, text, ...execute(id) };
    const note = nearMiss(text);
    return { action: 'write', heard: text, text: write(text), note };
  }

  return {
    get state() { return state; },
    configure(next) { config = next; },
    ready() { if (state === 'off') state = 'standby'; },
    powerOff() { state = 'off'; prefixAt = -Infinity; },
    fault() { state = 'fault'; prefixAt = -Infinity; },
    recovered() { if (state === 'fault') state = 'standby'; },

    handleFinal(text) {
      if (!normalize(text)) return { action: 'ignored' };

      if (state === 'standby') {
        if (matches(text, config.open)) {
          state = 'writing';
          return { action: 'open', text };
        }
        return { action: 'standby', text, words: words(text).length, containsOpen: Boolean(splitAtPhrase(text, config.open)) };
      }

      if (state === 'writing') {
        const closing = splitAtPhrase(text, config.close);
        if (closing) {
          const before = closing.before ? writeOrCommand(closing.before) : null;
          state = 'standby';
          prefixAt = -Infinity;
          return { action: 'close', before, after: closing.after };
        }
        return writeOrCommand(text);
      }

      return { action: 'ignored' };
    },
  };
}
