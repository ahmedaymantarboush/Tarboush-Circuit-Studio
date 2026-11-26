import type { AiReply } from '../types';
import type { AiProvider, GenerateCall } from '../provider';

export type FakeStep = AiReply | ((call: GenerateCall) => AiReply);

/** Scripted provider for tests: replays the given replies in order and records every call (deep-copied). No network. */
export function createFakeProvider(script: FakeStep[]): AiProvider & { calls: GenerateCall[] } {
  const calls: GenerateCall[] = [];
  let i = 0;
  return {
    id: 'fake',
    calls,
    async generate(call) {
      calls.push(JSON.parse(JSON.stringify({ system: call.system, contents: call.contents, temperature: call.temperature, model: call.model })));
      if (i >= script.length) throw new Error(`Fake provider ran out of script after ${script.length} repl${script.length === 1 ? 'y' : 'ies'}.`);
      const step = script[i++];
      const reply = typeof step === 'function' ? step(call) : step;
      return { reply, raw: JSON.stringify(reply) };
    },
  };
}
