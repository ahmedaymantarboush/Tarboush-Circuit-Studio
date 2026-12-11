// The Share dialog says exactly what a link does, in the approved words. A
// copy change that widens or narrows the promise has to fail here first.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ShareEmbedModal } from '../components/EditorExtraModals';
import { ENGINE_TEXT } from '../components/EmulationBadge';
import { normalizeTcsProject } from '../services/exportService';
import { SHARE_LINK_SENTENCE } from '../services/shareLink';

/**
 * Pinned literal, typed here on purpose. Comparing the dialog against the
 * constant would only prove the dialog renders whatever the constant says, so a
 * widened promise in the constant would pass. This string is the approved
 * wording; changing it is a decision, not a refactor.
 */
const APPROVED =
  "The link opens this circuit and its source in any browser, with nothing installed. On ESP32 the browser runs the project's source through the source interpreter, which is the name the chip shows; an ESP32 project that carries an uploaded image runs that image on the browser's limited built-in executor instead; building real ESP32 firmware needs the desktop app.";

/**
 * Claims that were in the tree at some point and are false for most boards:
 * compiled images run in the browser for AVR, RP2040, STM32 and RISC-V, so
 * anything that puts all firmware on the desktop overclaims, and anything that
 * says the link runs firmware overpromises.
 */
const FORBIDDEN = [
  /compiled firmware/i,
  /runs the firmware/i,
  /browser cannot build one/i,
  /download the app/i,
  /where the engine executes it/i,
];
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const project = normalizeTcsProject({
  format: 'tarboush-project',
  version: 1,
  name: 'copy-check',
  boards: [{ id: 'b1', boardKind: 'esp32-c3', activeFileGroupId: 'g1', languageMode: 'espidf', serialBaudRate: 115200 }],
  fileGroups: { g1: [{ name: 'main.c', content: 'int main(void){return 0;}\n', language: 'c' }] },
  components: [],
  wires: [],
  activeBoardId: 'b1',
}).project;

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

describe('Share dialog wording', () => {
  it('shows the approved sentence, and nothing else about firmware', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(<ShareEmbedModal project={project} onDownloadTcs={() => {}} onClose={() => {}} />);
      await new Promise((r) => setTimeout(r, 60));
    });
    const text = host.textContent ?? '';
    expect(text).toContain(APPROVED);
    // The constant and the approved wording are the same words, so neither can
    // drift from the other without this failing.
    expect(SHARE_LINK_SENTENCE).toBe(APPROVED);
    // The approved sentence is the only thing the dialog says about firmware:
    // the word appears twice in it, so it must appear exactly twice on screen.
    expect(count(text, 'firmware')).toBe(count(APPROVED, 'firmware'));
    for (const bad of FORBIDDEN) expect(text).not.toMatch(bad);
    // The .tcs download is legitimate and stays: a copy test that failed here
    // would be aimed at the panel rather than at the sentence.
    expect(text).toContain('.tcs');
    expect(text).toMatch(/Download/i);
  });

  it('pins the chip label exact text and couples the sentence to it', () => {
    // Two facts in one case, deliberately. The label's exact text is pinned, so
    // renaming the chip is a decision rather than a refactor; and the sentence
    // must carry that label, because it says "which is the name the chip shows".
    // Compared without case there, because the sentence runs the name inside a
    // clause while the chip renders it as a label.
    expect(ENGINE_TEXT.EN.interpreter).toBe('Source interpreter');
    expect(SHARE_LINK_SENTENCE.toLowerCase()).toContain(ENGINE_TEXT.EN.interpreter.toLowerCase());
    // The other chip the sentence names: a project that carries an image runs it
    // on this one, so it gets the same treatment.
    expect(ENGINE_TEXT.EN['generic-hex']).toBe('Limited built-in executor');
    expect(SHARE_LINK_SENTENCE.toLowerCase()).toContain(ENGINE_TEXT.EN['generic-hex'].toLowerCase());
  });

  it('scopes the image clause to ESP32, so an AVR or Pico board is not told it runs on the limited executor', () => {
    // Measured runner table, 2026-12-11: arduino-nano runs Avr8HexRunner, rp2040-pico runs Rp2040HexRunner,
    // stm32f103-bluepill runs Stm32F1Runner. Those boards execute an uploaded image on a real emulator, so a clause
    // with no subject would tell an AVR user the opposite. The clause has to name the family it is about, and this
    // fails if the subject is dropped again.
    expect(SHARE_LINK_SENTENCE).toContain('an ESP32 project that carries an uploaded image');
    expect(SHARE_LINK_SENTENCE).not.toMatch(/(?:^|; )a project that carries an uploaded image/);
  });

  it('keeps the old claim out of the whole source tree, not just this dialog', () => {
    // The false sentence lived in this dialog and then in a comment; it is a
    // claim about boards, so it must not come back anywhere in the app.
    const roots = [join(process.cwd(), 'src')];
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) files.push(p);
      }
    };
    for (const r of roots) walk(r);
    expect(files.length).toBeGreaterThan(100);
    // This file names the claim in its pattern, so it is the one file exempt.
    const offenders = files.filter(
      (f) => !f.endsWith('shareDialogCopy.test.tsx') && /Compiled firmware runs in the desktop app|browser cannot build one, so a shared circuit|A browser cannot build firmware\. AVR, RP2040/i.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
