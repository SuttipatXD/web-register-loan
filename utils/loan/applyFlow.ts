import { Page, expect, test } from '@playwright/test';
import * as path from 'path';
import { LoanMenuPage } from '../../pages/loanMenuPage';
import { EligibilityPage } from '../../pages/eligibilityPage';
import { PersonalInfoPage } from '../../pages/personalInfoPage';
import { DataConsentPage } from '../../pages/dataConsentPage';
import { ApplicationDetailsPage } from '../../pages/applicationDetailsPage';
import { DocumentUploadPage, KycPhotos } from '../../pages/documentUploadPage';
import { InsurancePage } from '../../pages/insurancePage';
import { OtpPage } from '../../pages/otpPage';
import { ContractPage } from '../../pages/contractPage';
import { ApplicationResultPage } from '../../pages/applicationResultPage';
import { LoanApplicationData } from './types';
import { saveLastGuarantor } from './lastGuarantor';
import { confirmGuarantorOf } from './guaranteeFlow';
import { currentLoanGroup } from './testData';

const IMAGES_DIR = path.join(__dirname, '..', 'images');

export interface ApplyFlowOptions {
  /** Menu page slug: /menu/<slug>, also the alt text of its "สมัครเลย" banner. */
  menuSlug: string;
  /**
   * Products whose menu goes to their own consent page instead of /eligibility
   * (โฉนดแลกเงิน: /<slug>/consent with #condition + #continue).
   */
  ownConsentPage?: boolean;
  /** Products with an extra "ภาระหนี้" payment-table page before the eligibility form. */
  hasDebtBurdenPage?: boolean;
  /**
   * Whether the flow may show the credit-protection insurance step after the documents.
   * If true but the group goes straight to OTP (ddpm), the step is skipped automatically.
   */
  hasInsurance: boolean;
  data: LoanApplicationData;
  /**
   * Remember the application's guarantor (utils/loan/lastGuarantor.ts) once it succeeds, so the
   * guarantor-consent test can confirm it. Default true; off for tests that confirm it themselves.
   */
  recordGuarantor?: boolean;
  /**
   * Right after the application succeeds, the guarantor named in it confirms the guarantee (the
   * "ยืนยันการค้ำประกันสินเชื่อ" flow) in the same test. Skipped, with a note, when the group's
   * form has no guarantor section. Default false.
   */
  confirmGuarantor?: boolean;
  /** ID-card / selfie photos to upload; defaults to idCard2.jpeg + face.png. */
  kycPhotos?: KycPhotos;
  /** Documents (by part of their name) to leave empty, e.g. PASSBOOK_DOCUMENT. */
  skipDocuments?: string[];
  /**
   * Replaces the documents step and ends the flow there (no submit, OTP or contract): for tests
   * of the upload itself, e.g. TC_033 (the same photo in two slots). Called once the checklist is up.
   */
  atDocuments?: (documents: DocumentUploadPage) => Promise<void>;
}

/**
 * The shared "ผู้กำนัน" loan application flow (menu → T&C → eligibility form → PDPA →
 * application details → documents → [insurance] → OTP → contract → result). Per-product
 * differences are the options above plus what the page objects detect on their own.
 */
