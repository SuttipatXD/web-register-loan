import { Page, Locator, expect, test } from '@playwright/test';
import { typeInto } from '../utils/typeInto';
import { BasePage } from './basePage';
import { pollUntil } from '../utils/wait';
import { openBirthdayDialog } from './birthdayPicker';

export interface Address {
  provinceLabel: string;
  houseNumber: string;
  moo?: string;
  soi?: string;
  road?: string;
}

export interface ReferenceContact {
  firstname: string;
  lastname: string;
  phone: string;
}

export interface ApplicationDetails {
  homeAddress: Address;
  monthlyDebtDeduction: string;
  bankAccountNumber: string;
  bankBranch: string;
  reference1: ReferenceContact;
  reference2: ReferenceContact;
  reference3: ReferenceContact;
}

/**
 * Large "additional application details" form shown after the PDPA consent page: referral
 * source, three addresses (home/current/work — current and work default to "same as home" via
 * their own checkboxes, verified live to auto-copy the home address, so the
 * province→district→subdistrict cascade only needs driving once), occupation (fixed to this
 * product's single real option), income/debt, employment start date, banking details, three
 * emergency-contact/reference blocks, and delivery preferences. Selects/inputs are targeted by
 * id (verified live) since several labels ("ชื่อ *", "นามสกุล *", etc.) repeat across sections.
 */
export class ApplicationDetailsPage extends BasePage {
  readonly referralSourceSelect: Locator;
  readonly provinceSelect: Locator;
  readonly amphurSelect: Locator;
  readonly districtSelect: Locator;
  readonly houseNumberInput: Locator;
  readonly mooInput: Locator;
  readonly soiInput: Locator;
  readonly roadInput: Locator;
  readonly sameAsHomeForCurrentCheckbox: Locator;
  readonly sameAsHomeForWorkCheckbox: Locator;
  readonly occupationSelect: Locator;
  readonly officeNameSelect: Locator;
  readonly positionSelect: Locator;
  readonly workTenureSelect: Locator;
  readonly departmentSelect: Locator;
  readonly noMoreThanThreeInstitutionsRadio: Locator;
  readonly incomeBankSelect: Locator;
  readonly noSecondaryIncomeRadio: Locator;
  readonly affiliatedAgencySelect: Locator;
  readonly salaryRoundsSelect: Locator;
  readonly salaryPaymentDateInput: Locator;
  readonly salaryPaymentTimeInput: Locator;
  readonly monthlyDebtRangeSelect: Locator;
  readonly monthlyDebtDeductionInput: Locator;
  readonly appointmentYearSelect: Locator;
  readonly appointmentMonthSelect: Locator;
  readonly bankAccountNumberInput: Locator;
  readonly bankBranchInput: Locator;
  readonly reference1FirstnameInput: Locator;
  readonly reference1LastnameInput: Locator;
  readonly reference1PhoneInput: Locator;
  readonly reference1RelationshipSelect: Locator;
  readonly reference2FirstnameInput: Locator;
  readonly reference2LastnameInput: Locator;
  readonly reference2PhoneInput: Locator;
  readonly reference3FirstnameInput: Locator;
  readonly reference3LastnameInput: Locator;
  readonly reference3PhoneInput: Locator;
  readonly contactReferencesConsentCheckbox: Locator;
  readonly deliveryAddressSelect: Locator;
  readonly preferredContactTimeSelect: Locator;
  readonly ncbConsentCheckbox: Locator;
  readonly personalLoanTermsConsentCheckbox: Locator;
  readonly bankLoanDeductionConsentCheckbox: Locator;
  readonly stampDutyConsentCheckbox: Locator;
  readonly knoxGuardConsentCheckbox: Locator;
  readonly disclosureConsentCheckbox: Locator;
  readonly landUseTypeSelect: Locator;
  readonly deedNumberInput: Locator;
  readonly landNumberInput: Locator;
  readonly deedProvinceSelect: Locator;
  readonly deedAmphurSelect: Locator;
  readonly deedDistrictSelect: Locator;
  readonly landOwnerSelect: Locator;
  readonly objectiveSelect: Locator;
  readonly vehicleTypeSelect: Locator;
  readonly vehicleBrandSelect: Locator;
  readonly vehicleModelSelect: Locator;
  readonly vehicleRegistrationYearSelect: Locator;
  readonly nextButton: Locator;

