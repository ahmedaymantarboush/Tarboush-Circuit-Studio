// The real App, in a browser-like DOM: a model reply that makes a custom part is applied through the panel, then the
// real Undo and Redo buttons are used. Only the network is faked (fetch), as the Gemini reply.
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { act } from 'react';
import App from '../App';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const reply = {
  message: 'Added a part.',
  operations: [{ type: 'create_component_definition', kind: 'amp-x', name: 'Amp Xyzzy', partNumber: 'a', category: 'Sensors', packageStyle: 'sensor-module', behavior: 'spi-device', pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }, { id: 'CLK', type: 'spi_sck' }] }],
};
const geminiOk = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }] }), { status: 200 });
const tick = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };

describe('real App: applying an AI part, then undo and redo', () => {
  it('Undo takes the custom part away again and Redo brings it back', async () => {
    localStorage.setItem('tcs.ai.settings.v1', JSON.stringify({ apiKey: 'test-key', model: 'gemini-2.5-flash', extraInstructions: '', temperature: 0.2 }));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => geminiOk());
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);
    window.location.hash = '';
    await act(async () => { root.render(React.createElement(App)); });
    try {
      const tab = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'AI Agent') as HTMLButtonElement;
      expect(tab, 'the AI Agent tab').toBeTruthy();
      await act(async () => { tab.click(); });
      const ta = [...container.querySelectorAll('textarea')].find((t) => /Ctrl\+Enter/.test(t.getAttribute('placeholder') ?? '')) as HTMLTextAreaElement;
      expect(ta, 'the AI panel must be on screen').toBeTruthy();
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      await act(async () => { setter.call(ta, 'add an amp part'); ta.dispatchEvent(new Event('input', { bubbles: true })); });
      const send = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Send') as HTMLButtonElement;
      await act(async () => { send.click(); });
      await tick(); await tick();
      expect(fetchSpy).toHaveBeenCalled();
      const apply = [...container.querySelectorAll('button')].find((b) => /^Apply \d+ change/.test(b.textContent?.trim() ?? '')) as HTMLButtonElement;
      expect(apply, 'the proposal must offer Apply').toBeTruthy();
      // The app saves its custom parts here after every change (the AI chat history is stored elsewhere).
      const stored = () => (localStorage.getItem('tarboush_custom_components_v1') ?? '').includes('amp-x');
      expect(stored(), 'not applied yet, so no part yet').toBe(false);
      await act(async () => { apply.click(); });
      await tick();
      const has = stored;
      expect(has(), 'part exists after apply').toBe(true);
      const undo = container.querySelector('button[title^="Undo"]') as HTMLButtonElement;
      const redo = container.querySelector('button[title^="Redo"]') as HTMLButtonElement;
      await act(async () => { undo.click(); }); await tick();
      expect(has(), 'part gone after undo').toBe(false);
      await act(async () => { redo.click(); }); await tick();
      expect(has(), 'part back after redo').toBe(true);
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
    }
  });
});
