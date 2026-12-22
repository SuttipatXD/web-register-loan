import { Locator, Page, test } from '@playwright/test';
import { BasePage } from './basePage';
import { succeeds } from '../utils/wait';
import * as path from 'path';
import { IMAGES_DIR, SIT_OTP } from '../utils/constants';
import { currentLoanGroup } from '../utils/loan/testData';

/** The two documents CP can send back (ตีกลับ) for re-upload. */
export type ReturnedDoc = 'idCard' | 'face';

/**
 * Section headings on the "เอกสารสำคัญในการสมัครสินเชื่อ" page (verified live on SIT).
 * Anchored at the start so the hint lines under each heading ("กรุณาถ่ายรูปตนเอง...") don't match.
 */
const HEADINGS: Record<ReturnedDoc, RegExp> = {
  // Smart อสม. titles the same slot just "บัตรประชาชน" (its hint line starts "ถ่ายรูปจาก…", so no clash).
  idCard: /^\s*(ถ่ายรูป)?บัตรประชาชน/,
  face: /^\s*ถ่ายรูปตนเอง/,
};

/** Headings of the extra documents some sites ask for besides the ID card and the face. */
const EXTRA_DOCUMENTS = /รูปหน้าสมุดบัญชี|รายการบัญชีธนาคาร/;

/**
 * Customer portal, "แนบเอกสารเพิ่มเติม" (/portal/<group>/attach-document), reached after login with
 * phone + ID number + OTP. The application is returned by hand in the back office beforehand;
 * this page only logs in, opens that contract and drives what the page asks for.
 *
 * Verified live on SIT: login, the contract list, the document headings, the file inputs, the
 * popups after an attach (blurry card, face that does not match the card) and "ตกลง".
 */
export class ReturnedDocumentsPage extends BasePage {
  readonly fileInputs: Locator;
  readonly confirmButton: Locator;

  constructor(page: Page) {
    super(page);
    this.fileInputs = page.locator('input[type="file"]');
    // Scoped to <main>: popups have their own "ตกลง" button.
    // (Smart อสม.'s page has no <main>, and its popups are not shown at the same time as the button.)
    this.confirmButton =
      currentLoanGroup === 'osm'
        ? page.getByRole('button', { name: 'ตกลง', exact: true })
        : page.getByRole('main').getByRole('button', { name: 'ตกลง', exact: true });
  }

  private portalUrl(path: string): string {
    // Smart อสม. has its own menu entry "แนบเอกสารเพิ่มเติม" (same phone + ID + OTP login).
    if (currentLoanGroup === 'osm') {
      return `${new URL(process.env.OSM_URL || 'https://smartosm-sit.boontermeasycash.com:8443').origin}/services/online/login${path}?referer=web`;
    }
    return `${new URL(this.baseURL).origin}/portal/${currentLoanGroup}${path}`;
  }

