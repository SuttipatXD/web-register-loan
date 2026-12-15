import { Page, type Cookie } from '@playwright/test';
import { BasePage } from './basePage';
import type { ReturnedDoc } from './returnedDocumentsPage';

const BO_URL = (process.env.BO_URL || 'https://bo-sit.fsmartcapital.co.th:8445').replace(/\/$/, '');

/** The BO session of this worker: signed in once, reused by the next cases (each has a fresh browser). */
let boSession: Cookie[] | undefined;

// Radio group in the KYC review form: "ผ่าน" = Y, "ไม่ผ่าน" = N.
// idCard = รูปบัตร (check_cuscard), face = รูปคู่บัตร/รูปหน้า (check_verify_member).
const RADIO_NAME: Record<ReturnedDoc, string> = {
  idCard: 'check_cuscard',
  face: 'check_verify_member',
};

// Reason group in the "ขอรูปใหม่" panel.
const REASON_TYPE: Record<ReturnedDoc, string> = { idCard: 'CARD', face: 'SELFIE' };

/** What the BO's automatic checks said: at application time and in the latest round. */
export interface KycResults {
  ocr: string;
  ocrAtApply: string;
  faceCompare: string;
  faceCompareAtApply: string;
}

/**
 * Back office (SIT) — sends a contract's photos back to the customer ("ตีกลับ").
 * Flow: risk/loan_kyc_list → search → open review → mark photo(s) "ไม่ผ่าน" →
 * Fail → "ขอรูปใหม่" → pick a reason → "บันทึกข้อมูล".
 * Credentials come from BO_USERNAME / BO_PASSWORD in .env (never hard-coded).
 */
