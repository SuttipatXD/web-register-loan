import { Page, expect, test } from '@playwright/test';
import * as path from 'path';
import { RegisterPage } from '../../pages/registerPage';
import { PersonalInfoPage } from '../../pages/personalInfoPage';
import { DataConsentPage } from '../../pages/dataConsentPage';
import { ApplicationDetailsPage, ApplicationDetails } from '../../pages/applicationDetailsPage';
import { DocumentUploadPage, KycPhotos } from '../../pages/documentUploadPage';
import { ContractPage } from '../../pages/contractPage';
import { IdCardHolder, drawIdCard } from './idCardImage';
import { GuarantorInfo } from './types';
import { applicationDetails } from './testData';
import { guaranteeDefaults, kycScenarios } from './kycTestData';

const IMAGES_DIR = path.join(__dirname, '..', 'images');

/** SIT answered "ไม่พบข้อมูล": no contract is waiting for this guarantor. */
export class GuaranteeNotFoundError extends Error {}

export interface GuaranteeConfirmer {
  idNumber: string;
  phone: string;
  otp: string;
  idLaserCode: string;
  titlePrefix: string;
  /** 'DD/MM/YYYY', Buddhist era. */
  dateOfBirth: string;
  monthlyIncome: string;
}

export interface GuaranteeFlowOptions {
  guarantor: GuaranteeConfirmer;
  applicationDetails: ApplicationDetails;
  /**
   * The photos to upload, given the guarantor as the form shows them (the form pre-fills the
   * name from the contract, so an ID card printed to match OCR has to be drawn from it).
   */
  photosFor: (holder: IdCardHolder) => Promise<KycPhotos>;
}

/**
 * "ยืนยันการค้ำประกันสินเชื่อ": a guarantor confirms a loan someone has already applied for.
 * Landing banner "guarantor" → /guarantee/<group> (phone + ID → SMS OTP) → contracts waiting for
 * this guarantor → personal info → PDPA consent → details → documents (ID card + selfie, the KYC
 * part) → contract preview → [OTP] → /guarantee/complete. Verified live on rpho, 30/11/2026.
 *
 * The guarantor must be named on a contract that is waiting for them, i.e. a loan applied for just
 * before (kyc.spec.ts does that). Nothing is final until the last OTP; after it the contract no
 * longer waits for this guarantor (verified 30/11/2026), so a retry needs a new application.
 */
