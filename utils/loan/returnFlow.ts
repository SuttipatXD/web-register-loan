import { test, type Page } from '@playwright/test';
import { BackOfficePage } from '../../pages/backOfficePage';
import type { ReturnedDoc } from '../../pages/returnedDocumentsPage';
import { applyForProduct } from './products';
import type { KycPhotos } from '../../pages/documentUploadPage';
import { getLoanTestData } from './testData';
import { guaranteeLoanProduct } from './kycTestData';
import * as fs from 'fs';
import type { Browser } from '@playwright/test';
import { drawCardForTest, type IdCardHolder } from './idCardImage';
import { toGuaranteeConfirmer } from './guaranteeFlow';
import { guaranteeDefaults } from './kycTestData';

export type Who = 'borrower' | 'guarantor';

export interface ReturnedContract {
  /** Phone + ID number to log in to the customer portal "แนบเอกสารเพิ่มเติม". */
  phone: string;
  idNumber: string;
  /** เลขที่สัญญา (read from the BO). */
  contractNo: string;
  /** A clear ID-card photo that prints this applicant's own details (what the form was filled with). */
  idCardFile: string;
}

/**
 * Draws a clear ID card printing the applicant's own number, name and date of birth (the OCR check
 * compares them with what was typed), small enough for the portal's 2 MB limit.
 */
export async function drawApplicantCard(browser: Browser, holder: IdCardHolder, label?: string): Promise<string> {
  const file = await drawCardForTest(browser, holder, { label });
  if (fs.statSync(file).size <= 1_900_000) return file;
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const dataUrl = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      // Keep the full resolution (OCR confidence drops when the card is scaled down) and only
      // raise the compression until it fits the portal's 2 MB limit.
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d')!.drawImage(img, 0, 0);
      let url = '';
      for (const q of [0.85, 0.75, 0.65, 0.55]) {
        url = canvas.toDataURL('image/jpeg', q);
        if (url.length * 0.75 < 1_800_000) break;
      }
      return url;
    }, `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`);
    fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  } finally {
    await context.close();
  }
  return file;
}

/**
 * The default guarantor name "ผู้ค้ำ" has stacked marks that OCR reads back in another character
 * order ("ชื่อไม่ตรงกับที่กรอก"), so the guarantor is filled in with the form's default name instead.
 */
function nameGuarantorForOcr(data: NonNullable<ReturnType<typeof getLoanTestData>>): void {
  data.personalInfo.guarantor = {
    ...data.personalInfo.guarantor!,
    firstname: guaranteeDefaults.firstname,
    surname: guaranteeDefaults.surname,
  };
}

/** The card details as the form shows them: the borrower's own, or the guarantor's with the form's defaults. */
function holderOf(data: NonNullable<ReturnType<typeof getLoanTestData>>, who: Who): IdCardHolder {
  if (who === 'borrower') return data.personalInfo as unknown as IdCardHolder;
  const g = data.personalInfo.guarantor!;
  const c = toGuaranteeConfirmer(g);
  return {
    idNumber: c.idNumber,
    titlePrefix: c.titlePrefix,
    firstname: guaranteeDefaults.firstname,
    surname: guaranteeDefaults.surname,
    dateOfBirth: c.dateOfBirth,
  };
}

export const canReturnInBackOffice = (): boolean =>
  Boolean(process.env.BO_USERNAME && process.env.BO_PASSWORD);

/**
 * One brand-new application, sent back by CP for the given photos:
 *   1. applies for a loan with a freshly generated applicant (and guarantor, for `who: 'guarantor'`)
 *   2. finds that applicant's row in the BO by ID number and asks for new photos ("ตีกลับ")
 * Each call sends a real SMS to the applicant's phone (SIT). Returns null (skip) when the
 * personal info or BO account is not set up.
 */
