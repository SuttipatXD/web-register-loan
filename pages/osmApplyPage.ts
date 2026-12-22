import { Page, Response, expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BasePage } from './basePage';
import { DataConsentPage } from './dataConsentPage';
import { InsurancePage } from './insurancePage';
import { confirmOtpAndExpectSuccess } from '../utils/loan/commonSteps';
import { IMAGES_DIR } from '../utils/constants';
import { succeeds } from '../utils/wait';
import { recordBankChoices } from '../utils/loan/bankChoices';
import type { KycPhotos } from './documentUploadPage';
import type { LoanApplicationData } from '../utils/loan/types';

/** Entry of the Smart อสม. app on SIT; it needs no session (empty id/authorization/session is accepted). */
const OSM_ENTRY =
  process.env.OSM_URL || 'https://smartosm-sit.boontermeasycash.com:8443/services/loan?id=&authorization=&session=';

/** Smart อสม. wants at least 12 digits in the account number; the shared test account has 10. */
const OSM_MIN_ACCOUNT_DIGITS = 12;

/** "อาชีพผู้ค้ำประกัน": อสม. (the option's value is its label). */
const OSM_GUARANTOR_CAREER = 'อาสาสมัครสาธารณสุขประจำหมู่บ้าน (อสม./อสส.)';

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
export type OsmCashProduct = 'sukjai' | 'kasetsukjai' | 'landforcash' | 'rotleakngern';

/**
 * The cash loans of the app differ in how they are reached and in the pages in between; their form
 * (borrower + guarantor, then details) is the same one. Walked live on SIT 18/12/2026.
 */
const CASH_PRODUCTS: Record<OsmCashProduct, { banner: string; consent?: string; debtBurdenTable?: boolean }> = {
  // menu → choose-installment → condition → terms
  sukjai: { banner: 'choose-installment' },
  // menu → <slug>/consent (conditions with one checkbox) → form
  kasetsukjai: { banner: 'category_type=kasetsukjai', consent: 'kasetsukjai/consent' },
  // menu → land-for-cash/consent → debt-burden-table (example repayment table) → form
  landforcash: { banner: 'category_type=landforcash', consent: 'land-for-cash/consent', debtBurdenTable: true },
  // menu → rot-leak-ngern/consent → (example repayment table) → form
  rotleakngern: { banner: 'category_type=rotleakngern', consent: 'rot-leak-ngern/consent', debtBurdenTable: true },
};

/** The collateral fields of the land and car loans (selects take the first real option, cascades included). */
const randomDigits = (n: number): string => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

/**
 * A deed can back only one contract: reusing a number is refused ("ไม่สามารถใช้โฉนดนี้ได้ …จดจำนองกับสัญญาอื่นแล้ว"),
 * so every application gets new numbers.
 */
const collateralFields = (product: OsmCashProduct): Record<string, string | undefined> =>
  COLLATERAL_FIELDS[product]?.() ?? {};

const COLLATERAL_FIELDS: Partial<Record<OsmCashProduct, () => Record<string, string | undefined>>> = {
  landforcash: () => ({
    loansecured_type: undefined,
    deed_no: randomDigits(6),
    land_no: randomDigits(3),
    deed_province: '1',
    deed_amphur: undefined,
    deed_district: undefined,
    collateral_type: undefined,
    deed_address_no: '1',
    land_owner: undefined,
  }),
  rotleakngern: () => ({ car_type: undefined, car_brand: undefined, car_model: undefined, car_reg_yaer: undefined }),
};

