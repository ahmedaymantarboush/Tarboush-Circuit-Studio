// First-run empty states of the Wi-Fi / Bluetooth panel say what to do next, in plain words (EN and Egyptian AR).
import { describe, it, expect } from 'vitest';
import { REN, RAR } from '../services/radioStrings';

describe('radio panel empty states tell the user the next step', () => {
  it('EN', () => {
    expect(REN.noNetworks).toMatch(/Run/);
    expect(REN.noPackets).toMatch(/connects to Wi-Fi/);
    expect(REN.noDevices).toMatch(/Bluetooth scan/);
  });
  it('AR is Arabic, gives the same next step, and has no stiff MSA words', () => {
    for (const k of ['noNetworks', 'noPackets', 'noDevices'] as const) {
      expect(RAR[k]).toMatch(/[\u0600-\u06FF]/);
      expect(RAR[k]).not.toMatch(/لا يوجد|يرجى|حتى الآن/);
    }
    expect(RAR.noNetworks).toContain('شغّل');
  });
});
