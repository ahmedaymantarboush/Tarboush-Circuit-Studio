/**
 * Radio engine public API (Wi-Fi + BLE), software-simulated.
 *
 * ACCURACY LABEL: generic-model / visual-only. Nothing here is a real-device
 * measurement. RSSI, latency and throughput are scenario values from the
 * project config, not RF physics. No real network or Bluetooth hardware is used.
 * UI panels MUST show `SIMULATED_LABEL` next to any radio result.
 *
 * Numeric codes follow ESP-IDF v5.4 (esp_wifi_types_generic.h) and
 * arduino-esp32 WiFiType.h so firmware sees familiar values.
 */

export const SIMULATED_LABEL = 'Simulated (generic-model), not a real-device measurement';
export type RadioAccuracy = 'generic-model' | 'visual-only';

// ---------- Wi-Fi ----------
export type WifiAuth = 'open' | 'wep' | 'wpa-psk' | 'wpa2-psk' | 'wpa3-psk' | 'wpa2-wpa3-psk';
/** arduino-esp32 wl_status_t */
export const WL = {
  NO_SHIELD: 255, STOPPED: 254, IDLE_STATUS: 0, NO_SSID_AVAIL: 1, SCAN_COMPLETED: 2,
  CONNECTED: 3, CONNECT_FAILED: 4, CONNECTION_LOST: 5, DISCONNECTED: 6,
} as const;
/** ESP-IDF wifi_err_reason_t subset used by the simulator */
export const WIFI_REASON = {
  UNSPECIFIED: 1, AUTH_EXPIRE: 2, AUTH_LEAVE: 3, ASSOC_LEAVE: 8, HANDSHAKE_TIMEOUT_4WAY: 15,
  BEACON_TIMEOUT: 200, NO_AP_FOUND: 201, AUTH_FAIL: 202, ASSOC_FAIL: 203, HANDSHAKE_TIMEOUT: 204,
  CONNECTION_FAIL: 205,
} as const;
export const WIFI_AUTH_CODE: Record<WifiAuth, number> = {
  open: 0, wep: 1, 'wpa-psk': 2, 'wpa2-psk': 3, 'wpa2-wpa3-psk': 7, 'wpa3-psk': 6,
};

/** A virtual access point declared in the project scenario. */
export interface VirtualAp {
  ssid: string;
  bssid?: string;            // default derived from ssid, deterministic
  auth: WifiAuth;
  password?: string;         // required unless auth === 'open'
  channel: number;           // 1..13
  rssi: number;              // dBm, fixed scenario value (e.g. -55)
  hidden?: boolean;
  /** DHCP lease handed out to the station */
  dhcp?: { ip: string; gateway: string; netmask: string; dns: string };
  /** simulated connect duration in ms of virtual time */
  connectDelayMs?: number;
  /** if false the AP has no uplink: connected but every host is unreachable */
  internet?: boolean;
}
/** One HTTP request as the virtual host received it (simulated, plain http only). */
export interface HttpRequest {
  method: string; host: string; path: string; query: string; body: string; headers: Record<string, string>;
}
export interface HttpRoute {
  status: number; body: string; headers?: Record<string, string>;
  /** Optional dynamic handler: sees method, path, query, body and headers sent by the firmware. */
  respond?: (req: HttpRequest) => { status: number; body: string; headers?: Record<string, string> };
}
export interface VirtualHost {
  name: string;              // DNS name, e.g. "api.example.test"
  ip: string;
  /** static responses by "METHOD path" */
  http?: Record<string, HttpRoute>;
  /** NTP: unix epoch seconds returned (deterministic) */
  ntpEpoch?: number;
  latencyMs?: number;
}
export interface WifiScenario { aps: VirtualAp[]; hosts?: VirtualHost[] }

export interface ScannedNetwork {
  ssid: string; bssid: string; channel: number; rssi: number; auth: WifiAuth; authCode: number; hidden: boolean;
}
export type WifiConnState = 'off' | 'idle' | 'scanning' | 'connecting' | 'connected' | 'failed' | 'disconnected';
export interface WifiState {
  mode: 'off' | 'sta' | 'ap' | 'apsta';
  conn: WifiConnState;
  /** arduino wl_status_t equivalent */
  wlStatus: number;
  ssid: string | null; bssid: string | null; channel: number | null; rssi: number | null;
  ip: string | null; gateway: string | null; netmask: string | null; dns: string | null;
  lastDisconnectReason: number | null;
  scan: ScannedNetwork[];
  accuracy: RadioAccuracy;
  /** The engine's radio mode; SIMULATED_LABEL must only show with 'simulated'. */
  radioMode: RadioMode;
}