export class OsmApplyPage extends BasePage {
  constructor(page: Page, protected readonly product: OsmCashProduct = 'sukjai') {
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
      // SIT fills in the ID's previous application. When that occupation has no workplace list (e.g. กำนัน) the
      // page hides this field and never shows it again, though it does load the new occupation's list and pick
      // its first entry (seen on TC_005-07, 22/12/2026). A person can only go on with that value, so do the same.
      if (id === 'cusOfficename' && !(await el.isVisible())) {
        await expect(el, 'ช่องชื่อสถานที่ทำงานถูกซ่อนและยังไม่มีค่า').not.toHaveValue('');
        test.info().annotations.push({ type: 'ช่องชื่อสถานที่ทำงานถูกซ่อน', description: `ใช้ค่าที่หน้าเว็บเลือกให้: ${await el.inputValue()}` });
        return;
      }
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
    if (this.product !== 'sukjai') return this.openOtherCashProduct();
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

  /** Menu → the product's conditions page → "ยอมรับเงื่อนไข" → (land: example repayment table) → the form. */
  protected async openOtherCashProduct(): Promise<void> {
    const ready = { waitUntil: 'domcontentloaded' as const };
    const { banner, consent, debtBurdenTable } = CASH_PRODUCTS[this.product];
    await this.page.goto(OSM_ENTRY, ready);
    await this.page.locator(`a[href*="${banner}"]`).first().click();
    // The page behind the banner has a banner of its own leading to the conditions.
    await this.page.locator(`a[href*="${consent}"]`).first().evaluate((a) => (a as HTMLElement).click());
    await this.page.waitForURL(new RegExp(consent!), ready);
    await this.page.locator('#condition').evaluate((box) => (box as HTMLInputElement).checked || (box as HTMLInputElement).click());
    await this.next().click();
    if (debtBurdenTable) {
      await this.page.locator('a[href*="register-installment"]').first().waitFor({ state: 'attached' });
      await this.page.locator('a[href*="register-installment"]').first().evaluate((a) => (a as HTMLElement).click());
    }
    await this.page.waitForURL(/register-installment/, ready);
  }

  /** Part 1: income, borrower, guarantor (required for ทวีคูณ). Ends at the PDPA consent page. */
  async fillPersonalInfo(data: LoanApplicationData): Promise<void> {
    const p = data.personalInfo;
    const g = p.guarantor!;
    // The land and car forms show no guarantor section (its inputs are on the page, hidden).
    // sukjai and kasetsukjai have it, but it only appears once the income is typed (the fields below follow that order,
    // and typing into a hidden field waits for it).
    const withGuarantor = this.product === 'sukjai' || this.product === 'kasetsukjai';
    const guarantorFields: Record<string, string | undefined> = withGuarantor
      ? {
          guarantorIdNumber: g.idNumber,
          guarantorTitle: g.titlePrefix,
          guarantorFirstName: g.firstname,
          guarantorLastName: g.surname,
          guarantorBirthday: g.dateOfBirth,
          guarantorProvince: '1',
          // The form refuses a guarantor with the borrower's own number.
          guarantorMobile: osmGuarantorPhone(data),
          guarantorCareer: OSM_GUARANTOR_CAREER,
          guarantorOfficeYear: String(toChristianYear(2550)),
          guarantorOfficeMonth: '1',
        }
      : {};
    // Land and car ask for the credit amount at the top of this part (the sukjai form does it later).
    const amount = this.product === 'landforcash' || this.product === 'rotleakngern' ? { amount_request: data.desiredCreditAmount } : {};
    await this.setAll({
      ...amount,
      cusIncomePerMonth: p.monthlyIncome,
      cusIdNumber: p.idNumber,
      cusLaserId: p.idLaserCode,
      cusTitle: p.titlePrefix,
      cusFirstName: p.firstname,
      cusLastName: p.surname,
      cusBirthday: p.dateOfBirth,
      cusMobile: p.primaryPhone,
      ...guarantorFields,
    });
    // dispatchEvent: the dialog that opens right away would make a normal click retry against it.
    await this.page.locator('#btn-check-dopa').dispatchEvent('click');
    // "เพื่อการสมัครที่สมบูรณ์ กรุณาแจ้งผู้ค้ำประกัน…"
    // It does not always come: the page may go straight on to the consent, so wait for whichever is first.
    await succeeds(
      Promise.race([
        this.page.getByRole('button', { name: 'รับทราบ' }).waitFor({ state: 'visible', timeout: 15_000 }),
        this.page.waitForURL(/\/loan\/consent/, { timeout: 15_000, waitUntil: 'domcontentloaded' }),
      ]),
    );
    await this.dismissNotice();
    // SIT checks the borrower against the อสม. register; a refusal stays on this page as a dialog.
    const refused = this.page.getByText(/ไม่สามารถตรวจสอบข้อมูล/).filter({ visible: true }).first();
    await Promise.race([
      this.page.waitForURL(/\/loan\/consent/, { timeout: 60_000, waitUntil: 'domcontentloaded' }),
      refused.waitFor({ state: 'visible', timeout: 60_000 }).then(async () => {
        throw new Error(`ระบบไม่ผ่านการตรวจสอบผู้สมัคร: "${(await refused.innerText()).trim()}"`);
      }),
    ]);
  }


  /**
   * Accepts the consent page once its loading cover is gone. "ถัดไป" there notes "consent given" in the
   * browser (sessionStorage afterConsent) and the next page opens part 2 only when it finds that note.
   * The page clears the note 1 s after opening, at the moment it lifts the cover (#loading), so a press
   * before that is lost and the form comes back at part 1, empty (seen on the land loan, 22/12/2026).
   */
  protected async consentToAll(): Promise<void> {
    if (await this.page.locator('#loading').count()) {
      await this.page.locator('#loading.d-none').waitFor({ state: 'attached', timeout: 30_000 });
    }
    await new DataConsentPage(this.page).acceptAllAndContinue();
  }

  async acceptConsent(): Promise<void> {
    await this.consentToAll();
    await this.page.waitForURL(/register-installment[A-Za-z]*.*part=prefill/, { timeout: 60_000, waitUntil: 'domcontentloaded' });
  }

  /** Part 2: address, work, income, bank, referrals, contact and consents. */
  async fillDetails(data: LoanApplicationData, { guarantor = false, optionalFields = false } = {}): Promise<void> {
    // `optionalFields`: skip fields the form does not have (the installment form differs a little).
    this.lenient = guarantor || optionalFields;
    const d = data.applicationDetails;
    const [r1, r2, r3] = [d.reference1, d.reference2, d.reference3];
    const fields: Record<string, string | undefined> = {
      recommend_channel: undefined,
      objective_other: 'withdraw_amount',
      ...collateralFields(this.product),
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
    await this.sendAndReachPhotos('#btnGo', /capture-idcard/, /^\s*ถัดไป\s*$/);
  }

  /**
   * Presses the send button, then presses the confirmation that may follow ("ท่านรับสาย…" → "ถัดไป"),
   * until the photo page opens. When SIT refuses the application (e.g. "ท่านทำรายการสำเร็จแล้ว
   * ไม่สามารถทำรายการใหม่ได้", "ไม่สามารถใช้โฉนดนี้ได้") it fails at once with SIT's own words
   * instead of waiting out the timeout.
   */
  protected async sendAndReachPhotos(sendButton: string, photoPage: RegExp, confirmText: RegExp): Promise<void> {
    let refusal: string | undefined;
    const listen = async (response: Response) => {
      if (response.request().method() !== 'POST' || !/\/api\/loan\/personal\/register-installment/.test(response.url())) return;
      const body = (await response.json().catch(() => ({}))) as { status?: string; errorDescription?: string };
      if (body.status === 'N') refusal = body.errorDescription || `ตอบกลับ ${response.status()}`;
    };
    this.page.on('response', listen);
    try {
      await recordBankChoices(this.page, this.lenient && this.constructor.name !== 'OsmApplyPage' ? 'ผู้ค้ำ' : 'ผู้กู้');
      await this.page.locator(sendButton).click();
      const confirm = this.page.locator(`button:not(${sendButton}):not([disabled])`).filter({ hasText: confirmText });
      const deadline = Date.now() + 60_000;
      while (!photoPage.test(this.page.url())) {
        if (refusal) throw new Error(`SIT ปฏิเสธใบสมัคร: ${refusal}`);
        if (Date.now() > deadline) throw new Error(`ส่งใบสมัครแล้วไม่ไปหน้าถ่ายบัตร${await this.formNotes()}`);
        if (await confirm.first().isVisible()) await confirm.first().click({ timeout: 3_000 }).catch(() => {});
        await this.page.waitForTimeout(500);
      }
    } finally {
      this.page.off('response', listen);
    }
  }

  /** The red "กรุณาระบุ…" notes the form still shows, to say why it did not move on. */
  protected async formNotes(): Promise<string> {
    const notes = await this.page
      .locator('.invalid-feedback, .text-danger, .error, label.error')
      .evaluateAll((els) =>
        els
          .filter((e) => (e as HTMLElement).offsetParent && /กรุณาระบุ|กรุณาเลือก|กรุณากรอก/.test(e.textContent ?? ''))
          .map((e) => (e.textContent ?? '').trim())
          .slice(0, 12),
      )
      .catch(() => [] as string[]);
    return notes.length ? ` | ช่องที่ฟอร์มยังขอ: ${notes.join(', ')}` : '';
  }

  // ---- installment loans (มือถือ / เครื่องใช้ไฟฟ้า), verified live on SIT 16/12/2026 ---------------

  /** Menu → conditions → "ตรวจสอบคุณสมบัติ" → PDPA consent → first product and first term offered. */
  async chooseInstallmentProduct(data: LoanApplicationData, category: 'mobile' | 'bnpl' | 'tgf'): Promise<void> {
    const i = data.personalInfo;
    const ready = { waitUntil: 'domcontentloaded' as const };
    await this.page.goto(OSM_ENTRY, ready);
    await this.page.locator(`a[href*="category_type=${category}"]`).first().click();
    // มือถือทันใจ has a page of its own in between, with a banner leading to the conditions.
    if (category === 'tgf') await this.page.locator('a[href*="installment/consent"]').first().evaluate((a) => (a as HTMLElement).click());
    await this.page
      .getByRole('button', { name: 'ถัดไป', exact: true })
      .or(this.page.getByRole('button', { name: 'ยินยอม', exact: true }))
      .first()
      .click();
    await this.page.waitForURL(/check-credit/, ready);
    await this.setAll({
      cusIdNumber: i.idNumber,
      cusLaserId: i.idLaserCode,
      cusTitle: i.titlePrefix,
      cusFirstName: i.firstname,
      cusLastName: i.surname,
      cusBirthday: i.dateOfBirth,
      cusMobile: i.primaryPhone,
      nomore: undefined,
      cusIncome: i.monthlyIncome,
      amount_dsr: '0',
      cusProvince: '1',
      cusAmphur: undefined,
      cusDistrict: undefined,
      cusAddress: data.applicationDetails.homeAddress.houseNumber,
    });
    // The longest time as อสม. on offer (the first one is "< 6 เดือน", which is refused).
    const years = this.page.locator('select[name="current_work_years"]');
    await years.selectOption({ index: (await years.locator('option').count()) - 1 });
    await this.set('side_job_select', 'เงินเดือน');
    await this.page.locator('#btn-verify-data').click();
    await this.page.waitForURL(/\/loan\/consent/, { timeout: 60_000, ...ready });
    await this.consentToAll();

    // มือถือทันใจ has its product fixed: no product list, straight to the form.
    if (category !== 'tgf') await this.pickFirstProduct(category);
    await this.page.waitForURL(/register-installment-bnpl/, { timeout: 60_000, ...ready });
  }

  /** tgf result page ("กรุณาเลือกมือถือที่ต้องการ") → "เลือกสินค้า" → first phone → colour → first term → "ยืนยันรายการ" → final page. */
  async pickProductAfterApplication(): Promise<void> {
    const page = this.page;
    const ready = { waitUntil: 'domcontentloaded' as const };
    await expect(page.getByText('กรุณาเลือกมือถือที่ต้องการ')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'เลือกสินค้า' }).or(page.getByText('เลือกสินค้า', { exact: true })).first().evaluate((e) => (e as HTMLElement).click());
    await page.waitForURL(/choose-item/, { timeout: 60_000, ...ready });
    // A banner lies over the product pictures, so the first one is clicked by script.
    await page.locator('a[href*="product-detail"]').first().evaluate((a) => (a as HTMLElement).click());
    await page.waitForURL(/product-detail/, { timeout: 60_000, ...ready });
    const colour = page.locator('input[name="color"]').first();
    if (await colour.count()) await colour.check({ force: true });
    const term = page.getByText(/ผ่อนชำระ\s*\d+\s*เดือน/).first();
    const pickedTerm = ((await term.textContent()) ?? '').replace(/\s+/g, ' ').trim();
    await term.click();
    test.info().annotations.push({ type: 'สินค้า', description: `${pickedTerm} (สินค้าแรกที่ระบบแสดง)` });
    await page.getByText('ยืนยันรายการ', { exact: true }).evaluate((e) => (e as HTMLElement).click());
    await page.waitForURL((u) => !/product-detail/.test(u.href), { timeout: 60_000, ...ready });
  }

  private async pickFirstProduct(category: string): Promise<void> {
    const ready = { waitUntil: 'domcontentloaded' as const };
    await this.page.waitForURL(/choose-item/, { timeout: 60_000, ...ready });
    // A banner lies over the product pictures, so the picture is clicked by script.
    await this.page.locator('a[href*="product-detail"] img').first().evaluate((img) => (img as HTMLElement).click());
    await this.page.waitForURL(/product-detail/, ready);
    const term = this.page.locator('[id$="month"]').first();
    await term.waitFor();
    // The colour carries the product's condition id; without one the send is refused ("no found
    // condition in list"). The page stores its choice 1 s after loading (and would overwrite an earlier
    // pick, or lose it when left sooner), so wait for that first — a person is never that fast.
    await this.page.waitForFunction(() => !!sessionStorage.getItem('condition_type_id'));
    const colour = this.page.locator('input[name="color"]').first();
    if (await colour.count()) await colour.evaluate((radio) => (radio as HTMLInputElement).click());
    const picked = (await term.innerText()).replace(/\s+/g, ' ').trim();
    await term.click();
    test.info().annotations.push({ type: 'สินค้า', description: `${category}: ${picked}` });
    await this.page.locator('a,button').filter({ hasText: /^\s*ถัดไป\s*$/ }).first().evaluate((a) => (a as HTMLElement).click());
  }

  /** The installment form's own consents and send button, then on to the ID-card capture. */
  async submitInstallment(): Promise<void> {
    // "ที่อยู่ปัจจุบัน เหมือนกับทะเบียนบ้าน" does not always copy อำเภอ/ตำบล on this form: fill what it left.
    for (const part of ['Province', 'Amphur', 'District']) {
      const value = await this.page.locator(`#cus${part}`).inputValue();
      const now = this.page.locator(`#current${part}`);
      await now.locator(`option[value="${value}"]`).waitFor({ state: 'attached', timeout: 20_000 });
      if ((await now.inputValue()) !== value) await now.selectOption(value);
    }
    const zip = this.page.locator('#currentZipCode');
    if (!(await zip.inputValue())) await zip.fill(await this.page.locator('#cusZipCode').inputValue());
    for (const name of ['isConsentRefer2', 'isConsentApprovedPersonalloan', 'isConsentApprovedOsmloan', 'isConsentApprovedBanklloan', 'isConsentKnoxGuard']) {
      const box = this.page.locator(`[id="${name}"], [name="${name}"]`).first();
      if (await box.count()) await box.evaluate((b) => (b as HTMLInputElement).checked || (b as HTMLInputElement).click());
    }
    await this.sendAndReachPhotos('#btn-register-installment', /capture-idcard|attach-document/, /^\s*(ถัดไป|ยืนยัน)\s*$/);
  }

  /** After the photos: the insurance page when the product has one, then OTP → contract → result. */
  async confirmOtp(): Promise<void> {
    const insurance = this.page.getByText('แบบสอบถามสุขภาพ');
    const otp = this.page.getByRole('textbox', { name: 'ใส่รหัส OTP' });
    await insurance.or(otp).first().waitFor({ timeout: 60_000 });
    if (await insurance.isVisible()) await new InsurancePage(this.page).confirmInsurance();
    await confirmOtpAndExpectSuccess(this.page, { hasPdfLink: false });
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
      // The popup, or the upload page itself once the popup has been seen often enough.
      const reached = this.page.waitForURL(/attach-document/, { timeout: 3_000, waitUntil: 'domcontentloaded' }).then(() => 'upload');
      const refused = ok.waitFor({ state: 'visible', timeout: 3_000 }).then(() => 'popup');
      if ((await Promise.any([reached, refused]).catch(() => 'neither')) === 'popup') await ok.click();
      await this.page.waitForTimeout(500);
    }
    await this.page.waitForURL(/attach-document/, { timeout: 15_000, waitUntil: 'domcontentloaded' });
  }

