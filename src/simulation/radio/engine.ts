import {
  WL, WIFI_REASON, WIFI_AUTH_CODE,
  type RadioScenario, type RadioListener, type RadioEvent, type WifiState, type BleState,
  type PacketLogEntry, type PacketProto, type ScannedNetwork, type VirtualAp, type VirtualBlePeripheral,
  type BleAdvReport, type GattCharacteristic, type BleRole, type HttpRequest, type VirtualHost,
  type RadioMode, type NetRequest, type NetResult, type NetErrorCode,
} from './types';

/** Deterministic, virtual-time radio engine. generic-model / visual-only: see types.ts. */
/** Newest packets kept per face (Wi-Fi, BLE). Older entries are dropped; seq keeps counting. */
export const MAX_PACKETS = 2000;
/** Most unanswered network-hook requests at once; over the cap the request is blocked loudly. */
export const MAX_PENDING_NET = 8;
const REAL_MODE_REFUSAL = 'Real radio mode needs the Security-approved broker build (docs/notes/wifi-real-mode-design.md); this build is simulated only';

export class RadioEngine {
  private t = 0;
  private seq = 0;
  private listeners = new Set<RadioListener>();
  private timers: { at: number; id: number; fn: () => void }[] = [];
  private timerId = 0;
  readonly wifi: WifiApi;
  readonly ble: BleApi;
  readonly scenario: RadioScenario;
  /** The single network-request hook (wifi-real-mode-design.md, "Firmware needs"). Simulated answers on advance(). */
  readonly net: { request(req: NetRequest): number };
  private radioMode: RadioMode;

  constructor(scenario: RadioScenario = {}, opts: { mode?: RadioMode } = {}) {
    if (opts.mode !== undefined && opts.mode !== 'simulated') throw new Error(REAL_MODE_REFUSAL);
    this.radioMode = 'simulated';
    this.scenario = scenario;
    const host: Host = {
      now: () => this.t,
      emit: (e) => this.emit(e),
      after: (ms, fn) => this.after(ms, fn),
      cancel: (id) => this.cancel(id),
      packet: (dir, proto, summary, detail) => this.packet(dir, proto, summary, detail),
    };
    this.wifi = new WifiApi(host, scenario, () => this.radioMode);
    this.ble = new BleApi(host, scenario);
    this.net = { request: (req) => this.wifi.requestAsync(req) };
  }
  /** The engine's radio mode. Only 'simulated' exists in this build. */
  mode(): RadioMode { return this.radioMode; }
  /** Mode changes are explicit (a new run or a user pick). 'real' is refused: no approved broker build exists. */
  setMode(mode: RadioMode): void {
    if (mode !== 'simulated') throw new Error(REAL_MODE_REFUSAL);
    this.radioMode = mode;
  }
  now(): number { return this.t; }
  subscribe(l: RadioListener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }
  /** Move virtual time forward; due timers run in order. Nothing runs in real time. */
  advance(ms: number): void {
    const end = this.t + Math.max(0, ms);
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.timers[0];
      if (!next || next.at > end) break;
      this.timers.shift();
      this.t = Math.max(this.t, next.at);
      next.fn();
    }
    this.t = end;
  }
  private after(ms: number, fn: () => void): number {
    const id = ++this.timerId; this.timers.push({ at: this.t + ms, id, fn }); return id;
  }
  /** Remove a scheduled timer so an aborted request retains nothing: no timer, no closure, no captured data. */
  private cancel(id: number): void {
    const i = this.timers.findIndex((t) => t.id === id);
    if (i >= 0) this.timers.splice(i, 1);
  }
  /** Diagnostic: scheduled timers still held (abort paths must leave none behind for their requests). */
  timerCount(): number { return this.timers.length; }
  private emit(e: RadioEvent): void { for (const l of [...this.listeners]) l(e); }
  private packet(dir: 'tx' | 'rx', proto: PacketProto, summary: string, detail?: Record<string, unknown>): PacketLogEntry {
    const entry: PacketLogEntry = { seq: ++this.seq, tMs: this.t, dir, proto, summary, detail, simulated: true };
    this.wifi.log(entry); this.ble.log(entry);
    this.emit({ kind: 'packet', entry });
    return entry;
  }
}