export type PacketProto = 'wifi-mgmt' | 'dhcp' | 'dns' | 'http' | 'ntp' | 'ble-ll' | 'ble-att';
export interface PacketLogEntry {
  seq: number;
  tMs: number;                       // virtual time
  dir: 'tx' | 'rx';                  // from the ESP32's point of view
  proto: PacketProto;
  summary: string;
  detail?: Record<string, unknown>;
  simulated: true;                   // always true, never real traffic
}

export type RadioEvent =
  | { kind: 'wifi-state'; state: WifiState; tMs: number }
  | { kind: 'wifi-scan-done'; networks: ScannedNetwork[]; tMs: number }
  | { kind: 'wifi-sta-connected'; ssid: string; bssid: string; channel: number; tMs: number }
  | { kind: 'wifi-sta-disconnected'; ssid: string | null; reason: number; tMs: number }
  | { kind: 'wifi-got-ip'; ip: string; gateway: string; netmask: string; tMs: number }
  | { kind: 'packet'; entry: PacketLogEntry }
  /** Something the firmware asked for is NOT simulated (for example TLS). Show it loudly. */
  | { kind: 'notice'; message: string; tMs: number }
  | { kind: 'net-done'; result: NetResult }
  | { kind: 'ble-state'; state: BleState; tMs: number }
  | { kind: 'ble-adv'; adv: BleAdvReport; tMs: number }
  | { kind: 'ble-connected'; address: string; tMs: number }
  | { kind: 'ble-disconnected'; address: string; reason: number; tMs: number }
  | { kind: 'ble-notify'; address: string; charUuid: string; value: number[]; tMs: number }
  | { kind: 'ble-write'; address: string; charUuid: string; value: number[]; tMs: number };

export type RadioListener = (e: RadioEvent) => void;

// ---------- Mode and the one network-request hook ----------
/** Simulated is the only mode this build can run. Real needs the Security-approved broker
 *  (docs/notes/wifi-real-mode-design.md): approving that design does not authorize activation. */
export type RadioMode = 'simulated' | 'real';
/** Error codes for the network-request hook (wifi-real-mode-design.md: blocked, timeout, TLS, DNS, no network, revoked). */
export type NetErrorCode = 'blocked' | 'timeout' | 'tls' | 'dns' | 'no-network' | 'revoked';
/** One request through the single network hook. Simulated answers plain http against virtual hosts only. */
export interface NetRequest {
  method: string;
  host: string;              // virtual host DNS name, no port
  path: string;              // path with optional ?query, like the synchronous hook
  scheme?: 'http' | 'https'; // default http; https is NOT simulated (tls error, loudly)
  body?: string;
  headers?: Record<string, string>;
}
export interface NetResult {
  id: number;
  /** true when the virtual host answered (any HTTP status, including 404); false on a mapped network error */
  ok: boolean;
  status?: number;
  body?: string;
  headers?: Record<string, string>;
  error?: NetErrorCode;
  tMs: number;               // virtual time of completion
  simulated: true;           // this build never returns real traffic
}

// ---------- BLE ----------
export interface GattCharacteristic {
  uuid: string;
  props: { read?: boolean; write?: boolean; notify?: boolean };
  value: number[];
}
export interface GattService { uuid: string; characteristics: GattCharacteristic[] }
export interface VirtualBlePeripheral {
  address: string;           // "AA:BB:CC:DD:EE:01"
  name: string;
  rssi: number;
  connectable?: boolean;
  services: GattService[];
}
export interface BleAdvReport { address: string; name: string; rssi: number; serviceUuids: string[]; connectable: boolean }
export type BleRole = 'off' | 'central' | 'peripheral';
export interface BleState {
  role: BleRole;
  scanning: boolean;
  advertising: boolean;
  discovered: BleAdvReport[];
  connected: string[];       // peer addresses
  accuracy: RadioAccuracy;
}
export interface RadioScenario { wifi?: WifiScenario; ble?: { peripherals: VirtualBlePeripheral[] } }