export async function applyForLoan(page: Page, options: ApplyFlowOptions): Promise<void> {
  const { menuSlug, data } = options;

  // Camera permission is intentionally never granted (and prompts are denied by the config),
  // so any getUserMedia() call during document capture is denied.
  await page.context().clearPermissions();

  const menuPage = new LoanMenuPage(page, menuSlug);
  await menuPage.goto();

  if (options.ownConsentPage) {
    await menuPage.clickApply(`**/${menuSlug}/consent`);
    await page.locator('#condition').check({ force: true });
    await page.locator('#continue').click();
  } else {
    await menuPage.clickApply();
    await new EligibilityPage(page).acceptTermsAndContinue(
      options.hasDebtBurdenPage ? `**/${menuSlug}/debt-burden` : '**/check'
    );
  }

  if (options.hasDebtBurdenPage) {
    await page.waitForURL(`**/${menuSlug}/debt-burden`);
    await page.getByRole('button', { name: /ถัดไป/ }).click();
    await page.waitForURL('**/check');
  }

  const personalInfoPage = new PersonalInfoPage(page);
  await personalInfoPage.fill({
    desiredCreditAmount: data.desiredCreditAmount,
    ...data.personalInfo,
  });
  await personalInfoPage.submitAndContinue();

  await new DataConsentPage(page).acceptAllAndContinue();

  await page.waitForURL('**/form');
  const detailsPage = new ApplicationDetailsPage(page);
  await detailsPage.fill(data.applicationDetails);
  await detailsPage.submitAndContinue();

  const documentUploadPage = new DocumentUploadPage(page);
  await documentUploadPage.triggerCameraAndExpectDenied();
  if (options.atDocuments) {
    await options.atDocuments(documentUploadPage);
    return;
  }
  const attachedCount = await documentUploadPage.attachPhotosUntilQuotaReached(
    IMAGES_DIR,
    options.kycPhotos,
    options.skipDocuments
  );
  expect(attachedCount).toBeGreaterThan(0);
  await documentUploadPage.submit();
  await documentUploadPage.attachAdditionalDocumentsIfAsked(IMAGES_DIR);

  if (options.hasInsurance) {
    // Some loan groups (e.g. ddpm) skip the insurance step for the same product and go
    // straight to OTP, so wait for whichever screen comes first.
    // When the insurer (TQM) is down, the app shows "ไม่สามารถเชื่อมต่อระบบประกันได้" with a
    // "continue without insurance" button instead.
    const insuranceForm = page.getByText('แบบสอบถามสุขภาพ');
    const insuranceUnavailable = page.getByRole('button', { name: 'ไปต่อโดยไม่สมัครประกัน' });
    const otpInput = page.getByRole('textbox', { name: 'ใส่รหัส OTP' });
    await insuranceForm.or(insuranceUnavailable).or(otpInput).first().waitFor({ timeout: 30000 });
    if (await insuranceForm.isVisible()) {
      annotateInsurance('มีประกัน');
      await new InsurancePage(page).confirmInsurance();
    } else if (await insuranceUnavailable.isVisible()) {
      annotateInsurance('ไม่มีประกัน — ระบบประกันไม่พร้อมใช้งาน (กด "ไปต่อโดยไม่สมัครประกัน")');
      await insuranceUnavailable.click();
    } else {
      annotateInsurance('ไม่มีประกัน — ระบบไม่แสดงขั้นประกัน ไปหน้า OTP เลย');
    }
  } else {
    annotateInsurance('ไม่มีประกัน — สินค้านี้ไม่มีขั้นประกัน');
  }

  // Sends a real SMS to data.personalInfo.primaryPhone — only run this with a phone number you
  // can actually read the OTP from. '123456' per QA's SIT-environment guidance.
  await new OtpPage(page).enterCodeAndConfirm('123456');
  await new ContractPage(page).continue();

  expect(await new ApplicationResultPage(page).isSuccess()).toBeTruthy();

  const guarantor = data.personalInfo.guarantor;
  const guarantorInForm = !!guarantor && personalInfoPage.guarantorFilled;
  if (guarantor && guarantorInForm && options.recordGuarantor !== false) {
    saveLastGuarantor({
      group: currentLoanGroup,
      menuSlug,
      appliedAt: new Date().toISOString(),
      applicantIdNumber: data.personalInfo.idNumber,
      guarantor,
    });
    test.info().annotations.push({ type: 'ผู้ค้ำที่บันทึกไว้ยืนยันต่อ', description: `${guarantor.idNumber} / ${guarantor.primaryPhone}` });
  }

  if (options.confirmGuarantor) {
    if (guarantor && guarantorInForm) {
      await test.step('ผู้ค้ำยืนยันการค้ำประกัน (ต่อจากการสมัคร)', () => confirmGuarantorOf(page, guarantor));
    } else {
      test.info().annotations.push({ type: 'ผู้ค้ำ', description: 'ไม่ยืนยันผู้ค้ำ — ฟอร์มสมัครของกลุ่มนี้ไม่มีส่วนผู้ค้ำ' });
    }
  }
}

/** Records in the HTML report whether this run went through the insurance step. */
function annotateInsurance(description: string): void {
  test.info().annotations.push({ type: 'ประกัน', description });
}
