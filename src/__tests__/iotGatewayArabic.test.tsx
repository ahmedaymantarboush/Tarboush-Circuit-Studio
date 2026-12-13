// The IoT gateway dialog is opened from the toolbar during a demo, in whatever language the toolbar is in. The chrome
// speaks that language; the SSID, the broker URL, the topic, the payload, the board ids and the radio event the simulator
// wrote stay as the machine has them, because they are data a person typed or the simulation produced.
//
// Every Arabic case names a word the English table does not contain, so a line that goes back to an English literal kills
// the case that guards it.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { IotGatewayModal } from '../components/IotGatewayModal';
import type { ProtocolEvent, TcsBoard } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const board = { id: 'esp32-1', boardKind: 'esp32-s3' } as unknown as TcsBoard;
const radioEvent = { bus: 'WiFi', summary: 'STA connected to Tarboush-IoT-Lab' } as unknown as ProtocolEvent;

// The table wraps an interpolated value in isolate marks so it keeps its own direction inside an Arabic sentence. A case
// that wants to assert the whole rendered sentence has to strip them first; asserting the plain form is a string-matching
// artefact, not a defect in the table.
const strip = (s: string | null) => (s ?? '').replace(/[\u2066-\u2069]/g, '');

const mount = (boards: TcsBoard[], events: ProtocolEvent[], lang?: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(
    <IotGatewayModal boards={boards} protocolEvents={events} lang={lang} onClose={() => {}} />,
  ));
  return host;
};

describe('the IoT gateway dialog speaks the chosen language', () => {
  it('English chrome in EN', () => {
    const h = mount([board], [radioEvent]);
    expect(h.textContent).toContain('Pro Wi-Fi Access Points & Private MQTT IoT Gateway');
    expect(h.textContent).toContain('Virtual Wi-Fi Access Point');
    expect(h.textContent).toContain('Connected Boards (1)');
    expect(h.textContent).toContain('MQTT Broker Console');
    expect(h.textContent).toContain('Publish');
    expect(h.textContent).toContain('Latest Radio Event:');
  });

  it('Egyptian chrome in AR, with the network data kept as written', () => {
    const h = mount([board], [radioEvent], 'AR');
    expect(h.textContent).toContain('نقط وصول Wi-Fi احترافية وبوابة MQTT خاصة للـ IoT');
    expect(h.textContent).toContain('نقطة وصول Wi-Fi افتراضية');
    expect(strip(h.textContent)).toContain('البوردات المتوصلة (1)');
    expect(h.textContent).toContain('كونسول وسيط MQTT');
    expect(h.textContent).toContain('انشر');
    expect(h.textContent).toContain('آخر حدث راديو:');
    // the data stays: the SSID the person typed, the broker URL, the board id, the simulator's own event summary
    expect(h.textContent).toContain('Tarboush-IoT-Lab');
    const values = [...h.querySelectorAll('input')].map((i) => i.value);
    expect(values).toContain('Tarboush-IoT-Lab');
    expect(values).toContain('mqtt://broker.tarboush-sim.local:1883');
    expect(h.textContent).toContain('esp32-1');
    expect(h.textContent).toContain('STA connected to Tarboush-IoT-Lab');
    expect(h.textContent).not.toContain('MQTT Broker Console');
    expect(h.textContent).not.toContain('Publish');
  });

  it('MSA chrome in MSA', () => {
    const h = mount([board], [radioEvent], 'MSA');
    expect(h.textContent).toContain('طرفية وسيط MQTT');
    expect(h.textContent).toContain('نشر');
    expect(strip(h.textContent)).toContain('اللوحات المتصلة (1)');
    expect(h.textContent).not.toContain('MQTT Broker Console');
  });

  it('the empty-network sentence is Arabic in AR and English in EN', () => {
    const ar = mount([], [], 'AR');
    expect(ar.textContent).toContain('مفيش بورد موجود على الشبكة دي.');
    document.body.innerHTML = '';
    const en = mount([], []);
    expect(en.textContent).toContain('No board that exists is on this network.');
  });

  it('the two field placeholders are Arabic in AR and English in EN', () => {
    const ar = mount([board], [], 'AR');
    const arPlaceholders = [...ar.querySelectorAll('input')].map((i) => i.placeholder);
    expect(arPlaceholders).toContain('التوبيك');
    expect(arPlaceholders).toContain('الرسالة (JSON)');
    expect(arPlaceholders).not.toContain('Topic');
    document.body.innerHTML = '';
    const en = mount([board], []);
    const enPlaceholders = [...en.querySelectorAll('input')].map((i) => i.placeholder);
    expect(enPlaceholders).toContain('Topic');
    expect(enPlaceholders).toContain('JSON Payload');
  });

  it('an Arabic placeholder in a .mono field is marked for its own alignment, and an English one is not', () => {
    const ar = mount([board], [], 'AR');
    const arTopic = [...ar.querySelectorAll('input')].find((i) => i.placeholder === 'التوبيك');
    expect(arTopic?.className).toContain('ph-ar');
    document.body.innerHTML = '';
    const en = mount([board], []);
    const enTopic = [...en.querySelectorAll('input')].find((i) => i.placeholder === 'Topic');
    expect(enTopic?.className).not.toContain('ph-ar');
  });
});
