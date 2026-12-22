import { test, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as crypto from 'crypto';
import * as path from 'path';
import { ReturnedDocumentsPage, type ReturnedDoc } from '../pages/returnedDocumentsPage';
import type { KycResults } from '../pages/backOfficePage';
import { describeCase } from '../utils/describeCase';
import { IMAGES_DIR } from '../utils/constants';
import type { LoanProduct } from '../utils/loan/catalog';
import { createReturnedContract, createReturnedPair, readKycResults, type ReturnedContract } from '../utils/loan/returnFlow';
import type { Who } from '../utils/loan/applicantCard';
import { currentLoanGroup } from '../utils/loan/testData';

/**
 * แนบเอกสารเพิ่มหลังทีม CP ตีกลับ (ClickUp z8z2zznzdg)
 *
 * แต่ละเคส = สัญญาใหม่ 1 สัญญา: สมัครสินเชื่อด้วยผู้สมัคร/ผู้ค้ำที่สุ่มใหม่ (บัตรที่แนบพิมพ์ตามข้อมูลที่กรอก)
 * → BO ตีกลับตามเงื่อนไขของเคส (ส่ง SMS จริงทุกครั้ง) → login พอร์ทัล "แนบเอกสารเพิ่มเติม"
 * ด้วยเบอร์ + เลขบัตร + OTP จำลอง ต้องตั้ง BO_USERNAME / BO_PASSWORD ใน .env
 * และ personalInfo ใน utils/loan/testData.ts
 *
 * ตรวจสิ่งที่เห็นบนหน้าจอพอร์ทัล (ข้อความเตือน ปุ่มตกลง หน้าที่ไปต่อ) และอ่านผล OCR / Face Compare
 * จากหน้าตรวจ KYC ใน BO หลังส่ง
 */

// ---------- เอกสารที่ถูกตีกลับ ----------

/** What CP sent back: both photos, or only the ID card, or only the face. */
type DocsKind = 'both' | 'idOnly' | 'faceOnly';

const DOCS: Record<DocsKind, ReturnedDoc[]> = {
  both: ['idCard', 'face'],
  idOnly: ['idCard'],
  faceOnly: ['face'],
};
const LABEL: Record<DocsKind, string> = {
  both: 'บัตรประชาชนและรูปถ่ายใบหน้า',
  idOnly: 'บัตรประชาชนอย่างเดียว',
  faceOnly: 'รูปถ่ายใบหน้าอย่างเดียว',
};
const whoLabel = (who: Who): string => (who === 'borrower' ? 'ผู้กู้' : 'ผู้ค้ำ');

// ---------- รูปที่ใช้ ----------

const image = (name: string): string => {
  const file = path.resolve(IMAGES_DIR, name);
  if (!fs.existsSync(file)) throw new Error(`Missing test image ${file}`);
  return file;
};
// The portal rejects files over 2 MB ("ไฟล์ต้องมีขนาดไม่เกิน 2 MB"), so id-card-male.jpeg / selfie-male.png can't be used.
/** Label only: the clear card is drawn per contract (utils/loan/idCardImage.ts) and prints the applicant's own details. */
const CLEAR_ID_CARD = 'บัตรที่พิมพ์ตามข้อมูลผู้สมัคร';
const BLURRY_ID_CARD = 'kyc/id-card-male-blurry.jpeg';
const FACE_ONE = 'selfie-male-under-2mb.jpeg'; // selfie-male.png resized/recompressed to 0.16 MB
const FACE_TWO_PEOPLE = 'kyc/selfie-two-people.jpeg';
const FACE_OTHER_PERSON = 'selfie-female-red-bg.png'; // a woman — not the man on id-card-male / selfie-male.png
const FACE_NONE = 'kyc/selfie-no-face.jpeg'; // landscape, nobody in it

// ---------- ข้อความที่หน้าเว็บแสดง ----------

const BLUR_WARNING = 'เห็นข้อมูลชัดเจน';
const MISMATCH_WARNING = 'ไม่ตรงกับภาพบัตรประชาชน';
/**
 * The popup for a face that is not the card owner. Smart อสม. words it differently, and when only the
 * face was sent back it shows its general "unclear photo" message (seen 16/12/2026, accepted by QA).
 */
const mismatchWarning = (cardReturned: boolean): string => {
  if (currentLoanGroup !== 'osm') return MISMATCH_WARNING;
  return cardReturned ? 'ไม่ตรงกับภาพบนบัตรประชาชน' : 'ภาพถ่ายคู่บัตรประชาชนที่เห็นข้อมูลชัดเจน';
};

const PREREQUISITE = 'BO_USERNAME / BO_PASSWORD ใน .env และ personalInfo ใน testData (สมัครสัญญาใหม่ให้เองทุกเคส)';
const NO_POPUP = '(ไม่มีข้อความ)';

// ---------- ตัวช่วยของเคส ----------

/** The contract the running test created (for reading its results in the BO afterwards). */
let current: ReturnedContract;

/**
 * One case = one new contract: applies for a loan with a fresh applicant, has the BO send the
 * photos back, then logs in to the customer portal and opens the contract.
 */
async function openReturned(
  page: Page,
  who: Who,
  kind: DocsKind,
  /** Photos the system keeps from application time (only the selfie is used). */
  photos?: { idCard?: string; selfie?: string },
  /** Lets cases that run one after another reuse the contract the first of them created. */
  shared?: { contract?: ReturnedContract },
  /** Apply with another product than the usual one. */
  product?: LoanProduct,
): Promise<ReturnedDocumentsPage> {
  const created = shared?.contract ?? (await createReturnedContract(page, who, DOCS[kind], photos, product));
  test.skip(!created, 'ต้องตั้ง personalInfo ใน utils/loan/testData.ts และ BO_USERNAME / BO_PASSWORD ใน .env');
  if (shared) shared.contract = created!;

  current = created!;
  const returned = new ReturnedDocumentsPage(page);
  // Smart อสม. with a selfie of the test's own: the application warned twice about it. Come back as a
  // customer would, with nothing kept from the application, so the new photos are checked from scratch.
  if (currentLoanGroup === 'osm' && photos?.selfie) {
    await returned.openPortal();
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.context().clearCookies();
  }
  await returned.login(created!.phone, created!.idNumber);
  await returned.openContract(created!.contractNo);
  return returned;
}

/** The photo to attach for `kind`: this contract's own clear card, or a normal face. */
const correctPhoto = (kind: ReturnedDoc): string => image(kind === 'idCard' ? current.idCardFile : FACE_ONE);

/** Reads the OCR / Face Compare results from the BO and notes them in the report. */
async function boResults(page: Page, label = ''): Promise<KycResults> {
  const r = await readKycResults(page, current.idNumber, `bo-panel${label}`);
  await test.info().attach(`bo-result${label}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  test.info().annotations.push({
    type: `ผลใน BO${label}`,
    description: `OCR ตอนสมัคร: ${r.ocrAtApply} | OCR รอบล่าสุด: ${r.ocr} | Face Compare ตอนสมัคร: ${r.faceCompareAtApply} | Face Compare รอบล่าสุด: ${r.faceCompare}`,
  });
  return r;
}

const noteResult = (description: string): void => {
  test.info().annotations.push({ type: 'ผลจริง', description });
};
const notePopup = (popup: string | undefined, label = 'ข้อความตอนแนบ'): void => noteResult(`${label}: ${popup ?? '(ไม่มี)'}`);

/** Notes which file went into which slot (with its SHA-256) so the report shows exactly what was used. */
async function attachLogged(returned: ReturnedDocumentsPage, kind: ReturnedDoc, name: string, popupWaitMs?: number) {
  const file = image(name);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
  test.info().annotations.push({ type: 'รูปที่แนบ', description: `${kind}: ${path.basename(name)} (sha256 ${sha})` });
  return returned.attach(kind, file, popupWaitMs);
}

/** Attaches the same photo three times, notes what each attempt showed and returns the popups. */
async function attachThrice(returned: ReturnedDocumentsPage, kind: ReturnedDoc, name: string, label = ''): Promise<(string | undefined)[]> {
  const popups: (string | undefined)[] = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    // The same photo as a new file each time: picking the very same file again sends nothing to the
    // server (seen 16/12/2026), while a customer who retakes the photo always gives a new file.
    const copy = test.info().outputPath(`attempt-${attempt}-${path.basename(name)}`);
    fs.copyFileSync(image(name), copy);
    popups.push((await attachLogged(returned, kind, copy)).popup);
  }
  noteResult(label + popups.map((p, i) => `ครั้งที่ ${i + 1}: ${p ?? NO_POPUP}`).join(' | '));
  return popups;
}

/** Warnings on attempts 1 and 2, and nothing on attempt 3 (the system stops checking). */
function expectWarnedTwiceThenReleased(popups: (string | undefined)[], warning: string, what = ''): void {
  expect(popups[0], `${what}ครั้งที่ 1 ต้องเตือน`).toContain(warning);
  expect(popups[1], `${what}ครั้งที่ 2 ต้องเตือน`).toContain(warning);
  expect(popups[2], `${what}ครั้งที่ 3 ต้องปล่อย (ไม่เตือน)`).toBeUndefined();
}

/** A face that is not the card owner: the page itself rejects it and keeps "ตกลง" disabled. */
async function expectRejectedAsMismatch(returned: ReturnedDocumentsPage, popup: string | undefined, cardReturned: boolean): Promise<void> {
  expect(popup, 'ใบหน้าคนละคนต้องมีข้อความเตือน').toContain(mismatchWarning(cardReturned));
  await expect(returned.confirmButton).toBeDisabled();
}

test.use({ screenshot: { mode: 'on', fullPage: true } });
// Every case builds its own contract with a fresh applicant, so cases don't depend on each other and
// can run in parallel workers. Cases that must share one contract are grouped in a describe below.
// Smart อสม.'s application form is long and a guarantor's case runs a second journey (7 minutes was not enough).
// Smart อสม.: one retry, for a SIT hiccup while preparing the contract (the report marks such a case
// "flaky", apart from cases that passed first time).
test.describe.configure({ mode: 'parallel', retries: currentLoanGroup === 'osm' ? 1 : 0, timeout: currentLoanGroup === 'osm' ? 720_000 : 420_000 });

// Stop with a clear reason when SIT or the BO is down, instead of every case failing on its own.
test.beforeAll(async ({ request }) => {
  const sites = [`${(process.env.BO_URL || 'https://bo-sit.fsmartcapital.co.th:8445').replace(/\/$/, '')}/login/`];
  if (currentLoanGroup === 'osm') sites.push(process.env.OSM_URL || 'https://smartosm-sit.boontermeasycash.com:8443/services/loan?id=&authorization=&session=');
  for (const url of sites) {
    const status = await request.get(url, { timeout: 30_000 }).then((r) => r.status(), (e) => String(e).slice(0, 80));
    if (typeof status !== 'number' || status >= 500) throw new Error(`ระบบไม่พร้อม: ${new URL(url).host} ตอบ ${status}`);
  }
});


test.describe(`[${currentLoanGroup}] แนบเอกสารเพิ่มหลังทีม CP ตีกลับ`, { tag: '@return-docs' }, () => {
  // ---------- ตีกลับ 1 สัญญา ใช้ 2 เคส: ดูหน้าจอก่อน แล้วแนบส่งต่อ ----------
  // The display case only reads the page, so the contract it opens is still unsent for the submit case
  // right after it: each pair builds one contract instead of two. A describe in 'default' mode keeps the
  // pair in one worker, in order.
  const pairs: { display: string; submit: string; who: Who; kind: DocsKind }[] = [
    { display: 'TC_001', submit: 'TC_002', who: 'borrower', kind: 'both' },
    { display: 'TC_003', submit: 'TC_004', who: 'guarantor', kind: 'both' },
    { display: 'TC_011', submit: 'TC_012', who: 'borrower', kind: 'idOnly' },
    { display: 'TC_013', submit: 'TC_014', who: 'guarantor', kind: 'idOnly' },
    { display: 'TC_017', submit: 'TC_018', who: 'borrower', kind: 'faceOnly' },
    { display: 'TC_019', submit: 'TC_020', who: 'guarantor', kind: 'faceOnly' },
  ];

  for (const c of pairs) {
    test.describe(`${c.display}/${c.submit} ${whoLabel(c.who)} ตีกลับ${LABEL[c.kind]}`, () => {
      test.describe.configure({ mode: 'default' });
      const shared: { contract?: ReturnedContract } = {};

      // ---------- หน้าจอต้องขอเฉพาะเอกสารที่ถูกตีกลับ ----------
      test(`${c.display} ${whoLabel(c.who)}: ตีกลับ${LABEL[c.kind]} หน้าจอต้องขอเฉพาะที่ตีกลับ`, async ({ page }) => {
        describeCase({
          id: c.display,
          rule: `ทีม CP ตีกลับ${LABEL[c.kind]}ของ${whoLabel(c.who)}`,
          steps: 'เข้าเมนูแนบเอกสารเพิ่มเติม login ด้วยเลขบัตร เบอร์โทร และ OTP เลือกสัญญาที่ตีกลับ แล้วดูหัวข้อที่ขอให้แนบ',
          expected: `เห็นหัวข้อให้แนบเฉพาะ${LABEL[c.kind]} (ถ่ายรูปบัตรประชาชน / ถ่ายรูปตนเอง) ส่วนเอกสารอื่นไม่ตรวจในเคสนี้`,
          prerequisite: PREREQUISITE,
        });

        const returned = await openReturned(page, c.who, c.kind, undefined, shared);

        const docs = await returned.requestedDocs();
        expect(docs, `หน้าขอเอกสาร: ${docs.join(', ') || '(ไม่เจอหัวข้อ)'}`).toEqual(DOCS[c.kind]);
        // Only the ID card and selfie slots are checked (requestedDocs above). Other documents the page
        // may also list, such as the bank book and statement on Smart อสม., are not part of this case.
        expect(await returned.slotCount(), 'จำนวนช่องแนบ').toBeGreaterThanOrEqual(DOCS[c.kind].length);
      });

      // ---------- แนบแล้วส่งสำเร็จ ----------
      test(`${c.submit} ${whoLabel(c.who)}: แนบ${LABEL[c.kind]}ที่ถูกต้อง แล้วส่งสำเร็จ`, async ({ page }) => {
        describeCase({
          id: c.submit,
          rule: `ตีกลับ${LABEL[c.kind]}ของ${whoLabel(c.who)} แนบรูปที่ถูกต้องแล้วต้องส่งต่อได้`,
          steps: `login แล้วเปิดสัญญาที่ตีกลับ แนบ${LABEL[c.kind]} (บัตรชัด / ใบหน้า 1 คน) แล้วกดตกลง`,
          expected: 'ไม่มีข้อความแจ้งเตือนข้อผิดพลาด และระบบไปต่อ ไม่ค้างหน้าแนบเอกสาร',
          prerequisite: PREREQUISITE,
          data: `บัตร ${CLEAR_ID_CARD} · ใบหน้า ${FACE_ONE}`,
        });

        const returned = await openReturned(page, c.who, c.kind, undefined, shared);
        expect(await returned.requestedDocs()).toEqual(DOCS[c.kind]);

        for (const kind of DOCS[c.kind]) {
          const { popup } = await returned.attach(kind, correctPhoto(kind));
          expect(popup, `แนบ ${kind} แล้วมีข้อความเตือน`).toBeUndefined();
        }
        expect(await returned.submitAndExpectLeft(), 'กดตกลงแล้วยังค้างหน้าแนบเอกสาร').toBe(true);
        // Control values for the face cases below: what the BO shows after a normal, correct re-upload.
        if (c.submit === 'TC_002' || c.submit === 'TC_018') await boResults(page);
      });
    });
  }

  // ---------- สินเชื่อผ่อนสินค้า: สมัครผ่านหน้าร้าน แล้วขอรูปใหม่เหมือนกัน ----------
  const storefrontCases = [
    { id: 'TC_038', product: 'mobileInstallment', name: 'สินเชื่อมือถือ' },
    { id: 'TC_039', product: 'applianceLoan', name: 'สินเชื่อเครื่องใช้ไฟฟ้า' },
    { id: 'TC_040', product: 'mobileTanjai', name: 'สินเชื่อมือถือทันใจ' },
  ] as const;

  for (const c of storefrontCases) {
    test(`${c.id} ผู้กู้ ${c.name}: ตีกลับบัตรและใบหน้า แนบใหม่แล้วส่งสำเร็จ`, async ({ page }) => {
      describeCase({
        id: c.id,
        rule: `ทีม CP ตีกลับบัตรและใบหน้าของสัญญา${c.name} แนบรูปที่ถูกต้องแล้วต้องส่งต่อได้`,
        steps: `สมัคร${c.name}จากหน้าร้าน → ขอรูปใหม่ใน BO → login เปิดสัญญาที่ตีกลับ แนบบัตรและใบหน้า → กดตกลง → ดูผลใน BO`,
        expected: 'ไม่มีข้อความเตือน ระบบไปต่อ ไม่ค้างหน้าแนบเอกสาร',
        prerequisite: PREREQUISITE,
        data: `บัตร ${CLEAR_ID_CARD} · ใบหน้า ${FACE_ONE}`,
      });

      const returned = await openReturned(page, 'borrower', 'both', undefined, undefined, c.product);
      expect(await returned.requestedDocs()).toEqual(DOCS.both);
      for (const kind of DOCS.both) {
        const { popup } = await attachLogged(returned, kind, kind === 'idCard' ? current.idCardFile : FACE_ONE);
        expect(popup, `แนบ ${kind} แล้วมีข้อความเตือน`).toBeUndefined();
      }
      expect(await returned.submitAndExpectLeft(), 'กดตกลงแล้วยังค้างหน้าแนบเอกสาร').toBe(true);
      await boResults(page);
    });
  }

  // ---------- เคสเดียว: ดูหัวข้อที่หน้าเว็บขอ แล้วแนบตามนั้น ----------
  test('แนบเอกสารตามหัวข้อที่หน้าเว็บขอ แล้วส่งสำเร็จ (ผู้กู้)', async ({ page }) => {
    describeCase({
      rule: 'แนบเฉพาะเอกสารที่หน้าเว็บขอ ไม่ว่าทีม CP จะตีกลับบัตร ใบหน้า หรือทั้งสองอย่าง',
      steps: 'login เปิดสัญญาที่ตีกลับ อ่านหัวข้อที่หน้าขอ (ถ่ายรูปบัตรประชาชน / ถ่ายรูปตนเอง) แนบรูปให้ตรงหัวข้อ แล้วกดตกลง',
      expected: 'ไม่มีข้อความเตือน และระบบไปต่อ ไม่ค้างหน้าแนบเอกสาร',
      prerequisite: PREREQUISITE,
      data: `บัตร ${CLEAR_ID_CARD} · ใบหน้า ${FACE_ONE}`,
    });

    const returned = await openReturned(page, 'borrower', 'both');

    const docs = await returned.requestedDocs();
    test.info().annotations.push({ type: 'หัวข้อที่หน้าขอ', description: docs.join(', ') || '(ไม่เจอหัวข้อ)' });
    expect(docs.length, 'หน้านี้ไม่ได้ขอทั้งบัตรประชาชนและรูปตนเอง').toBeGreaterThan(0);
    // Other documents (bank book, statement) may be listed too; only the ID card and selfie are checked.
    expect(await returned.slotCount(), 'จำนวนช่องแนบ').toBeGreaterThanOrEqual(docs.length);

    for (const kind of docs) {
      const { popup } = await returned.attach(kind, correctPhoto(kind));
      expect(popup, `แนบ ${kind} แล้วมีข้อความเตือน`).toBeUndefined();
    }
    expect(await returned.submitAndExpectLeft(), 'กดตกลงแล้วยังค้างหน้าแนบเอกสาร').toBe(true);
  });

  // ---------- OCR บัตร: เตือน 2 ครั้ง ครั้งที่ 3 ปล่อย (TC_008 / 009 / 010) ----------
  test('TC_008/009/010 ผู้กู้: บัตรอ่านไม่ได้ เตือน 2 ครั้ง ครั้งที่ 3 ปล่อยให้ส่งต่อได้', async ({ page }) => {
    describeCase({
      id: 'TC_008/009/010',
      rule: 'บัตรอ่านไม่ได้ ระบบเตือนเหมือนเดิม 2 ครั้ง แล้วปล่อยให้แนบต่อ',
      steps: 'login เปิดสัญญาที่ตีกลับบัตร แนบรูปบัตรเบลอ 3 ครั้ง จดข้อความแต่ละครั้ง แล้วกดตกลง และดูผล OCR ใน BO',
      expected: 'ครั้งที่ 1 และ 2 มีข้อความเตือน ครั้งที่ 3 ไม่มีข้อความและส่งต่อได้ (TBD: ทีมงานยังไม่ยืนยันว่าปล่อยครั้งที่ 2 หรือ 3)',
      data: BLURRY_ID_CARD,
    });

    const returned = await openReturned(page, 'borrower', 'idOnly');
    expectWarnedTwiceThenReleased(await attachThrice(returned, 'idCard', BLURRY_ID_CARD), BLUR_WARNING);
    expect(await returned.submitAndExpectLeft(), 'ครั้งที่ 3 ปล่อยแล้วแต่ส่งไม่ผ่าน').toBe(true);
    await boResults(page);
  });

  // ---------- รูปที่ระบบต้องให้ผลเปรียบเทียบใบหน้าไม่ผ่าน (N) ----------
  // Read from the BO after submitting: Face Compare of the latest round.
  const notPassCases: { id: string; who: Who; card: boolean; face: string; what: string }[] = [
    { id: 'TC_005', who: 'borrower', card: true, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_006', who: 'guarantor', card: true, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_007', who: 'borrower', card: true, face: FACE_OTHER_PERSON, what: 'ใบหน้าคนละคนกับบัตร' },
    { id: 'TC_021', who: 'borrower', card: false, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_022', who: 'guarantor', card: false, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_023', who: 'borrower', card: false, face: FACE_OTHER_PERSON, what: 'ใบหน้าคนละคนกับบัตรเดิม' },
  ];
  for (const c of notPassCases) {
    test(`${c.id} ${whoLabel(c.who)}: แนบ${c.what} ผลเปรียบเทียบใบหน้าต้องไม่ผ่าน (N)`, async ({ page }) => {
      describeCase({
        id: c.id,
        rule: `${c.what} ผลเปรียบเทียบใบหน้าต้องเป็น N`,
        steps: `login เปิดสัญญาที่ตีกลับ${c.card ? 'บัตรและใบหน้า แนบบัตรชัด และ' : 'ใบหน้า'} แนบ${c.what} กดตกลง แล้วดูผล Face Compare ใน BO`,
        expected: 'ส่งได้ และ Face Compare รอบล่าสุดใน BO เป็น Not Pass',
        data: `${c.card ? CLEAR_ID_CARD + ' · ' : ''}${c.face}`,
      });

      const returned = await openReturned(page, c.who, c.card ? 'both' : 'faceOnly');
      if (c.card) await returned.attach('idCard', image(current.idCardFile));
      const { popup } = await returned.attach('face', image(c.face));
      notePopup(popup);
      if (c.face === FACE_OTHER_PERSON) {
        await expectRejectedAsMismatch(returned, popup, c.card);
        return;
      }
      expect(await returned.submitAndExpectLeft(), 'กดตกลงแล้วยังค้างหน้าแนบเอกสาร').toBe(true);

      const r = await boResults(page);
      // A guarantor has no photo on file to compare with, so the BO shows no result (counts as N).
      if (c.who === 'guarantor') expect(r.faceCompare, 'Face Compare ของผู้ค้ำต้องไม่ผ่าน').not.toMatch(/^Pass/);
      else expect(r.faceCompare, 'Face Compare รอบล่าสุดใน BO').toMatch(/^Not Pass/);
    });
  }

  // ---------- รูปที่ไม่มีใบหน้า (TC_027) ----------
  test('TC_027 ผู้กู้: แนบรูปที่ไม่มีใบหน้าเลย บันทึกสิ่งที่ระบบทำ', async ({ page }) => {
    describeCase({
      id: 'TC_027',
      rule: 'รูปที่ไม่มีใบหน้า ผลเปรียบเทียบต้องไม่เป็นผ่าน',
      steps: 'login เปิดสัญญาที่ตีกลับใบหน้า แนบรูปวิว (ไม่มีคน) ดูข้อความ แล้วกดตกลง (ถ้าส่งได้) และดูผลใน BO',
      expected: 'ผลเปรียบเทียบไม่เป็นผ่าน (TBD: ใบเรียกร้องไม่ระบุกรณีไม่พบใบหน้า — บันทึกสิ่งที่เห็นจริง)',
      data: FACE_NONE,
    });

    const returned = await openReturned(page, 'borrower', 'faceOnly');
    const { popup } = await returned.attach('face', image(FACE_NONE));
    notePopup(popup);
    if (popup) return; // the page refused the photo itself: that is the result
    const left = await returned.submitAndExpectLeft();
    noteResult(`ส่งได้: ${left}`);
    if (left) {
      const r = await boResults(page);
      expect(r.faceCompare, 'รูปไม่มีใบหน้าแต่ Face Compare เป็นผ่าน').not.toMatch(/^Pass/);
    }
  });

  // ---------- เปิดซ้ำหลังส่งแล้ว (TC_028) ----------
  test('TC_028 ผู้กู้: ส่งเอกสารที่ตีกลับแล้ว เปิดใหม่ต้องไม่ขอเอกสารซ้ำ', async ({ page }) => {
    describeCase({
      id: 'TC_028',
      rule: 'เอกสารที่แนบสำเร็จแล้วต้องไม่ถูกขอซ้ำ',
      steps: 'login เปิดสัญญาที่ตีกลับบัตร แนบบัตรชัดแล้วกดตกลง จากนั้น login ใหม่และดูรายการสัญญาแนบเอกสาร',
      expected: 'สัญญานั้นไม่อยู่ในรายการแนบเอกสารอีก (TBD: ยืนยันพฤติกรรมกับทีมงาน)',
      data: CLEAR_ID_CARD,
    });

    const returned = await openReturned(page, 'borrower', 'idOnly');
    expect((await returned.attach('idCard', image(current.idCardFile))).popup).toBeUndefined();
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);

    const stillListed = await returned.hasContract(current.phone, current.idNumber, current.contractNo);
    noteResult(`สัญญายังอยู่ในรายการ: ${stillListed}`);
    expect(stillListed, 'สัญญาที่ส่งแล้วยังอยู่ในรายการแนบเอกสาร').toBe(false);
  });

  // ---------- ผู้กู้และผู้ค้ำถูกตีกลับพร้อมกัน (TC_029) ----------
  test('TC_029 ผู้กู้และผู้ค้ำถูกตีกลับพร้อมกัน ผลของแต่ละคนต้องไม่ปนกัน', async ({ page }) => {
    describeCase({
      id: 'TC_029',
      rule: 'ผู้กู้ถูกตีกลับบัตร ผู้ค้ำถูกตีกลับใบหน้าในใบสมัครเดียวกัน แต่ละคนเห็นและส่งเฉพาะของตัวเอง',
      steps: 'BO ตีกลับผู้กู้ (บัตร) และผู้ค้ำ (ใบหน้า) → ผู้กู้ login แนบบัตรและส่ง → ผู้ค้ำ login แนบใบหน้าและส่ง → ดูผลของทั้งคู่ใน BO',
      expected: 'ผู้กู้เห็นเฉพาะช่องบัตร ผู้ค้ำเห็นเฉพาะช่องใบหน้า ส่งได้ทั้งคู่ และผลของสองคนไม่สลับกัน',
      data: `${CLEAR_ID_CARD} · ${FACE_ONE}`,
    });

    const pair = await createReturnedPair(page, ['idCard'], ['face']);
    test.skip(!pair, 'ต้องตั้ง personalInfo ใน utils/loan/testData.ts และ BO_USERNAME / BO_PASSWORD ใน .env');

    const borrower = new ReturnedDocumentsPage(page);
    await borrower.login(pair!.borrower.phone, pair!.borrower.idNumber);
    await borrower.openContract(pair!.borrower.contractNo);
    expect(await borrower.requestedDocs(), 'ผู้กู้ต้องเห็นเฉพาะบัตร').toEqual(['idCard']);
    expect((await borrower.attach('idCard', image(pair!.borrower.idCardFile))).popup).toBeUndefined();
    expect(await borrower.submitAndExpectLeft(), 'ผู้กู้ส่งไม่สำเร็จ').toBe(true);

    // The borrower's session is still open: end it so the guarantor logs in with their own ID.
    await page.context().clearCookies();
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    const guarantor = new ReturnedDocumentsPage(page);
    await guarantor.login(pair!.guarantor.phone, pair!.guarantor.idNumber);
    await guarantor.openContract(pair!.guarantor.contractNo);
    expect(await guarantor.requestedDocs(), 'ผู้ค้ำต้องเห็นเฉพาะใบหน้า').toEqual(['face']);
    expect((await guarantor.attach('face', image(FACE_ONE))).popup).toBeUndefined();
    expect(await guarantor.submitAndExpectLeft(), 'ผู้ค้ำส่งไม่สำเร็จ').toBe(true);

    for (const [who, c] of [['ผู้กู้', pair!.borrower], ['ผู้ค้ำ', pair!.guarantor]] as const) {
      const r = await readKycResults(page, c.idNumber, `bo-panel-${who}`);
      test.info().annotations.push({ type: `ผลใน BO (${who})`, description: `OCR: ${r.ocr} | Face Compare: ${r.faceCompare}` });
    }
  });

  // ---------- รูปที่ระบบใช้เปรียบเทียบ (TC_030, 032, 033) ----------
  // The original photos are chosen so that "old image" and "new image" give different answers:
  // id-card-male = a man, selfie-male.png = the same man, selfie-female-red-bg.png = a woman.
  const WRONG_FACE_AT_APPLY = { idCard: 'id-card-male.jpeg', selfie: 'selfie-female-red-bg.png' };

  test('TC_030 ผู้กู้: ตีกลับ 2 รูป ระบบต้องใช้รูปที่เพิ่งอัปโหลดมาเปรียบเทียบ ไม่ดึงรูปเก่า', async ({ page }) => {
    describeCase({
      id: 'TC_030',
      rule: 'ตีกลับทั้งบัตรและใบหน้า ต้องเปรียบเทียบด้วยรูปที่เพิ่งอัปโหลดทั้งสองใบ ไม่ใช้รูปเก่าในระบบ',
      steps: 'สมัครด้วยบัตรผู้ชาย + ใบหน้าผู้หญิง (ตอนสมัครไม่ตรงกัน) → ตีกลับบัตรและใบหน้า → แนบบัตรผู้ชาย + ใบหน้าผู้ชายเจ้าของบัตร → กดตกลง → ดูผลใน BO',
      expected: 'Face Compare ตอนสมัครเป็น Not Pass แต่รอบล่าสุดเป็น Pass (ถ้าระบบไปดึงใบหน้าเก่ามาเทียบ จะได้ Not Pass)',
      data: `ตอนสมัคร ${WRONG_FACE_AT_APPLY.idCard} + ${WRONG_FACE_AT_APPLY.selfie} · แนบใหม่ ${CLEAR_ID_CARD} + ${FACE_ONE}`,
    });
    const returned = await openReturned(page, 'borrower', 'both', WRONG_FACE_AT_APPLY);
    await attachLogged(returned, 'idCard', current.idCardFile);
    await attachLogged(returned, 'face', FACE_ONE);
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    const r = await boResults(page);
    expect(r.faceCompareAtApply, 'ข้อมูลตั้งต้นต้องไม่ผ่านตั้งแต่ตอนสมัคร').toMatch(/^Not Pass/);
    expect(r.faceCompare, 'ตีกลับ 2 รูป ต้องใช้รูปใหม่ → ผ่าน').toMatch(/^Pass/);
  });

  test('TC_032 ผู้กู้: ตีกลับบัตรรูปเดียว ระบบต้องเปรียบเทียบกับใบหน้าเดิมในระบบ', async ({ page }) => {
    describeCase({
      id: 'TC_032',
      rule: 'ตีกลับเฉพาะบัตร ระบบต้องดึงใบหน้าเดิมในระบบมาเปรียบเทียบกับบัตรใหม่',
      steps: 'สมัครด้วยบัตรผู้ชาย + ใบหน้าผู้หญิง → ตีกลับบัตร → แนบบัตรผู้ชาย → ดูข้อความ แล้วกดตกลง (ถ้าส่งได้) → ดูผลใน BO',
      expected: 'ผลเปรียบเทียบเป็นไม่ผ่าน (ระบบใช้ใบหน้าผู้หญิงเดิมมาเทียบ ไม่ตรงกับบัตรผู้ชาย)',
      data: `ตอนสมัคร ${WRONG_FACE_AT_APPLY.idCard} + ${WRONG_FACE_AT_APPLY.selfie} · แนบใหม่ ${CLEAR_ID_CARD}`,
    });
    const returned = await openReturned(page, 'borrower', 'idOnly', WRONG_FACE_AT_APPLY);
    const { popup } = await attachLogged(returned, 'idCard', current.idCardFile, 6000);
    notePopup(popup);
    if (popup) {
      // Smart อสม. warns with its general "unclear photo" message here too (accepted by QA 16/12/2026).
      expect(popup).toContain(currentLoanGroup === 'osm' ? mismatchWarning(false) : 'ไม่ตรงกับภาพ');
      await expect(returned.confirmButton).toBeDisabled();
      return;
    }
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    expect((await boResults(page)).faceCompare).not.toMatch(/^Pass/);
  });

  test('TC_033 ผู้กู้: ตีกลับใบหน้ารูปเดียว ต้องเทียบกับบัตร ไม่ใช่กับใบหน้าเก่าที่ไม่ผ่าน', async ({ page }) => {
    describeCase({
      id: 'TC_033',
      rule: 'ตีกลับเฉพาะใบหน้า ใบหน้าเก่าที่ไม่ตรงบัตรต้องไม่ถูกนำมาใช้เปรียบเทียบ',
      steps: 'สมัครด้วยบัตรผู้ชาย + ใบหน้าผู้หญิง → ตีกลับใบหน้า → แนบใบหน้าผู้ชายเจ้าของบัตร → กดตกลง → ดูผลใน BO',
      expected: 'Face Compare รอบล่าสุดเป็น Pass (เทียบกับบัตร ไม่ใช่กับใบหน้าผู้หญิงเดิม)',
      data: `ตอนสมัคร ${WRONG_FACE_AT_APPLY.idCard} + ${WRONG_FACE_AT_APPLY.selfie} · แนบใหม่ ${FACE_ONE}`,
    });
    const returned = await openReturned(page, 'borrower', 'faceOnly', WRONG_FACE_AT_APPLY);
    const { popup } = await attachLogged(returned, 'face', FACE_ONE);
    notePopup(popup);
    expect(popup, 'ใบหน้าตรงบัตรแต่ระบบเตือน').toBeUndefined();
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    const r = await boResults(page);
    expect(r.faceCompareAtApply).toMatch(/^Not Pass/);
    expect(r.faceCompare).toMatch(/^Pass/);
  });

  // ---------- เพิ่มเติม: ผู้ค้ำ และบัตรเบลอตอนตีกลับ 2 อย่าง (TC_034–037) ----------
  test('TC_034 ผู้ค้ำ: บัตรอ่านไม่ได้ เตือน 2 ครั้ง ครั้งที่ 3 ปล่อยให้ส่งต่อได้', async ({ page }) => {
    describeCase({
      id: 'TC_034',
      rule: 'ผู้ค้ำแนบบัตรที่อ่านไม่ได้ ระบบเตือนเหมือนผู้กู้ 2 ครั้ง แล้วปล่อย',
      steps: 'login ด้วยผู้ค้ำที่ถูกตีกลับบัตร แนบรูปบัตรเบลอ 3 ครั้ง แล้วกดตกลง และดูผล OCR ใน BO',
      expected: 'ครั้งที่ 1 และ 2 มีข้อความเตือน ครั้งที่ 3 ไม่มีข้อความและส่งต่อได้',
      data: BLURRY_ID_CARD,
    });
    const returned = await openReturned(page, 'guarantor', 'idOnly');
    expectWarnedTwiceThenReleased(await attachThrice(returned, 'idCard', BLURRY_ID_CARD), BLUR_WARNING);
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    await boResults(page);
  });

  const guarantorMismatch: { id: string; card: boolean; what: string }[] = [
    { id: 'TC_035', card: true, what: 'ตีกลับบัตรและใบหน้า' },
    { id: 'TC_036', card: false, what: 'ตีกลับใบหน้าอย่างเดียว (เทียบกับบัตรเดิม)' },
  ];
  for (const c of guarantorMismatch) {
    test(`${c.id} ผู้ค้ำ: ${c.what} แนบใบหน้าคนละคนกับบัตร ระบบต้องแจ้งเตือน`, async ({ page }) => {
      describeCase({
        id: c.id,
        rule: 'ใบหน้าที่ไม่ตรงกับบัตร ระบบต้องแจ้งเตือนและไม่ให้ผ่าน เหมือนผู้กู้',
        steps: `login ด้วยผู้ค้ำที่ถูก${c.what} ${c.card ? 'แนบบัตรชัด แล้ว' : ''}แนบใบหน้าผู้หญิงที่ไม่ใช่เจ้าของบัตร ดูข้อความ และดูผลใน BO (ถ้าส่งได้)`,
        expected: 'ขึ้นข้อความว่าใบหน้าไม่ตรงกับบัตร และกด "ตกลง" ไม่ได้ (หรือถ้าส่งได้ ผลเปรียบเทียบต้องไม่เป็น Pass)',
        data: `${c.card ? CLEAR_ID_CARD + ' · ' : ''}${FACE_OTHER_PERSON}`,
      });
      const returned = await openReturned(page, 'guarantor', c.card ? 'both' : 'faceOnly');
      if (c.card) await attachLogged(returned, 'idCard', current.idCardFile);
      const { popup } = await attachLogged(returned, 'face', FACE_OTHER_PERSON);
      notePopup(popup);
      if (popup) {
        await expectRejectedAsMismatch(returned, popup, c.card);
        return;
      }
      expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
      expect((await boResults(page)).faceCompare, 'ใบหน้าคนละคนแต่ผลเป็น Pass').not.toMatch(/^Pass/);
    });
  }

  // Smart อสม. does not check the face once the card was let through unchecked (seen 16/12/2026, QA:
  // that is how อสม. works). Other groups still compare it, and warn twice.
  const faceUnchecked = currentLoanGroup === 'osm';
  test(`TC_037 ผู้กู้: ตีกลับ 2 อย่าง บัตรอ่านไม่ได้ ${faceUnchecked ? 'แล้วแนบใบหน้า ระบบไม่ตรวจ' : 'แล้วใบหน้าไม่ตรง ครั้งที่ 3 ระบบไม่ตรวจแล้ว'} ส่งผลเป็น N`, async ({ page }) => {
    describeCase({
      id: 'TC_037',
      rule: faceUnchecked ? 'ตีกลับทั้งบัตรและใบหน้า บัตรอ่านไม่ได้ เตือน 2 ครั้ง ครั้งที่ 3 ปล่อย; หลังจากนั้น อสม. ไม่ตรวจใบหน้า และผลเปรียบเทียบต้องเป็น N' : 'ตีกลับทั้งบัตรและใบหน้า บัตรอ่านไม่ได้ เตือน 2 ครั้ง ครั้งที่ 3 ปล่อย; ใบหน้าที่เทียบกับบัตรนั้นไม่ผ่าน เตือน 2 ครั้ง ครั้งที่ 3 ปล่อย และส่งผลเปรียบเทียบเป็น N',
      steps: faceUnchecked ? 'login ด้วยผู้กู้ที่ถูกตีกลับบัตรและใบหน้า แนบบัตรเบลอ 3 ครั้ง แนบใบหน้าผู้ชายเจ้าของบัตร 1 ครั้ง แล้วกดตกลง และดูผลใน BO' : 'login ด้วยผู้กู้ที่ถูกตีกลับบัตรและใบหน้า แนบบัตรเบลอ 3 ครั้ง แนบใบหน้าผู้ชายเจ้าของบัตร 3 ครั้ง แล้วกดตกลง และดูผลใน BO',
      expected: faceUnchecked ? 'บัตรเตือนครั้งที่ 1 และ 2 ครั้งที่ 3 แนบได้ ใบหน้าแนบได้เลยไม่มีข้อความเตือน ส่งสำเร็จ และ Face Compare รอบล่าสุดใน BO ไม่เป็น Pass' : 'บัตรและใบหน้าเตือนครั้งที่ 1 และ 2 ครั้งที่ 3 ระบบไม่ตรวจ แนบได้ ส่งสำเร็จ และ Face Compare รอบล่าสุดใน BO เป็น Not Pass (N)',
      data: `${BLURRY_ID_CARD} · ${FACE_ONE}`,
    });
    const returned = await openReturned(page, 'borrower', 'both');
    expectWarnedTwiceThenReleased(await attachThrice(returned, 'idCard', BLURRY_ID_CARD), BLUR_WARNING, 'บัตร');
    if (faceUnchecked) {
      const { popup } = await attachLogged(returned, 'face', FACE_ONE);
      notePopup(popup, 'ข้อความตอนแนบใบหน้า');
      expect(popup, 'อสม. ไม่ตรวจใบหน้าหลังปล่อยบัตร จึงไม่ควรมีข้อความเตือน').toBeUndefined();
    } else {
      // Compared with the blurry card that was just let through, the owner's own face is rejected twice too.
      expectWarnedTwiceThenReleased(await attachThrice(returned, 'face', FACE_ONE, 'ใบหน้า '), mismatchWarning(true), 'ใบหน้า');
    }
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    const r = await boResults(page);
    // อสม. may show "no result this round" for a face it did not check; that counts as N.
    if (faceUnchecked) expect(r.faceCompare, 'Face Compare รอบล่าสุดต้องไม่เป็น Pass').not.toMatch(/^Pass/);
    else expect(r.faceCompare, 'ผลเปรียบเทียบใบหน้าต้องเป็น N').toMatch(/^Not Pass/);
  });

  // ---------- ตรวจความถูกต้องของการแนบ ----------
  test('TC_025 ผู้กู้: ไม่แนบรูปแล้วกดตกลง ต้องส่งไม่ได้', async ({ page }) => {
    describeCase({
      id: 'TC_025',
      rule: 'ต้องแนบรูปที่ถูกตีกลับก่อนจึงส่งได้',
      steps: 'login เปิดสัญญาที่ตีกลับใบหน้าอย่างเดียว ไม่แนบรูป แล้วดูปุ่มตกลง',
      expected: 'ส่งไม่ได้ ยังอยู่หน้าแนบเอกสาร (ปุ่มกดไม่ได้ หรือกดแล้วไม่ไปต่อ)',
    });

    const returned = await openReturned(page, 'borrower', 'faceOnly');
    const startUrl = page.url();
    if (await returned.confirmButton.isEnabled()) {
      await returned.confirmButton.click();
      expect(await returned.leftUrl(startUrl, 5000), 'ไม่แนบรูปแต่ระบบปล่อยไปต่อ').toBe(false);
    }
    expect(page.url()).toBe(startUrl);
  });

  test('TC_026 ผู้กู้: แนบไฟล์ข้อความ (.txt) ที่ช่องรูปถ่ายใบหน้า ระบบต้องไม่รับ', async ({ page }) => {
    describeCase({
      id: 'TC_026',
      rule: 'ช่องรูปถ่ายใบหน้าต้องรับเฉพาะไฟล์รูป',
      steps: 'login เปิดสัญญาที่ตีกลับใบหน้าอย่างเดียว แนบไฟล์ .txt แล้วดูผล',
      expected: 'ปุ่มตกลงยังกดไม่ได้ หรือมีข้อความแจ้งชนิดไฟล์ไม่ถูกต้อง',
      prerequisite: 'เก็บหลักฐาน — ยังไม่เคยเห็นหน้าจอหลังแนบ',
    });

    const txt = test.info().outputPath('not-an-image.txt');
    fs.writeFileSync(txt, 'ไฟล์ทดสอบ ไม่ใช่รูปภาพ');

    const returned = await openReturned(page, 'borrower', 'faceOnly');
    const { popup } = await returned.attach('face', txt);
    notePopup(popup, 'ข้อความ');
    expect(await returned.confirmButton.isEnabled(), 'ระบบไม่ควรรับไฟล์ .txt').toBe(false);
  });
});
