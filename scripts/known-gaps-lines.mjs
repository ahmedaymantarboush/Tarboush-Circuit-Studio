// A known-gaps row that cites a line number is citing a snapshot: the number is true where it was written and false after
// anything lands above it. Tonight one row's number was wrong four times, corrected by hand each time, because nothing checked
// it. This check reads the line the row cites and compares it with the text the row quotes beside that number.
//
// The rule, deliberately narrow so it cannot fail a row that quotes something else: when a citation `path:NNN` (optionally
// `on <sha>`) has quoted source-like text within WINDOW characters of it in the same field, that text must appear on line NNN
// of that file.
//
// Not every citation can be compared, and a skip nobody can see grows the way an unchecked number does, so every one is counted
// and named in the gate note: a path this tree does not hold (unchecked), a commit this clone does not hold (unchecked), a
// citation whose quote beside it is a program's output rather than source (not compared), and a citation with no quote beside
// it at all (bare, checked only for the file existing and having that many lines, so a reader knows it cannot be re-checked
// once the file moves).
const WINDOW_BEFORE = 80;
const WINDOW_AFTER = 80;
const EXTS = 'ts|tsx|mjs|js|json|md|ino|hpp|cpp|c|py|rs|h';
const LINE_CITE = new RegExp(`([A-Za-z0-9_./-]+\\.(?:${EXTS}))\\s*:\\s*(\\d+)(?:\\s+on\\s+([0-9a-f]{7,40}))?`, 'g');
// The row that started this cites its number as "7263 on 265f461c" with the file named earlier in the same sentence, so a
// number followed by a commit is a citation too, and its file is the nearest file mentioned before it.
const BARE_AT_SHA = /\b(\d+) on ([0-9a-f]{7,40})\b/g;
const FILE_MENTION = new RegExp(`[A-Za-z0-9_./-]+\\.(?:${EXTS})`, 'g');
const norm = (s) => s.replace(/\s+/g, ' ').trim();
// Only a quote that looks like the line's own code is compared with the line. A row also quotes what the program printed or
// what an error said, and that text is not in the source at all - comparing it would fail a correct citation.
const CODE_LIKE = /[;{}]|=>|\bconst\b|\bif \(|\breturn\b|\bfunction\b|\bthrow\b|\bclass\b/;

function quotedSpans(text) {
  const out = [];
  for (const re of [/`([^`]{6,})`/g, /'([^']{6,})'/g, /"([^"]{6,})"/g]) for (const m of text.matchAll(re)) out.push({ at: m.index, text: m[1] });
  return out;
}

export function validateCitedLines(data, { readLine, readLineAtSha, lineCount, hasCommit, hasFileAtSha }) {
  const errors = [];
  const unchecked = [];
  const notCompared = [];
  const bare = [];
  const notCounted = [];
  for (const e of data?.entries ?? []) {
    for (const field of ['summary', 'nextStep', 'evidence']) {
      const text = typeof e[field] === 'string' ? e[field] : '';
      if (!text) continue;
      const spans = quotedSpans(text);
      const cites = [...text.matchAll(LINE_CITE)];
      for (const b of text.matchAll(BARE_AT_SHA)) {
        // A "NNN on <sha>" that sits inside a `path:NNN on <sha>` is the same citation LINE_CITE already holds, and that one
        // will be classified once. Counting the overlap as well would inflate the skip total, so it is dropped here without a
        // number of its own - but only when it really is inside that citation, not merely near one.
        if (cites.some((c) => c.index <= b.index && b.index < c.index + c[0].length)) continue;
        const before = [...text.slice(0, b.index).matchAll(FILE_MENTION)];
        if (before.length === 0) { notCounted.push(`${e.id ?? '(no id)'} ${field}: ${b[1]} on ${b[2]} (no file named before it)`); continue; }
        const file = before[before.length - 1][0];
        cites.push(Object.assign([`${file}:${b[1]} on ${b[2]}`, file, b[1], b[2]], { index: b.index }));
      }
      for (const m of cites.sort((a, b) => a.index - b.index)) {
        const [whole, file, nStr, sha] = m;
        const n = Number(nStr);
        const where = `known-gaps.json ${e.id ?? '(no id)'}: ${field} cites ${file}:${n}${sha ? ` on ${sha}` : ''}`;
        const end = m.index + whole.length;
        const near = spans.filter((s) => CODE_LIKE.test(s.text)).filter((s) => (s.at <= m.index && m.index - (s.at + s.text.length) <= WINDOW_BEFORE) || (s.at >= end && s.at - end <= WINDOW_AFTER)).map((s) => norm(s.text));
        let line;
        if (sha) {
          // The commit is consulted before the line is read, and the two failures are different things: a commit this clone
          // does not hold is a hole in the clone and is unchecked, while a commit it holds that does not contain this file, or
          // holds it without that many lines, is a wrong citation and fails. Reading first would let the first failure stand
          // in for the second and hide a defect.
          if (!hasCommit || !hasCommit(sha)) { unchecked.push(`${where} (commit not in this clone)`); continue; }
          if (hasFileAtSha && !hasFileAtSha(sha, file)) { errors.push(`${where}: commit ${sha} does not contain ${file}, so the citation is wrong`); continue; }
          line = readLineAtSha(sha, file, n);
          if (line === null) { errors.push(`${where}: commit ${sha} holds ${file} but not that line, so the number is wrong`); continue; }
        } else {
          line = readLine(file, n);
          if (line === null) {
            const total = lineCount(file);
            if (total !== null && total < n) { errors.push(`${where}: the file has ${total} lines`); continue; }
            if (total === null) { unchecked.push(`${where} (path not in this tree)`); continue; }
            errors.push(`${where}: the line cannot be read (working tree), so the citation cannot be checked`);
            continue;
          }
        }
        // A citation whose quoted text is a runtime message rather than source is not compared with the line, because that
        // text is not in the source at all. That is a hole in the check, so it is counted and named.
        if (near.length === 0) {
          (spans.length > 0 ? notCompared : bare).push(where);
          continue;
        }
        const flat = norm(line);
        if (!near.some((s) => flat.includes(s))) errors.push(`${where}: the quoted text is not on that line; it reads "${flat.slice(0, 140)}"`);
        void whole;
      }
    }
  }
  // attached only when non-empty, so an error list with no skips compares equal to a plain empty list
  if (unchecked.length > 0) errors.unchecked = unchecked;
  if (notCompared.length > 0) errors.notCompared = notCompared;
  if (bare.length > 0) errors.bare = bare;
  if (notCounted.length > 0) errors.notCounted = notCounted;
  return errors;
}
