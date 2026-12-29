// תוכן הלוח: שורות לוגיות וסמן. בלי תלות במסך, כדי שאפשר יהיה להרחיב ולהטמיע בהמשך.
export function createBoardDoc() {
  let lines = [''];
  let cursor = { line: 0, col: 0 };

  return {
    get lines() { return [...lines]; },
    get cursor() { return { ...cursor }; },

    insertText(raw) {
      const text = String(raw).replace(/\s+/g, ' ').trim();
      if (!text) return '';
      const line = lines[cursor.line];
      const before = line.slice(0, cursor.col);
      const after = line.slice(cursor.col);
      const lead = before && !/[\s([{]$/.test(before) && !/^[.,:;?!)\]}]/.test(text) ? ' ' : '';
      const tail = after && !/^[\s.,:;?!)\]}]/.test(after) ? ' ' : '';
      lines[cursor.line] = before + lead + text + tail + after;
      cursor.col = (before + lead + text).length;
      return text;
    },

    newLine() {
      const line = lines[cursor.line];
      lines.splice(cursor.line, 1, line.slice(0, cursor.col).trimEnd(), line.slice(cursor.col).trimStart());
      cursor = { line: cursor.line + 1, col: 0 };
    },

    // מרוקן את השורה והסמן נשאר בה, כדי שאפשר יהיה להכתיב אותה מחדש. שורה שכבר ריקה נמחקת.
    deleteLine() {
      const removed = lines[cursor.line];
      if (removed) {
        lines[cursor.line] = '';
        cursor.col = 0;
      } else if (lines.length > 1) {
        lines.splice(cursor.line, 1);
        const line = Math.max(0, cursor.line - 1);
        cursor = { line, col: lines[line].length };
      }
      return removed;
    },

    clear() {
      lines = [''];
      cursor = { line: 0, col: 0 };
    },
  };
}