  constructor(page: Page) {
    super(page);
    this.referralSourceSelect = page.locator('#recommend_channel');
    this.provinceSelect = page.locator('#cus_province');
    this.amphurSelect = page.locator('#cus_amphur');
    this.districtSelect = page.locator('#cus_district');
    this.houseNumberInput = page.locator('#cus_address');
    this.mooInput = page.locator('#cus_moo');
    this.soiInput = page.locator('#cus_soi');
    this.roadInput = page.locator('#cus_road');
    this.sameAsHomeForCurrentCheckbox = page.locator('#address_check');
    this.sameAsHomeForWorkCheckbox = page.locator('#address_cus');
    this.occupationSelect = page.locator('#cus_occupation');
    this.officeNameSelect = page.locator('#cus_office_name');
    this.positionSelect = page.locator('#cus_position');
    // Only on some groups' forms (e.g. fda); id unknown, so match by label.
    this.workTenureSelect = page.getByRole('combobox', { name: /^อายุงาน/ });
    // "สังกัด" is a pre-filled textbox on some groups (fda) but a dropdown on others (rpho_other).
    // Anchored so it doesn't match "สังกัดหน่วยงานใด".
    this.departmentSelect = page.getByRole('combobox', { name: /^สังกัด\s*\*?$/ });
    this.noMoreThanThreeInstitutionsRadio = page.locator('#check_financial_nomore');
    this.incomeBankSelect = page.locator('#bank_id_income');
    this.noSecondaryIncomeRadio = page.locator('#check_sub_income_N');
    this.affiliatedAgencySelect = page.locator('#institution');
    this.salaryRoundsSelect = page.locator('#round_income');
    this.salaryPaymentDateInput = page.locator('#income_round1');
    this.salaryPaymentTimeInput = page.locator('#income_time1');
    this.monthlyDebtRangeSelect = page.locator('#amount_dsr');
    this.monthlyDebtDeductionInput = page.locator('#amount_deduct');
    this.appointmentYearSelect = page.locator('#cus_office_year');
    this.appointmentMonthSelect = page.locator('#cus_office_month');
    this.bankAccountNumberInput = page.locator('#payee_number');
    this.bankBranchInput = page.locator('#payee_branch');
    this.reference1FirstnameInput = page.locator('#refer_firstname');
    this.reference1LastnameInput = page.locator('#refer_lastname');
    this.reference1PhoneInput = page.locator('#refer_mobile');
    this.reference1RelationshipSelect = page.locator('#refer_relationship');
    this.reference2FirstnameInput = page.locator('#refer2_firstname');
    this.reference2LastnameInput = page.locator('#refer2_lastname');
    this.reference2PhoneInput = page.locator('#refer2_mobile');
    this.reference3FirstnameInput = page.locator('#refer3_firstname');
    this.reference3LastnameInput = page.locator('#refer3_lastname');
    this.reference3PhoneInput = page.locator('#refer3_mobile');
    this.contactReferencesConsentCheckbox = page.locator('#is_consent_refer2');
    this.deliveryAddressSelect = page.locator('#cus_receivingnews');
    this.preferredContactTimeSelect = page.locator('#contact_time');
    this.ncbConsentCheckbox = page.locator('#is_consent_ncb');
    this.personalLoanTermsConsentCheckbox = page.locator('#is_consent_approved_personalloan');
    this.bankLoanDeductionConsentCheckbox = page.locator('#is_consent_approved_bankloan');
    this.stampDutyConsentCheckbox = page
      .getByRole('checkbox', { name: /ค่าอากรแสตมป์/ })
      .or(page.locator('#confirm_stamp'));
    // Only on the มือถือผ่อนสินค้า form (device security-system consent).
    this.knoxGuardConsentCheckbox = page.locator('input[type="checkbox"]#is_consent_knoxGuard');
    // Only on ทะเบียนรถแลกเงิน.
    this.disclosureConsentCheckbox = page.locator('input[type="checkbox"]#is_consent_disclose');
    this.landUseTypeSelect = page.locator('#loansecured_type');
    this.deedNumberInput = page.locator('#deed_no');
    this.landNumberInput = page.locator('#land_no');
    this.deedProvinceSelect = page.locator('#deed_province');
    this.deedAmphurSelect = page.locator('#deed_amphur');
    this.deedDistrictSelect = page.locator('#deed_district');
    this.landOwnerSelect = page.locator('#land_owner');
    this.objectiveSelect = page.locator('#objective_other');
    this.vehicleTypeSelect = page.locator('#car_type');
    this.vehicleBrandSelect = page.locator('#car_brand');
    this.vehicleModelSelect = page.locator('#car_model');
    this.vehicleRegistrationYearSelect = page.locator('#car_reg_yaer');
    this.nextButton = page.getByRole('button', { name: /ถัดไป/ });
  }

