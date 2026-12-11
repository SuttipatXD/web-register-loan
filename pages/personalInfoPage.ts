import { Page, Locator } from '@playwright/test';
import { BasePage } from './basePage';
import { openBirthdayDialog, pickBirthMonthYear, pickBirthYearOnly, pickMonth } from './birthdayPicker';
import { MONTH_FULL_TH } from '../utils/thaiDate';
import { pollUntil } from '../utils/wait';

export interface GuarantorInfo {
  idNumber: string;
  titlePrefix: string;
  firstname: string;
  surname: string;
  /** Buddhist-era date, format 'DD/MM/YYYY'. */
  dateOfBirth: string;
  primaryPhone: string;
  secondaryPhone?: string;
}

export interface PersonalInfo {
  desiredCreditAmount: string;
  idNumber: string;
  idLaserCode: string;
  titlePrefix: string;
  firstname: string;
  surname: string;
  /** Buddhist-era date, format 'DD/MM/YYYY', e.g. '15/06/2540'. */
  dateOfBirth: string;
  primaryPhone: string;
  secondaryPhone?: string;
  monthlyIncome: string;
  /** Filled only when the group's form has a guarantor section ("ข้อมูลผู้ค้ำ"). */
  guarantor?: GuarantorInfo;
}

/**
 * Personal info / underwriting form (/register/moih/check).
 * Locators for the title/firstname pair use ids (#cus_title, #cus_firstname) instead of
 * getByLabel, because the firstname field's accessible name ("ชื่อ * (ไม่ต้องใส่คำนำหน้าชื่อ)")
 * contains "คำนำหน้าชื่อ" as a substring and collides with the title select's label.
 */
export class PersonalInfoPage extends BasePage {
  /** True once `fill` found and filled the form's guarantor section (groups differ in having one). */
  guarantorFilled = false;
  readonly creditAmountSelect: Locator;
  readonly idNumberInput: Locator;
  readonly guarantorIdNumberInput: Locator;
  readonly idLaserCodeInput: Locator;
  readonly titlePrefixSelect: Locator;
  readonly firstnameInput: Locator;
  readonly surnameInput: Locator;
  readonly birthdayInput: Locator;
  readonly primaryPhoneInput: Locator;
  readonly secondaryPhoneInput: Locator;
  readonly monthlyIncomeInput: Locator;
  readonly nextButton: Locator;

  constructor(page: Page) {
    super(page);
    this.creditAmountSelect = page.getByLabel('วงเงินที่ท่านต้องการ');
    // Forms with a guarantor section have two "เลขบัตรประชาชน" labels, so target by name.
    this.idNumberInput = page.locator('input[name="cus_id_number"]');
    this.guarantorIdNumberInput = page.locator('input[name="guarantor_id_number"]');
    this.idLaserCodeInput = page.getByLabel('รหัสหลังบัตรประชาชน');
    this.titlePrefixSelect = page.locator('#cus_title');
    this.firstnameInput = page.locator('#cus_firstname');
    this.surnameInput = page.locator('#cus_lastname');
    this.birthdayInput = page.locator('#cus_birthday');
    this.primaryPhoneInput = page.locator('#cus_mobile');
    this.secondaryPhoneInput = page.getByLabel('หมายเลขโทรศัพท์สำรอง');
    this.monthlyIncomeInput = page.getByLabel('รายได้ต่อเดือน');
    this.nextButton = page.getByRole('button', { name: /ถัดไป/ });
  }

  /**
   * The birthday field opens a calendar dialog (Buddhist-era years) instead of accepting
   * typed input. Clicking its header switches from day-view to a faster month/year-view,
   * where the prev/next arrows step by year — that's used to jump to a distant birth year
   * instead of paging day-by-day.
   */
  async fillBirthday(dateOfBirth: string, input: Locator = this.birthdayInput): Promise<void> {
    const [dayStr, monthStr, yearStr] = dateOfBirth.split('/');
    const day = parseInt(dayStr, 10);
    const month = parseInt(monthStr, 10);
    const targetYear = parseInt(yearStr, 10);

    const dialog = await openBirthdayDialog(this.page, input);

    const header = dialog.locator('[aria-live="polite"]');
    await header.click();

    let currentYear = parseInt((await header.textContent())!.trim(), 10);
    const prevButton = dialog.getByRole('button', { name: 'ก่อนหน้า' });
    const nextButton = dialog.getByRole('button', { name: 'ถัดไป' });

    while (currentYear > targetYear) {
      await prevButton.click();
      currentYear--;
    }
    while (currentYear < targetYear) {
      await nextButton.click();
      currentYear++;
    }

    await pickMonth(dialog, month);

    const dayLabel = `${day} ${MONTH_FULL_TH[month - 1]} ${targetYear}`;
    await dialog.getByRole('button', { name: dayLabel, exact: true }).click();
  }

