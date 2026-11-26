import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiAgentPanel } from '../components/AiAgentPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const project: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 't', boards: [], fileGroups: {}, components: [], wires: [], activeBoardId: '' };
const telemetry: any = { nodeVoltages: {}, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 };
function mount(messages: any[]) {
  const spy = vi.fn(); (Element.prototype as any).scrollIntoView = spy;
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  const set = vi.fn();
  act(() => root.render(<AiAgentPanel project={project} customComponents={[]} telemetry={telemetry} messages={messages} setMessages={set} onApply={() => {}} />));
  return { spy, root, host, set };
}

describe('AI panel does not scroll itself on first open', () => {
  it('with no messages, opening the panel leaves the top (settings button) in view', () => {
    const { spy } = mount([]);
    expect(spy).not.toHaveBeenCalled();
  });
  it('with messages it still scrolls to the newest one, without moving the whole page', () => {
    const { spy } = mount([{ role: 'user', content: 'hi' }]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ block: 'nearest' });
  });
});