  /**
   * Setting round_income to "1" reveals a required "รอบที่ 1" salary payday date+time pair.
   * The date field reuses the same calendar dialog component as the birthday picker on the
   * personal-info page (mislabeled "เลือกวันเกิด" here too) — since it opens on the current
   * month, any real (non-faded, i.e. not bleeding from the adjacent month) day button works,
   * no year/month navigation needed.
   */
  async fillSalaryPaymentRound1(): Promise<void> {
    const dialog = await openBirthdayDialog(this.page, this.salaryPaymentDateInput);
    await dialog
      .locator('button:not([class*="text-faint"])')
      .filter({ hasText: /^\d+$/ })
      .first()
      .click();
    await this.salaryPaymentTimeInput.fill('12:00');
  }

  /** Waits for a dependent dropdown to load more than its placeholder. */
  private async waitForOptions(selector: string): Promise<void> {
    await this.page.waitForFunction(
      (s) => (document.querySelector(s) as HTMLSelectElement)?.options.length > 1,
      selector
    );
  }

  /** Pre-selected on most products; a required choice on ทะเบียนรถแลกเงิน. */
  private async selectObjectiveIfEmpty(): Promise<void> {
    if (!(await this.objectiveSelect.inputValue())) {
      await this.objectiveSelect.selectOption({ index: 1 });
    }
  }

  /** Province → district → subdistrict cascade, house number and the optional lines. */
  private async fillAddress(address: Address): Promise<void> {
    await this.provinceSelect.selectOption({ label: address.provinceLabel });
    await this.amphurSelect.selectOption({ index: 1 });
    await this.districtSelect.selectOption({ index: 1 });
    await typeInto(this.houseNumberInput, address.houseNumber);
    if (address.moo) {
      await typeInto(this.mooInput, address.moo);
    }
    if (address.soi) {
      await typeInto(this.soiInput, address.soi);
    }
    if (address.road) {
      await typeInto(this.roadInput, address.road);
    }
  }

  /** Verified live: checking these auto-copies the home address into current/work sections. */
  private async copyHomeAddress(): Promise<void> {
    await this.sameAsHomeForCurrentCheckbox.check();
    await this.sameAsHomeForWorkCheckbox.check();
  }

  private async fillReference(
    contact: ReferenceContact,
    firstname: Locator,
    lastname: Locator,
    phone: Locator
  ): Promise<void> {
    await typeInto(firstname, contact.firstname);
    await typeInto(lastname, contact.lastname);
    await typeInto(phone, contact.phone);
  }

  /** For consents that only some products' forms have. */
  private async checkIfPresent(checkbox: Locator): Promise<void> {
    if (await checkbox.count()) {
      await checkbox.check();
    }
  }

  /** ทะเบียนรถแลกเงิน only: motorcycle type/brand/model/registration year. */
  async fillVehicle(): Promise<void> {
    await this.vehicleTypeSelect.selectOption({ index: 1 });
    await this.vehicleBrandSelect.selectOption({ index: 1 });
    // Model options load after a brand is chosen.
    await this.waitForOptions('#car_model');
    await this.vehicleModelSelect.selectOption({ index: 1 });
    await this.vehicleRegistrationYearSelect.selectOption({ index: 1 });
  }