  /** Month and year only — see pickBirthMonthYear. */
  async fillBirthMonthYear(dateOfBirth: string): Promise<void> {
    const [, month, year] = dateOfBirth.split('/').map((part) => parseInt(part, 10));
    await pickBirthMonthYear(this.page, this.birthdayInput, month, year);
  }

  /** Year only — see pickBirthYearOnly. */
  async fillBirthYearOnly(dateOfBirth: string): Promise<void> {
    await pickBirthYearOnly(this.page, this.birthdayInput, parseInt(dateOfBirth.split('/')[2], 10));
  }

  async fill(info: PersonalInfo): Promise<void> {
    // Some products now open with "คำนวณวงเงินอนุมัติสินเชื่อ": the income is typed first and the
    // credit limit is derived from it, so there is no "วงเงินที่ท่านต้องการ" list to pick from.
    const incomeFirst = this.page.getByRole('textbox', { name: /^รายได้หลักรวมรายได้อื่นๆ/ });
    await this.creditAmountSelect.or(incomeFirst).first().waitFor({ timeout: 30000 });
    const calculatesLimit = (await this.creditAmountSelect.count()) === 0;
    if (calculatesLimit) {
      await incomeFirst.pressSequentially(info.monthlyIncome);
    } else {
      await this.creditAmountSelect.selectOption(info.desiredCreditAmount);
    }
    await this.idNumberInput.pressSequentially(info.idNumber);
    await this.idLaserCodeInput.pressSequentially(info.idLaserCode);
    await this.titlePrefixSelect.selectOption(info.titlePrefix);
    await this.firstnameInput.pressSequentially(info.firstname);
    await this.surnameInput.pressSequentially(info.surname);
    await this.fillBirthday(info.dateOfBirth);
    await this.primaryPhoneInput.pressSequentially(info.primaryPhone);
    if (info.secondaryPhone) {
      await this.secondaryPhoneInput.pressSequentially(info.secondaryPhone);
    }
    if (!calculatesLimit) await this.monthlyIncomeInput.pressSequentially(info.monthlyIncome);
    this.guarantorFilled = await this.fillGuarantorIfPresent(info.guarantor);
  }

  /**
   * Groups differ in whether the form asks for a guarantor ("ข้อมูลผู้ค้ำ"), so this only fills
   * the section when it is on the page. Its labels repeat the applicant's, so the guarantor's
   * fields are the last match for each label.
   */
  async fillGuarantorIfPresent(guarantor?: GuarantorInfo): Promise<boolean> {
    if (!guarantor || !(await this.page.getByRole('heading', { name: 'ข้อมูลผู้ค้ำ' }).count())) {
      return false;
    }
    const { page } = this;
    await this.guarantorIdNumberInput.pressSequentially(guarantor.idNumber);
    await page.getByRole('combobox', { name: /^คำนำหน้าชื่อ/ }).last().selectOption(guarantor.titlePrefix);
    await page.locator('#guarantor_firstname').pressSequentially(guarantor.firstname);
    await page.locator('#guarantor_lastname').pressSequentially(guarantor.surname);
    await this.fillBirthday(
      guarantor.dateOfBirth,
      page.getByRole('combobox', { name: /วัน\/เดือน\/ปี/ }).last(),
    );
    await page.getByRole('combobox', { name: /^จังหวัดตามบัตรประชาชน/ }).selectOption({ index: 1 });
    await page.getByRole('combobox', { name: /^อาชีพผู้ค้ำประกัน/ }).selectOption({ index: 1 });
    await page.locator('#guarantor_mobile').pressSequentially(guarantor.primaryPhone);
    if (guarantor.secondaryPhone) {
      await page.getByLabel('หมายเลขโทรศัพท์สำรอง').last().pressSequentially(guarantor.secondaryPhone);
    }
    await page.getByRole('combobox', { name: /^ปีที่แต่งตั้ง/ }).selectOption({ index: 1 });
    await page.getByRole('combobox', { name: /^เดือนที่แต่งตั้ง/ }).selectOption({ index: 1 });
    return true;
  }

  /**
   * Poll instead of a fixed wait, and confirm the click actually navigated away, retrying if
   * not — see ApplicationDetailsPage.submitAndContinue for why (verified live there; applying
   * the same defensive pattern here since it uses an identical poll-then-click shape).
   */
  async submitAndContinue(): Promise<void> {
    const startUrl = this.page.url();
    for (let attempt = 0; attempt < 3; attempt++) {
      await pollUntil(this.page, () => this.nextButton.isEnabled(), 10000);
      await this.nextButton.click();
      if (await this.leftUrl(startUrl, 5000)) return;
    }
    throw new Error('PersonalInfoPage: "ถัดไป" click did not navigate away after 3 attempts.');
  }
}
