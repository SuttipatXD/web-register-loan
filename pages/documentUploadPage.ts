import { Page, Locator, expect } from '@playwright/test';
import { BasePage } from './basePage';
import { pollUntil, succeeds } from '../utils/wait';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Document upload flow, verified live against SIT:
 * 1. "เริ่มถ่ายภาพ" opens a live-camera ID-card capture view with NO gallery fallback — if the
 *    camera is inaccessible it shows a blocking "ไม่สามารถทำรายการได้" error (OK-only).
 * 2. Retrying once more after dismissing that error moves past the live-camera step entirely
 *    and lands on a document checklist page (ID card photo, selfie-with-ID, and optional/
 *    required supporting docs — bank passbook, certificate, payslip, 3-month bank statement).
 * 3. That checklist page's upload triggers are plain `<input type="file" accept="image/*">`
 *    elements (no `capture` attribute) — no camera involved, so they can be filled directly.
 */
/** Photos for the ID-card and selfie slots; paths are relative to the images dir (or absolute). */
export interface KycPhotos {
  idCard?: string;
  selfie?: string;
}

/** Part of the passbook slot's document name; its file_id differs between loan groups. */
export const PASSBOOK_DOCUMENT = 'หน้าสมุดบัญชี';

export class DocumentUploadPage extends BasePage {
  readonly openCameraButton: Locator;
  readonly cameraErrorOkButton: Locator;
  readonly fileInputs: Locator;
  readonly submitButton: Locator;
  readonly previewButtons: Locator;
  // File-input ids double as the backend's document "file_id" values (verified live by
  // intercepting the app's own upload calls: FormData carries `file_id=531` for the input
  // with id="531"). The checklist page itself fetches
  // GET /api/groups/moih/applications/{id}/documents on load, which returns
  // {"documents":[{"file_id":"531","required":true,...}, ...]} — the authoritative source for
  // which slots are required. Capturing it here (registered before navigation, so it's in
  // place before the checklist ever loads) replaces an earlier DOM-climbing approach that
  // parsed each row's "*" label text and mis-attributed labels across rows once the ancestor
  // search overreached past a row's own boundary into a sibling's.
  private readonly requiredFileIds = new Set<string>();

  /** file_id → document name, from the same documents response. */
  private readonly documentNames = new Map<string, string>();

  constructor(page: Page) {
    super(page);
    // Exact match: a broad substring match here can accidentally hit a checklist row's
    // upload button, whose accessible name also contains "ถ่ายรูป" (e.g. "ถ่ายรูปบัตรประชาชน...").
    this.openCameraButton = page.getByRole('button', { name: 'เริ่มถ่ายภาพ', exact: true });
    this.cameraErrorOkButton = page.getByRole('button', { name: 'ตกลง' });
    this.fileInputs = page.locator('input[type="file"]');
    this.previewButtons = page.getByRole('button', { name: 'เปลี่ยนรูปภาพ' });
    this.submitButton = page.getByRole('button', { name: /ยืนยัน|ส่งข้อมูล|ถัดไป/ });

    page.on('response', async (res) => {
      if (res.request().method() !== 'GET' || !/\/applications\/\d+\/documents$/.test(res.url())) {
        return;
      }
      const json = await res.json().catch(() => null);
      for (const doc of json?.documents ?? []) {
        this.documentNames.set(String(doc.file_id), String(doc.file_name));
        if (doc?.required) {
          this.requiredFileIds.add(String(doc.file_id));
        }
      }
    });
  }