export class BackOfficePage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  async login(): Promise<void> {
    const user = process.env.BO_USERNAME;
    const pass = process.env.BO_PASSWORD;
    if (!user || !pass) throw new Error('Set BO_USERNAME and BO_PASSWORD in .env');
    // The BO is sometimes slow to answer (the home page has been seen after more than 30 s): wait
    // for the signed-in page rather than only for the address to change, and try once more.
    const signedIn = this.page.getByRole('button', { name: 'ออกจากระบบ' }).or(this.page.getByText('ออกจากระบบ')).first();
    if (boSession) {
      await this.page.context().addCookies(boSession);
      await this.page.goto(`${BO_URL}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      if (await signedIn.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) return;
      boSession = undefined; // expired: sign in again below
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      await this.page.goto(`${BO_URL}/login/`, { timeout: 60000 });
      await this.page.getByPlaceholder('ชื่อผู้ใช้').fill(user);
      await this.page.getByPlaceholder('รหัสผ่าน').fill(pass);
      await this.page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
      const ok = await signedIn.waitFor({ state: 'visible', timeout: 60000 }).then(() => true, () => false);
      if (ok || !new URL(this.page.url()).pathname.startsWith('/login')) {
        boSession = await this.page.context().cookies(BO_URL);
        return;
      }
    }
    throw new Error('BO: เข้าสู่ระบบไม่สำเร็จหลังลอง 2 ครั้ง (หน้ายังอยู่ที่ /login)');
  }

  /**
   * Finds a contract in the KYC list and opens its review page. `by` is the search field:
   * C_CODE (เลขที่สัญญา) or CUS_ID_NUMBER (เลขบัตรประชาชน, e.g. of a freshly applied test applicant).
   * Returns the contract number (เลขที่สัญญา) of the row that was opened.
   */
  async openReview(value: string, by: 'C_CODE' | 'CUS_ID_NUMBER' = 'C_CODE'): Promise<string> {
    await this.page.goto(`${BO_URL}/risk/loan_kyc_list`);
    await this.page.locator('select').filter({ has: this.page.locator(`option[value="${by}"]`) }).selectOption(by);
    // the date range defaults to today only; widen it so older contracts are found
    await this.page.locator('#date_start').evaluate((el: HTMLInputElement) => {
      el.value = '01-01-2020';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await this.page.getByPlaceholder(/พิมพ์คำค้น/).fill(value);
    // a new application can take a moment to show up in the list: search again until it does
    const row = this.page.locator('a[href*="/risk/loan_kyc_add/"]').first();
    for (let i = 0; i < 6; i++) {
      await this.page.locator('button[onclick="onSearch()"]').first().evaluate((el: HTMLElement) => el.click());
      if (await row.waitFor({ state: 'attached', timeout: 10000 }).then(() => true, () => false)) break;
    }
    await row.waitFor({ state: 'attached', timeout: 5000 });
    const contractNo = (await row.evaluate((a) => a.closest('tr')?.innerText ?? '')).match(/\b\d{16}\b/)?.[0];
    if (!contractNo) throw new Error(`Contract number not found in the KYC list row for ${by}=${value}`);
    // the link may be hidden / open in a new tab; navigate to its href directly
    const href = await row.getAttribute('href');
    await this.page.goto(new URL(href!, BO_URL).toString());
    await this.page.locator('#btnSave').waitFor();
    return contractNo;
  }

  /** Marks the given photos "ไม่ผ่าน" and requests new ones ("ขอรูปใหม่"), then saves. */
  async requestNewPhotos(docs: ReturnedDoc[]): Promise<void> {
    for (const doc of docs) {
      await this.page.locator(`label:has(input[name="${RADIO_NAME[doc]}"][value="N"])`).click();
    }
    await this.page.locator('label:has(input[name="is_kyc_loan"][value="N"])').click();
    const retake = this.page.getByRole('radio', { name: 'ขอรูปใหม่' });
    if ((await retake.getAttribute('aria-disabled')) === 'true') {
      // BO refuses a new request while the previous one still waits for the customer's photos
      throw new Error(`RETURN_BLOCKED: ${await retake.getAttribute('data-block-message')}`);
    }
    await retake.click();

    // pick the first reason of every photo that is being returned (CARD / SELFIE groups)
    await this.page.getByRole('button', { name: 'เลือกเหตุผล' }).click();
    for (const doc of docs) {
      await this.page.locator(`button[data-kyc-action="retake-reason"][data-type="${REASON_TYPE[doc]}"]`).first().evaluate((el: HTMLElement) => el.click());
    }
    await this.page.locator('button[data-kyc-action="retake-panel-close"]').evaluate((el: HTMLElement) => el.click());

    await this.page.locator('#btnSave').click();
    // confirmation popup: sends the "ขอรูปใหม่" SMS to the customer's phone
    // After the save the BO page reloads itself (~1.5 s later, seen 15/12/2026). Leaving before that
    // reload lets it cancel the next page the test opens (net::ERR_ABORTED), so wait for it.
    const reloaded = this.page.waitForEvent('framenavigated', { predicate: (f) => f === this.page.mainFrame(), timeout: 15000 }).catch(() => null);
    await this.page.getByRole('button', { name: 'ส่งคำขอรูปใหม่' }).click();
    await this.page.getByRole('button', { name: 'ส่งคำขอรูปใหม่' }).waitFor({ state: 'hidden', timeout: 30000 });
    if (await reloaded) await this.page.waitForLoadState('domcontentloaded').catch(() => {});
  }

  /**
   * Reads the automatic check results shown on the review page: OCR Check and Face Compare.
   * Each has "ตอนสมัคร" (the first application) and "รอบล่าสุด" (after the re-upload); `ocr` and
   * `faceCompare` are the latest round when there is one. Values look like "Pass", "Not Pass" or
   * "–" (no result), with the score / reason after them.
   */
  async readKycResults(): Promise<KycResults> {
    const text = (await this.page.locator('body').innerText()).replace(/[ \t]+/g, ' ');
    const section = (from: string, to: string): string => {
      const i = text.indexOf(from);
      const j = text.indexOf(to, i + from.length);
      return i < 0 ? '' : text.slice(i, j < 0 ? i + 600 : j);
    };
    /** The first `count` lines after "<label>:" in a section, or undefined when the label is missing. */
    const linesAfter = (sectionText: string, label: string, count: number): string[] | undefined => {
      const rest = Array.from({ length: count - 1 }, () => '(?:\\n\\s*([^\\n]+))?').join('');
      const m = sectionText.match(new RegExp(`${label}:\\s*\\n?\\s*([^\\n]+)${rest}`));
      return m ? m.slice(1, count + 1).filter(Boolean) : undefined;
    };
    const NOT_FOUND = '(ไม่พบผล)';
    const latest = (sectionText: string): string =>
      (linesAfter(sectionText, 'รอบล่าสุด', 2) ?? linesAfter(sectionText, 'ตอนสมัคร', 2))?.join(' ').trim() ?? NOT_FOUND;

    const ocr = section('OCR Check', 'Liveness');
    const face = section('Face Compare', 'ตรวจบัตรประชาชน (AI)');
    return {
      ocr: latest(ocr),
      ocrAtApply:
        linesAfter(ocr, 'ตอนสมัคร', 3)
          ?.filter((line) => !/^ตรวจเมื่อ/.test(line))
          .join(' ')
          .trim() ?? NOT_FOUND,
      faceCompare: latest(face),
      faceCompareAtApply: linesAfter(face, 'ตอนสมัคร', 1)?.[0].trim() ?? NOT_FOUND,
    };
  }

  /** The "ผลการตรวจจากระบบ" card (OCR / Liveness / Face Compare / AI, first round beside the latest round). */
  async resultsPanelScreenshot(): Promise<Buffer> {
    const panel = this.page
      .locator('div, section')
      .filter({ hasText: 'ผลการตรวจจากระบบ' })
      .filter({ hasText: 'Face Compare' })
      .filter({ hasText: 'OCR Check' })
      .last();
    return panel.screenshot();
  }
}