interface Host {
  now(): number;
  emit(e: RadioEvent): void;
  after(ms: number, fn: () => void): number;
  cancel(id: number): void;
  packet(dir: 'tx' | 'rx', proto: PacketProto, summary: string, detail?: Record<string, unknown>): PacketLogEntry;
}

function fakeBssid(ssid: string): string {
  let h = 2166136261;
  for (const c of ssid) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const b = [0x02, (h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, ssid.length & 255];
  return b.map(x => x.toString(16).padStart(2, '0')).join(':');
}

class WifiApi {
  private st: WifiState = {
    mode: 'off', conn: 'off', wlStatus: WL.NO_SHIELD, ssid: null, bssid: null, channel: null, rssi: null,
    ip: null, gateway: null, netmask: null, dns: null, lastDisconnectReason: null, scan: [], accuracy: 'generic-model',
    radioMode: 'simulated',
  };
  private pkts: PacketLogEntry[] = [];
  private pending: number | null = null;
  private gen = 0;
  private netId = 0;
  private netPending = new Set<number>();
  private netTimers = new Map<number, number>();
  private netCapNoticed = false;
  private netRefused = 0;
  constructor(private h: Host, private sc: RadioScenario, private getMode: () => RadioMode) {}
  log(e: PacketLogEntry) { if (e.proto.startsWith('ble')) return; this.pkts.push(e); if (this.pkts.length > MAX_PACKETS) this.pkts.splice(0, this.pkts.length - MAX_PACKETS); }
  state(): WifiState { return { ...this.st, scan: this.st.scan.map(s => ({ ...s })), radioMode: this.getMode() }; }
  packets(): PacketLogEntry[] { return [...this.pkts]; }
  private set(p: Partial<WifiState>) { this.st = { ...this.st, ...p }; this.h.emit({ kind: 'wifi-state', state: this.state(), tMs: this.h.now() }); }
  private aps(): VirtualAp[] { return this.sc.wifi?.aps ?? []; }

  begin(mode: 'sta' | 'ap' | 'apsta' = 'sta') {
    this.set({ mode, conn: 'idle', wlStatus: WL.DISCONNECTED });
  }
  stop() { this.gen++; this.abortPendingNet(); this.set({ mode: 'off', conn: 'off', wlStatus: WL.NO_SHIELD, ssid: null, bssid: null, ip: null, gateway: null, netmask: null, dns: null, channel: null, rssi: null }); }

  scan() {
    if (this.st.mode === 'off') return;
    const g = this.gen;
    this.set({ conn: 'scanning', wlStatus: WL.IDLE_STATUS });
    this.h.packet('tx', 'wifi-mgmt', 'Probe request (broadcast)');
    this.h.after(1500, () => {
      if (g !== this.gen) return;
      const nets: ScannedNetwork[] = this.aps().filter(a => !a.hidden).map(a => ({
        ssid: a.ssid, bssid: a.bssid ?? fakeBssid(a.ssid), channel: a.channel, rssi: a.rssi, auth: a.auth,
        authCode: WIFI_AUTH_CODE[a.auth], hidden: false,
      })).sort((x, y) => y.rssi - x.rssi || x.ssid.localeCompare(y.ssid));
      for (const n of nets) this.h.packet('rx', 'wifi-mgmt', `Beacon ${n.ssid}`, { channel: n.channel, rssi: n.rssi });
      this.set({ scan: nets, conn: this.st.ip ? 'connected' : 'idle', wlStatus: this.st.ip ? WL.CONNECTED : WL.SCAN_COMPLETED });
      this.h.emit({ kind: 'wifi-scan-done', networks: nets.map(n => ({ ...n })), tMs: this.h.now() });
    });
  }

  connect(ssid: string, password = '') {
    if (this.st.mode === 'off') this.begin('sta');
    this.abortPendingNet();
    const g = ++this.gen;
    if (this.pending !== null) this.pending = null;
    this.set({ conn: 'connecting', wlStatus: WL.DISCONNECTED, ssid, ip: null, gateway: null, netmask: null, dns: null, lastDisconnectReason: null });
    this.h.packet('tx', 'wifi-mgmt', `Probe request ${ssid}`);
    const ap = this.aps().find(a => a.ssid === ssid);
    if (!ap) {
      this.h.after(1000, () => {
        if (g !== this.gen) return;
        this.fail(ssid, WIFI_REASON.NO_AP_FOUND, WL.NO_SSID_AVAIL);
      });
      return;
    }
    const delay = ap.connectDelayMs ?? 1000;
    this.h.packet('rx', 'wifi-mgmt', `Probe response ${ssid}`, { channel: ap.channel, rssi: ap.rssi });
    this.h.after(delay, () => {
      if (g !== this.gen) return;
      this.h.packet('tx', 'wifi-mgmt', `Authentication ${ssid}`, { auth: ap.auth });
      if (ap.auth !== 'open' && (ap.password ?? '') !== password) {
        this.h.packet('rx', 'wifi-mgmt', 'Authentication failed (bad key)');
        this.fail(ssid, WIFI_REASON.AUTH_FAIL, WL.CONNECT_FAILED);
        return;
      }
      const bssid = ap.bssid ?? fakeBssid(ap.ssid);
      this.h.packet('rx', 'wifi-mgmt', `Association response ${ssid}`, { bssid });
      this.set({ bssid, channel: ap.channel, rssi: ap.rssi });
      this.h.emit({ kind: 'wifi-sta-connected', ssid, bssid, channel: ap.channel, tMs: this.h.now() });
      const d = ap.dhcp ?? { ip: '192.168.4.12', gateway: '192.168.4.1', netmask: '255.255.255.0', dns: '192.168.4.1' };
      this.h.packet('tx', 'dhcp', 'DHCP discover');
      this.h.packet('rx', 'dhcp', `DHCP ack ${d.ip}`, { ...d });
      this.set({ conn: 'connected', wlStatus: WL.CONNECTED, ip: d.ip, gateway: d.gateway, netmask: d.netmask, dns: d.dns });
      this.h.emit({ kind: 'wifi-got-ip', ip: d.ip, gateway: d.gateway, netmask: d.netmask, tMs: this.h.now() });
    });
  }
  private fail(ssid: string | null, reason: number, wl: number) {
    this.set({ conn: 'failed', wlStatus: wl, lastDisconnectReason: reason, ip: null });
    this.h.emit({ kind: 'wifi-sta-disconnected', ssid, reason, tMs: this.h.now() });
  }
  disconnect() {
    const ssid = this.st.ssid; this.gen++;
    this.abortPendingNet();
    this.set({ conn: 'disconnected', wlStatus: WL.DISCONNECTED, lastDisconnectReason: WIFI_REASON.ASSOC_LEAVE, ip: null, gateway: null, netmask: null, dns: null });
    this.h.emit({ kind: 'wifi-sta-disconnected', ssid, reason: WIFI_REASON.ASSOC_LEAVE, tMs: this.h.now() });
  }

  private online(): boolean {
    if (this.st.conn !== 'connected') return false;
    const ap = this.aps().find(a => a.ssid === this.st.ssid);
    return !!ap && ap.internet !== false;
  }
  private hostByName(n: string) { return this.sc.wifi?.hosts?.find(x => x.name === n); }
  resolve(name: string): string | null {
    if (!this.online()) return null;
    this.h.packet('tx', 'dns', `DNS query ${name}`);
    const host = this.hostByName(name);
    this.h.packet('rx', 'dns', host ? `DNS answer ${host.ip}` : 'DNS NXDOMAIN', { name });
    return host ? host.ip : null;
  }
  private reqs: HttpRequest[] = [];
  /** Requests the virtual hosts received (newest 200). Lets scenarios and tests check what firmware sent. */
  requests(): HttpRequest[] { return [...this.reqs]; }
  /** Tell the user something is not simulated. Logged as a packet row and emitted as a notice event. */
  notice(message: string): void {
    this.h.packet('tx', 'http', `NOT SIMULATED: ${message}`);
    this.h.emit({ kind: 'notice', message, tMs: this.h.now() });
  }
  /** Record the request the virtual host receives and log the tx packet. Shared by the sync and async hooks. */
  private httpPhase1(method: string, host: string, pathAndQuery: string, opts: { body?: string; headers?: Record<string, string> }): HttpRequest {
    const qi = pathAndQuery.indexOf('?');
    const path = qi >= 0 ? pathAndQuery.slice(0, qi) : pathAndQuery;
    const query = qi >= 0 ? pathAndQuery.slice(qi + 1) : '';
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(opts.headers ?? {})) headers[k.toLowerCase()] = v;
    const req: HttpRequest = { method, host, path, query, body: opts.body ?? '', headers };
    this.reqs.push(req); if (this.reqs.length > 200) this.reqs.shift();
    this.h.packet('tx', 'http', `${method} http://${host}${path}${query ? '?' + query : ''}`, { query, bodyBytes: req.body.length, headers });
    return req;
  }
  /** Resolve the route at the virtual host and log the rx packet. A missing route is an ordinary 404. */
  private httpPhase2(h: VirtualHost, req: HttpRequest): { status: number; body: string; headers: Record<string, string> } {
    const r = h.http?.[`${req.method} ${req.path}`];
    const res = r ? (r.respond ? r.respond(req) : { status: r.status, body: r.body, headers: r.headers }) : { status: 404, body: 'Not Found', headers: {} as Record<string, string> };
    this.h.packet('rx', 'http', `HTTP ${res.status} (${res.body.length} bytes)`);
    return { status: res.status, body: res.body, headers: res.headers ?? {} };
  }
  httpRequest(method: string, host: string, pathAndQuery: string, opts: { body?: string; headers?: Record<string, string> } = {}): { status: number; body: string; headers: Record<string, string>; latencyMs: number } | null {
    if (!this.online()) return null;
    const h = this.hostByName(host);
    if (!h) return null;
    const req = this.httpPhase1(method, host, pathAndQuery, opts);
    return { ...this.httpPhase2(h, req), latencyMs: h.latencyMs ?? 50 };
  }
  /**
   * The one network-request hook (wifi-real-mode-design.md, "Firmware needs"): a request id now, a
   * 'net-done' completion event when virtual time reaches it. In this simulated build the virtual
   * hosts answer after their scenario latency on advance(); errors use the design's code map
   * (no-network, dns, tls, blocked). https is NOT simulated: refused loudly, never a fake secure 200.
   */
  requestAsync(req: NetRequest): number {
    const id = ++this.netId;
    const g = this.gen;
    // The resolver runs at completion time: a dynamic route's respond(req) sees the virtual time the answer is due.
    const finish = (delayMs: number, resolve: () => { ok: true; status: number; body: string; headers: Record<string, string> } | { ok: false; error: NetErrorCode }) => {
      const tid = this.h.after(delayMs, () => {
        this.netTimers.delete(id);
        this.netPending.delete(id); // an aborted request's timer was cancelled at abort time, so it never fires
        if (this.netPending.size === 0) { this.netCapNoticed = false; this.netRefused = 0; }
        // A stop, disconnect or reconnect (gen bump) aborts what was pending: the firmware sees an error, never stale data.
        const out = g !== this.gen ? { ok: false as const, error: 'no-network' as const } : resolve();
        this.h.emit({ kind: 'net-done', result: { id, tMs: this.h.now(), simulated: true, ...out } });
      });
      this.netTimers.set(id, tid);
    };
    // Over the cap: refuse immediately and loudly. Nothing is retained for a refused call - no pending
    // record and no timer - so a request flood stays bounded at MAX_PENDING_NET records and timers.
    // The notice is emitted once per cap episode, not once per refused call.
    if (this.netPending.size >= MAX_PENDING_NET) {
      if (!this.netCapNoticed) {
        this.netCapNoticed = true;
        this.notice(`network request cap ${MAX_PENDING_NET} reached: refusing new requests until pending ones complete`);
      }
      this.netRefused++;
      throw new Error(`network request cap ${MAX_PENDING_NET} reached: request refused, nothing retained`);
    }
    this.netPending.add(id);
    if ((req.scheme ?? 'http') !== 'http') {
      this.notice(`TLS is not simulated: ${req.scheme}://${req.host} refused`);
      finish(0, () => ({ ok: false, error: 'tls' }));
      return id;
    }
    if (!this.online()) { finish(0, () => ({ ok: false, error: 'no-network' })); return id; }
    if (this.resolve(req.host) === null) { finish(0, () => ({ ok: false, error: 'dns' })); return id; }
    const h = this.hostByName(req.host)!;
    const recorded = this.httpPhase1(req.method, req.host, req.path, { body: req.body, headers: req.headers });
    finish(h.latencyMs ?? 50, () => ({ ok: true, ...this.httpPhase2(h, recorded) }));
    return id;
  }
  /** Requests refused at the cap in the current cap episode (resets when pending drains). One notice per episode; this counter keeps the flood visible. */
  netRefusedCount(): number { return this.netRefused; }
  /** Test-only: retained net-timer MAP entries (id -> timer). Must be 0 after every completion and every abort;
   *  the scheduler cleaning its own array does NOT clean this map, so only this getter catches a missing delete. */
  netTimerCount(): number { return this.netTimers.size; }
  /** Complete every pending request with an error NOW (stop, disconnect, reconnect): no ghost result at the
   *  scheduled time, capacity frees immediately, and the late timer is suppressed by the netPending.delete guard. */
  private abortPendingNet() {
    if (this.netPending.size === 0) return;
    const ids = [...this.netPending];
    for (const id of ids) {
      const tid = this.netTimers.get(id);
      if (tid !== undefined) this.h.cancel(tid); // the timer and its closure are gone, not just suppressed
      this.netTimers.delete(id);
    }
    this.netPending.clear();
    this.netCapNoticed = false;
    this.netRefused = 0;
    for (const id of ids) this.h.emit({ kind: 'net-done', result: { id, tMs: this.h.now(), simulated: true, ok: false, error: 'no-network' } });
  }
  ntp(host: string): number | null {
    if (!this.online()) return null;
    const h = this.hostByName(host);
    if (!h || h.ntpEpoch === undefined) return null;
    this.h.packet('tx', 'ntp', `NTP request ${host}`);
    this.h.packet('rx', 'ntp', `NTP reply ${h.ntpEpoch}`);
    return h.ntpEpoch;
  }
}

