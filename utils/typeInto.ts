import { Locator } from '@playwright/test';

const digitsAndLetters = (s: string): string => s.replace(/[\s\-,/]/g, '');

/**
 * Enters `value` in one step (`fill`), which is much faster than typing key by key. Some inputs
 * format or mask what is typed (ID number "1-2345-…", amounts "10,000") or only react to key
 * presses; if the field does not end up holding `value` (ignoring those separators), it is
 * cleared and typed key by key as before, so a slower field still gets the right value.
 */
export async function typeInto(input: Locator, value: string): Promise<void> {
  await input.fill(value);
  if (digitsAndLetters(await input.inputValue()) === digitsAndLetters(value)) return;
  await input.fill('');
  await input.pressSequentially(value);
}
