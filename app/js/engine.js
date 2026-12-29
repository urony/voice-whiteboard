// המצבים והפקודות. מקבל רק תוצאות סופיות, ומחזיר תיאור של מה שקרה.
import { normalize, splitAtPhrase, words } from './text.js';

export function createEngine({ config, doc }) {
  let state = 'off'; // off | standby | writing | fault

  const matches = (text, variants) => {
    const n = normalize(text);
    return n !== '' && variants.some((v) => normalize(v) === n);
  };
  const findCommand = (text, table) =>
    Object.keys(table).find((id) => matches(text, table[id])) ?? null;
  const withPrefix = Object.fromEntries(
    Object.entries(config.prefixedCommands).map(([id, variants]) => [
      id,
      config.prefix.flatMap((p) => variants.map((v) => `${p} ${v}`)),
    ]),
  );

  const run = {
    newLine: () => { doc.newLine(); return {}; },
    deleteLine: () => ({ removed: doc.deleteLine() }),
  };

  // דברים שקרוב לוודאי נאמרו כפקודה אך נכתבו כטקסט. לצורך הבדיקה בלבד.
  function nearMiss(text) {
    const unprefixed = findCommand(text, config.prefixedCommands);
    if (unprefixed) return `missing-prefix:${unprefixed}`;
    if (matches(text, config.prefix)) return 'prefix-alone';
    for (const [id, variants] of Object.entries({ ...config.shortCommands, ...withPrefix })) {
      if (splitAtPhrase(text, variants)) return `command-inside-text:${id}`;
    }
    return null;
  }

  function writeOrCommand(text) {
    const id = findCommand(text, withPrefix) ?? findCommand(text, config.shortCommands);
    if (id) return { action: 'command', id, text, ...run[id]() };
    const note = nearMiss(text);
    return { action: 'write', text: doc.insertText(text), note };
  }

  return {
    get state() { return state; },
    ready() { if (state === 'off') state = 'standby'; },
    powerOff() { state = 'off'; },
    fault() { state = 'fault'; },
    recovered() { if (state === 'fault') state = 'standby'; },

    handleFinal(text) {
      if (!normalize(text)) return { action: 'ignored' };

      if (state === 'standby') {
        if (matches(text, config.open)) {
          state = 'writing';
          return { action: 'open', text };
        }
        return {
          action: 'standby',
          text,
          words: words(text).length,
          containsOpen: Boolean(splitAtPhrase(text, config.open)),
        };
      }

      if (state === 'writing') {
        const closing = splitAtPhrase(text, config.close);
        if (closing) {
          const before = closing.before ? writeOrCommand(closing.before) : null;
          state = 'standby';
          return { action: 'close', before, after: closing.after };
        }
        return writeOrCommand(text);
      }

      return { action: 'ignored' };
    },
  };
}