  /**
   * ID card + selfie (the passbook is optional), then "ถัดไป" once the checks pass.
   * `faceAttempts` > 1: when the page warns about the selfie, attach it again (as a new file, the
   * same file sends nothing) up to that many times; each popup is noted in the report.
   */
  async attachPhotos(photos: Required<KycPhotos>, faceAttempts = 1): Promise<void> {
    const resolve = (file: string) => path.resolve(IMAGES_DIR, file);
    const faceChecked = this.page.waitForResponse((r) => /check-face-compare/.test(r.url()), { timeout: 60_000 });
    await this.page.locator('#id_card_picture').setInputFiles(resolve(photos.idCard));
    await this.page.waitForResponse((r) => /ocr-idcard/.test(r.url()), { timeout: 60_000 });
    await this.page.locator('#take_id_card_picture').setInputFiles(resolve(photos.selfie));
    await faceChecked;
    for (let attempt = 1; faceAttempts > 1 && attempt <= faceAttempts; attempt++) {
      if (attempt > 1) {
        const copy = path.join(os.tmpdir(), `selfie-${Date.now()}-${attempt}${path.extname(photos.selfie)}`);
        fs.copyFileSync(resolve(photos.selfie), copy);
        await this.page.locator('#take_id_card_picture').setInputFiles(copy);
      }
      const warning = this.page.getByRole('dialog').filter({ hasText: 'ไม่สามารถทำรายการได้' });
      const warned = await succeeds(warning.waitFor({ state: 'visible', timeout: 10_000 }));
      const text = warned ? (await warning.innerText()).replace(/\s+/g, ' ').trim() : '(ไม่มีข้อความ)';
      test.info().annotations.push({ type: 'แนบใบหน้าตอนสมัคร', description: `ครั้งที่ ${attempt}: ${text}` });
      if (!warned) break;
      await warning.getByRole('button', { name: 'ตกลง' }).click();
      await warning.waitFor({ state: 'hidden', timeout: 10_000 });
    }
    // Land loan: four more documents are required (house registration, deed front and back, the land).
    for (const id of ['registration_document', 'front_land_title_deed', 'back_land_title_deed', 'land_plot']) {
      if (await this.page.locator(`#${id}`).count()) await this.attachDocument(id, resolve('supporting-document.png'));
    }
    // "ถัดไป" turns on a few seconds after "ตรวจสอบข้อมูลสำเร็จ".
    // (the land and car pages name the button #btn-continue-doc1)
    await this.page.locator('#btn-submit-pic1, #btn-continue-doc1').first().click({ timeout: 60_000 });
    // Car loan: a second page asks for the motorcycle's documents (compulsory insurance, tax, registration copy).
    const carDocs = ['compulsory_motor_insurance', 'copy_tax_payment', 'copy_car_registration'];
    if (this.product === 'rotleakngern') {
      await this.page.getByText('ภาพถ่าย พ.ร.บ.').waitFor({ state: 'visible', timeout: 30_000 });
      const chassisNumber = this.page.getByText('ภาพเลขตัวถัง');
      for (const id of carDocs) await this.attachDocument(id, resolve('supporting-document.png'));
      // (the page needs a moment after the last upload before "ถัดไป" turns on)
      await this.next().click({ timeout: 60_000 });
      // Then a page for the photos of the motorcycle (front, left, right, back), which are not required.
      if (await succeeds(this.page.getByText('ภาพถ่ายด้านหน้าตรงของรถ').waitFor({ state: 'visible', timeout: 15_000 }))) {
        // Its "ถัดไป" is on from the start, so the first press can come before the page listens: press again.
        for (let attempt = 1; attempt < 3; attempt++) {
          await this.next().click({ timeout: 60_000 });
          if (await succeeds(chassisNumber.waitFor({ state: 'visible', timeout: 10_000 }))) break;
        }
      }
      // Last: the chassis number and the mileage, and the consent to the company taking the motorcycle if unpaid.
      await chassisNumber.waitFor({ state: 'visible', timeout: 15_000 });
      for (const id of ['VIN_picture', 'mileage_car_picture']) await this.attachDocument(id, resolve('supporting-document.png'));
      await this.page.locator('#is_consent_repossessed_the_car').evaluate((box) => (box as HTMLInputElement).checked || (box as HTMLInputElement).click());
      await this.page.getByRole('button', { name: 'ยืนยัน', exact: true }).click({ timeout: 60_000 });
    }
  }

