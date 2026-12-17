import { APIRequestContext } from '@playwright/test';

/**
 * Cancels a test contract on SIT (loan_cancel.php) by the applicant's ID number alone (`c_id` is
 * sent empty), so the BO is not needed to look the contract number up. Used for the applicants
 * whose ID number is fixed (their BeWallet member was prepared beforehand), see
 * tests/confirmDebit.spec.ts.
 *
 * The API user and key are read from .env, never written in code or printed:
 *   LOAN_CANCEL_URL   (default: SIT's loan_cancel.php)
 *   LOAN_API_USER, LOAN_API_KEY
 */
const CANCEL_URL = process.env.LOAN_CANCEL_URL || 'https://api-sit.fsmartcapital.co.th:8444/v2/osm/loan_cancel.php';

/** What is missing from .env for cancelling; empty when everything is there. */
export function missingCancelSettings(): string[] {
  return ['LOAN_API_USER', 'LOAN_API_KEY'].filter((name) => !process.env[name]);
}

export interface CancelResult {
  status: number;
  /** The API's answer, for the report. */
  answer: string;
}

/** Cancels the contract of `idNumber` (remark: cancel_by_tester). Throws when the API refuses. */
export async function cancelContract(request: APIRequestContext, idNumber: string): Promise<CancelResult> {
  const missing = missingCancelSettings();
  if (missing.length) throw new Error(`ยกเลิกสัญญาไม่ได้: ยังไม่ได้ตั้ง ${missing.join(', ')} ใน .env`);
  const res = await request.post(CANCEL_URL, {
    data: {
      api_user: process.env.LOAN_API_USER,
      api_key: process.env.LOAN_API_KEY,
      c_id: '',
      cus_id_number: idNumber,
      remark: 'cancel_by_tester',
    },
  });
  const answer = (await res.text()).replace(/\s+/g, ' ').slice(0, 400);
  if (!res.ok()) throw new Error(`ยกเลิกสัญญาของเลขบัตร ${idNumber} ไม่สำเร็จ (HTTP ${res.status()}): ${answer}`);
  // The API answers HTTP 200 for a refusal too: success is `"status": "Y"` (seen: "…ทำรายการยกเลิกสำเร็จ").
  if (!/"status"\s*:\s*"Y"/.test(answer)) throw new Error(`ยกเลิกสัญญาของเลขบัตร ${idNumber} ไม่สำเร็จ: ${answer}`);
  return { status: res.status(), answer };
}