export async function confirmGuarantee(page: Page, options: GuaranteeFlowOptions): Promise<void> {
  const { guarantor } = options;
  await page.context().clearPermissions();

  const landing = new RegisterPage(page);
  await landing.goto();
  await landing.waitForAppLoad();
  await page.getByAltText('guarantor', { exact: true }).click();
  await page.waitForURL('**/guarantee/*');

  await page.locator('input[name="mobile_phone"]').pressSequentially(guarantor.phone);
  await page.locator('input[name="cusid_number"]').pressSequentially(guarantor.idNumber);
  const lookup = page.waitForResponse((res) => /\/guarantee\/verify/.test(res.url()));
  await page.getByRole('button', { name: 'ต่อไป' }).click();
  // {"status":"000","message":"พบข้อมูล"} when a contract waits for this guarantor, else "001".
  const verify = await (await lookup).json().catch(() => null);
  if (verify?.status !== '000') {
    // "001" is the "not found" answer; any other reply (or none) stays a plain failure.
    const ErrorType = verify?.status === '001' ? GuaranteeNotFoundError : Error;
    throw new ErrorType(
      `SIT has no guarantee waiting for ${guarantor.idNumber} / ${guarantor.phone} ` +
        `("${verify?.message ?? 'no reply'}") — the loan applied for before didn't name this guarantor, ` +
        'or its guarantee was already confirmed.',
    );
  }
  await enterOtp(page, guarantor.otp, 'กรอกรหัสยืนยันตัวตน', 'ยืนยัน');
  await page.waitForURL('**/guarantee/contracts');

  const contracts = page.getByRole('button', { name: 'กรอกข้อมูลผู้ค้ำประกัน' });
  const noContract = await contracts
    .first()
    .waitFor({ timeout: 15000 })
    .then(() => false)
    .catch(() => true);
  if (noContract) {
    throw new Error(
      `No contract is waiting for guarantor ${guarantor.idNumber} on SIT (no "กรอกข้อมูลผู้ค้ำประกัน"). ` +
        'The loan applied for before has to name this guarantor.',
    );
  }
  const contractText = (await page.locator('body').innerText()).match(/เลขที่สัญญา\s*(\d+)/)?.[1];
  if (contractText) test.info().annotations.push({ type: 'เลขที่สัญญา', description: contractText });
  await contracts.first().click();
  await page.waitForURL('**/guarantee/form');

  // Personal info: ID, name and phone come pre-filled from the contract.
  const info = new PersonalInfoPage(page);
  await expect(info.idNumberInput).toHaveValue(guarantor.idNumber, { timeout: 15000 });
  await page.locator('#laser_code').pressSequentially(guarantor.idLaserCode);
  await info.titlePrefixSelect.selectOption(guarantor.titlePrefix);
  // Full date — the "ไม่ทราบวันที่เกิด" checkboxes stay unticked.
  await info.fillBirthday(guarantor.dateOfBirth);
  await info.monthlyIncomeInput.first().pressSequentially(guarantor.monthlyIncome);
  const holder: IdCardHolder = {
    idNumber: guarantor.idNumber,
    titlePrefix: guarantor.titlePrefix,
    firstname: await info.firstnameInput.inputValue(),
    surname: await info.surnameInput.inputValue(),
    dateOfBirth: guarantor.dateOfBirth,
  };
  test.info().annotations.push({
    type: 'ผู้ค้ำ',
    description: `${holder.titlePrefix} ${holder.firstname} ${holder.surname}, ${holder.idNumber}, เกิด ${holder.dateOfBirth}`,
  });
  await page.getByRole('button', { name: 'ถัดไป' }).first().click();
  // An extra OTP screen (/guarantee/otp/pre-register) can come before the consent page (seen on ddpm).
  await page.waitForURL(/\/guarantee\/(consent|otp\/pre-register)$/);
  if (/\/otp\/pre-register$/.test(page.url())) {
    await enterOtp(page, guarantor.otp, 'กรุณากรอกหมายเลข OTP', 'ยืนยัน OTP');
  }
  await page.waitForURL('**/guarantee/consent');

  await new DataConsentPage(page).acceptAllAndContinue();
  await page.waitForURL('**/guarantee/form');

  const details = new ApplicationDetailsPage(page);
  await details.fillGuarantee(options.applicationDetails);
  await details.submitAndContinue();

  const photos = await options.photosFor(holder);
  const documents = new DocumentUploadPage(page);
  await documents.triggerCameraAndExpectDenied();
  expect(await documents.attachPhotosUntilQuotaReached(IMAGES_DIR, photos)).toBeGreaterThan(0);
  await documents.submit();
  await page.waitForURL('**/guarantee/preview', { timeout: 120000 });

  // Contract preview ("ถัดไป") → [OTP] → … until /guarantee/complete. Seen 30/11/2026: sometimes
  // preview → OTP → preview again → complete, sometimes preview → complete straight away.
  const steps: string[] = [];
  const header = 'สินเชื่อสำหรับเจ้าหน้าที่ในเขตสุขภาพ กระทรวงสาธารณสุข คณะกรรมการอาหารและยา';
  // body always exists, so innerText returns at once (no waiting on a missing element).
  const mainText = async () =>
    (await page.locator('body').innerText({ timeout: 5000 }).catch(() => ''))
      .replace(/\s+/g, ' ')
      .replace(header, '')
      .replace(/moih wallet powered by บุญเติม|บุญเติม เงินพร้อมใช้/g, '')
      .trim();
  const log = async () => {
    const step = `${new URL(page.url()).pathname}: ${(await mainText()).slice(0, 200)}`;
    if (steps.at(-1) !== step) steps.push(step);
  };
  const at = (name: string) => new RegExp(`/guarantee/${name}$`).test(new URL(page.url()).pathname);
  const nextButton = page.getByRole('button', { name: 'ถัดไป' });
  try {
    for (let round = 0; round < 5 && !at('complete'); round++) {
      await log();
      if (at('otp')) {
        await enterOtp(page, guarantor.otp, 'กรุณากรอกหมายเลข OTP', 'ยืนยัน OTP');
        await page.waitForURL((url) => !/\/guarantee\/otp$/.test(url.pathname), { timeout: 60000 });
        continue;
      }
      // Contract preview: "ถัดไป" stays disabled (spinner) until the PDF is ready.
      await expect(nextButton).toBeEnabled({ timeout: 90000 });
      const from = page.url();
      await new ContractPage(page).continue();
      await page.waitForURL((url) => url.toString() !== from, { timeout: 60000 });
    }
    await page.waitForURL('**/guarantee/complete', { timeout: 30000 });
    await page.waitForLoadState('networkidle').catch(() => {});
    await expect.poll(async () => (await mainText()).length, { timeout: 30000 }).toBeGreaterThan(5).catch(() => {});
    await log();
  } finally {
    test.info().annotations.push({ type: 'ขั้นตอนหลังแนบเอกสาร', description: steps.join(' → ') });
  }
  expect(steps.join(' '), 'a page after the documents shows an error').not.toMatch(
    /ไม่สามารถ|ผิดพลาด|ไม่สำเร็จ|OTP ไม่ถูกต้อง/,
  );
  // /guarantee/complete: "บันทึก ข้อมูลผู้ค้ำประกัน สำเร็จ เจ้าหน้าที่สินเชื่อจะติดต่อท่าน…"
  expect(await mainText()).toMatch(/บันทึก\s*ข้อมูลผู้ค้ำประกัน\s*สำเร็จ/);
}

