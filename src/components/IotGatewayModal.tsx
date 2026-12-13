import React, { useState } from 'react';
import { Radio, Send, Wifi, X } from 'lucide-react';
import type { ProtocolEvent, TcsBoard } from '../types/circuit';
import { makePK } from '../services/modalStrings';
import { isAr } from '../services/uiLang';

interface Props {
  boards: TcsBoard[];
  protocolEvents: ProtocolEvent[];
  lang?: string;
  onClose: () => void;
}

export const IotGatewayModal: React.FC<Props> = ({ boards, protocolEvents, lang, onClose }) => {
  const pk = makePK(lang);
  // A .mono field is left-to-right for its value; the Arabic placeholder still reads right to left (see .mono.ph-ar).
  const mono = `input mono${isAr(lang) ? ' ph-ar' : ''}`;
  const [ssid, setSsid] = useState('Tarboush-IoT-Lab');
  const [broker, setBroker] = useState('mqtt://broker.tarboush-sim.local:1883');
  const [topic, setTopic] = useState('tarboush/esp32/cmd');
  const [payload, setPayload] = useState('{"led": "toggle", "sampleRateMs": 500}');
  const [mqttLog, setMqttLog] = useState<Array<{ dir: 'PUB' | 'SUB'; topic: string; payload: string; ts: string }>>([
    { dir: 'SUB', topic: 'sensors/room1', payload: '{"temp": 24.5, "humidity": 52}', ts: 'Connected' },
  ]);

  const wifiEvents = protocolEvents.filter((e) => e.bus === 'WiFi' || e.bus === 'NFC');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Wifi size={17} color="#FF9852" />
            {pk('iotTitle')}
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> {pk('pkClose')}
          </button>
        </div>

        <div className="modal-body resp-modal-split">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 9, padding: 10 }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>{pk('iotAp')}</div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>{pk('iotSsid')}</label>
              <input className="input" value={ssid} onChange={(e) => setSsid(e.target.value)} />
              <label style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8, display: 'block' }}>{pk('iotEndpoint')}</label>
              <input className="input mono" value={broker} onChange={(e) => setBroker(e.target.value)} />
            </div>

            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 9, padding: 10 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>{pk('iotBoards', boards.length)}</div>
              {boards.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {pk('iotNoBoards')}
                </div>
              )}
              {boards.map((b, idx) => (
                <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0' }}>
                  <span>{b.id} ({b.boardKind})</span>
                  <span className="mono" style={{ color: 'var(--syn-ok)' }}>192.168.4.{10 + idx}</span>
                </div>
              ))}
              {wifiEvents.length > 0 && (
                <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>
                  {pk('iotLatestEvent')}<b>{wifiEvents[0].summary}</b>
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Radio size={15} color="#4ade80" /> {pk('iotBroker')}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input className={mono} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={pk('iotTopic')} />
              <button
                className="btn btn-primary"
                onClick={() =>
                  setMqttLog((l) => [
                    { dir: 'PUB', topic, payload, ts: new Date().toLocaleTimeString() },
                    ...l,
                  ])
                }
              >
                <Send size={13} /> {pk('iotPublish')}
              </button>
            </div>
            <input className={mono} value={payload} onChange={(e) => setPayload(e.target.value)} placeholder={pk('iotPayload')} />
            <div
              className="mono"
              style={{
                flex: 1,
                minHeight: 170,
                maxHeight: 230,
                overflowY: 'auto',
                background: 'var(--code-bg)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: 8,
                fontSize: 11.5,
              }}
            >
              {mqttLog.map((m, i) => (
                <div key={i} style={{ padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <span className={`chip ${m.dir === 'PUB' ? 'chip-amber' : 'chip-green'}`} style={{ marginRight: 6 }}>
                    {m.dir}
                  </span>
                  <b style={{ color: 'var(--accent-text)' }}>{m.topic}</b> → {m.payload}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
