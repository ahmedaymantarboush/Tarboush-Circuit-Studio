// Plain JSON.parse keeps the last of two equal keys in one object, which hides a lost "}, {" between ledger entries.
// This scanner walks the JSON text and reports every object that repeats a key.
export function findDuplicateKeys(text) {
  const out = [];
  let i = 0;
  const line = (pos) => text.slice(0, pos).split('\n').length;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const str = () => { const s = i; i++; while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1; i++; return JSON.parse(text.slice(s, i)); };
  const value = (path) => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++; const seen = new Set();
      ws();
      if (text[i] === '}') { i++; return; }
      for (;;) {
        ws(); const at = i; const k = str();
        if (seen.has(k)) out.push(`duplicate key "${k}" in ${path || 'root'} at line ${line(at)}`);
        seen.add(k);
        ws(); i++; // colon
        value(`${path}.${k}`);
        ws();
        if (text[i] === ',') { i++; continue; }
        i++; return;
      }
    } else if (c === '[') {
      i++; ws();
      if (text[i] === ']') { i++; return; }
      let n = 0;
      for (;;) {
        value(`${path}[${n++}]`); ws();
        if (text[i] === ',') { i++; continue; }
        i++; return;
      }
    } else if (c === '"') str();
    else while (i < text.length && !/[,}\]\s]/.test(text[i])) i++;
  };
  value('');
  return out;
}
