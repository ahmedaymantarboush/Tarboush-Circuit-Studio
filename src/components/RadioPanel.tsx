import React, { useEffect, useReducer, useState } from 'react';
import { SIMULATED_LABEL, type BleState, type PacketLogEntry, type RadioListener, type WifiState } from '../simulation/radio/types';
import { makeRT, connLabel, reasonLabel, authLabel, protoLabel, signalLabel, type RKey } from '../services/radioStrings';

/** What the panel needs from the radio engine. The real RadioEngine class is expected to satisfy this. */
export interface RadioSource {
  subscribe(listener: RadioListener): () => void;
  wifi: { state(): WifiState; packets(): PacketLogEntry[] };
  ble: { state(): BleState };
}
interface Props { radio: RadioSource | null; onClose: () => void; lang?: string }

const ltr: React.CSSProperties = { direction: 'ltr', unicodeBidi: 'isolate', textAlign: 'start' };
const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBlockEnd: 10, color: 'var(--text-main)' };
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, margin: '4px 0' };
const cell: React.CSSProperties = { padding: '2px 6px', textAlign: 'start' };
const MAX_PACKETS = 200;
const MODE: Record<string, RKey> = { off: 'modeOff', sta: 'modeSta', ap: 'modeAp', apsta: 'modeApsta' };
const ROLE: Record<string, RKey> = { off: 'roleOff', central: 'roleCentral', peripheral: 'rolePeripheral' };

export const RadioPanel: React.FC<Props> = ({ radio, onClose, lang }) => {
  const t = makeRT(lang);
  const [tab, setTab] = useState<'wifi' | 'ble'>('wifi');
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => (radio ? radio.subscribe(() => bump()) : undefined), [radio]);
  const tabBtn = (k: 'wifi' | 'ble', label: string) => (
    <button role="tab" aria-selected={tab === k} className={tab === k ? 'btn btn-primary' : 'btn'} onClick={() => setTab(k)}>{label}</button>
  );
  const kv = (k: string, v: React.ReactNode) => (<div style={{ display: 'flex', gap: 8 }}><span style={{ ...muted, minWidth: 110 }}>{k}</span><span data-ltr style={ltr}>{v}</span></div>);

  const wifiView = () => {
    const w = radio!.wifi.state(); const all = radio!.wifi.packets(); const pk = all.slice(-MAX_PACKETS);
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
          <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
            {w.scan.map((n) => (
              <tr key={n.bssid} data-network={n.bssid}>
                <td style={{ ...cell, ...ltr }}>{n.hidden ? t('hidden') : n.ssid}</td>
                <td style={cell}>{t('channel')} <span style={ltr}>{n.channel}</span></td>
                <td style={cell}>{signalLabel(t, n.rssi)}</td>
                <td style={cell}>{authLabel(t, n.auth)}</td>
              </tr>))}
          </tbody></table>)}
      </section>
      <section style={card}>
        <strong>{t('packets')}</strong>
        {pk.length === 0 ? <p style={muted}>{t('noPackets')}</p> : (<>
          {all.length > MAX_PACKETS && <p style={muted}>{t('showLast', String(MAX_PACKETS))}</p>}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}><tbody>
            {pk.map((p) => (
              <tr key={p.seq} data-packet={p.seq} data-simulated-packet={String(p.simulated)}>
                <td style={{ ...cell, ...ltr }}>{p.tMs} ms</td>
                <td style={cell}>{p.dir === 'tx' ? t('sent') : t('received')}</td>
                <td style={cell}>{protoLabel(t, p.proto)}</td>
                <td style={{ ...cell, ...ltr }}>{p.summary}</td>
              </tr>))}
          </tbody></table></>)}
      </section>
    </>);
  };

  const bleView = () => {
    const b = radio!.ble.state();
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
            {lang === 'AR' && <strong>{t('simNote')} </strong>}<span style={ltr}><strong>{SIMULATED_LABEL}</strong></span>
          </div>
          {!radio ? <p>{t('noRadio')}</p> : (<>
            <div role="tablist" style={{ display: 'flex', gap: 6, marginBlockEnd: 10 }}>{tabBtn('wifi', t('tabWifi'))}{tabBtn('ble', t('tabBle'))}</div>
            {tab === 'wifi' ? wifiView() : bleView()}
          </>)}
        </div>
      </div>
    </div>
  );
};
