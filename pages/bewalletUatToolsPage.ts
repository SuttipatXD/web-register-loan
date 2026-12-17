import { Page, Locator, expect } from '@playwright/test';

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
    let created = null;
    let refused = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      await this.phoneInput.fill(phone ?? randomPhone());
      // A click before the page's script is ready is sometimes lost (no request at all): press again.
      const answered = this.page
        .waitForResponse((r) => /\/uat-tools\/members$/.test(r.url()) && r.request().method() === 'POST', { timeout: 10_000 })
        .catch(() => null);
      await this.createButton.click();
      const res = await answered;
      if (!res) continue;
      if (res.status() === 409 && !phone) {
        refused = (await res.text().catch(() => '')).replace(/\d{10,13}/g, '[เลข]').slice(0, 200);
        continue;
      }
      created = res;
      break;
    }
    if (!created) throw new Error(`สร้างสมาชิกใน uat-tools ไม่ได้หลังลอง 5 ครั้ง ${refused}`);
    expect(created.ok(), 'สร้างสมาชิกใน uat-tools ไม่สำเร็จ').toBeTruthy();
    await expect(this.status).toContainText('สร้างสมาชิกสำเร็จ', { timeout: 60_000 });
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
    const dialogOk = this.page.locator('#globalMessageDialogConfirm'); // "ตกลง" only closes the error popup
    // The dialog shows a moment after the answer (and not always), so wait a little for it.
    if (await dialogOk.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) await dialogOk.click();
    await expect(this.page.locator('.modal-backdrop')).toHaveCount(0);
    await expect(this.page.locator('#globalMessageDialog.show')).toHaveCount(0);
    return { bankStatus: body.bank?.status ?? '', loanStatus: body.loan?.status ?? '', loanMessage: body.loan?.message ?? '' };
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
