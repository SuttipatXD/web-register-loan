import { APIRequestContext, expect } from '@playwright/test';

/** Bank codes sent to Loan Core (loan_confirm_debit.php `bank_code`). */
export const BANK_CODE = { KTB: 3, BAAC: 5 } as const;

/**
 * The one place QA can read what EasyCash sent for Confirm Debit. IT IS NOT FINAL: where QA can read
 * it is still open with the developers. It is a URL in .env (never in code; the token too):
 *
 *  CONFIRM_DEBIT_RESULT_URL   GET, `{idNumber}` replaced. JSON list: [{ bank_code, status, contract_no }]
 *  CONFIRM_DEBIT_RESULT_TOKEN optional Bearer token
 *
 * Without it the cases still prove that the setup and the application succeed, and say in the
 * report that the send was not checked. If the real source answers differently, change only
 * `parseRecords` below.
 */
const env = (name: string): string | undefined => process.env[name] || undefined;

const RESULT_URL = 'CONFIRM_DEBIT_RESULT_URL';
export const hasHook = (_hook: 'RESULT'): boolean => Boolean(env(RESULT_URL));

export interface DebitRecord {
  bankCode: number;
  status: string;
  contractNo?: string;
  succeeded: boolean;
}

const rowsOf = (body: unknown): Array<Record<string, unknown>> =>
  (Array.isArray(body) ? body : ((body as { data?: unknown[] })?.data ?? [])) as Array<Record<string, unknown>>;

function parseRecords(body: unknown): DebitRecord[] {
  return rowsOf(body).map((r) => {
    const status = String(r.status ?? '');
    return {
      bankCode: Number(r.bank_code),
      status,
      contractNo: r.contract_no == null ? undefined : String(r.contract_no),
      succeeded: /success|สำเร็จ|^ok$|^true$|^1$/i.test(status),
    };
  });
}

/** What EasyCash recorded as sent, per bank. Empty list when no source is set (the caller checks `hasHook`). */
export async function readDebitRecords(request: APIRequestContext, idNumber: string): Promise<DebitRecord[]> {
  if (!hasHook('RESULT')) return [];
  const token = env(`${RESULT_URL.replace('_URL', '')}_TOKEN`);
  const res = await request.get(env(RESULT_URL)!.replace('{idNumber}', idNumber), {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  expect(res.ok(), `อ่านผลจาก ${RESULT_URL} ไม่ได้ (${res.status()})`).toBeTruthy();
  return parseRecords(await res.json());
}

const sorted = (codes: number[]): number[] => [...codes].sort((a, b) => a - b);

/** Waits (the send runs after the application) until the sent bank codes equal `expected`, order ignored. */
export async function expectBanksSent(request: APIRequestContext, idNumber: string, expected: number[]): Promise<void> {
  await expect
    .poll(async () => sorted((await readDebitRecords(request, idNumber)).map((r) => r.bankCode)), {
      message: `ธนาคารที่ส่ง Confirm Debit ต้องเป็น [${sorted(expected)}]`,
      timeout: 60_000,
      intervals: [2_000, 5_000],
    })
    .toEqual(sorted(expected));
}
