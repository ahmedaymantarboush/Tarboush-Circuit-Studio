// The language control is a button now, so tests drive it the way a person does: press the button whose name says what
// the press will do, or open the caret and pick a language from the list it shows. Every lookup is by what is on screen
// or in the accessible name, and a missing control throws, so a test that uses these cannot pass with the control gone.
import { act } from 'react';

const buttons = (root: ParentNode) => Array.from(root.querySelectorAll('button'));
const settle = () => new Promise((r) => setTimeout(r, 5));

export const languageToggle = (root: ParentNode = document): HTMLButtonElement => {
  const b = buttons(root).find((x) => /^(Language:|اللغة:)/.test(x.getAttribute('aria-label') ?? ''));
  if (!b) throw new Error('no language control on screen');
  return b as HTMLButtonElement;
};

const menuButton = (root: ParentNode = document): HTMLButtonElement => {
  const b = buttons(root).find((x) => x.getAttribute('aria-haspopup') === 'menu');
  if (!b) throw new Error('no language menu button on screen');
  return b as HTMLButtonElement;
};

const menuItems = () => Array.from(document.querySelectorAll('[role="menuitem"]'));

const openMenu = async (root: ParentNode) => {
  if (menuItems().length > 0) return;
  await act(async () => { menuButton(root).click(); await settle(); });
  if (menuItems().length === 0) throw new Error('the language list did not open');
};

/** Press the one-press button: English <-> Arabic, whichever way it currently says it will go. */
export const pressLanguageToggle = async (root: ParentNode = document): Promise<void> => {
  await act(async () => { languageToggle(root).click(); await settle(); });
};

/** Open the caret and return what the list offers, as a person reads it. Leaves the list open. */
export const languageMenuItems = async (root: ParentNode = document): Promise<string[]> => {
  await openMenu(root);
  return menuItems().map((e) => e.textContent ?? '');
};

/** Open the caret and pick the entry whose text contains `text`. */
export const chooseLanguage = async (text: string, root: ParentNode = document): Promise<void> => {
  await openMenu(root);
  const item = menuItems().find((e) => (e.textContent ?? '').includes(text));
  if (!item) throw new Error(`the language list has no entry reading ${text}`);
  await act(async () => { (item as HTMLElement).click(); await settle(); });
};
