import { Page, expect } from '@playwright/test';
import * as path from 'path';
import { BasePage } from './basePage';
import { DataConsentPage } from './dataConsentPage';
import { InsurancePage } from './insurancePage';
import { confirmOtpAndExpectSuccess } from '../utils/loan/commonSteps';
import { IMAGES_DIR } from '../utils/constants';
import { succeeds } from '../utils/wait';
import type { KycPhotos } from './documentUploadPage';
import type { LoanApplicationData } from '../utils/loan/types';

/** Entry of the Smart อสม. app on SIT; it needs no session (empty id/authorization/session is accepted). */
const OSM_ENTRY =
  process.env.OSM_URL || 'https://smartosm-sit.boontermeasycash.com:8443/services/loan?id=&authorization=&session=';

/** Smart อสม. wants at least 12 digits in the account number; the shared test account has 10. */
const OSM_MIN_ACCOUNT_DIGITS = 12;

/** The phone the form takes for the guarantor: it refuses the borrower's own number, so the last digit is bumped. */
export function osmGuarantorPhone(data: LoanApplicationData): string {
  const { primaryPhone, guarantor } = data.personalInfo;
  const phone = guarantor!.primaryPhone;
  return phone === primaryPhone ? phone.slice(0, -1) + String((Number(phone.slice(-1)) + 1) % 10) : phone;
}

/** The form's year selects hold the Christian year; the test data is in the Buddhist era. */
const toChristianYear = (buddhist: number): number => buddhist - 543;

/**
 * Smart อสม. loan application (a different web app from the register/<group> sites, same steps):
 * menu → product → terms → personal info + guarantor → consent → details → ID-card capture (the
 * camera is denied, so it moves on by itself) → attach ID card + selfie → insurance → OTP.
 * Verified live on SIT, 15/12/2026. Every step is reached by pressing the buttons on screen.
 */