  /**
   * Attaches one document and waits for the page to show it ("เปลี่ยนรูปภาพ" appears next to the picture).
   * The first attach on a page is sometimes lost, so it is tried again (as a new file, the same one sends nothing).
   */
  protected async attachDocument(id: string, file: string, attempts = 3): Promise<void> {
    // The page answers each upload ("att-document"); that answer, not the preview, tells it went through.
    // The first pick on a page can go unnoticed (its script is not bound yet), so it is repeated as a new file
    // (the same file sends nothing).
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const copy = attempt === 1 ? file : path.join(os.tmpdir(), `doc-${id}-${Date.now()}-${attempt}${path.extname(file)}`);
      if (attempt > 1) fs.copyFileSync(file, copy);
      const answered = this.page.waitForResponse((r) => /att-document/.test(r.url()), { timeout: 10_000 }).catch(() => null);
      await this.page.locator(`#${id}`).setInputFiles(copy);
      const response = await answered;
      if (!response) continue;
      const body = (await response.json().catch(() => ({}))) as { status?: string; errorDescription?: string };
      if (body.status === 'Y') return;
      throw new Error(`แนบเอกสาร #${id} ไม่สำเร็จ: ${body.errorDescription ?? response.status()}`);
    }
    throw new Error(`แนบเอกสาร #${id}: ระบบไม่ตอบหลังลอง ${attempts} ครั้ง`);
  }

  /** Insurance page of the insurer, then the same ending as every loan: OTP → contract → result. */
  async confirmInsuranceAndOtp(): Promise<void> {
    await new InsurancePage(this.page).confirmInsurance();
    await confirmOtpAndExpectSuccess(this.page, { hasPdfLink: false });
  }
}
