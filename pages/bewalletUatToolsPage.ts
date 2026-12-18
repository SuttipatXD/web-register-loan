import { Page, Locator, expect } from '@playwright/test';
import { succeeds } from '../utils/wait';

export type BewalletBank = 'BAAC' | 'KTB';

/**
 * BeWallet's UAT member tool (https://uat-bo.be-wallet.com/uat-tools): creates a test member (KYC
 * completed) and "binds" a mock bank account to it, which also notifies Loan SIT. Needs no login.
 *
 * The member is found by its ID-card number, so the number typed here must be the one the loan
 * application uses.
 */
export class BewalletUatToolsPage {
  readonly url = process.env.BEWALLET_UAT_TOOLS_URL || 'https://uat-bo.be-wallet.com/uat-tools';
  readonly idInput: Locator;
  readonly phoneInput: Locator;
  readonly createButton: Locator;
  readonly bankSelect: Locator;
  readonly addBankButton: Locator;
  readonly status: Locator;

  constructor(private readonly page: Page) {
    this.idInput = page.locator('#personal-id');
    this.phoneInput = page.locator('#mobile-phone');
    this.createButton = page.locator('#create-member');
    this.bankSelect = page.locator('#bank-name');
    this.addBankButton = page.locator('#bank-form button[type="submit"]');
    this.status = page.locator('#status');
  }

  async open(): Promise<void> {
    await this.page.goto(this.url, { waitUntil: 'load' });
    await this.page.locator('#create-menu').click();
  }

