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
   * ("Ref : …", on some pages "REF : …") that shows the page is ready, check the button really turned on, and if the page
   * has not moved on a few seconds after the click, type and press again (up to 3 times).
   */
  async enterCodeAndConfirm(code: string): Promise<void> {
    // Verified live: a single "ใส่รหัส OTP" textbox, and the "ยืนยัน OTP" button stays disabled
    // until it has a value.
    const input = this.page.getByRole('textbox', { name: 'ใส่รหัส OTP' });
    await input.waitFor({ state: 'visible', timeout: 30000 });
    await this.page.getByText(/Ref\s*:/i).first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    // Smart อสม. gives the button an id; the role+name works on the other sites.
    const button = this.page.locator('#nextStep').or(this.confirmButton).first();

    // What the server answered after each press, so a page that does not move on shows why.
    const answers: string[] = [];
    // Set when the server refuses the code ("ยืนยัน OTP ไม่สำเร็จ"): the page then keeps the button off.
    let refused = false;
    const record = (r: Response) => {
      const type = r.request().resourceType();
      if (type !== 'xhr' && type !== 'fetch') return;
      const where = new URL(r.url()).pathname;
      r.text()
        .then((body) => {
          if (/confirm-otp/.test(where) && /"status"\s*:\s*false/.test(body)) refused = true;
          answers.push(`${r.status()} ${where} ${body.replace(/\s+/g, ' ').slice(0, 160)}`);
        })
        .catch(() => answers.push(`${r.status()} ${where}`));
    };
    this.page.on('response', record);
    try {
      // Seen on every application (15/12/2026): the first code typed does not turn the button on,
      // the second does, and the server then answers "ยืนยัน OTP สำเร็จ". So a short check per try
      // (2 s, not 5 s) and up to 4 tries, with the box focused first like a tap would.
      let reloads = 0;
      for (let attempt = 1; attempt <= 4; attempt++) {
        // Refused once (seen when tests run in parallel; every test applies with the same phone), the
        // page never turns the button on again. Opening it again gives this application a new OTP,
        // which the server then accepts: done at most twice, and noted in the report.
        if (refused && reloads < 2) {
          reloads++;
          refused = false;
          test.info().annotations.push({ type: 'OTP ถูกปฏิเสธ → เปิดหน้า OTP ใหม่', description: `ครั้งที่ ${reloads} | ${answers.slice(-2).join(' || ')}` });
          await this.page.reload({ waitUntil: 'domcontentloaded' });
          await input.waitFor({ state: 'visible', timeout: 30000 });
          attempt = 1;
        }
        if (!(await input.isVisible())) return; // an earlier click went through, just slowly
        await input.click();
        await input.fill('');
        await input.pressSequentially(code);
        const enabled = await expect(button).toBeEnabled({ timeout: 2000 }).then(() => true, () => false);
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
        // Let the server's answer arrive before deciding whether to open the page again.
        await this.page.waitForTimeout(500);
      }
      throw new Error(`OTP: กรอกรหัสและกดยืนยันแล้ว 4 ครั้ง หน้ายังไม่ไปต่อ | ${answers.join(' || ')}`.slice(0, 1500));
    } finally {
      this.page.off('response', record);
    }
  }
}
