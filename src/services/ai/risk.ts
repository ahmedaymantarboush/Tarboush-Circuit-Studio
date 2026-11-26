// Flags code a proposal ADDS that reaches the network or the file system. The user still reads the diff; this
// only points at the files worth reading first. It compares before and after, so existing code is not flagged.
export interface RiskInput { path: string; before: string | null; after: string | null }
export interface RiskFlags { network: string[]; files: string[] }

const NETWORK = /\b(WiFi\.begin|WiFiClient|WiFiClientSecure|HTTPClient|esp_http_client|esp_wifi\w*|esp_netif\w*|PubSubClient|urequests|network\.WLAN|requests\.(get|post|put)|urllib|socket\.|WebSocket|fetch\()|https?:\/\//gi;
const FILES = /\b(SD\.(open|remove|mkdir)|SPIFFS\.|LittleFS\.|fopen|fwrite|remove\(|unlink|os\.(system|remove|popen|listdir)|subprocess|eval\(|exec\(|open\(\s*['"])/gi;

const count = (re: RegExp, s: string) => (s.match(re) ?? []).length;

export function riskFlags(changes: RiskInput[]): RiskFlags {
  const out: RiskFlags = { network: [], files: [] };
  for (const c of changes) {
    if (count(NETWORK, c.after ?? '') > count(NETWORK, c.before ?? '')) out.network.push(c.path);
    if (count(FILES, c.after ?? '') > count(FILES, c.before ?? '')) out.files.push(c.path);
  }
  return out;
}