  /** Creates the member with this ID and name (name omitted: the tool's random one). Returns the Member ID shown. */
  async createMember(idNumber: string, name?: { firstname: string; surname: string }, phone?: string): Promise<string> {
    await this.idInput.fill(idNumber);
    if (name) {
      await this.page.locator('#first-name').fill(name.firstname);
      await this.page.locator('#last-name').fill(name.surname);
    }
    // The tool answers 409 "เบอร์โทรหรือเลขบัตรประชาชนที่กรอกมีในระบบแล้ว" when the phone it makes up
    // itself is already taken (seen: 3 cases of 10 in one run). So the phone is given here, random, and
    // a 409 is tried again with another phone; the ID number stays (the application uses it).
    const randomPhone = () => `0${[6, 8, 9][Math.floor(Math.random() * 3)]}${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    // Every answer of the tool is kept: a slow one (over 10 s) still counts when it arrives after the
    // button was pressed again. Without this the press again got 409 "มีในระบบแล้ว" for the member the
    // slow press had just made, 5 times over (seen: TC_018-01).
    const answers: import('@playwright/test').Response[] = [];
    const listen = (r: import('@playwright/test').Response) => {
      if (/\/uat-tools\/members$/.test(r.url()) && r.request().method() === 'POST') answers.push(r);
    };
    const createdAnswer = () => answers.find((r) => r.ok());
    this.page.on('response', listen);
    let refused = '';
    let pressedAgainAfterSilence = false;
    try {
      for (let attempt = 0; attempt < 5 && !createdAnswer(); attempt++) {
        await this.closeMessageDialog();
        await this.phoneInput.fill(phone ?? randomPhone());
        const before = answers.length;
        await this.createButton.click();
        const answered = await expect.poll(() => answers.length > before || !!createdAnswer(), { timeout: 10_000 }).toBe(true).then(() => true, () => false);
        if (!answered) {
          // No answer yet: a click before the page's script is ready is sometimes lost. Press again.
          pressedAgainAfterSilence = true;
          continue;
        }
        const last = answers[answers.length - 1];
        if (last.status() === 409 && !createdAnswer()) {
          refused = (await last.text().catch(() => '')).replace(/\d{10,13}/g, '[เลข]').slice(0, 200);
          await this.closeMessageDialog(5_000);
          // After a press that got no answer, a 409 most likely means that press made the member late.
          if (pressedAgainAfterSilence && (await succeeds(expect.poll(() => !!createdAnswer(), { timeout: 20_000 }).toBe(true)))) break;
          if (phone) break;
        }
      }
      // One more chance for a slow answer to the presses already made.
      if (!createdAnswer()) await succeeds(expect.poll(() => !!createdAnswer(), { timeout: 20_000 }).toBe(true));
    } finally {
      this.page.off('response', listen);
    }
    const created = createdAnswer();
    if (!created) throw new Error(`สร้างสมาชิกใน uat-tools ไม่ได้หลังลอง 5 ครั้ง ${refused || '(ไม่มีคำตอบ)'}`);
    await this.closeMessageDialog(3_000);
    return (await this.memberIdText()) ?? '';
  }

  /**
   * Binds one mock account of `bank` (BAAC 12 digits / KTB 10 digits, random). The tool answers with
   * the BeWallet side (`bank.status`, "LINKED" when bound) and what Loan said to the Confirm Debit it
   * sent (`loan.status` / `loan.message`; "UNKNOWN" before the contract exists). The tool also pops an
   * error-styled dialog for that Loan message, which would block the next click, so it is closed here.
   */
  async addBank(bank: BewalletBank): Promise<{ bankStatus: string; loanStatus: string; loanMessage: string }> {
    // A click right after the member is made is sometimes lost (seen: no request at all, 1 run in 3):
    // press again, up to 3 times, until the tool answers.
    let res = null;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      await this.closeMessageDialog();
      await this.bankSelect.selectOption(bank);
      const answered = this.page
        .waitForResponse((r) => /\/bank-accounts$/.test(r.url()) && r.request().method() === 'POST', { timeout: 10_000 })
        .catch(() => null);
      await this.addBankButton.click();
      res = await answered;
    }
    if (!res) throw new Error(`กดเพิ่มบัญชี ${bank} 3 ครั้งแล้ว หน้า uat-tools ไม่ตอบกลับ`);
    expect(res.ok(), `เพิ่มบัญชี ${bank} ไม่สำเร็จ (${res.status()})`).toBeTruthy();
    const body = (await res.json()) as { bank?: { status?: string }; loan?: { status?: string; message?: string } };
    expect(body.bank?.status, `บัญชี ${bank} ต้องขึ้นสถานะผูกแล้ว`).toBe('LINKED');
    // The dialog shows a moment after the answer (and not always), so wait a little for it.
    await this.closeMessageDialog(5_000);
    return { bankStatus: body.bank?.status ?? '', loanStatus: body.loan?.status ?? '', loanMessage: body.loan?.message ?? '' };
  }

  /**
   * The tool shows its answers in a dialog (#globalMessageDialog), an error-styled one for a refusal
   * such as 409 "phone already taken". Left open it lies over every button, so the next click times
   * out (seen: #create-member, 3 cases in 10). It is closed before each press and after each answer.
   */
  private async closeMessageDialog(waitMs = 0): Promise<void> {
    const ok = this.page.locator('#globalMessageDialogConfirm');
    const shown = waitMs
      ? await ok.waitFor({ state: 'visible', timeout: waitMs }).then(() => true, () => false)
      : await ok.isVisible();
    if (shown) await ok.click();
    await expect(this.page.locator('#globalMessageDialog.show')).toHaveCount(0);
    await expect(this.page.locator('.modal-backdrop')).toHaveCount(0);
  }

  /** Looks the member up on the "เช็คสมาชิกที่สมัครแล้ว" tab; true when it is found. */
  async memberExists(idNumber: string): Promise<boolean> {
    await this.page.locator('#search-menu').click();
    await this.page.locator('#search-identity').fill(idNumber);
    await this.page.locator('#search-form button[type="submit"]').click();
    await expect(this.status).not.toContainText('กำลัง', { timeout: 30_000 });
    return /พบสมาชิก/.test((await this.status.textContent()) ?? '');
  }

  private async memberIdText(): Promise<string | null> {
    const text = await this.page.locator('main').innerText();
    return text.match(/Member ID\s*(\d+)/)?.[1] ?? null;
  }
}