  /** โฉนดแลกเงิน only: collateral land deed details. */
  async fillLandDeed(): Promise<void> {
    await this.landUseTypeSelect.selectOption({ index: 1 });
    // A deed can only back one contract, so reusing a number is rejected ("จดจำนองกับสัญญาอื่นแล้ว").
    await typeInto(this.deedNumberInput, String(Math.floor(100000 + Math.random() * 900000)));
    await typeInto(this.landNumberInput, '99');
    await this.deedProvinceSelect.selectOption({ label: 'กรุงเทพมหานคร' });
    // District options load after the province is chosen.
    await this.waitForOptions('#deed_amphur');
    await this.deedAmphurSelect.selectOption({ index: 1 });
    await this.waitForOptions('#deed_district');
    await this.deedDistrictSelect.selectOption({ index: 1 });
    await this.landOwnerSelect.selectOption({ label: 'ตนเอง' });
  }

  /** Picks the referral-source option whose text contains `text` (whitespace-normalised). */
  async selectReferralSource(text: string): Promise<void> {
    const normalise = (t: string) => t.replace(/\s+/g, '');
    const options = this.referralSourceSelect.locator('option');
    // Options load asynchronously; allTextContents() doesn't wait, so wait for more than the placeholder.
    await expect.poll(() => options.count(), { timeout: 15000 }).toBeGreaterThan(1);
    const labels = await options.allTextContents();
    const match = labels.find((l) => normalise(l).includes(normalise(text)));
    if (!match) {
      throw new Error(`Referral source "${text}" not found in: ${labels.join(' | ')}`);
    }
    await this.referralSourceSelect.selectOption({ label: match });
  }

  async fill(info: ApplicationDetails): Promise<void> {
    if (info.referralSource) {
      await this.selectReferralSource(info.referralSource);
    } else {
      await this.referralSourceSelect.selectOption({ index: 1 });
    }
    await this.selectObjectiveIfEmpty();
    if (await this.vehicleTypeSelect.count()) {
      await this.fillVehicle();
    }
    if (await this.deedNumberInput.count()) {
      await this.fillLandDeed();
    }

    // The มือถือผ่อนสินค้า form pre-fills and locks the home address from the eligibility step.
    if (await this.provinceSelect.isEnabled()) {
      await this.fillAddress(info.homeAddress);
    }
    await this.copyHomeAddress();

    await this.occupationSelect.selectOption({ index: 1 });
    await this.officeNameSelect.selectOption({ index: 1 });
    await this.positionSelect.selectOption({ index: 1 });
    if ((await this.departmentSelect.count()) && !(await this.departmentSelect.inputValue())) {
      await this.departmentSelect.selectOption({ index: 1 });
    }
    if (await this.workTenureSelect.count()) {
      await this.workTenureSelect.selectOption({ label: 'มากกว่า 1 ปีขึ้นไป' });
    }

    await this.noMoreThanThreeInstitutionsRadio.check();
    await this.incomeBankSelect.selectOption({ index: 1 });
    await this.noSecondaryIncomeRadio.check();
    await this.affiliatedAgencySelect.selectOption({ index: 1 });
    await this.salaryRoundsSelect.selectOption({ index: 1 });
    await this.fillSalaryPaymentRound1();
    // Pre-filled (and locked) from the eligibility step on the มือถือผ่อนสินค้า form.
    if (await this.monthlyDebtRangeSelect.isEnabled()) {
      await this.monthlyDebtRangeSelect.selectOption({ index: 1 });
    }
    await typeInto(this.monthlyDebtDeductionInput, info.monthlyDebtDeduction);

    await this.appointmentYearSelect.selectOption({ index: 1 });
    await this.appointmentMonthSelect.selectOption({ index: 1 });

    // Not present on the มือถือผ่อนสินค้า / เครื่องใช้ไฟฟ้า forms.
    if (await this.bankAccountNumberInput.count()) await this.fillPayeeAccount(info);

    await this.fillReference(
      info.reference1,
      this.reference1FirstnameInput,
      this.reference1LastnameInput,
      this.reference1PhoneInput
    );
    await this.reference1RelationshipSelect.selectOption({ index: 1 });
    await this.fillReference(
      info.reference2,
      this.reference2FirstnameInput,
      this.reference2LastnameInput,
      this.reference2PhoneInput
    );
    await this.fillReference(
      info.reference3,
      this.reference3FirstnameInput,
      this.reference3LastnameInput,
      this.reference3PhoneInput
    );

    await this.contactReferencesConsentCheckbox.check();

    await this.deliveryAddressSelect.selectOption({ index: 1 });
    await this.preferredContactTimeSelect.selectOption({ label: 'สะดวกให้ติดต่อทุกช่วงเวลา' });

    await this.ncbConsentCheckbox.check();
    await this.personalLoanTermsConsentCheckbox.check();
    await this.bankLoanDeductionConsentCheckbox.check();
    // Not on every product's form (e.g. absent for เกษตรสุขใจ).
    await this.checkIfPresent(this.stampDutyConsentCheckbox);
    await this.checkIfPresent(this.disclosureConsentCheckbox);
    await this.checkIfPresent(this.knoxGuardConsentCheckbox);
  }

