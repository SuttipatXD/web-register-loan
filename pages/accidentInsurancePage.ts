import { Page, Locator, Request, Response } from '@playwright/test';
import { BasePage } from './basePage';
import { PersonalInfoPage } from './personalInfoPage';
import { OtpPage } from './otpPage';

const MONTH_ABBR_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** Applicant for the free accident insurance (CR IT-SV-20260925-03, Flow ประกัน TQM). */
export interface AccidentInsuranceApplicant {
  idNumber: string;
  /** Without a title prefix — the form says "ไม่ต้องใส่คำนำหน้าชื่อ". */
  firstname: string;
  surname: string;
  /** Buddhist-era date, format 'DD/MM/YYYY'. */
  dateOfBirth: string;
  primaryPhone: string;
  /** "ระบุ ชื่อสังกัด/ตำบล/อำเภอ" (สังกัดกรมปกครอง/ศูนย์ อปพร.). */
  affiliation: string;
}

/**
 * Free accident-insurance sign-up (insurer: Generali, broker: TQM), opened from the group's
 * landing-page menu "accident-insurance". Lives under /portal/<group>/ (not /register/<group>/):
 *   /accident-insurance            intro: banners + "สมัครง่ายใน 3 ขั้นตอน" + "ยืนยันรับสิทธิ์ฟรีทันที"
 *   /accident-insurance/register   personal info + affiliation + consent (รับสิทธิ์ / ไม่รับสิทธิ์)
 *   /accident-insurance/otp        SMS OTP (POST /api/otp/send, page "accident_insurance")
 *   /accident-insurance/success    "ท่านจะได้รับ SMS ยืนยันการรับสิทธิ์ ..."
 * Verified live on SIT (ddpm, moih), 01/12/2026. The "รับรหัส OTP" button is always enabled;
 * the form validates on click instead.
 */
export class AccidentInsurancePage extends BasePage {
  readonly startButton: Locator;
  readonly idNumberInput: Locator;
  readonly firstnameInput: Locator;
  readonly surnameInput: Locator;
  readonly birthdayInput: Locator;
  readonly primaryPhoneInput: Locator;
  readonly affiliationInput: Locator;
  readonly acceptConsentRadio: Locator;
  readonly declineConsentRadio: Locator;
  readonly requestOtpButton: Locator;
  readonly confirmButton: Locator;
  readonly resendOtpButton: Locator;
  readonly requiredFieldErrors: Locator;
  readonly consentRequiredError: Locator;
  readonly successHeading: Locator;

  constructor(page: Page) {
    super(page);
    this.startButton = page.getByRole('link', { name: 'ยืนยันรับสิทธิ์ฟรีทันที' });
    this.idNumberInput = page.locator('#id_number');
    this.firstnameInput = page.locator('#first_name');
    this.surnameInput = page.locator('#last_name');
    this.birthdayInput = page.locator('#birthday');
    this.primaryPhoneInput = page.locator('#mobile');
    this.affiliationInput = page.locator('#affiliation');
    this.acceptConsentRadio = page.getByRole('radio', { name: 'รับสิทธิ์', exact: true });
    this.declineConsentRadio = page.getByRole('radio', { name: 'ไม่รับสิทธิ์', exact: true });
    this.requestOtpButton = page.getByRole('button', { name: 'รับรหัส OTP' });
    this.confirmButton = page.getByRole('button', { name: 'ยืนยัน OTP' });
    this.resendOtpButton = page.getByRole('button', { name: /ส่งหมายเลข OTP อีกครั้ง/ });
    this.requiredFieldErrors = page.getByText('กรุณากรอกข้อมูลให้ครบถ้วน');
    this.consentRequiredError = page.getByText('กรุณายอมรับข้อตกลง');
    this.successHeading = page.getByRole('heading', { name: /ท่านจะได้รับ SMS ยืนยันการรับสิทธิ์/ });
  }

