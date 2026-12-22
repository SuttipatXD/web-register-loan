import { test, type Browser, type Page } from '@playwright/test';
import { BackOfficePage, type KycResults } from '../../pages/backOfficePage';
import type { ReturnedDoc } from '../../pages/returnedDocumentsPage';
import type { KycPhotos } from '../../pages/documentUploadPage';
import { applyForProduct } from './products';
import { applyForOsm, confirmOsmGuarantor, applyForOsmInstallment } from './osmApplyFlow';
import { osmGuarantorPhone } from '../../pages/osmApplyPage';
import { cardHolderOf, DEFAULT_SELFIE, drawApplicantCard, nameGuarantorForOcr, requireBrowser, type Who } from './applicantCard';
import { productSpec, type LoanProduct } from './catalog';
import { currentLoanGroup, getLoanTestData } from './testData';
import { guaranteeLoanProduct } from './kycTestData';
import type { IdCardHolder } from './idCardImage';

export interface ReturnedContract {
  /** Phone + ID number to log in to the customer portal "แนบเอกสารเพิ่มเติม". */
  phone: string;
  idNumber: string;
  /** เลขที่สัญญา (read from the BO). */
  contractNo: string;
  /** A clear ID-card photo that prints this applicant's own details (what the form was filled with). */
  idCardFile: string;
}

export interface ReturnedPair {
  borrower: ReturnedContract;
  guarantor: ReturnedContract;
}

type LoanTestData = NonNullable<ReturnType<typeof getLoanTestData>>;

/** Without a limit a missing banner (SIT 502) waits for the whole test timeout. */
const STEP_TIMEOUT_MS = 90_000;
export const canReturnInBackOffice = (): boolean =>
  Boolean(process.env.BO_USERNAME && process.env.BO_PASSWORD);

/**
 * What to apply with. The card photo prints what the form is filled with (else the OCR check fails
 * on "ไม่ตรงกับที่กรอก"); only the selfie is varied by a test (what the system keeps as the face).
 * The guarantor confirms right away, so nothing is left waiting for tests/guarantorConsent.spec.ts
 * (recordGuarantor: false keeps .last-guarantor.json from pointing at a used-up guarantee).
 */
async function applyOverrides(browser: Browser, data: LoanTestData, withGuarantor: boolean, selfie = DEFAULT_SELFIE) {
  const idCard = await drawApplicantCard(browser, data.personalInfo as unknown as IdCardHolder, 'ผู้กู้');
  return {
    ...(withGuarantor ? { confirmGuarantor: true, recordGuarantor: false } : {}),
    kycPhotos: { idCard, selfie },
  };
}

/** Smart อสม.: the application, then the guarantor's confirmation when the guarantor is who gets sent back. */
async function applyOsm(page: Page, browser: Browser, data: LoanTestData, kycPhotos: Required<KycPhotos>, withGuarantor: boolean) {
  // A test that chose a selfie of its own (a face that is not the card owner) may be warned: try 3 times.
  await applyForOsm(page, { data, kycPhotos, faceAttempts: kycPhotos.selfie === DEFAULT_SELFIE ? 1 : 3 });
  if (withGuarantor) {
    await confirmOsmGuarantor(page, data, await drawApplicantCard(browser, cardHolderOf(data, 'guarantor'), 'ผู้ค้ำ'));
  }
}