  /**
   * Clicks the live-camera capture trigger with no camera permission granted and dismisses the
   * resulting error, repeating until the document checklist (file inputs) actually appears.
   * Verified live: this usually takes two attempts (the second error explicitly invites
   * picking a photo instead), but the exact count isn't fully reliable, so this retries up to
   * `maxAttempts` rather than assuming a fixed number.
   */
  async triggerCameraAndExpectDenied(maxAttempts = 8): Promise<void> {
    await this.page.context().clearPermissions();
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (await this.fileInputs.count()) {
        return;
      }
      // isVisible() is an instant, non-waiting check — calling it right at the top of the loop
      // can catch the button mid-transition (still rendering after the previous dismiss) and
      // read as false even though it appears a moment later. waitFor() here gives it a real
      // chance instead of bailing out of the whole retry loop on a one-off timing miss.
      const cameraButtonAppeared = await succeeds(this.openCameraButton.waitFor({ state: 'visible', timeout: 5000 }));
      if (!cameraButtonAppeared) {
        // Neither the camera button nor the checklist yet — the document list can still be
        // loading ("กำลังโหลดรายการเอกสาร...") under load. Give the checklist time to mount
        // before spending another attempt.
        const checklist = await succeeds(this.fileInputs.first().waitFor({ state: 'attached', timeout: 15000 }));
        if (checklist) return;
        continue;
      }

      // The button can flicker between visible/detached across a re-render right after it
      // appears (verified live: a click can get stuck retrying against a detaching element
      // for minutes straight, burning the whole test timeout on one click). Bound each click
      // attempt short and fall back to the outer retry loop — which re-waits for a fresh,
      // stable instance of the button — instead of letting one click attempt eat the budget.
      let clicked = false;
      for (let clickTry = 0; clickTry < 3 && !clicked; clickTry++) {
        try {
          await this.openCameraButton.click({ timeout: 5000 });
          clicked = true;
        } catch {
          await this.page.waitForTimeout(500);
        }
      }
      if (!clicked) {
        continue;
      }

      // After clicking, either the blocking camera-error dialog appears (dismiss it and
      // retry) or the app has already moved straight to the document checklist with no
      // dialog at all — clicking cameraErrorOkButton unconditionally in that second case
      // hangs forever waiting for a dialog that was never going to appear.
      const outcome = await Promise.race([
        this.cameraErrorOkButton.waitFor({ state: 'visible', timeout: 10000 }).then(() => 'dialog' as const),
        this.fileInputs.first().waitFor({ state: 'attached', timeout: 10000 }).then(() => 'checklist' as const),
      ]).catch(() => 'neither' as const);

      if (outcome === 'dialog') {
        // The dialog can detach mid-click (re-render); the outer loop retries, so don't fail here.
        await this.cameraErrorOkButton.click({ timeout: 5000 }).catch(() => {});
      } else if (outcome === 'checklist') {
        return;
      }
      // After "ตกลง" the app takes the customer to the document checklist on its own, a moment
      // later (seen 15/12/2026: ~0.5-1 s after the dismiss). waitForLoadState('networkidle') returns
      // at once on a loaded page, so the loop used to press "เริ่มถ่ายภาพ" again within 0.2 s and
      // never let that happen (8 attempts in 1.4 s, then "checklist never appeared"). Wait for it, but
      // not long: the first refusal always stays on the camera page (11 of 11 on 22/12/2026), and when
      // the checklist does come it takes under 1 s.
      if (await succeeds(this.fileInputs.first().waitFor({ state: 'attached', timeout: 3000 }))) return;
    }
    if (!(await this.fileInputs.count())) {
      throw new Error(`Document checklist never appeared after ${maxAttempts} camera-dismiss attempts.`);
    }
  }

  /**
   * Fills only the checklist rows marked required (their label ends in "*") with images from
   * `imagesDir`, skipping the optional supporting-document rows entirely. Verified live: the
   * checklist exposes 8 file inputs — 6 map to visible labeled rows (3 required, 3 optional)
   * and 2 are unlabeled optional "extra document" slots with no row text at all.
   *
   * KNOWN SIT-ENVIRONMENT ISSUE (not fixable from this test): every upload to
   * POST /api/groups/moih/applications/{id}/documents currently returns
   * 422 {"message":"ไฟล์แนบผิดพลาด"} ("attached file invalid"), regardless of file content.
   * Confirmed by direct investigation — ruled out, in order: byte-identical files reused
   * across document-type slots; file corruption (valid PNG signature); file size/dimensions
   * (a trivial ~2KB placeholder fails identically to a 1.4MB real photo); wrong multipart
   * shape (intercepted the app's own `fetch`/XHR calls and confirmed the FormData is exactly
   * `file_id=<slot id>` + `file=<valid image/png File>`, matching what a real browser upload
   * would send); and semantic mismatch (the actual ID card photo sent to the ID-card slot still
   * fails). Since a correctly-shaped request with a genuine ID card photo is rejected
   * identically to a 2KB placeholder, the fault is server-side in this SIT environment, not in
   * how this page constructs the upload. Left as best-effort per QA direction — this method
   * still attempts the uploads and will succeed automatically once the SIT backend is fixed.
   */
  async attachPhotosUntilQuotaReached(
    imagesDir: string,
    photos: KycPhotos = {},
    skipDocuments: string[] = []
  ): Promise<number> {
    // The app validates the first slot client-side ("กรุณาเลือกภาพบัตรประชาชน...") so each slot
    // needs the right kind of photo: slot 1 = ID card, slot 2 = selfie with ID, rest = other docs.
    this.imagesDir = imagesDir;
    const pick = (name: string): string => {
      const file = path.resolve(imagesDir, name);
      if (!fs.existsSync(file)) throw new Error(`Missing test image ${file}`);
      return file;
    };
    const idCard = pick(photos.idCard ?? 'id-card-male.jpeg');
    const face = pick(photos.selfie ?? 'selfie-male.png');
    const other = pick('supporting-document.png');

    // The checklist's file inputs mount progressively, and the documents-list answer (names,
    // required slots) arrives with them: wait until both are in, not a fixed time.
    await this.waitForChecklistSettled(true);

    const inputIds = await this.fileInputs.evaluateAll((inputs) =>
      inputs.map((el) => (el as HTMLInputElement).id)
    );

    // A name that matches no slot would silently skip nothing.
    const skipIds = new Set<string>();
    for (const name of skipDocuments) {
      const ids = inputIds.filter((id) => this.documentNames.get(id)?.includes(name));
      if (!ids.length) {
        throw new Error(`No "${name}" slot to skip; checklist: ${[...this.documentNames.values()].join(' | ')}`);
      }
      ids.forEach((id) => skipIds.add(id));
    }

    const filled = await this.attachToAllSlots(
      inputIds.length,
      (i) => (i === 0 ? idCard : i === 1 ? face : other),
      3,
      (i) => skipIds.has(inputIds[i])
    );
    await this.waitUntilReadyToSubmit();
    return filled;
  }

  /**
   * Attaches `file` to one checklist slot (0 = ID card, 1 = selfie) once and reports what the app
   * did: whether it showed a preview (accepted) and the text of any popup, which is then closed.
   */
  async attachOnce(slot: number, file: string): Promise<{ previewed: boolean; popup?: string }> {
    await this.waitForChecklistSettled(true);
    const before = await this.previewButtons.count();
    await this.fileInputs.nth(slot).setInputFiles(file);
    const previewed = await this.waitForPreview(before);
    // A popup can come a moment after the preview: wait for it, but no longer than before.
    await succeeds(this.cameraErrorOkButton.waitFor({ state: 'visible', timeout: 1500 }));
    let popup: string | undefined;
    if (await this.cameraErrorOkButton.isVisible()) {
      popup = (await this.page.getByRole('dialog').last().innerText().catch(() => ''))
        .replace(/\s+/g, ' ')
        .trim();
      if (!popup) {
        popup = (await this.cameraErrorOkButton.locator('xpath=ancestor::div[2]').innerText()).replace(/\s+/g, ' ').trim();
      }
    }
    await this.dismissErrorDialog();
    return { previewed: previewed && (await this.previewButtons.count()) > before, popup };
  }

  /**
   * Attach every slot (required and optional). A slot counts as filled once the app shows a
   * preview for it, i.e. one more "เปลี่ยนรูปภาพ" (change photo) button appears. If the photo is
   * rejected (error dialog, no preview) dismiss the dialog and attach the same photo again: the
   * app rejects a slot's uploads until its quota of attempts is used up (3), so it's the attempt
   * count that gets it accepted, not a different picture.
   */
  private async attachToAllSlots(
    slotCount: number,
    fileFor: (index: number) => string,
    maxAttempts = 3,
    skip: (index: number) => boolean = () => false,
    checkedSlots = 2
  ): Promise<number> {
    let filled = 0;
    for (let i = 0; i < slotCount; i++) {
      if (skip(i)) continue;
      const file = fileFor(i);
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const before = await this.previewButtons.count();
        // The app can redirect on mid-stage (e.g. to the insurance site) and drop the inputs.
        const attached = await succeeds(this.fileInputs.nth(i).setInputFiles(file, { timeout: 10000 }));
        if (!attached) return filled;
        const previewed = await this.waitForPreview(before);
        // The ID card and selfie (the first `checkedSlots`) are checked (OCR / face) and their popup
        // can come a moment after the preview, so wait for it there. Other documents are not
        // checked: close a popup only if one is already up, without waiting 1.5 s for nothing.
        if (previewed && i >= checkedSlots) await this.closeErrorDialogIfShown();
        else await this.dismissErrorDialog();
        if (previewed) {
          filled++;
          break;
        }
      }
    }
    return filled;
  }

  /**
   * Some products (ทะเบียนรถแลกเงิน, ...) chain extra "กรุณาแนบเอกสารเพิ่มเติม" stages after the
   * first submit (supporting papers, then car photos, ...). Attaches every slot of each stage
   * and submits, until no further stage shows up; returns the number of photos attached.
   */
  async attachAdditionalDocumentsIfAsked(imagesDir: string, maxStages = 5): Promise<number> {
    this.imagesDir = imagesDir;
    let total = 0;
    for (let stage = 0; stage < maxStages; stage++) {
      // Let the previous submit land: the app leaves /documents, or the next stage replaces the
      // filled slots (no previews left). Up to 8 s, instead of a fixed 2.5 s every time.
      await pollUntil(
        this.page,
        async () => !/\/documents/.test(this.page.url()) || (await this.previewButtons.count()) === 0,
        8000,
      );
      // Past the document stages once the app moves on (e.g. to /insurance or OTP).
      if (!/\/documents/.test(this.page.url())) break;
      const asked = await succeeds(this.page.getByText('กรุณาแนบเอกสารเพิ่มเติม').waitFor({ state: 'visible', timeout: stage === 0 ? 8000 : 4000 }));
      if (!asked || (await this.previewButtons.count()) > 0) break;

      // Stages swap the file inputs in place; wait for the new set to mount and settle.
      // No inputs means we're already being redirected on (e.g. to the insurance site).
      const mounted = await succeeds(this.fileInputs.first().waitFor({ state: 'attached', timeout: 5000 }));
      if (!mounted) break;
      await this.waitForChecklistSettled(false);
      total += await this.attachToAllSlots(
        await this.fileInputs.count(),
        () => this.imagePath('supporting-document.png'),
        3,
        () => false,
        0 // supporting papers and car photos: no OCR / face check
      );
      // The last stage asks to consent to the company taking possession of the vehicle.
      const possession = this.page.getByRole('checkbox').first();
      // Only on our own document page — a late redirect to the insurer's site has checkboxes too.
      if (
        /\/documents/.test(this.page.url()) &&
        (await possession.count()) &&
        !(await possession.isChecked())
      ) {
        // The box is styled over: a pointer click sometimes does not toggle it ("Clicking the checkbox did
        // not change its state", seen on car loans). Toggle it the way a tap does, through the box itself.
        await possession.evaluate((box) => (box as HTMLInputElement).checked || (box as HTMLInputElement).click());
        await expect(possession, 'ติ๊กยินยอมเอกสารไม่ติด').toBeChecked({ timeout: 5000 });
      }
      // The app may have already redirected on mid-stage (inputs gone) — nothing left to submit.
      if (!(await this.fileInputs.count())) break;
      await this.waitUntilReadyToSubmit();
      await this.submit();
    }
    return total;
  }

  private imagesDir = '';
  private imagePath(name: string): string {
    return path.join(this.imagesDir, name);
  }

  /** Waits for a new preview to appear (upload + server checks done); false if none shows up. */
  private async waitForPreview(countBefore: number, timeout = 15000): Promise<boolean> {
    let previewed = false;
    await pollUntil(
      this.page,
      async () => {
        previewed = (await this.previewButtons.count()) > countBefore;
        // A rejection dialog means no preview is coming for this photo.
        return previewed || (await this.cameraErrorOkButton.isVisible());
      },
      timeout
    );
    return previewed;
  }

  private async dismissErrorDialog(): Promise<void> {
    // Rejection dialogs can pop up a moment after the upload settles: wait up to 1.5 s for one.
    await succeeds(this.cameraErrorOkButton.waitFor({ state: 'visible', timeout: 1500 }));
    await this.closeErrorDialogIfShown();
  }

  /** Closes the error popup (again, while another one follows), without waiting for one to come. */
  private async closeErrorDialogIfShown(): Promise<void> {
    for (let i = 0; i < 5 && (await this.cameraErrorOkButton.isVisible()); i++) {
      await this.cameraErrorOkButton.click({ timeout: 5000 }).catch(() => {});
      await succeeds(this.cameraErrorOkButton.waitFor({ state: 'hidden', timeout: 2000 }));
    }
  }

  /**
   * Waits until the checklist's file inputs stop mounting (the same count on two checks 300 ms
   * apart) and, with `needDocumentList`, the documents-list answer has been read. Up to 10 s.
   */
  private async waitForChecklistSettled(needDocumentList: boolean): Promise<void> {
    await this.fileInputs.first().waitFor({ state: 'attached' });
    let last = -1;
    await pollUntil(
      this.page,
      async () => {
        const n = await this.fileInputs.count();
        const stable = n === last && (!needDocumentList || this.documentNames.size > 0);
        last = n;
        return stable;
      },
      10_000,
    );
  }

  /**
   * Polls the submit button instead of a fixed wait, since the checklist's async per-file
   * uploads (verified live: identical placeholder thumbnails appear immediately regardless of
   * upload state, so that's not a usable signal) take a variable amount of time to register.
   */
  private async waitUntilReadyToSubmit(timeout = 30000): Promise<void> {
    if (await pollUntil(this.page, () => this.submitButton.isEnabled(), timeout, 500)) return;
    throw new Error(
      'Document checklist "ถัดไป" button never became enabled — a required upload likely failed to register.'
    );
  }

  async submit(): Promise<void> {
    await this.submitButton.click();
  }
}