  /**
   * The guarantor's version of this form (/guarantee/form, "ยืนยันการค้ำประกันสินเชื่อ"): same field
   * ids, but no workplace name, salary payday, references or delivery sections, and the bank,
   * account name and consent checkboxes come pre-filled (verified live on rpho).
   */
  async fillGuarantee(info: ApplicationDetails): Promise<void> {
    await this.referralSourceSelect.selectOption({ index: 1 });
    await this.selectObjectiveIfEmpty();
    const { provinceLabel, houseNumber } = info.homeAddress;
    await this.fillAddress({ provinceLabel, houseNumber });
    await this.copyHomeAddress();

    await this.occupationSelect.selectOption({ index: 1 });
    await this.positionSelect.selectOption({ index: 1 });
    await this.noMoreThanThreeInstitutionsRadio.check();
    await this.affiliatedAgencySelect.selectOption({ index: 1 });
    await this.salaryRoundsSelect.selectOption({ index: 1 });
    if (await this.salaryPaymentDateInput.isVisible()) {
      await this.fillSalaryPaymentRound1();
    }
    await this.monthlyDebtRangeSelect.selectOption({ index: 1 });
    await typeInto(this.monthlyDebtDeductionInput, info.monthlyDebtDeduction);
    await this.appointmentYearSelect.selectOption({ index: 1 });
    await this.appointmentMonthSelect.selectOption({ index: 1 });
    await this.fillPayeeAccount(info);

    for (const consent of ['#is_consent_refer2', '#confirm_2', '#confirm_4']) {
      await this.page.locator(consent).check();
    }
  }

  /**
   * The bank the loan is paid into and the account number. The form offers กรุงไทย (preselected) and
   * ธ.ก.ส., and takes 10 digits for กรุงไทย and 12 for ธ.ก.ส. (it changes the box's maxlength when the
   * bank changes; verified on SIT 18/12/2026, moih and rpho). The bank is picked at random so both are
   * covered over the runs, and the account number gets the length that bank takes. Both are noted in
   * the report. A form without the bank list (one bank only) keeps it and still gets the right length.
   */
  private async fillPayeeAccount(info: ApplicationDetails): Promise<void> {
    const bank = this.page.locator('#bank_id');
    if ((await bank.count()) && (await bank.isEnabled())) {
      const banks = await bank.locator('option').evaluateAll((options) =>
        options.map((o) => (o as HTMLOptionElement).value).filter((v) => v !== ''),
      );
      if (banks.length > 1) await bank.selectOption(banks[Math.floor(Math.random() * banks.length)]);
    }
    const bankName = (await bank.count()) ? ((await bank.locator('option:checked').textContent()) ?? '').trim() : '';
    // The box's own maxlength is the number of digits the chosen bank takes (fallback: กรุงไทย 10, ธ.ก.ส. 12).
    const byBank: Record<string, number> = { '3': 10, '5': 12 };
    const maxLength = await this.bankAccountNumberInput.evaluate((input) => (input as HTMLInputElement).maxLength);
    const bankId = (await bank.count()) ? await bank.inputValue() : '';
    const digits = maxLength > 0 ? maxLength : byBank[bankId] ?? info.bankAccountNumber.length;
    const account = String(1 + Math.floor(Math.random() * 9)) + Array.from({ length: digits - 1 }, () => Math.floor(Math.random() * 10)).join('');
    await typeInto(this.bankAccountNumberInput, account);
    await expect(this.bankAccountNumberInput, `เลขบัญชีต้องเป็น ${digits} หลักตามธนาคาร ${bankName}`).toHaveValue(account);
    await typeInto(this.bankBranchInput, info.bankBranch);
    test.info().annotations.push({ type: 'บัญชีรับเงิน (สุ่มธนาคาร)', description: `${bankName || '(ไม่มีช่องเลือกธนาคาร)'} · ${account} (${digits} หลัก)` });
  }