  /** Logs in with phone + ID number and the SIT mock OTP; lands on the contract list. */
  /** Opens the portal; once more if a page still navigating cancels it, and without waiting for every image. */
  async openPortal(): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.page.goto(this.portalUrl('/attach-document'), { waitUntil: 'domcontentloaded' });
        return;
      } catch (e) {
        if (attempt >= 2 || !/ERR_ABORTED|Timeout/.test(String(e))) throw e;
      }
    }
  }

  async login(phone: string, idNumber: string): Promise<void> {
    await this.openPortal();
    await this.page.getByRole('textbox', { name: 'หมายเลขโทรศัพท์' }).fill(phone);
    await this.page.getByRole('textbox', { name: 'หมายเลขบัตรประชาชน' }).fill(idNumber);
    await this.page.getByRole('button', { name: 'ต่อไป' }).click();

    // Smart อสม.: its OTP page is a page of its own; until it opens, the first textbox is still the phone field.
    if (currentLoanGroup === 'osm') await this.page.waitForURL(/verifly-otp/, { timeout: 60_000, waitUntil: 'domcontentloaded' });

    // One box per digit; typing into the first moves on to the next by itself.
    // (Smart อสม.'s boxes have no label, and the first textbox on that page is the first digit.)
    const firstDigit = this.page
      .getByRole('textbox', { name: 'รหัส OTP หลักที่ 1' })
      .or(currentLoanGroup === 'osm' ? this.page.getByRole('textbox').first() : this.page.getByRole('textbox', { name: 'รหัส OTP หลักที่ 1' }))
      .first();
    await firstDigit.waitFor({ state: 'visible', timeout: 30_000 });
    await firstDigit.click();
    await firstDigit.pressSequentially(SIT_OTP);
    await this.page.getByRole('button', { name: 'ยืนยัน', exact: true }).click();
    await this.page.waitForURL(/\/attach-document/, { timeout: 30_000, waitUntil: 'commit' });
  }

  /** Opens the contract with this number (เลขที่สัญญา) from the list, to see what it asks for. */
  async openContract(contractNo: string): Promise<void> {
    await this.page.locator(`a[href*="c_code=${contractNo}"]`).click();
    await this.page.waitForURL(/\/attach-document\/detail/, { timeout: 30_000 });
    // Smart อสม. titles this page "แนบเอกสารเพิ่มเติม" instead.
    await this.page
      .getByText('เอกสารสำคัญในการสมัครสินเชื่อ')
      .or(this.page.getByRole('heading', { name: 'แนบเอกสารเพิ่มเติม', level: 5 }))
      .first()
      .waitFor({ state: 'visible', timeout: 30_000 });
    await this.fileInputs.first().waitFor({ state: 'attached', timeout: 15_000 });
  }

  /** Which of the two documents the page asks for, top to bottom (the same order as the file inputs). */
  async requestedDocs(): Promise<ReturnedDoc[]> {
    const found: { kind: ReturnedDoc; y: number }[] = [];
    for (const kind of Object.keys(HEADINGS) as ReturnedDoc[]) {
      const heading = this.page.getByText(HEADINGS[kind]).first();
      if (await heading.isVisible()) {
        found.push({ kind, y: (await heading.boundingBox())?.y ?? 0 });
      }
    }
    return found.sort((a, b) => a.y - b.y).map((f) => f.kind);
  }

  /** Number of upload slots (file inputs) on the page, whatever their label. */
  slotCount(): Promise<number> {
    return this.fileInputs.count();
  }

  /**
   * The file input of `kind`'s slot. Verified live: once a photo is accepted its file input is
   * removed (a "ลบรูปภาพ" button replaces it), so inputs can't be picked by position — take the
   * one right after the heading.
   */
  private async freeSlot(kind: ReturnedDoc): Promise<Locator> {
    const used = `ช่องแนบ "${kind}" ใช้ไปแล้ว (มีรูปอยู่แล้ว)`;
    const heading = this.page.getByText(HEADINGS[kind]).first();
    if (!(await heading.isVisible())) throw new Error(`หน้านี้ไม่มีช่องแนบ "${kind}"`);
    const input = heading.locator("xpath=following::input[@type='file'][1]");
    if (!(await input.count())) throw new Error(used);
    if (kind === 'idCard') {
      // With the ID card already attached, "the next input" would be the face slot's.
      const face = this.page.getByText(HEADINGS.face).first();
      if (await face.isVisible()) {
        const ownsInput = await input.evaluate(
          (el, faceEl) => !!(el.compareDocumentPosition(faceEl as Node) & Node.DOCUMENT_POSITION_FOLLOWING),
          await face.elementHandle(),
        );
        if (!ownsInput) throw new Error(used);
      }
    }
    return input;
  }

  /** Reads and dismisses the popup the app showed, if any. */
  private async takePopup(waitMs: number): Promise<string | undefined> {
    const dialog = this.page.getByRole('dialog').last();
    if (waitMs) await dialog.waitFor({ state: 'visible', timeout: waitMs }).catch(() => {});
    if (!(await dialog.isVisible())) return undefined;
    const text = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
    // The popup can close by itself before it is pressed: give the press a short limit, not the whole test.
    await dialog.getByRole('button', { name: 'ตกลง' }).click({ timeout: 5000 }).catch(() => {});
    await dialog.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    // Smart อสม. also confirms a good photo in a popup ("ตรวจสอบข้อมูลสำเร็จ กรุณาทำรายการต่อ"); that is
    // not a warning, so it is noted in the report and treated like no popup.
    if (/ตรวจสอบข้อมูลสำเร็จ/.test(text)) {
      test.info().annotations.push({ type: 'ข้อความหลังแนบ (สำเร็จ)', description: text });
      return undefined;
    }
    return text;
  }

  /**
   * Attaches `file` to the slot of `kind`; returns the text of any popup the app showed. The face
   * check (against the ID card) answers a few seconds after the upload, so a face attach waits
   * longer for its popup by default.
   */
  async attach(kind: ReturnedDoc, file: string, popupWaitMs = kind === 'face' ? 6000 : 0): Promise<{ popup?: string }> {
    const input = await this.freeSlot(kind);
    // The page checks the photo (OCR / face compare) with a request and shows its popup when that
    // answers. waitForLoadState('networkidle') returns at once on a page that already loaded, so it
    // never waited for that check; wait for the check's own answer instead.
    const checked = this.page
      .waitForResponse(
        (r) => ['xhr', 'fetch'].includes(r.request().resourceType()) && /ocr|face|compare|kyc|check|verify|upload/i.test(new URL(r.url()).pathname),
        { timeout: 30_000 },
      )
      .then(() => true, () => false);
    await input.setInputFiles(file);
    if (await checked) {
      // A chained check (upload → OCR → face) may still be running: let it finish before reading.
      await this.page.waitForResponse(() => true, { timeout: 1500 }).catch(() => {});
      return { popup: await this.takePopup(kind === 'face' ? 4000 : 2000) };
    }
    // No check request seen (another site's page): the old fixed waits.
    await this.page.waitForTimeout(1500);
    return { popup: await this.takePopup(popupWaitMs) };
  }

  /** Opens the contract list again; logs in only when the session has ended. */
  async hasContract(phone: string, idNumber: string, contractNo: string): Promise<boolean> {
    await this.openPortal();
    const phoneBox = this.page.getByRole('textbox', { name: 'หมายเลขโทรศัพท์' });
    const contract = this.page.locator(`a[href*="c_code=${contractNo}"]`);
    // The portal shows either the login form or the contract list (which may not list this contract).
    const list = this.page.locator('a[href*="c_code="]').first();
    await succeeds(phoneBox.or(list).first().waitFor({ state: 'visible', timeout: 15_000 }));
    if (await phoneBox.isVisible()) {
      await this.login(phone, idNumber);
      await succeeds(list.waitFor({ state: 'visible', timeout: 15_000 }));
    }
    return (await contract.count()) > 0;
  }

  /**
   * Smart อสม. also asks for the BAAC passbook and the 3-month bank statement on this page; they
   * are attached with the same sample image the application's extra documents use. Nothing happens
   * on pages that do not ask for them. Returns how many were attached.
   */
  async attachExtraDocuments(): Promise<number> {
    const asked = this.page.getByText(EXTRA_DOCUMENTS);
    let attached = 0;
    for (let i = 0; i < (await asked.count()); i++) {
      const input = asked.nth(i).locator('xpath=following::input[@type="file"][1]');
      if (!(await input.count())) continue;
      // Wait for the page's own upload request to answer, not for a quiet network plus 1 s.
      const uploaded = this.page.waitForResponse(
        (r) => r.request().method() === 'POST' && ['xhr', 'fetch'].includes(r.request().resourceType()),
        { timeout: 15_000 },
      );
      await input.setInputFiles(path.join(IMAGES_DIR, 'supporting-document.png'));
      await succeeds(uploaded);
      attached++;
    }
    return attached;
  }

  /** Presses "ตกลง" and reports whether the app moved on from the document page. */
  async submitAndExpectLeft(): Promise<boolean> {
    await this.attachExtraDocuments();
    const startUrl = this.page.url();
    await this.confirmButton.click();
    return this.leftUrl(startUrl, 30_000);
  }
}
