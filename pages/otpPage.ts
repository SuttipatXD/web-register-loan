import { Page, Locator, Response, expect, test } from '@playwright/test';
import { BasePage } from './basePage';

/**
 * SMS OTP verification page (/register/moih/otp) shown after declining/accepting insurance.
 * Sends a real SMS to the primary phone number — only use with a phone number you can actually
 * read the OTP from. Structure not fully confirmed live yet: tries a single combined-code input
 * first (common pattern: maxlength=6, numeric), falling back to one input per digit.
 */
export class OtpPage extends BasePage {
  readonly singleCodeInput: Locator;
  readonly perDigitInputs: Locator;
  readonly confirmButton: Locator;

  constructor(page: Page) {
    super(page);
    this.singleCodeInput = page.locator('input[maxlength="6"], input[maxlength="6"][inputmode="numeric"]').first();
    this.perDigitInputs = page.locator('input[maxlength="1"]');
    this.confirmButton = page.getByRole('button', { name: /ยืนยัน OTP/ });
  }

  /**
   * Types the code and confirms. The page can ignore a code typed before its own script is ready
   * (the button then stays disabled, or a click does nothing), so: wait for the reference line
   * ("Ref : …") that shows the page is ready, check the button really turned on, and if the page
   * has not moved on a few seconds after the click, type and press again (up to 3 times).
   */
  async enterCodeAndConfirm(code: string): Promise<void> {
    // Verified live: a single "ใส่รหัส OTP" textbox, and the "ยืนยัน OTP" button stays disabled
    // until it has a value.
    const input = this.page.getByRole('textbox', { name: 'ใส่รหัส OTP' });
    await input.waitFor({ state: 'visible', timeout: 30000 });
    await this.page.getByText(/Ref\s*:/).first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    // Smart อสม. gives the button an id; the role+name works on the other sites.
    const button = this.page.locator('#nextStep').or(this.confirmButton).first();

    // What the server answered after each press, so a page that does not move on shows why.
    const answers: string[] = [];
    const record = (r: Response) => {
      const type = r.request().resourceType();
      if (type !== 'xhr' && type !== 'fetch') return;
      const where = new URL(r.url()).pathname;
      r.text()
        .then((body) => answers.push(`${r.status()} ${where} ${body.replace(/\s+/g, ' ').slice(0, 160)}`))
        .catch(() => answers.push(`${r.status()} ${where}`));
    };
    this.page.on('response', record);
    try {
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (!(await input.isVisible())) return; // an earlier click went through, just slowly
        await input.fill('');
        await input.pressSequentially(code);
        const enabled = await expect(button).toBeEnabled({ timeout: 5000 }).then(() => true, () => false);
        if (!enabled) {
          answers.push(`ครั้งที่ ${attempt}: ปุ่มยืนยันไม่เปิด`);
          continue;
        }
        await button.click();
        if (await input.waitFor({ state: 'hidden', timeout: 15000 }).then(() => true, () => false)) {
          if (attempt > 1) test.info().annotations.push({ type: 'OTP ต้องกดซ้ำ', description: `ผ่านในครั้งที่ ${attempt} | ${answers.join(' || ')}` });
          return;
        }
        answers.push(`ครั้งที่ ${attempt}: กดแล้วหน้าไม่ไปต่อ`);
      }
      throw new Error(`OTP: กรอกรหัสและกดยืนยันแล้ว 3 ครั้ง หน้ายังไม่ไปต่อ | ${answers.join(' || ')}`.slice(0, 1500));
    } finally {
      this.page.off('response', record);
    }
  }
}