/**
 * The guarantee OTP screens: the first has 6 one-digit boxes (typing into the first moves along),
 * the last a single box; both have a "ยืนยัน…" submit button. Waits for the screen's own text
 * first — the phone/ID step before it stays mounted under a loading overlay for a moment.
 */
async function enterOtp(page: Page, code: string, screenText: string, buttonName: string): Promise<void> {
  await page.getByText(screenText).first().waitFor({ timeout: 30000 });
  const box = page
    .locator('input:not([name="mobile_phone"]):not([name="cusid_number"])')
    .and(page.locator('input[type="tel"], input[inputmode="numeric"], input[type="text"], input[type="number"]'))
    .first();
  await box.waitFor({ state: 'visible', timeout: 30000 });
  await box.click();
  await box.pressSequentially(code);
  const confirm = page.getByRole('button', { name: buttonName, exact: true });
  await expect(confirm).toBeEnabled({ timeout: 10000 });
  await confirm.click();
}

/**
 * `confirmGuarantee` for a guarantor named in a loan application, with the KYC photos that pass
 * everything (scenario A: the ID card is drawn from the details the guarantee form shows). Used
 * right after the application (applyForLoan's `confirmGuarantor`) and by the standalone consent test.
 */
export async function confirmGuarantorOf(page: Page, guarantor: GuarantorInfo): Promise<void> {
  const browser = page.context().browser();
  if (!browser) throw new Error('confirmGuarantorOf needs a browser to draw the ID card in');
  const scenario = kycScenarios.A;
  await confirmGuarantee(page, {
    guarantor: {
      ...guaranteeDefaults,
      idNumber: guarantor.idNumber,
      phone: guarantor.primaryPhone,
      titlePrefix: guarantor.titlePrefix,
      dateOfBirth: guarantor.dateOfBirth,
    },
    applicationDetails,
    photosFor: async (holder) => {
      const idCard = await drawIdCard(browser, holder, test.info().outputPath(`idCard-${holder.idNumber}.jpeg`));
      return { ...scenario.photos, idCard };
    },
  });
}