export async function createReturnedContract(
  page: Page,
  who: Who,
  docs: ReturnedDoc[],
  /** Photos uploaded at application time (what the system keeps on file); default idCard2 + face.png. */
  photos?: KycPhotos
): Promise<ReturnedContract | null> {
  const product = who === 'guarantor' ? guaranteeLoanProduct : 'carTitleLoan';
  let data = getLoanTestData(product);
  if (!data || !canReturnInBackOffice()) return null;

  // The guarantor confirms right away, so nothing is left waiting for tests/guarantorConsent.spec.ts
  // (recordGuarantor: false keeps .last-guarantor.json from pointing at a used-up guarantee).
  const browser = page.context().browser();
  if (!browser) throw new Error('createReturnedContract needs a browser to draw the ID card in');
  if (who === 'guarantor') nameGuarantorForOcr(data);
  // The card photo must print what the form is filled with, or the OCR check fails on "ไม่ตรงกับที่กรอก".
  // Only the selfie is varied by a test (what the system keeps on file as the face).
  let overrides: Record<string, unknown> = {};
  const buildOverrides = async (d: NonNullable<typeof data>) => {
    const card = await drawApplicantCard(browser, d.personalInfo as unknown as IdCardHolder, 'ผู้กู้');
    return {
      ...(who === 'guarantor' ? { confirmGuarantor: true, recordGuarantor: false } : {}),
      kycPhotos: { idCard: card, selfie: photos?.selfie ?? 'face.png' },
    };
  };
  overrides = await buildOverrides(data);
  // Without a limit a missing banner (SIT 502) waits for the whole test timeout.
  page.setDefaultTimeout(90_000);
  await test.step('สมัครสัญญาใหม่', async () => {
    try {
      await applyForProduct(page, product, data!, overrides as never);
    } catch (e) {
      // SIT answers 502 now and then, and the "documents-consent" tick sometimes doesn't stick:
      // retry the application once with a fresh applicant (a fresh ID, as SIT takes one per ID).
      test.info().annotations.push({ type: 'สมัครซ้ำ', description: String(e).split('\n')[0].slice(0, 160) });
      data = getLoanTestData(product)!;
      if (who === 'guarantor') nameGuarantorForOcr(data);
      overrides = await buildOverrides(data);
      await applyForProduct(page, product, data, overrides as never);
    }
  });
  data = data!;
  if (who === 'guarantor') nameGuarantorForOcr(data);

  const person = who === 'guarantor' ? data.personalInfo.guarantor! : data.personalInfo;
  const applicant = { phone: person.primaryPhone, idNumber: person.idNumber };

  const contractNo = await test.step('ตีกลับใน BO', async () => {
    const bo = new BackOfficePage(page);
    await bo.login();
    const no = await bo.openReview(applicant.idNumber, 'CUS_ID_NUMBER');
    await bo.requestNewPhotos(docs);
    return no;
  });
  test.info().annotations.push({ type: 'สัญญาที่สร้าง', description: `${contractNo} (${who}) ตีกลับ: ${docs.join(', ')}` });
  const idCardFile = await drawApplicantCard(browser, holderOf(data, who), `${who}-ใหม่`);
  return { ...applicant, contractNo, idCardFile };
}

/** Opens the contract's row in the BO (by ID number) and reads the OCR / Face Compare results. */
export async function readKycResults(page: Page, idNumber: string, shotName?: string): Promise<{ ocr: string; ocrAtApply: string; faceCompare: string; faceCompareAtApply: string }> {
  const bo = new BackOfficePage(page);
  await bo.login();
  await bo.openReview(idNumber, 'CUS_ID_NUMBER');
  if (shotName) await test.info().attach(shotName, { body: await bo.resultsPanelScreenshot(), contentType: 'image/png' });
  return bo.readKycResults();
}

export interface ReturnedPair {
  borrower: ReturnedContract;
  guarantor: ReturnedContract;
}

/**
 * One application whose borrower and guarantor are both sent back, each for different photos
 * (TC_029). The guarantor confirms right after applying; each row is found by its own ID number.
 */
export async function createReturnedPair(page: Page, borrowerDocs: ReturnedDoc[], guarantorDocs: ReturnedDoc[]): Promise<ReturnedPair | null> {
  const data = getLoanTestData(guaranteeLoanProduct);
  if (!data || !canReturnInBackOffice()) return null;
  page.setDefaultTimeout(90_000);
  const browser = page.context().browser();
  if (!browser) throw new Error('createReturnedPair needs a browser to draw the ID card in');
  nameGuarantorForOcr(data);
  const applyCard = await drawApplicantCard(browser, data.personalInfo as unknown as IdCardHolder, 'ผู้กู้');
  await test.step('สมัครสัญญาใหม่ (มีผู้ค้ำ)', () =>
    applyForProduct(page, guaranteeLoanProduct, data, {
      confirmGuarantor: true,
      recordGuarantor: false,
      kycPhotos: { idCard: applyCard, selfie: 'face.png' },
    }));
  const g = data.personalInfo.guarantor!;
  const bo = new BackOfficePage(page);
  await bo.login();
  const borrowerNo = await bo.openReview(data.personalInfo.idNumber, 'CUS_ID_NUMBER');
  await bo.requestNewPhotos(borrowerDocs);
  const guarantorNo = await bo.openReview(g.idNumber, 'CUS_ID_NUMBER');
  await bo.requestNewPhotos(guarantorDocs);
  return {
    borrower: { phone: data.personalInfo.primaryPhone, idNumber: data.personalInfo.idNumber, contractNo: borrowerNo, idCardFile: await drawApplicantCard(browser, holderOf(data, 'borrower'), 'ผู้กู้-ใหม่') },
    guarantor: { phone: g.primaryPhone, idNumber: g.idNumber, contractNo: guarantorNo, idCardFile: await drawApplicantCard(browser, holderOf(data, 'guarantor'), 'ผู้ค้ำ-ใหม่') },
  };
}
