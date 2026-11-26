// Flags code a proposal ADDS that reaches the network or the file system. The user still reads the diff; this
// only points at the files worth reading first. It looks at added and changed lines (a matching line that was not in the old
// file) and at matched strings that are new, never at totals, so removing one risky line cannot hide a new one.
// Unchanged risky lines stay quiet.
export interface RiskInput { path: string; before: string | null; after: string | null }
export interface RiskFlags { network: string[]; files: string[] }

const NETWORK = new RegExp([
  String.raw`https?:\/\/[^\s"'<>)]+`,
  String.raw`\b(?:WiFi\.begin|WiFiClientSecure|WiFiClient|WiFiUDP|HTTPClient|esp_http_client\w*|esp_wifi\w*|esp_netif\w*|PubSubClient|AsyncMqtt\w*|urequests|network\.WLAN|WebSocket\w*|XMLHttpRequest)\b`,
  String.raw`\brequests\.\w+\s*\(`,
  String.raw`\burllib\w*(?:\.\w+)*`,
  String.raw`\bsocket\.\w+`,
  String.raw`\w*mqtt\w*`,
  String.raw`\b(?:client|mqtt\w*|http\w*|sock\w*)\.connect\s*\(`,
  String.raw`\bfetch\s*\(`,
].join('|'), 'gi');

const FILES = new RegExp([
  String.raw`\b(?:SD|SPIFFS|LittleFS|FFat)\.\w+`,
  String.raw`\b(?:fopen|fwrite|fread|unlink)\s*\(`,
  String.raw`\bos\.(?:system|remove|popen|listdir|rename|rmdir|mkdir)\b`,
  String.raw`\bsubprocess\b`,
  String.raw`\b(?:eval|exec)\s*\(`,
  String.raw`\bopen\s*\(\s*[^\s)]`, // open("x") and open(path) alike
].join('|'), 'gi');

const norm = (m: string) => m.replace(/\s+/g, ' ').trim().toLowerCase();
const found = (re: RegExp, s: string): Set<string> => new Set((s.match(re) ?? []).map(norm));
/** True when the new text has a match that is new (a string that was not matched before) or sits on a line that is new or changed. */
const hasNew = (re: RegExp, before: string, after: string) => {
  const old = found(re, before);
  const oldLines = new Set(before.split('\n').map((l) => l.trim()));
  for (const line of after.split('\n')) {
    const hits = line.match(re);
    if (!hits) continue;
    if (!oldLines.has(line.trim())) return true; // a new or edited line that matches
    if (hits.some((h) => !old.has(norm(h)))) return true;
  }
  return false;
};

export function riskFlags(changes: RiskInput[]): RiskFlags {
  const out: RiskFlags = { network: [], files: [] };
  for (const c of changes) {
    const before = c.before ?? '', after = c.after ?? '';
    if (hasNew(NETWORK, before, after)) out.network.push(c.path);
    if (hasNew(FILES, before, after)) out.files.push(c.path);
  }
  return out;
}