  /** /portal/<group>/accident-insurance<path>, from the group's /register/<group> base URL. */
  portalUrl(path = ''): string {
    const url = new URL(this.baseURL);
    url.pathname = url.pathname.replace(/\/register\//, '/portal/').replace(/\/$/, '') + '/accident-insurance' + path;
    return url.toString();
  }

  async gotoIntro(): Promise<void> {
    await this.page.goto(this.portalUrl(), { waitUntil: 'networkidle' });
  }

  async startRegistration(): Promise<void> {
    await this.startButton.click();
    await this.page.waitForURL('**/accident-insurance/register');
  }

  async fill(applicant: AccidentInsuranceApplicant): Promise<void> {
    await this.idNumberInput.pressSequentially(applicant.idNumber);
    await this.firstnameInput.pressSequentially(applicant.firstname);
    await this.surnameInput.pressSequentially(applicant.surname);
    // Same calendar dialog component as the loan application's birthday field.
    await new PersonalInfoPage(this.page).fillBirthday(applicant.dateOfBirth, this.birthdayInput);
    await this.primaryPhoneInput.pressSequentially(applicant.primaryPhone);
    await this.affiliationInput.pressSequentially(applicant.affiliation);
  }

  /** Fills the form and picks "รับสิทธิ์" — the usual start of every sign-up test. */
  async fillAndAccept(applicant: AccidentInsuranceApplicant): Promise<void> {
    await this.fill(applicant);
    await this.chooseConsent(true);
  }

  /**
   * "ไม่ทราบวันที่ และ เดือนเกิด": tick it (by its label), then the calendar is a decade-paged year
   * picker; the field then reads '--/--/<year>'.
   */
  async fillBirthYearOnly(buddhistYear: number): Promise<void> {
    await this.page.getByText('ไม่ทราบวันที่ และ เดือนเกิด').click();
    await this.pickBirthYear(buddhistYear);
  }

  /**
   * "ไม่ทราบวันที่เกิด อย่างเดียว": tick it, then the calendar opens on a month grid; its year
   * header switches to the year picker, and picking a year returns to the months.
   */
  async fillBirthMonthYear(month: number, buddhistYear: number): Promise<void> {
    await this.page.getByText('ไม่ทราบวันที่เกิด อย่างเดียว').click();
    const dialog = await this.pickBirthYear(buddhistYear, true);
    await dialog.getByRole('button', { name: MONTH_ABBR_TH[month - 1], exact: true }).click();
  }

  private async pickBirthYear(buddhistYear: number, fromMonthView = false): Promise<Locator> {
    await this.birthdayInput.click();
    const dialog = this.page.getByRole('dialog', { name: 'เลือกวันเกิด' });
    await dialog.waitFor({ state: 'visible' });
    if (fromMonthView) {
      await dialog.getByRole('button', { name: /^\d{4}$/ }).click();
    }
    const yearButton = dialog.getByRole('button', { name: String(buddhistYear), exact: true });
    for (let i = 0; i < 20 && !(await yearButton.isVisible()); i++) {
      const [from] = (await dialog.getByRole('button', { name: /^\d{4}-\d{4}$/ }).innerText()).split('-');
      await dialog.getByRole('button', { name: buddhistYear < parseInt(from, 10) ? 'ก่อนหน้า' : 'ถัดไป' }).click();
    }
    await yearButton.click();
    return dialog;
  }

  /** The radio inputs ignore direct clicks (styled labels on top), so click the label text. */
  async chooseConsent(accept: boolean): Promise<void> {
    await this.page.getByText(accept ? 'รับสิทธิ์' : 'ไม่รับสิทธิ์', { exact: true }).click();
  }

  /** Clicks "รับรหัส OTP" and waits for the OTP page. Sends a real SMS to the applicant's phone. */
  async requestOtp(): Promise<void> {
    await this.requestOtpButton.click();
    await this.page.waitForURL('**/accident-insurance/otp');
  }

  /**
   * Enters the OTP, clicks "ยืนยัน OTP" and returns the POST /api/accident-insurance/confirm response
   * (200 + {registered, already_registered} on success, 422 for a wrong/expired code).
   * SIT throttles confirms (429 "Too Many Attempts") when several land within a short time — e.g.
   * tests confirming in parallel — so on a 429 this waits out the throttle once and clicks again.
   */
  async submitOtp(code: string): Promise<Response> {
    const isConfirm = (r: Response) =>
      r.request().method() === 'POST' && r.url().includes('/api/accident-insurance/confirm');
    let response = this.page.waitForResponse(isConfirm);
    await new OtpPage(this.page).enterCodeAndConfirm(code);
    let result = await response;
    if (result.status() === 429) {
      await this.page.waitForTimeout(61_000);
      // The page clears the code after a failed confirm, which disables "ยืนยัน OTP" again.
      await this.page.getByRole('textbox', { name: 'ใส่รหัส OTP' }).fill(code);
      response = this.page.waitForResponse(isConfirm);
      await this.confirmButton.click();
      result = await response;
    }
    return result;
  }

  /**
   * Enters the OTP and waits for the success page. Returns the POST /api/accident-insurance/confirm
   * request, which carries the registered data (incl. is_consent_pdpa) for the test to check.
   */
  async confirmOtp(code: string): Promise<Request> {
    const response = await this.submitOtp(code);
    await this.page.waitForURL('**/accident-insurance/success');
    return response.request();
  }
}
