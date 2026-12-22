import { Page, expect } from '@playwright/test';
import { DocumentUploadPage, KycPhotos } from '../../pages/documentUploadPage';
import { OtpPage } from '../../pages/otpPage';
import { ContractPage } from '../../pages/contractPage';
import { ApplicationResultPage } from '../../pages/applicationResultPage';
import { IMAGES_DIR, SIT_OTP } from '../constants';

/** Gets past the live-camera step to the document checklist. */
export async function openDocuments(page: Page): Promise<DocumentUploadPage> {
  const documents = new DocumentUploadPage(page);
  await documents.triggerCameraAndExpectDenied();
  return documents;
}

/** Attaches the checklist's photos (except `skipDocuments`) and submits. */
export async function attachAndSubmit(
  documents: DocumentUploadPage,
  photos?: KycPhotos,
  skipDocuments?: string[],
): Promise<void> {
  expect(await documents.attachPhotosUntilQuotaReached(IMAGES_DIR, photos, skipDocuments)).toBeGreaterThan(0);
  await documents.submit();
}

/** OTP → contract → result: the end of every loan application. */
export async function confirmOtpAndExpectSuccess(page: Page, contract: { hasPdfLink?: boolean } = {}): Promise<void> {
  await new OtpPage(page).enterCodeAndConfirm(SIT_OTP);
  await new ContractPage(page).continue(contract);
  expect(await new ApplicationResultPage(page).isSuccess()).toBeTruthy();
}