  /**
   * The "ถัดไป" button can still read as disabled for a moment after the last field's fill,
   * since React's validation state doesn't update perfectly synchronously with ~40 fields —
   * clicking immediately sometimes lands on the stale disabled state and silently no-ops,
   * leaving the test stuck looking like the form was never submitted. Poll instead of a
   * fixed wait, since the settle time isn't consistent.
   *
   * Verified live: even after the poll, the click can still fail to actually navigate away
   * (observed staying on this exact form, button disabled again, with every field still
   * showing correctly filled values) — most likely a server-side validation bounce-back on
   * an intermittent field rather than a client-side timing issue. Confirming the URL actually
   * changed, and retrying the whole poll-then-click if it didn't, recovers from that case.
   *
   * Except when SIT has already accepted the form: under load it can take longer than the wait
   * to move on, and clicking again then only gets "ท่านทำรายการสำเร็จแล้ว ไม่สามารถทำรายการใหม่ได้"
   * with the button disabled. Once that message shows, stop clicking and just wait for the move.
   */
  async submitAndContinue(): Promise<void> {
    const startUrl = this.page.url();
    const left = () => this.page.url() !== startUrl;
    const alreadySubmitted = this.page.getByText('ท่านทำรายการสำเร็จแล้ว');
    for (let attempt = 0; attempt < 3; attempt++) {
      // A slow navigation can land after the previous attempt gave up waiting; the button is
      // gone by then, so check the URL first and never wait unbounded on the (detached) button.
      if (left()) return;
      if (await alreadySubmitted.isVisible()) {
        if (await this.leftUrl(startUrl, 45000)) return;
        throw new Error(
          'ApplicationDetailsPage: SIT says "ท่านทำรายการสำเร็จแล้ว ไม่สามารถทำรายการใหม่ได้" and did not ' +
            'move on within 45s — this ID number most likely already has an application on SIT ' +
            '(use an unused ID), or SIT is very slow to move on after accepting the form.'
        );
      }
      await pollUntil(
        this.page,
        async () => left() || this.nextButton.isEnabled({ timeout: 2000 }).catch(() => false),
        10000
      );
      if (left()) return;
      // Click again only when the click sent nothing. Once the form went to SIT, a second click only gets
      // "ท่านทำรายการสำเร็จแล้ว" and can leave the page stuck (seen: rpho, 4 cases in 10 when run in
      // parallel), so then wait for SIT to move on, however slow.
      const sent = this.page
        .waitForRequest((r) => r.method() === 'POST' && ['xhr', 'fetch', 'document'].includes(r.resourceType()), { timeout: 5000 })
        .then(() => true, () => false);
      await this.nextButton.click({ timeout: 10000 }).catch(() => {});
      if (await sent) {
        if (await this.leftUrl(startUrl, 60000)) return;
      } else if (await this.leftUrl(startUrl, 15000)) return;
    }
    throw new Error(
      'ApplicationDetailsPage: "ถัดไป" click did not navigate away after 3 attempts.'
    );
  }
}
