import * as fs from 'fs';
import type { Browser, Page } from '@playwright/test';
import { toGuaranteeConfirmer } from './guaranteeFlow';
import { drawCardForTest, type IdCardHolder } from './idCardImage';
import { guaranteeDefaults } from './kycTestData';
import type { LoanApplicationData } from './types';

/** ID card photos that print the applicant's own details, so the OCR check passes. */

export type Who = 'borrower' | 'guarantor';

/** The portal rejects photos over 2 MB; stay a little under. */
const PORTAL_MAX_BYTES = 1_900_000;
const JPEG_QUALITIES = [0.85, 0.75, 0.65, 0.55];
/** Photo the system keeps as the face when a test does not pick another one. */
export const DEFAULT_SELFIE = 'selfie-male.png';

/** Re-encodes `file` at the same resolution with more compression until it fits the portal limit. */
async function compressToFit(browser: Browser, file: string): Promise<void> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const dataUrl = await page.evaluate(
      async ({ src, qualities, maxBytes }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        // Full resolution on purpose: OCR confidence drops when the card is scaled down.
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d')!.drawImage(img, 0, 0);
        let url = '';
        for (const quality of qualities) {
          url = canvas.toDataURL('image/jpeg', quality);
          if (url.length * 0.75 < maxBytes) break;
        }
        return url;
      },
      {
        src: `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`,
        qualities: JPEG_QUALITIES,
        maxBytes: PORTAL_MAX_BYTES - 100_000,
      },
    );
    fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  } finally {
    await context.close();
  }
}

/**
 * Draws a clear ID card printing the applicant's own number, name and date of birth (the OCR check
 * compares them with what was typed), small enough for the portal's 2 MB limit.
 */
export async function drawApplicantCard(browser: Browser, holder: IdCardHolder, label?: string): Promise<string> {
  const file = await drawCardForTest(browser, holder, { label });
  if (fs.statSync(file).size > PORTAL_MAX_BYTES) await compressToFit(browser, file);
  return file;
}

/**
 * The default guarantor name "ผู้ค้ำ" has stacked marks that OCR reads back in another character
 * order ("ชื่อไม่ตรงกับที่กรอก"), so the guarantor is filled in with the form's default name instead.
 */
export function nameGuarantorForOcr(data: LoanApplicationData): void {
  data.personalInfo.guarantor = {
    ...data.personalInfo.guarantor!,
    firstname: guaranteeDefaults.firstname,
    surname: guaranteeDefaults.surname,
  };
}

/** The details as the form shows them: the borrower's own, or the guarantor's with the form's defaults. */
export function cardHolderOf(data: LoanApplicationData, who: Who): IdCardHolder {
  if (who === 'borrower') return data.personalInfo as unknown as IdCardHolder;
  const confirmer = toGuaranteeConfirmer(data.personalInfo.guarantor!);
  return {
    idNumber: confirmer.idNumber,
    titlePrefix: confirmer.titlePrefix,
    firstname: guaranteeDefaults.firstname,
    surname: guaranteeDefaults.surname,
    dateOfBirth: confirmer.dateOfBirth,
  };
}

export function requireBrowser(page: Page, caller: string): Browser {
  const browser = page.context().browser();
  if (!browser) throw new Error(`${caller} needs a browser to draw the ID card in`);
  return browser;
}