// ---------------------------------------------------------------------------------------------
// Contracts sent back by CP
// ---------------------------------------------------------------------------------------------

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
  /** Photos uploaded at application time (what the system keeps on file); only `selfie` is used. */
  photos?: KycPhotos,
  /** Apply with this product instead of the usual one, e.g. a storefront installment loan (borrower only). */
  loanProduct?: LoanProduct,
): Promise<ReturnedContract | null> {
  const isOsm = currentLoanGroup === 'osm';
  const product = isOsm ? 'happyTavikoon' : loanProduct ?? (who === 'guarantor' ? guaranteeLoanProduct : 'carTitleLoan');
  const newApplicant = (): LoanTestData => {
    const data = getLoanTestData(product)!;
    if (who === 'guarantor') nameGuarantorForOcr(data);
    return data;
  };
  let data = getLoanTestData(product) && canReturnInBackOffice() ? newApplicant() : undefined;
  if (!data) return null;

  const browser = requireBrowser(page, 'createReturnedContract');
  page.setDefaultTimeout(STEP_TIMEOUT_MS);

  const apply = async (d: LoanTestData) => {
    const overrides = await applyOverrides(browser, d, who === 'guarantor', photos?.selfie);
    // The Smart อสม. site has its own pages; the rest of the journey and its results are the same.
    if (isOsm && loanProduct) {
      const flow = productSpec(loanProduct).osm;
      if (flow.kind !== 'installment') throw new Error(`createReturnedContract: อสม. รองรับเฉพาะสินเชื่อผ่อนสินค้า ไม่ใช่ ${loanProduct}`);
      return applyForOsmInstallment(page, { data: d, kycPhotos: overrides.kycPhotos, category: flow.category });
    }
    if (isOsm) return applyOsm(page, browser, d, overrides.kycPhotos, who === 'guarantor');
    return applyForProduct(page, product, d, overrides as never);
  };
  await test.step('สมัครสัญญาใหม่', async () => {
    try {
      await apply(data!);
    } catch (e) {
      // SIT answers 502 now and then, and the "documents-consent" tick sometimes doesn't stick:
      // retry the application once with a fresh applicant (a fresh ID, as SIT takes one per ID).
      test.info().annotations.push({ type: 'สมัครซ้ำ', description: String(e).split('\n')[0].slice(0, 160) });
      data = newApplicant();
      // Smart อสม. keeps the half-done application in the browser session and opens its second page
      // again (seen 16/12/2026: the retry found the details form, not the first page). Start clean.
      if (isOsm) await page.context().clearCookies();
      await apply(data);
    }
  });

  const person = who === 'guarantor' ? data.personalInfo.guarantor! : data.personalInfo;
  // Smart อสม. makes the guarantor's phone differ from the borrower's, so that is the number it holds.
  const phone = isOsm && who === 'guarantor' ? osmGuarantorPhone(data) : person.primaryPhone;
  const applicant = { phone, idNumber: person.idNumber };

  const contractNo = await test.step('ตีกลับใน BO', async () => {
    const bo = new BackOfficePage(page);
    await bo.login();
    const no = await bo.openReview(applicant.idNumber, 'CUS_ID_NUMBER');
    await bo.requestNewPhotos(docs);
    return no;
  });
  test.info().annotations.push({ type: 'สัญญาที่สร้าง', description: `${contractNo} (${who}) ตีกลับ: ${docs.join(', ')}` });

  const idCardFile = await drawApplicantCard(browser, cardHolderOf(data, who), `${who}-ใหม่`);
  return { ...applicant, contractNo, idCardFile };
}

/**
 * One application whose borrower and guarantor are both sent back, each for different photos
 * (TC_029). The guarantor confirms right after applying; each row is found by its own ID number.
 */
export async function createReturnedPair(
  page: Page,
  borrowerDocs: ReturnedDoc[],
  guarantorDocs: ReturnedDoc[],
): Promise<ReturnedPair | null> {
  const data = getLoanTestData(currentLoanGroup === 'osm' ? 'happyTavikoon' : guaranteeLoanProduct);
  if (!data || !canReturnInBackOffice()) return null;
  nameGuarantorForOcr(data);

  const browser = requireBrowser(page, 'createReturnedPair');
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  await test.step('สมัครสัญญาใหม่ (มีผู้ค้ำ)', async () => {
    const overrides = await applyOverrides(browser, data, true);
    if (currentLoanGroup === 'osm') return applyOsm(page, browser, data, overrides.kycPhotos, true);
    return applyForProduct(page, guaranteeLoanProduct, data, overrides as never);
  });

  const borrower = data.personalInfo;
  const guarantor = borrower.guarantor!;
  const bo = new BackOfficePage(page);
  await bo.login();
  const borrowerNo = await bo.openReview(borrower.idNumber, 'CUS_ID_NUMBER');
  await bo.requestNewPhotos(borrowerDocs);
  const guarantorNo = await bo.openReview(guarantor.idNumber, 'CUS_ID_NUMBER');
  await bo.requestNewPhotos(guarantorDocs);

  return {
    borrower: {
      phone: borrower.primaryPhone,
      idNumber: borrower.idNumber,
      contractNo: borrowerNo,
      idCardFile: await drawApplicantCard(browser, cardHolderOf(data, 'borrower'), 'ผู้กู้-ใหม่'),
    },
    guarantor: {
      phone: currentLoanGroup === 'osm' ? osmGuarantorPhone(data) : guarantor.primaryPhone,
      idNumber: guarantor.idNumber,
      contractNo: guarantorNo,
      idCardFile: await drawApplicantCard(browser, cardHolderOf(data, 'guarantor'), 'ผู้ค้ำ-ใหม่'),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Results in the BO
// ---------------------------------------------------------------------------------------------

/**
 * Opens the contract's row in the BO (by ID number) and reads the OCR / Face Compare results.
 * With `shotName` the results card is attached to the test report as a screenshot.
 */
export async function readKycResults(page: Page, idNumber: string, shotName?: string): Promise<KycResults> {
  const bo = new BackOfficePage(page);
  await bo.login();
  await bo.openReview(idNumber, 'CUS_ID_NUMBER');
  if (shotName) await test.info().attach(shotName, { body: await bo.resultsPanelScreenshot(), contentType: 'image/png' });
  return bo.readKycResults();
}
