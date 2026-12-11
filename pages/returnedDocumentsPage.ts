import { Locator, Page } from '@playwright/test';
import { BasePage } from './basePage';
import { SIT_OTP } from '../utils/constants';
import { currentLoanGroup } from '../utils/loan/testData';

/** The two documents CP can send back (ตีกลับ) for re-upload. */
export type ReturnedDoc = 'idCard' | 'face';

/**
 * Section headings on the "เอกสารสำคัญในการสมัครสินเชื่อ" page (verified live on SIT).
 * Anchored at the start so the hint lines under each heading ("กรุณาถ่ายรูปตนเอง...") don't match.
 */
const HEADINGS: Record<ReturnedDoc, RegExp> = {
  idCard: /^\s*ถ่ายรูปบัตรประชาชน/,
  face: /^\s*ถ่ายรูปตนเอง/,
};

/**
 * Customer portal, "แนบเอกสารเพิ่มเติม" (/portal/<group>/attach-document), reached after login with
 * phone + ID number + OTP. The application is returned by hand in the back office beforehand;
 * this page only logs in, opens that contract and drives what the page asks for.
 *
 * Verified live: login, the contract list, the document headings and the two file inputs.
 * NOT yet verified (uploads would change the test application): what the page shows after a
 * photo is attached, and what happens on "ตกลง".
 */
export class ReturnedDocumentsPage extends BasePage {
  readonly fileInputs: Locator;
  readonly confirmButton: Locator;

  constructor(page: Page) {
    super(page);
    this.fileInputs = page.locator('input[type="file"]');
    // Scoped to <main>: popups have their own "ตกลง" button.
    this.confirmButton = page.getByRole('main').getByRole('button', { name: 'ตกลง', exact: true });
  }

  private portalUrl(path: string): string {
    return `${new URL(this.baseURL).origin}/portal/${currentLoanGroup}${path}`;
  }

  /** Logs in with phone + ID number and the SIT mock OTP; lands on the contract list. */
  async login(phone: string, idNumber: string): Promise<void> {
    await this.page.goto(this.portalUrl('/attach-document'));
    await this.page.getByRole('textbox', { name: 'หมายเลขโทรศัพท์' }).fill(phone);
    await this.page.getByRole('textbox', { name: 'หมายเลขบัตรประชาชน' }).fill(idNumber);
    await this.page.getByRole('button', { name: 'ต่อไป' }).click();

    // One box per digit; typing into the first moves on to the next by itself.
    const firstDigit = this.page.getByRole('textbox', { name: 'รหัส OTP หลักที่ 1' });
    await firstDigit.waitFor({ state: 'visible', timeout: 30_000 });
    await firstDigit.click();
    await firstDigit.pressSequentially(SIT_OTP);
    await this.page.getByRole('button', { name: 'ยืนยัน', exact: true }).click();
    await this.page.waitForURL(/\/attach-document(\?.*)?$/, { timeout: 30_000 });
  }

  /** Opens the contract with this number (เลขที่สัญญา) from the list, to see what it asks for. */
  async openContract(contractNo: string): Promise<void> {
    await this.page.locator(`a[href$="c_code=${contractNo}"]`).click();
    await this.page.waitForURL(/\/attach-document\/detail/, { timeout: 30_000 });
    await this.page.getByText('เอกสารสำคัญในการสมัครสินเชื่อ').waitFor({ state: 'visible', timeout: 30_000 });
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

  /** Attaches `file` to the slot of `kind`; returns the text of any popup the app showed. */
  async attach(kind: ReturnedDoc, file: string, popupWaitMs = kind === 'face' ? 6000 : 0): Promise<{ popup?: string }> {
    // Verified live: once a photo is accepted its file input is removed (a "ลบรูปภาพ" button
    // replaces it), so inputs can't be picked by position — take the one right after the heading.
    const heading = this.page.getByText(HEADINGS[kind]).first();
    if (!(await heading.isVisible())) throw new Error(`หน้านี้ไม่มีช่องแนบ "${kind}"`);
    const input = heading.locator("xpath=following::input[@type='file'][1]");
    if (!(await input.count())) throw new Error(`ช่องแนบ "${kind}" ใช้ไปแล้ว (มีรูปอยู่แล้ว)`);
    if (kind === 'idCard') {
      // With the ID card already attached, "the next input" would be the face slot's.
      const face = this.page.getByText(HEADINGS.face).first();
      if (await face.isVisible()) {
        const ownsInput = await input.evaluate(
          (el, faceEl) => !!(el.compareDocumentPosition(faceEl as Node) & Node.DOCUMENT_POSITION_FOLLOWING),
          await face.elementHandle()
        );
        if (!ownsInput) throw new Error('ช่องแนบ "idCard" ใช้ไปแล้ว (มีรูปอยู่แล้ว)');
      }
    }
    await input.setInputFiles(file);
    await this.page.waitForLoadState('networkidle');
    await this.page.waitForTimeout(1500);

    // The face check (against the ID card) answers a few seconds later than the upload itself.
    const dialog = this.page.getByRole('dialog').last();
    let popup: string | undefined;
    if (popupWaitMs) await dialog.waitFor({ state: 'visible', timeout: popupWaitMs }).catch(() => {});
    if (await dialog.isVisible()) {
      popup = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
      await dialog.getByRole('button', { name: 'ตกลง' }).click();
      await dialog.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
    return { popup };
  }

  /** Opens the contract list again; logs in only when the session has ended. */
  async hasContract(phone: string, idNumber: string, contractNo: string): Promise<boolean> {
    await this.page.goto(this.portalUrl('/attach-document'));
    await this.page.waitForLoadState('networkidle');
    if (await this.page.getByRole('textbox', { name: 'หมายเลขโทรศัพท์' }).isVisible()) {
      await this.login(phone, idNumber);
      await this.page.waitForLoadState('networkidle');
    }
    return (await this.page.locator(`a[href$="c_code=${contractNo}"]`).count()) > 0;
  }

  /** Presses "ตกลง" and reports whether the app moved on from the document page. */
  async submitAndExpectLeft(): Promise<boolean> {
    const startUrl = this.page.url();
    await this.confirmButton.click();
    return this.leftUrl(startUrl, 30_000);
  }
}
