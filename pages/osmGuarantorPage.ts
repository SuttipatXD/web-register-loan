import { Page } from '@playwright/test';
import { OsmApplyPage } from './osmApplyPage';
import { OtpPage } from './otpPage';
import { SIT_OTP } from '../utils/constants';
import type { GuarantorInfo, LoanApplicationData } from '../utils/loan/types';

/**
 * "ยินยอมการค้ำประกัน" on Smart อสม.: the guarantor named on someone's application confirms it.
 * Menu button → phone + ID card → SMS OTP → contracts waiting → "กรอกข้อมูลผู้ค้ำประกัน" → personal
 * info → consent → details (the borrower's form without referrals) → documents → …
 * Verified live on SIT up to the details form, 15/12/2026; the rest is added as it is walked.
 */
export class OsmGuarantorPage extends OsmApplyPage {
  constructor(page: Page) {
    super(page);
  }

  /** Phone + ID → OTP → the list of contracts waiting for this guarantor. */
  async login(guarantor: GuarantorInfo, phone: string): Promise<void> {
    await this.page.goto(`${this.origin}/services/loan-guarantee/verify-account`, { waitUntil: 'domcontentloaded' });
    await this.typeInto('mobile_phone', phone);
    await this.typeInto('cusid_number', guarantor.idNumber);
    await this.page.locator('#verify-continue').click();
    await this.page.waitForURL(/loan-guarantee\/verify-otp/, { timeout: 30_000, waitUntil: 'domcontentloaded' });
    // One box per digit; the page moves on by itself on each key press (typing it in one go
    // lands every digit in the first box).
    await this.page.locator('#first').click();
    for (const digit of SIT_OTP) await this.page.keyboard.press(digit);
    await this.page.locator('#confirmOTP').click();
    await this.page.waitForURL(/loan-guarantee\/lists/, { timeout: 30_000, waitUntil: 'domcontentloaded' });
  }

  /** The contract list names each contract by number; opens this one's guarantor form. */
  async openContract(): Promise<string> {
    const contractNo = (await this.page.locator('body').innerText()).match(/เลขที่สัญญา\s*(\d+)/)?.[1] ?? '';
    await this.page.getByRole('link', { name: 'กรอกข้อมูลผู้ค้ำประกัน' }).first().click();
    await this.page.waitForURL(/register-guarantor/, { timeout: 30_000, waitUntil: 'domcontentloaded' });
    return contractNo;
  }

  /** Laser code, title, birthday and income (the rest comes from the contract); ends on the consent page. */
  async fillPersonalInfo(data: LoanApplicationData): Promise<void> {
    this.lenient = true;
    const p = data.personalInfo;
    const g = p.guarantor!;
    await this.setAll({
      cusLaserId: p.idLaserCode,
      cusTitle: g.titlePrefix,
      cusBirthday: g.dateOfBirth,
      cusIncomePerMonth: p.monthlyIncome,
    });
    await this.page.locator('#btn-check-dopa').dispatchEvent('click');
    await this.page.waitForURL(/\/loan\/consent/, { timeout: 60_000, waitUntil: 'domcontentloaded' });
  }

  async acceptConsent(): Promise<void> {
    await this.consentToAll();
    await this.page.waitForURL(/register-guarantor.*part=prefill/, { timeout: 60_000, waitUntil: 'domcontentloaded' });
  }

  /**
   * Contract preview ("ถัดไป") → [OTP] → done, as on the other sites: sometimes an OTP comes
   * between, sometimes not. Returns the text of the page it ends on.
   */
  async confirmToEnd(): Promise<string> {
    const otp = this.page.getByRole('textbox', { name: 'ใส่รหัส OTP' });
    await this.page.waitForURL(/loan-guarantee\/preview/, { timeout: 60_000, waitUntil: 'domcontentloaded' });
    const done = this.page.getByText(/บันทึก\s*ข้อมูลผู้ค้ำประกัน\s*สำเร็จ/).first();
    for (let step = 0; step < 6; step++) {
      if (await done.isVisible()) break;
      // After each press, wait for what comes next rather than a fixed time: the OTP is followed by the
      // contract preview once more ("ถัดไป"), the preview by the OTP box or the "saved" message.
      if (await otp.isVisible()) {
        await new OtpPage(this.page).enterCodeAndConfirm(SIT_OTP);
        await done.or(this.next()).first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
      } else if (/loan-guarantee\/preview/.test(this.page.url())) {
        await this.next().click();
        await done.or(otp).first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
      } else break;
    }
    return (await this.page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
  }
}
