import React, { useEffect, useReducer, useState } from 'react';
import { SIMULATED_LABEL, type BleState, type PacketLogEntry, type RadioListener, type WifiState } from '../simulation/radio/types';
import { makeRT, connLabel, reasonLabel, authLabel, protoLabel, signalLabel, type RKey } from '../services/radioStrings';

/** What the panel needs from the radio engine. The real RadioEngine class is expected to satisfy this. */
export interface RadioSource {
  subscribe(listener: RadioListener): () => void;
  wifi: { state(): WifiState; packets(): PacketLogEntry[] };
  ble: { state(): BleState };
}
/** The part of a board definition the panel needs. `null` means the circuit has no board; `undefined` means the caller does not say. */
export interface RadioBoardInfo { name: string; kind?: string; hasWifi?: boolean; hasBle?: boolean }
/** Wi-Fi or Bluetooth hardware. The catalog flags are the source; a kind with "wifi" in it counts too, because the Uno R4 WiFi entry has no flags yet. */
export const boardHasRadio = (b: { kind?: string; hasWifi?: boolean; hasBle?: boolean }) => !!(b.hasWifi || b.hasBle || /wifi/i.test(b.kind ?? ''));
interface Props { radio: RadioSource; board?: RadioBoardInfo | null; onClose: () => void; lang?: string }

const ltr: React.CSSProperties = { direction: 'ltr', unicodeBidi: 'isolate', textAlign: 'start' };
const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBlockEnd: 10, color: 'var(--text-main)' };
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, margin: '4px 0' };
const rowStyle: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '2px 12px', padding: '4px 0', overflowWrap: 'anywhere', minWidth: 0 };
const MAX_PACKETS = 200;
const MODE: Record<string, RKey> = { off: 'modeOff', sta: 'modeSta', ap: 'modeAp', apsta: 'modeApsta' };
const ROLE: Record<string, RKey> = { off: 'roleOff', central: 'roleCentral', peripheral: 'rolePeripheral' };

export const RadioPanel: React.FC<Props> = ({ radio, board, onClose, lang }) => {
  const t = makeRT(lang);
  const [tab, setTab] = useState<'wifi' | 'ble'>('wifi');
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => radio.subscribe(() => bump()), [radio]);
  const tabBtn = (k: 'wifi' | 'ble', label: string) => (
    <button role="tab" aria-selected={tab === k} className={tab === k ? 'btn btn-primary' : 'btn'} onClick={() => setTab(k)}>{label}</button>
  );
  const kv = (k: string, v: React.ReactNode) => (<div style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '3px 0' }}><span style={{ ...muted, minWidth: 110 }}>{k}</span><span data-ltr style={ltr}>{v}</span></div>);

  const wifiView = () => {
    const w = radio.wifi.state(); const all = radio.wifi.packets(); const pk = all.slice(-MAX_PACKETS);
    return (<>
      <section style={card}>
        <strong>{t('status')}</strong>
        {kv(t('status'), connLabel(t, w.conn))}
        {kv(t('mode'), t(MODE[w.mode] ?? 'modeOff'))}
        {kv(t('network'), w.ssid ?? t('none'))}
        {kv(t('ip'), w.ip ?? t('none'))}
        {kv(t('gateway'), w.gateway ?? t('none'))}
        {kv(t('channel'), w.channel ?? t('none'))}
        {kv(t('signal'), signalLabel(t, w.rssi))}
        {kv(t('lastError'), reasonLabel(t, w.lastDisconnectReason))}
      </section>
      <section style={card}>
        <strong>{t('networks')}</strong>
        {w.scan.length === 0 ? <p style={muted}>{t('noNetworks')}</p> : (
          <div>
            {w.scan.map((n) => (
              <div key={n.bssid} data-network={n.bssid} style={rowStyle}>
                <span style={ltr}>{n.hidden ? t('hidden') : n.ssid}</span>
                <span>{t('channel')} <span style={ltr}>{n.channel}</span></span>
                <span>{signalLabel(t, n.rssi)}</span>
                <span>{authLabel(t, n.auth)}</span>
              </div>))}
          </div>)}
      </section>
      <section style={card}>
        <strong>{t('packets')}</strong>
        {pk.length === 0 ? <p style={muted}>{t('noPackets')}</p> : (<>
          {all.length > MAX_PACKETS && <p style={muted}>{t('showLast', String(MAX_PACKETS))}</p>}
          <div style={{ fontSize: 12 }}>
            {pk.map((p) => (
              <div key={p.seq} data-packet={p.seq} data-simulated-packet={String(p.simulated)} style={rowStyle}>
                <span style={ltr}>{p.tMs} ms</span>
                <span>{p.dir === 'tx' ? t('sent') : t('received')}</span>
                <span>{protoLabel(t, p.proto)}</span>
                <span style={ltr}>{p.summary}</span>
              </div>))}
          </div></>)}
      </section>
    </>);
  };

  const bleView = () => {
    const b = radio.ble.state();
    return (<>
      <p style={muted}>{t("bleNote")}</p>
      <section style={card}>
        {kv(t('role'), t(ROLE[b.role] ?? 'roleOff'))}
        {kv(t('scanning'), b.scanning ? t('yes') : t('no'))}
        {kv(t('advertising'), b.advertising ? t('yes') : t('no'))}
        <div data-connected style={{ display: 'flex', gap: 8 }}><span style={{ ...muted, minWidth: 110 }}>{t('connectedTo')}</span>
          <span style={ltr}>{b.connected.length ? b.connected.join(', ') : t('nobody')}</span></div>
      </section>
      <section style={card}>
        <strong>{t('devices')}</strong>
        {b.discovered.length === 0 ? <p style={muted}>{t('noDevices')}</p> : b.discovered.map((d) => (
          <div key={d.address} data-device={d.address} style={{ marginBlockStart: 6 }}>
            <span style={ltr}><b>{d.name ?? '?'}</b> {d.address}</span>
            <div style={muted}>{signalLabel(t, d.rssi)} · {d.connectable ? t('canConnect') : t('cannotConnect')}{d.serviceUuids.length > 0 && <> · {t('services')}: <span style={ltr}>{d.serviceUuids.join(', ')}</span></>}</div>
          </div>))}
      </section>
    </>);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-label={t('title')} style={{ maxWidth: 680, width: '96vw' }}>
        <div className="modal-header"><strong>{t('title')}</strong><button className="btn" onClick={onClose}>{t('close')}</button></div>
        <div className="modal-body" style={{ maxHeight: '75vh', overflow: 'auto' }} dir={lang === 'AR' ? 'rtl' : undefined}>
          <div data-simulated style={{ ...card, background: 'var(--chip-warn-bg, transparent)' }}>
            {lang === 'AR' && <strong style={{ display: 'block' }}>{t('simNote')}</strong>}<span style={{ ...ltr, ...(lang === 'AR' ? { display: 'block', marginBlockStart: 4, fontSize: 12 } : null) }}><strong>{SIMULATED_LABEL}</strong></span>
          </div>
          <p data-scope-note style={muted}>{t('scopeNote')}</p>
          {board === null ? <p>{t('noBoard')}</p> : board && !boardHasRadio(board) ? <p>{t('noBoardRadio', lang === 'AR' ? `\u2066${board.name}\u2069` : board.name)}</p> : (<>
            <div role="tablist" style={{ display: 'flex', gap: 6, marginBlockEnd: 10 }}>{tabBtn('wifi', t('tabWifi'))}{tabBtn('ble', t('tabBle'))}</div>
            {tab === 'wifi' ? wifiView() : bleView()}
          </>)}
        </div>
      </div>
    </div>
  );
};
