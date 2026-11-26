// Flags code a proposal ADDS that reaches the network or the file system. The user still reads the diff; this
// only points at the files worth reading first. It looks at added and changed lines (a matching line that was not in the old
// file) and at matched strings that are new, never at totals, so removing one risky line cannot hide a new one.
// Unchanged risky lines stay quiet.
export interface RiskInput { path: string; before: string | null; after: string | null }
export interface RiskFlags { network: string[]; files: string[] }

// 'import sys, socket as s' and 'import machine, network': the module may follow up to 8 other names (bounded, so it stays linear)
const IMPORT_LIST = String.raw`(?:[\w.]+(?:\s+as\s+\w+)?\s*,\s*){0,8}`;
const NET_MODS = String.raw`socket\w*|socks|ssl|requests|urllib\w*|http|ftplib|smtplib|telnetlib|websockets?|aiohttp|httpx|paho|network|usocket|umqtt`;
const FILE_MODS = String.raw`os|io|glob|pathlib|tempfile|fileinput|pty|ctypes|shutil|subprocess`;

const NETWORK = new RegExp([
  String.raw`\b(?:https?|ftps?|sftp|wss?|mqtts?|tcp|udp):\/\/[^\s"'<>)]+`,
  String.raw`\b(?:WiFi\s*\.\s*begin|WiFiClientSecure|WiFiClient|WiFiUDP|HTTPClient|esp_http_client\w*|esp_wifi\w*|esp_netif\w*|PubSubClient|AsyncMqtt\w*|urequests|network\s*\.\s*WLAN|WebSocket\w*|XMLHttpRequest|usocket|ArduinoOTA|WebServer|AsyncWebServer|esp_now\w*|Update\s*\.\s*begin)\b`,
  String.raw`\brequests\s*\.\s*\w+\s*\(`,
  String.raw`\bhttp\s*\.\s*client\b|\bHTTPS?Connection\b`,
  String.raw`\b(?:wget|curl)\b`,
  String.raw`\burllib\w*(?:\s*\.\s*\w+)*`,
  String.raw`\bsocket\s*\.\s*\w+`,
  String.raw`\b(?:[a-z0-9]+_){0,3}[a-z]{0,6}mqtt\w*`, // umqtt, esp_mqtt_client_init, my_mqtt: bounded prefixes only, so a long word cannot make this slow // umqtt, PubSub mqtt...: a short prefix only, so a long word cannot make this slow
  String.raw`\b(?:client|mqtt\w*|http\w*|sock\w*)\s*\.\s*connect\s*\(`,
  String.raw`\bfetch\s*\(`,
  // importing a network module is itself a flag, so an alias (import socket as s) or a from-import cannot hide the later call
  String.raw`\b(?:import|from)\s+${IMPORT_LIST}(?:${NET_MODS})\b`,
].join('|'), 'gi');

const FILES = new RegExp([
  String.raw`\b(?:SD|SPIFFS|LittleFS|FFat)\s*\.\s*\w+`,
  String.raw`\s*\.\s*(?:write_text|write_bytes|unlink|rmdir)\s*\(`,
  String.raw`\bshutil\b`,
  String.raw`__import__`,
  String.raw`\b(?:fopen|fwrite|fread|unlink)\s*\(`,
  String.raw`\bos\s*\.\s*(?:system|remove|popen|listdir|rename|rmdir|mkdir)\b`,
  String.raw`\bsubprocess\b`,
  String.raw`\b(?:eval|exec)\s*\(`,
  String.raw`\b(?:import|from)\s+${IMPORT_LIST}(?:${FILE_MODS})\b`,
  String.raw`\bopen\s*\(\s*[^\s)]`, // open("x") and open(path) alike
].join('|'), 'gi');

// Defence against slow input: every run of blanks of any kind is collapsed to one space, each line is scanned in pieces (with overlap, so a
// call cannot hide at a boundary), and a file too large to scan is flagged for both kinds instead of skipped.
const MAX_SCAN = 1_000_000, PIECE = 4000, OVERLAP = 200;
const pieces = (line: string): string[] => {
  const l = line.replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, ' '); // every kind of blank (vt, ff, cr, nbsp, unicode spaces, zero-width) becomes one space, so gap length never matters
  if (l.length <= PIECE) return [l];
  const out: string[] = [];
  for (let i = 0; i < l.length; i += PIECE - OVERLAP) out.push(l.slice(i, i + PIECE));
  return out;
};
const matches = (re: RegExp, line: string): string[] => pieces(line).flatMap((p) => p.match(re) ?? []);

// A call split over lines (fetch<newline>(url), open(<newline>path), requests<newline>.get(...)) is joined back into one line first.
// Linear: one pass over the lines, no regex across lines.
const joinCalls = (text: string): string => {
  const out: string[] = [];
  let last = -1; // index of the last non-blank line: blank lines between the pieces of a call do not break it
  let prevOpen = false;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.length === 0) { out.push(line); continue; }
    if (last >= 0 && (prevOpen || t[0] === '(' || t[0] === '.')) out[last] += ' ' + t;
    else { out.push(line); last = out.length - 1; }
    prevOpen = t[t.length - 1] === '(' || t[t.length - 1] === '.';
  }
  return out.join('\n');
};

const norm = (m: string) => m.replace(/\s+/g, ' ').trim().toLowerCase();
const found = (re: RegExp, s: string): Set<string> => new Set(s.split('\n').flatMap((l) => matches(re, l)).map(norm));
/** True when the new text has a match that is new (a string that was not matched before) or sits on a line that is new or changed. */
const hasNew = (re: RegExp, rawBefore: string, rawAfter: string) => {
  const before = joinCalls(rawBefore), after = joinCalls(rawAfter);
  const old = found(re, before);
  const oldLines = new Set(before.split('\n').map((l) => l.trim()));
  for (const line of after.split('\n')) {
    const hits = matches(re, line);
    if (hits.length === 0) continue;
    if (!oldLines.has(line.trim())) return true; // a new or edited line that matches
    if (hits.some((h) => !old.has(norm(h)))) return true;
  }
  return false;
};

export function riskFlags(changes: RiskInput[]): RiskFlags {
  const out: RiskFlags = { network: [], files: [] };
  for (const c of changes) {
    const before = c.before ?? '', after = c.after ?? '';
    if (before.length > MAX_SCAN || after.length > MAX_SCAN) { out.network.push(c.path); out.files.push(c.path); continue; }
    if (hasNew(NETWORK, before, after)) out.network.push(c.path);
    if (hasNew(FILES, before, after)) out.files.push(c.path);
  }
  return out;
}
