import * as fs from 'fs';
import * as path from 'path';
import { GuarantorInfo } from './types';

/**
 * The guarantor named in the latest loan application that went through, kept on disk so the
 * guarantor-consent test (tests/guarantorConsent.spec.ts) can confirm that very contract.
 * Written by applyForLoan after a successful application; a guarantor filled in
 * `personalInfo.guarantor` (testData.ts) takes precedence over it.
 */
const FILE = path.join(__dirname, '..', '..', '.last-guarantor.json');

export interface LastGuarantor {
  group: string;
  /** Menu slug of the application, e.g. 'sukjai'. */
  menuSlug: string;
  /** ISO time the application succeeded. */
  appliedAt: string;
  applicantIdNumber: string;
  guarantor: GuarantorInfo;
}

export function saveLastGuarantor(record: LastGuarantor): void {
  fs.writeFileSync(FILE, JSON.stringify(record, null, 2));
}

/** The latest saved guarantor for `group`, or null if none (or it was saved for another group). */
export function loadLastGuarantor(group: string): LastGuarantor | null {
  try {
    const record = JSON.parse(fs.readFileSync(FILE, 'utf8')) as LastGuarantor;
    return record.group === group && record.guarantor?.idNumber ? record : null;
  } catch {
    return null;
  }
}
