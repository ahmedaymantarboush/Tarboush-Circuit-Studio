// Flags code a proposal ADDS that reaches the network or the file system. The user still reads the diff; this
// only points at the files worth reading first. It compares the SET of matched strings before and after: any match
// in the new text that was not in the old text is flagged (so swapping one URL for another is flagged, and so is a
// new kind of call next to an old one). Existing, unchanged code is not flagged.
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

const found = (re: RegExp, s: string): Set<string> => new Set((s.match(re) ?? []).map((m) => m.replace(/\s+/g, ' ').trim().toLowerCase()));
const hasNew = (re: RegExp, before: string, after: string) => {
  const old = found(re, before);
  for (const m of found(re, after)) if (!old.has(m)) return true;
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
