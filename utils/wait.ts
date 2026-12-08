import { Page } from '@playwright/test';

/** True if the wait resolves, false if it rejects (usually a timeout). */
export function succeeds(wait: Promise<unknown>): Promise<boolean> {
  return wait.then(() => true, () => false);
}

/** Checks `condition` every `interval` ms until it holds; false if `timeout` passes first. */
export async function pollUntil(
  page: Page,
  condition: () => Promise<boolean>,
  timeout: number,
  interval = 300,
): Promise<boolean> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await condition()) return true;
    await page.waitForTimeout(interval);
  }
  return false;
}
