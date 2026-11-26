// First-run empty states of the Wi-Fi / Bluetooth panel say what to do next, in plain words (EN and Egyptian AR).
import { describe, it, expect } from 'vitest';
import { REN, RAR } from '../services/radioStrings';

describe('radio panel empty states tell the user the next step', () => {
  it('EN', () => {
    expect(REN.noRadio).toMatch(/Add an ESP32 board/);
    expect(REN.noRadio).toMatch(/Run/); expect(REN.noRadio).not.toMatch(/no simulated/);
    expect(REN.noNetworks).toMatch(/Run/);
    expect(REN.noPackets).toMatch(/connects to Wi-Fi/);
    expect(REN.noDevices).toMatch(/Bluetooth scan/);
  });
  it('AR is Arabic, gives the same next step, and has no stiff MSA words', () => {
    for (const k of ['noRadio', 'noNetworks', 'noPackets', 'noDevices'] as const) {
      expect(RAR[k]).toMatch(/[\u0600-\u06FF]/);
      expect(RAR[k]).not.toMatch(/لا يوجد|يرجى|حتى الآن/);
    }
    expect(RAR.noRadio).toContain('ESP32');
    expect(RAR.noNetworks).toContain('شغّل');
  });
});
