import * as fs from 'fs';
import * as path from 'path';
import { GuarantorInfo } from './types';

/**
 * The guarantor named in each loan group's latest application that went through, kept on disk so the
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

/** The file's content: one record per loan group. */
type Records = Record<string, LastGuarantor>;

/** All saved records; {} if there is no readable file. Also reads the old single-record format. */
function readAll(): Records {
  try {
    const content = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return typeof content.group === 'string' ? { [content.group]: content } : content;
  } catch {
    return {};
  }
}

/** Saves `record` as its group's latest guarantor, keeping the other groups' records. */
export function saveLastGuarantor(record: LastGuarantor): void {
  fs.writeFileSync(FILE, JSON.stringify({ ...readAll(), [record.group]: record }, null, 2));
}

/** The latest saved guarantor for `group`, or null if none. */
export function loadLastGuarantor(group: string): LastGuarantor | null {
  const record = readAll()[group];
  return record?.guarantor?.idNumber ? record : null;
}