export class OsmApplyPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  /** Origin of the Smart อสม. site. */
  protected get origin(): string {
    return new URL(OSM_ENTRY).origin;
  }

  // ---- generic form helpers (the form is one long page of plain inputs, ids = field names) -----

  /** Fills an input, picks a select option (by value, else the first real one) or ticks a box/radio. */
  /** The guarantor's form is the borrower's without some sections: fields it lacks are skipped. */
  protected lenient = false;

  protected async set(id: string, value?: string): Promise<void> {
    await this.dismissNotice();
    if (this.lenient && !(await this.page.locator(`#${id}`).count())) return;
    const radio = value ? this.page.locator(`input[type="radio"][name="${id}"][value="${value}"]`) : null;
    if (radio && (await radio.count())) {
      await radio.first().evaluate((box) => (box as HTMLInputElement).click());
      return;
    }
    const el = this.page.locator(`#${id}`).first();
    const kind = await el.evaluate((e) =>
      e.tagName === 'SELECT' ? 'select' : e.tagName === 'INPUT' ? (e as HTMLInputElement).type : 'other',
    );
    // The guarantor's form hides the sections it does not ask for.
    if (this.lenient && kind !== 'checkbox' && kind !== 'radio' && !(await el.isVisible())) return;
    if (kind === 'select') {
      // Prefilled from the contract (the guarantor's form) or locked: leave it as it is.
      if ((await el.isDisabled()) || (this.lenient && (await el.inputValue()))) return;
      // A list with one real option (e.g. the bank, fixed to BAAC) is already chosen; a cascading
      // list (district after province) fills in a moment after its parent.
      const choices = () => el.locator('option:not([value=""])').count();
      await expect.poll(choices, { timeout: 20_000, message: `ช่อง #${id} ไม่มีตัวเลือกให้เลือก` }).toBeGreaterThan(0);
      if ((await el.locator('option').count()) === 1) return;
      if (value && (await el.locator(`option[value="${value}"]`).count())) await el.selectOption(value);
      else await el.selectOption({ index: 1 });
    } else if (kind === 'checkbox' || kind === 'radio') {
      // These boxes are styled over; a script click toggles them exactly like a tap does.
      await el.evaluate((box) => {
        const input = box as HTMLInputElement;
        if (!input.checked) input.click();
      });
    } else if (/Birthday$/.test(id)) {
      await this.setDate(id, value ?? '');
    } else {
      await this.typeInto(id, value ?? '');
    }
  }

  /**
   * The birthday is a date picker that falls back to today when typed into or closed; give it the
   * date the way it takes one (its own "update"), else set the field and let the page know.
   */
  protected async setDate(id: string, value: string): Promise<void> {
    await this.page.locator(`#${id}`).evaluate((input, v) => {
      const field = input as HTMLInputElement;
      const $ = (window as unknown as { jQuery?: (e: Element) => { datepicker?: (...a: unknown[]) => void } }).jQuery;
      const picker = $ ? $(field) : undefined;
      if (picker?.datepicker) picker.datepicker('update', v);
      field.value = v;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  }

  /**
   * Types like a person: masked fields (laser code, birthday picker) ignore a plain fill() and
   * reformat or reset it. If the field still does not hold the value, it is set directly.
   */
  protected async typeInto(id: string, value: string): Promise<void> {
    const el = this.page.locator(`#${id}`).first();
    // Read-only fields (a picker fills them in) can only be set by the page's own script.
    const typable = !(await el.evaluate((input) => (input as HTMLInputElement).readOnly));
    if (typable) {
      // Typing key by key is slow over ~40 fields; set the value in one go and fall back to typing
      // only where the field's own script reformats it (the laser code mask AA2-2222222-22).
      await el.fill(value);
      if ((await el.inputValue()).replace(/-/g, '') !== value) {
        await el.fill('');
        await el.pressSequentially(value);
      }
    }
    if ((await el.inputValue()).replace(/-/g, '') !== value) {
      // a mask may add dashes; anything else is set directly
      await el.evaluate((input, v) => {
        const field = input as HTMLInputElement;
        field.value = v;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    }
    // A date picker opened by the field stays over the inputs below until it is closed.
    await el.press('Escape');
    await el.blur();
  }

  /** "เพื่อการสมัครที่สมบูรณ์ กรุณาแจ้งผู้ค้ำประกัน…" pops up while the guarantor is typed; it blocks the page. */
  protected async dismissNotice(): Promise<boolean> {
    const acknowledge = this.page.getByRole('button', { name: 'รับทราบ' });
    if (!(await acknowledge.isVisible())) return false;
    await acknowledge.click();
    await acknowledge.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
    return true;
  }

  protected async setAll(fields: Record<string, string | undefined>): Promise<void> {
    for (const [id, value] of Object.entries(fields)) await this.set(id, value);
  }

  protected next() {
    return this.page.getByRole('button', { name: 'ถัดไป', exact: true }).filter({ visible: true }).first();
  }

  // ---- steps -------------------------------------------------------------------------------

  /** Menu → "สุขใจ ทวีคูณ" → terms page. */
  async openTerms(): Promise<void> {
    // The menu's banners come from the BO and take 5-7 s each; waiting for them ("load") cost ~10 s
    // per case, so wait only for the page itself. The links are waited for by the clicks.
    const ready = { waitUntil: 'domcontentloaded' as const };
    await this.page.goto(OSM_ENTRY, ready);
    await this.page.locator('a[href*="choose-installment"]').first().click();
    await this.page.waitForURL(/choose-installment/, ready);
    await this.page.locator('a[href*="/installment/condition"]').first().click();
    await this.page.waitForURL(/\/installment\/condition/, ready);
    await this.page.getByText('ยอมรับ เงื่อนไขและข้อตกลง').click();
    await this.next().click();
    await this.page.waitForURL(/register-installmentSukjai/, { waitUntil: 'domcontentloaded' });
  }

  /** Part 1: income, borrower, guarantor (required for ทวีคูณ). Ends at the PDPA consent page. */
  async fillPersonalInfo(data: LoanApplicationData): Promise<void> {
    const p = data.personalInfo;
    const g = p.guarantor!;
    await this.setAll({
      cusIncomePerMonth: p.monthlyIncome,
      cusIdNumber: p.idNumber,
      cusLaserId: p.idLaserCode,
      cusTitle: p.titlePrefix,
      cusFirstName: p.firstname,
      cusLastName: p.surname,
      cusBirthday: p.dateOfBirth,
      cusMobile: p.primaryPhone,
      guarantorIdNumber: g.idNumber,
      guarantorTitle: g.titlePrefix,
      guarantorFirstName: g.firstname,
      guarantorLastName: g.surname,
      guarantorBirthday: g.dateOfBirth,
      guarantorProvince: '1',
      // The form refuses a guarantor with the borrower's own number.
      guarantorMobile: osmGuarantorPhone(data),
      guarantorCareer: undefined,
      guarantorOfficeYear: String(toChristianYear(2550)),
      guarantorOfficeMonth: '1',
    });
    // dispatchEvent: the dialog that opens right away would make a normal click retry against it.
    await this.page.locator('#btn-check-dopa').dispatchEvent('click');
    // "เพื่อการสมัครที่สมบูรณ์ กรุณาแจ้งผู้ค้ำประกัน…"
    await succeeds(this.page.getByRole('button', { name: 'รับทราบ' }).waitFor({ state: 'visible', timeout: 15_000 }));
    await this.dismissNotice();
    await this.page.waitForURL(/\/loan\/consent/, { timeout: 60_000, waitUntil: 'domcontentloaded' });
  }


  async acceptConsent(): Promise<void> {
    await new DataConsentPage(this.page).acceptAllAndContinue();
    await this.page.waitForURL(/register-installmentSukjai.*part=prefill/, { timeout: 60_000, waitUntil: 'domcontentloaded' });
  }

  /** Part 2: address, work, income, bank, referrals, contact and consents. */
  async fillDetails(data: LoanApplicationData, { guarantor = false } = {}): Promise<void> {
    this.lenient = guarantor;
    const d = data.applicationDetails;
    const [r1, r2, r3] = [d.reference1, d.reference2, d.reference3];
    const fields: Record<string, string | undefined> = {
      recommend_channel: undefined,
      objective_other: 'withdraw_amount',
      cusProvince: '1',
      cusAmphur: undefined,
      cusDistrict: undefined,
      cusAddress: d.homeAddress.houseNumber,
      address_check: undefined,
      cusOccupation: undefined,
      cusOfficename: undefined,
      cusPosition: 'อสม.',
      cusOfficeProvince: '1',
      cusOfficeAmphur: undefined,
      cusOfficeDistrict: undefined,
      cusOfficeAddress: d.homeAddress.houseNumber,
      type_osm: undefined,
      nomore: undefined,
      cusIncome: data.personalInfo.monthlyIncome,
      side_job: 'เงินเดือน',
      bank_id_income: '5',
      side_income: '2000',
      amount_dsr: '0',
      amount_deduct: d.monthlyDebtDeduction,
      cusOfficeYear: String(toChristianYear(2550)),
      cusOfficeMonth: '1',
      is_report_submitted_latest_month_yes: undefined,
      bank_id: '5',
      payee_number: d.bankAccountNumber.padEnd(OSM_MIN_ACCOUNT_DIGITS, '0'),
      payee_branch: d.bankBranch,
      payee_name: `${data.personalInfo.firstname} ${data.personalInfo.surname}`,
      referFirstName: r1.firstname,
      referLastName: r1.lastname,
      referMobile: r1.phone,
      referRelationship: 'father',
      refer2FirstName: r2.firstname,
      refer2LastName: r2.lastname,
      refer2Mobile: r2.phone,
      refer3FirstName: r3.firstname,
      refer3LastName: r3.lastname,
      refer3Mobile: r3.phone,
      is_consent_refer2: undefined,
      cusReceivingnews: 'homeregister',
      contact_time: '08.00-10.00',
      confirm_6: undefined,
      confirm_2: undefined,
      confirm_3: undefined,
      confirm_4: undefined,
      confirm_stamp: undefined,
    };
    // The guarantor's account name is filled in from the contract.
    if (guarantor) delete fields.payee_name;
    await this.setAll(fields);
    // "Same as the house-registration address" copies the district a moment after the list loads;
    // when it lags the form still says the district is missing, so make the two match.
    await this.page.evaluate(async () => {
      const home = document.getElementById('cusDistrict') as HTMLSelectElement | null;
      const now = document.getElementById('currentDistrict') as HTMLSelectElement | null;
      if (!home || !now || !home.value) return;
      for (let i = 0; i < 20 && !now.querySelector(`option[value="${home.value}"]`); i++) {
        await new Promise((r) => setTimeout(r, 500));
      }
      if (now.value !== home.value) {
        now.value = home.value;
        now.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    // The credit amount comes from a calculator that is not on this page: set it directly.
    await this.page.evaluate((amount) => {
      const input = document.getElementById('amount_request') as HTMLInputElement | null;
      if (input) {
        input.value = amount;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, data.desiredCreditAmount);
  }

  /** "ถัดไป" (#btnGo) → "ท่านรับสาย…" confirmation → "ถัดไป" → ID-card capture. */
  async submitApplication(): Promise<void> {
    await this.page.locator('#btnGo').click();
    // It goes straight to the ID-card capture; if a confirmation ("ท่านรับสาย…") comes first, its
    // own "ถัดไป" is pressed.
    const confirm = this.page.locator('button:not(#btnGo):not([disabled])').filter({ hasText: /^\s*ถัดไป\s*$/ });
    await expect
      .poll(
        async () => {
          if (/capture-idcard/.test(this.page.url())) return true;
          if (await confirm.first().isVisible()) await confirm.first().click({ timeout: 3_000 }).catch(() => {});
          return false;
        },
        { timeout: 60_000, message: 'ส่งใบสมัครแล้วไม่ไปหน้าถ่ายบัตร' },
      )
      .toBe(true);
  }

  /**
   * The live camera is denied in the test browser; pressing "เริ่มถ่ายภาพ" again after the
   * "ไม่สามารถทำรายการได้" popup moves on to the upload page (twice on SIT).
   */
  async skipCamera(): Promise<void> {
    const start = this.page.getByRole('button', { name: 'เริ่มถ่ายภาพ' });
    const ok = this.page.getByRole('button', { name: 'ตกลง' });
    for (let attempt = 0; attempt < 6 && !/attach-document/.test(this.page.url()); attempt++) {
      if (await start.isVisible()) await start.click();
      if (await succeeds(ok.waitFor({ state: 'visible', timeout: 3_000 }))) await ok.click();
      await this.page.waitForTimeout(500);
    }
    await this.page.waitForURL(/attach-document/, { timeout: 15_000, waitUntil: 'domcontentloaded' });
  }

  /** ID card + selfie (the passbook is optional), then "ถัดไป" once the checks pass. */
  async attachPhotos(photos: Required<KycPhotos>): Promise<void> {
    const resolve = (file: string) => path.resolve(IMAGES_DIR, file);
    const faceChecked = this.page.waitForResponse((r) => /check-face-compare/.test(r.url()), { timeout: 60_000 });
    await this.page.locator('#id_card_picture').setInputFiles(resolve(photos.idCard));
    await this.page.waitForResponse((r) => /ocr-idcard/.test(r.url()), { timeout: 60_000 });
    await this.page.locator('#take_id_card_picture').setInputFiles(resolve(photos.selfie));
    await faceChecked;
    // "ถัดไป" turns on a few seconds after "ตรวจสอบข้อมูลสำเร็จ".
    await this.page.locator('#btn-submit-pic1').click({ timeout: 60_000 });
  }

  /** Insurance page of the insurer, then the same ending as every loan: OTP → contract → result. */
  async confirmInsuranceAndOtp(): Promise<void> {
    await new InsurancePage(this.page).confirmInsurance();
    await confirmOtpAndExpectSuccess(this.page);
  }
}