class BleApi {
  private role: BleRole = 'off';
  private scanning = false;
  private discovered: BleAdvReport[] = [];
  private conn = new Set<string>();
  private subs = new Set<string>();
  private chars = new Map<string, GattCharacteristic>();
  private pkts: PacketLogEntry[] = [];
  private scanGen = 0;
  constructor(private h: Host, private sc: RadioScenario) {}
  log(e: PacketLogEntry) { if (e.proto.startsWith('ble')) { this.pkts.push(e); if (this.pkts.length > MAX_PACKETS) this.pkts.splice(0, this.pkts.length - MAX_PACKETS); } }
  packets(): PacketLogEntry[] { return [...this.pkts]; }
  state(): BleState {
    return { role: this.role, scanning: this.scanning, advertising: false, discovered: this.discovered.map(d => ({ ...d })), connected: [...this.conn], accuracy: 'generic-model' };
  }
  private emitState() { this.h.emit({ kind: 'ble-state', state: this.state(), tMs: this.h.now() }); }
  private periph(addr: string): VirtualBlePeripheral | undefined { return this.sc.ble?.peripherals.find(p => p.address === addr); }
  private key(a: string, u: string) { return `${a}/${u}`; }
  init(role: BleRole = 'central') { this.role = role; this.emitState(); }
  startScan() {
    if (this.role !== 'central') return;
    this.scanning = true; const g = ++this.scanGen; this.discovered = [];
    this.emitState();
    (this.sc.ble?.peripherals ?? []).forEach((p, i) => {
      this.h.after(100 * (i + 1), () => {
        if (!this.scanning || g !== this.scanGen) return;
        const adv: BleAdvReport = { address: p.address, name: p.name, rssi: p.rssi, serviceUuids: p.services.map(s => s.uuid), connectable: p.connectable !== false };
        this.discovered.push(adv);
        this.h.packet('rx', 'ble-ll', `ADV_IND ${p.name}`, { address: p.address, rssi: p.rssi });
        this.h.emit({ kind: 'ble-adv', adv, tMs: this.h.now() });
      });
    });
  }
  stopScan() { this.scanning = false; this.scanGen++; this.emitState(); }
  connect(addr: string): boolean {
    const p = this.periph(addr);
    if (this.role !== 'central' || !p || p.connectable === false) return false;
    this.h.packet('tx', 'ble-ll', `CONNECT_IND ${addr}`);
    this.conn.add(addr);
    for (const s of p.services) for (const c of s.characteristics) this.chars.set(this.key(addr, c.uuid), { ...c, value: [...c.value] });
    this.h.emit({ kind: 'ble-connected', address: addr, tMs: this.h.now() });
    this.emitState();
    return true;
  }
  disconnect(addr: string) {
    if (!this.conn.delete(addr)) return;
    this.h.packet('tx', 'ble-ll', `LL_TERMINATE_IND ${addr}`);
    for (const k of [...this.subs]) if (k.startsWith(addr + '/')) this.subs.delete(k);
    this.h.emit({ kind: 'ble-disconnected', address: addr, reason: 0x16, tMs: this.h.now() });
    this.emitState();
  }
  private ch(addr: string, uuid: string) { return this.conn.has(addr) ? this.chars.get(this.key(addr, uuid)) : undefined; }
  read(addr: string, uuid: string): number[] | null {
    const c = this.ch(addr, uuid);
    if (!c || !c.props.read) return null;
    this.h.packet('tx', 'ble-att', `ATT read ${uuid}`);
    this.h.packet('rx', 'ble-att', `ATT read response ${uuid}`, { value: [...c.value] });
    return [...c.value];
  }
  write(addr: string, uuid: string, value: number[]): boolean {
    const c = this.ch(addr, uuid);
    if (!c || !c.props.write) return false;
    c.value = [...value];
    this.h.packet('tx', 'ble-att', `ATT write ${uuid}`, { value: [...value] });
    this.h.emit({ kind: 'ble-write', address: addr, charUuid: uuid, value: [...value], tMs: this.h.now() });
    return true;
  }
  subscribe(addr: string, uuid: string): boolean {
    const c = this.ch(addr, uuid);
    if (!c || !c.props.notify) return false;
    this.subs.add(this.key(addr, uuid));
    this.h.packet('tx', 'ble-att', `ATT write CCCD ${uuid} (enable notify)`);
    return true;
  }
  /** Scenario hook: the virtual peripheral pushes a notification. Only delivered when subscribed. */
  simulateNotify(addr: string, uuid: string, value: number[]) {
    const c = this.ch(addr, uuid);
    if (!c || !this.subs.has(this.key(addr, uuid))) return;
    c.value = [...value];
    this.h.packet('rx', 'ble-att', `ATT notification ${uuid}`, { value: [...value] });
    this.h.emit({ kind: 'ble-notify', address: addr, charUuid: uuid, value: [...value], tMs: this.h.now() });
  }
}
