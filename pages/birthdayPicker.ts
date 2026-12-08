import { Page, Locator } from '@playwright/test';
import { MONTH_ABBR_TH } from '../utils/thaiDate';

/** The calendar dialog behind every birthday field (Buddhist-era years). */
export async function openBirthdayDialog(page: Page, input: Locator): Promise<Locator> {
  await input.click();
  const dialog = page.getByRole('dialog', { name: 'เลือกวันเกิด' });
  await dialog.waitFor({ state: 'visible' });
  return dialog;
}

export async function pickMonth(dialog: Locator, month: number): Promise<void> {
  await dialog.getByRole('button', { name: MONTH_ABBR_TH[month - 1], exact: true }).click();
}

/** Pages the decade-grouped year picker until `year` shows, then picks it. */
async function pickYear(dialog: Locator, year: number): Promise<void> {
  const yearButton = dialog.getByRole('button', { name: String(year), exact: true });
  for (let i = 0; i < 20 && !(await yearButton.isVisible()); i++) {
    const [from] = (await dialog.getByRole('button', { name: /^\d{4}-\d{4}$/ }).innerText()).split('-');
    await dialog.getByRole('button', { name: year < parseInt(from, 10) ? 'ก่อนหน้า' : 'ถัดไป' }).click();
  }
  await yearButton.click();
}

/**
 * "ไม่ทราบวันที่ และ เดือนเกิด": tick the checkbox (by its label — the input ignores direct
 * clicks), then the calendar is a decade-paged year picker; the field reads '--/--/<year>'.
 */
export async function pickBirthYearOnly(page: Page, input: Locator, year: number): Promise<void> {
  await page.getByText('ไม่ทราบวันที่ และ เดือนเกิด').click();
  await pickYear(await openBirthdayDialog(page, input), year);
}

/**
 * "ไม่ทราบวันที่เกิด อย่างเดียว (โปรดเลือกเดือนและปีเกิด)": tick the checkbox, then the calendar
 * opens on a month grid; clicking the year in its header switches to the year picker, and picking
 * a year returns to the month grid.
 */
export async function pickBirthMonthYear(page: Page, input: Locator, month: number, year: number): Promise<void> {
  await page.getByText('ไม่ทราบวันที่เกิด อย่างเดียว').click();
  const dialog = await openBirthdayDialog(page, input);
  await dialog.getByRole('button', { name: /^\d{4}$/ }).click();
  await pickYear(dialog, year);
  await pickMonth(dialog, month);
}
