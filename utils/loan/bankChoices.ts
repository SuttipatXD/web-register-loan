import { test, type Page } from '@playwright/test';

/**
 * Notes in the report the bank fields of the application form as they are about to be sent: which
 * bank each list shows (and whether the form offered only that one) and the account number and
 * branch typed. Answers "which bank did the case use" without replaying the video.
 */
export async function recordBankChoices(page: Page, who = 'ผู้กู้'): Promise<void> {
  const fields = await page
    .evaluate(() => {
      const visible = (e: Element) => !!(e as HTMLElement).offsetParent;
      const labelOf = (e: HTMLElement) => {
        const byFor = e.id ? document.querySelector(`label[for="${e.id}"]`) : null;
        const near = byFor ?? e.closest('.form-group, .mb-3, div')?.querySelector('label');
        return (near?.textContent ?? e.id).replace(/\*/g, '').replace(/\s+/g, ' ').trim();
      };
      return Array.from(document.querySelectorAll<HTMLSelectElement | HTMLInputElement>('select, input'))
        .filter((e) => visible(e) && /bank|payee/i.test(`${e.id} ${e.name}`) && e.type !== 'hidden')
        .map((e) => {
          if (e instanceof HTMLSelectElement) {
            const real = Array.from(e.options).filter((o) => o.value !== '');
            const shown = e.selectedOptions[0]?.textContent?.trim() || '(ยังไม่เลือก)';
            return `${labelOf(e)}: ${shown}${real.length === 1 ? ' [ฟอร์มมีตัวเลือกเดียว]' : ''}`;
          }
          return `${labelOf(e)}: ${e.value || '(ว่าง)'}`;
        });
    })
    .catch(() => [] as string[]);
  test.info().annotations.push({
    type: `ธนาคารในใบสมัคร (${who})`,
    description: fields.length ? fields.join(' | ') : 'ฟอร์มนี้ไม่มีช่องธนาคาร/บัญชี',
  });
}
