import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as crypto from 'crypto';
import * as path from 'path';
import { ReturnedDocumentsPage, ReturnedDoc } from '../pages/returnedDocumentsPage';
import { describeCase } from '../utils/describeCase';
import { IMAGES_DIR } from '../utils/constants';
import { createReturnedContract, createReturnedPair, readKycResults, ReturnedContract, Who } from '../utils/loan/returnFlow';
import { currentLoanGroup } from '../utils/loan/testData';

/**
 * แนบเอกสารเพิ่มหลังทีม CP ตีกลับ (ClickUp z8z2zznzdg)
 *
 * แต่ละเคส = สัญญาใหม่ 1 สัญญา: สมัครสินเชื่อด้วยผู้สมัคร/ผู้ค้ำที่สุ่มใหม่ → BO ตีกลับตามเงื่อนไขของเคส
 * (ส่ง SMS จริงทุกครั้ง) → login พอร์ทัล "แนบเอกสารเพิ่มเติม" ด้วยเบอร์ + เลขบัตร + OTP จำลอง
 * ต้องตั้ง BO_USERNAME / BO_PASSWORD ใน .env และ personalInfo ใน utils/loan/testData.ts
 *
 * ตรวจเฉพาะสิ่งที่เห็นบนหน้าจอ — ผล OCR / FaceQuality / FaceCompare ไม่แสดงบนหน้าเว็บ
 * ส่วนที่ยังไม่เคยเห็นหน้าจอจริงหลังแนบรูป (เคสที่แนบ/ส่ง) ถือเป็นการเก็บหลักฐาน รอยืนยันจากรอบรันแรก
 */

const whoLabel = (who: Who): string => (who === 'borrower' ? 'ผู้กู้' : 'ผู้ค้ำ');

/** Which photos a case key stands for (AUTO_SUBMIT: any — both is used). */
type ReturnedContractKey = string;
function docsForKey(key: ReturnedContractKey): ReturnedDoc[] {
  if (key.includes('ID_ONLY')) return ['idCard'];
  if (key.includes('FACE_ONLY')) return ['face'];
  return ['idCard', 'face'];
}

/**
 * One case = one new contract: applies for a loan with a fresh applicant, has the BO send the
 * photos back, then logs in to the customer portal and opens the contract.
 */
async function openReturned(
  page: import('@playwright/test').Page,
  who: Who,
  contractKey: ReturnedContractKey,
  photos?: { idCard?: string; selfie?: string }
): Promise<ReturnedDocumentsPage> {
  const created = await createReturnedContract(page, who, docsForKey(contractKey), photos);
  test.skip(!created, 'ต้องตั้ง personalInfo ใน utils/loan/testData.ts และ BO_USERNAME / BO_PASSWORD ใน .env');

  current = created!;
  const returned = new ReturnedDocumentsPage(page);
  await returned.login(created!.phone, created!.idNumber);
  await returned.openContract(created!.contractNo);
  return returned;
}

/** The contract the running test created (for reading its results in the BO afterwards). */
let current: ReturnedContract;

/** Reads the OCR / Face Compare results from the BO and notes them in the report. */
async function boResults(page: import('@playwright/test').Page, label = ''): Promise<{ ocr: string; ocrAtApply: string; faceCompare: string; faceCompareAtApply: string }> {
  const r = await readKycResults(page, current.idNumber, `bo-panel${label}`);
  await test.info().attach(`bo-result${label}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  test.info().annotations.push({ type: `ผลใน BO${label}`, description: `OCR ตอนสมัคร: ${r.ocrAtApply} | OCR รอบล่าสุด: ${r.ocr} | Face Compare ตอนสมัคร: ${r.faceCompareAtApply} | Face Compare รอบล่าสุด: ${r.faceCompare}` });
  return r;
}

const image = (name: string): string => {
  const file = path.resolve(IMAGES_DIR, name);
  if (!fs.existsSync(file)) throw new Error(`Missing test image ${file}`);
  return file;
};
// The portal rejects files over 2 MB ("ไฟล์ต้องมีขนาดไม่เกิน 2 MB"), so idCard2.jpeg / face.png can't be used.
const CLEAR_ID_CARD = 'บัตรที่พิมพ์ตามข้อมูลผู้สมัคร'; // drawn per contract (utils/loan/idCardImage.ts), prints the applicant's own details
const BLURRY_ID_CARD = 'kyc/idCard-blurry.jpeg';
const FACE_ONE = 'face-under2mb.jpeg'; // face.png resized/recompressed to 0.16 MB
const FACE_TWO_PEOPLE = 'kyc/selfie-two-people.jpeg';
const FACE_OTHER_PERSON = 'face2.png'; // a woman — not the man on idCard2 / face.png
const FACE_NONE = 'kyc/no-face.jpeg'; // landscape, nobody in it

/** Notes which file went into which slot (with its SHA-256) so the report shows exactly what was used. */
async function attachLogged(returned: ReturnedDocumentsPage, kind: 'idCard' | 'face', name: string, popupWaitMs?: number) {
  const file = image(name);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
  test.info().annotations.push({ type: 'รูปที่แนบ', description: `${kind}: ${path.basename(name)} (sha256 ${sha})` });
  return returned.attach(kind, file, popupWaitMs);
}

const LABEL: Record<string, string> = {
  both: 'บัตรประชาชนและรูปถ่ายใบหน้า',
  idOnly: 'บัตรประชาชนอย่างเดียว',
  faceOnly: 'รูปถ่ายใบหน้าอย่างเดียว',
};
const DOCS: Record<string, ReturnedDoc[]> = {
  both: ['idCard', 'face'],
  idOnly: ['idCard'],
  faceOnly: ['face'],
};

test.use({ screenshot: { mode: 'on', fullPage: true } });
test.describe.configure({ mode: 'default', retries: 0, timeout: 420_000 });


test.describe(`[${currentLoanGroup}] แนบเอกสารเพิ่มหลังทีม CP ตีกลับ`, () => {
  // ---------- หน้าจอต้องขอเฉพาะเอกสารที่ถูกตีกลับ ----------
  const displayCases: { id: string; key: ReturnedContractKey; who: Who; kind: keyof typeof DOCS }[] = [
    { id: 'TC_001', key: 'BOTH', who: 'borrower', kind: 'both' },
    { id: 'TC_003', key: 'GUARANTOR_BOTH', who: 'guarantor', kind: 'both' },
    { id: 'TC_011', key: 'ID_ONLY', who: 'borrower', kind: 'idOnly' },
    { id: 'TC_013', key: 'GUARANTOR_ID_ONLY', who: 'guarantor', kind: 'idOnly' },
    { id: 'TC_017', key: 'FACE_ONLY', who: 'borrower', kind: 'faceOnly' },
    { id: 'TC_019', key: 'GUARANTOR_FACE_ONLY', who: 'guarantor', kind: 'faceOnly' },
  ];

  for (const c of displayCases) {
    test(`${c.id} ${whoLabel(c.who)}: ตีกลับ${LABEL[c.kind]} หน้าจอต้องขอเฉพาะที่ตีกลับ`, async ({ page }) => {
      describeCase({
        id: c.id,
        rule: `ทีม CP ตีกลับ${LABEL[c.kind]}ของ${whoLabel(c.who)}`,
        steps: 'เข้าเมนูแนบเอกสารเพิ่มเติม login ด้วยเลขบัตร เบอร์โทร และ OTP เลือกสัญญาที่ตีกลับ แล้วดูหัวข้อที่ขอให้แนบ',
        expected: `เห็นหัวข้อให้แนบเฉพาะ${LABEL[c.kind]} (ถ่ายรูปบัตรประชาชน / ถ่ายรูปตนเอง) ไม่มีเอกสารอื่น`,
        prerequisite: 'BO_USERNAME / BO_PASSWORD ใน .env และ personalInfo ใน testData (สมัครสัญญาใหม่ให้เองทุกเคส)',
      });

      const returned = await openReturned(page, c.who, c.key);

      const docs = await returned.requestedDocs();
      expect(docs, `หน้าขอเอกสาร: ${docs.join(', ') || '(ไม่เจอหัวข้อ)'}`).toEqual(DOCS[c.kind]);
      expect(await returned.slotCount(), 'จำนวนช่องแนบ').toBe(DOCS[c.kind].length);
    });
  }

  // ---------- แนบแล้วส่งสำเร็จ (ใช้ใบสมัครที่ตีกลับ 1 ใบต่อ 1 เคส) ----------
  const submitCases: { id: string; key: ReturnedContractKey; who: Who; kind: keyof typeof DOCS }[] = [
    { id: 'TC_002', key: 'BOTH_SUBMIT', who: 'borrower', kind: 'both' },
    { id: 'TC_004', key: 'GUARANTOR_BOTH_SUBMIT', who: 'guarantor', kind: 'both' },
    { id: 'TC_012', key: 'ID_ONLY_SUBMIT', who: 'borrower', kind: 'idOnly' },
    { id: 'TC_014', key: 'GUARANTOR_ID_ONLY_SUBMIT', who: 'guarantor', kind: 'idOnly' },
    { id: 'TC_018', key: 'FACE_ONLY_SUBMIT', who: 'borrower', kind: 'faceOnly' },
    { id: 'TC_020', key: 'GUARANTOR_FACE_ONLY_SUBMIT', who: 'guarantor', kind: 'faceOnly' },
  ];

  for (const c of submitCases) {
    test(`${c.id} ${whoLabel(c.who)}: แนบ${LABEL[c.kind]}ที่ถูกต้อง แล้วส่งสำเร็จ`, async ({ page }) => {
      describeCase({
        id: c.id,
        rule: `ตีกลับ${LABEL[c.kind]}ของ${whoLabel(c.who)} แนบรูปที่ถูกต้องแล้วต้องส่งต่อได้`,
        steps: `login แล้วเปิดสัญญาที่ตีกลับ แนบ${LABEL[c.kind]} (บัตรชัด / ใบหน้า 1 คน) แล้วกดตกลง`,
        expected: 'ไม่มีข้อความแจ้งเตือนข้อผิดพลาด และระบบไปต่อ ไม่ค้างหน้าแนบเอกสาร',
        prerequisite: 'BO_USERNAME / BO_PASSWORD ใน .env และ personalInfo ใน testData (สมัครสัญญาใหม่ให้เองทุกเคส)',
        data: `บัตร ${CLEAR_ID_CARD} · ใบหน้า ${FACE_ONE}`,
      });

      const returned = await openReturned(page, c.who, c.key);
      expect(await returned.requestedDocs()).toEqual(DOCS[c.kind]);

      for (const kind of DOCS[c.kind]) {
        const { popup } = await returned.attach(kind, image(kind === 'idCard' ? current.idCardFile : FACE_ONE));
        expect(popup, `แนบ ${kind} แล้วมีข้อความเตือน`).toBeUndefined();
      }
      expect(await returned.submitAndExpectLeft(), 'กดตกลงแล้วยังค้างหน้าแนบเอกสาร').toBe(true);
      // Control values for the face cases below: what the BO shows after a normal, correct re-upload.
      if (c.id === 'TC_002' || c.id === 'TC_018') await boResults(page);
    });
  }

  // ---------- เคสเดียว: ดูหัวข้อที่หน้าเว็บขอ แล้วแนบตามนั้น ----------
  test('แนบเอกสารตามหัวข้อที่หน้าเว็บขอ แล้วส่งสำเร็จ (ผู้กู้)', async ({ page }) => {
    describeCase({
      rule: 'แนบเฉพาะเอกสารที่หน้าเว็บขอ ไม่ว่าทีม CP จะตีกลับบัตร ใบหน้า หรือทั้งสองอย่าง',
      steps: 'login เปิดสัญญาที่ตีกลับ อ่านหัวข้อที่หน้าขอ (ถ่ายรูปบัตรประชาชน / ถ่ายรูปตนเอง) แนบรูปให้ตรงหัวข้อ แล้วกดตกลง',
      expected: 'ไม่มีข้อความเตือน และระบบไปต่อ ไม่ค้างหน้าแนบเอกสาร',
      prerequisite: 'BO_USERNAME / BO_PASSWORD ใน .env และ personalInfo ใน testData (สมัครสัญญาใหม่ให้เองทุกเคส)',
      data: `บัตร ${CLEAR_ID_CARD} · ใบหน้า ${FACE_ONE}`,
    });

    const returned = await openReturned(page, 'borrower', 'AUTO_SUBMIT');

    const docs = await returned.requestedDocs();
    test.info().annotations.push({ type: 'หัวข้อที่หน้าขอ', description: docs.join(', ') || '(ไม่เจอหัวข้อ)' });
    expect(docs.length, 'หน้านี้ไม่ได้ขอทั้งบัตรประชาชนและรูปตนเอง').toBeGreaterThan(0);
    // A slot this script has no photo for (e.g. bank passbook) would block "ตกลง" — fail clearly instead.
    expect(await returned.slotCount(), 'หน้านี้ขอเอกสารอื่นที่ script ไม่รู้จักด้วย').toBe(docs.length);

    for (const kind of docs) {
      const { popup } = await returned.attach(kind, image(kind === 'idCard' ? current.idCardFile : FACE_ONE));
      expect(popup, `แนบ ${kind} แล้วมีข้อความเตือน`).toBeUndefined();
    }
    expect(await returned.submitAndExpectLeft(), 'กดตกลงแล้วยังค้างหน้าแนบเอกสาร').toBe(true);
  });

  // ---------- OCR บัตร: เตือน 2 ครั้ง ครั้งที่ 3 ปล่อย (TC_008 / 009 / 010 / 015) ----------
  test('TC_008/009/010 ผู้กู้: บัตรอ่านไม่ได้ เตือน 2 ครั้ง ครั้งที่ 3 ปล่อยให้ส่งต่อได้', async ({ page }) => {
    describeCase({
      id: 'TC_008/009/010',
      rule: 'บัตรอ่านไม่ได้ ระบบเตือนเหมือนเดิม 2 ครั้ง แล้วปล่อยให้แนบต่อ',
      steps: 'login เปิดสัญญาที่ตีกลับบัตร แนบรูปบัตรเบลอ 3 ครั้ง จดข้อความแต่ละครั้ง แล้วกดตกลง และดูผล OCR ใน BO',
      expected: 'ครั้งที่ 1 และ 2 มีข้อความเตือน ครั้งที่ 3 ไม่มีข้อความและส่งต่อได้ (TBD: ทีมงานยังไม่ยืนยันว่าปล่อยครั้งที่ 2 หรือ 3)',
      data: BLURRY_ID_CARD,
    });

    const returned = await openReturned(page, 'borrower', 'ID_ONLY');
    const popups: (string | undefined)[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      popups.push((await returned.attach('idCard', image(BLURRY_ID_CARD))).popup);
    }
    test.info().annotations.push({
      type: 'ผลจริง',
      description: popups.map((p, i) => `ครั้งที่ ${i + 1}: ${p ?? '(ไม่มีข้อความ)'}`).join(' | '),
    });
    expect(popups[0], 'ครั้งที่ 1 ต้องเตือน').toContain('เห็นข้อมูลชัดเจน');
    expect(popups[1], 'ครั้งที่ 2 ต้องเตือน').toContain('เห็นข้อมูลชัดเจน');
    expect(popups[2], 'ครั้งที่ 3 ต้องปล่อย (ไม่เตือน)').toBeUndefined();
    expect(await returned.submitAndExpectLeft(), 'ครั้งที่ 3 ปล่อยแล้วแต่ส่งไม่ผ่าน').toBe(true);
    await boResults(page);
  });

  // ---------- รูปที่ระบบต้องให้ผลเปรียบเทียบใบหน้าไม่ผ่าน (N) ----------
  // Read from the BO after submitting: Face Compare of the latest round.
  const notPassCases: { id: string; who: Who; key: string; card: boolean; face: string; what: string }[] = [
    { id: 'TC_005', who: 'borrower', key: 'BOTH', card: true, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_006', who: 'guarantor', key: 'GUARANTOR_BOTH', card: true, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_007', who: 'borrower', key: 'BOTH', card: true, face: FACE_OTHER_PERSON, what: 'ใบหน้าคนละคนกับบัตร' },
    { id: 'TC_021', who: 'borrower', key: 'FACE_ONLY', card: false, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_022', who: 'guarantor', key: 'GUARANTOR_FACE_ONLY', card: false, face: FACE_TWO_PEOPLE, what: 'รูปที่มี 2 ใบหน้า' },
    { id: 'TC_023', who: 'borrower', key: 'FACE_ONLY', card: false, face: FACE_OTHER_PERSON, what: 'ใบหน้าคนละคนกับบัตรเดิม' },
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

      const returned = await openReturned(page, c.who, c.key);
      if (c.card) await returned.attach('idCard', image(current.idCardFile));
      const { popup } = await returned.attach('face', image(c.face));
      test.info().annotations.push({ type: 'ผลจริง', description: `ข้อความตอนแนบ: ${popup ?? '(ไม่มี)'}` });
      if (c.face === FACE_OTHER_PERSON) {
        // A different person: the page itself rejects the photo and keeps "ตกลง" disabled.
        expect(popup, 'ใบหน้าคนละคนต้องมีข้อความเตือน').toContain('ไม่ตรงกับภาพบัตรประชาชน');
        await expect(returned.confirmButton).toBeDisabled();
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

    const returned = await openReturned(page, 'borrower', 'FACE_ONLY');
    const { popup } = await returned.attach('face', image(FACE_NONE));
    test.info().annotations.push({ type: 'ผลจริง', description: `ข้อความตอนแนบ: ${popup ?? '(ไม่มี)'}` });
    if (popup) return; // the page refused the photo itself: that is the result
    const left = await returned.submitAndExpectLeft();
    test.info().annotations.push({ type: 'ผลจริง', description: `ส่งได้: ${left}` });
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

    const returned = await openReturned(page, 'borrower', 'ID_ONLY');
    expect((await returned.attach('idCard', image(current.idCardFile))).popup).toBeUndefined();
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);

    const stillListed = await returned.hasContract(current.phone, current.idNumber, current.contractNo);
    test.info().annotations.push({ type: 'ผลจริง', description: `สัญญายังอยู่ในรายการ: ${stillListed}` });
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
  // idCard2 = a man, face.png = the same man, face2.png = a woman.
  const WRONG_FACE_AT_APPLY = { idCard: 'idCard2.jpeg', selfie: 'face2.png' };

  test('TC_030 ผู้กู้: ตีกลับ 2 รูป ระบบต้องใช้รูปที่เพิ่งอัปโหลดมาเปรียบเทียบ ไม่ดึงรูปเก่า', async ({ page }) => {
    describeCase({
      id: 'TC_030',
      rule: 'ตีกลับทั้งบัตรและใบหน้า ต้องเปรียบเทียบด้วยรูปที่เพิ่งอัปโหลดทั้งสองใบ ไม่ใช้รูปเก่าในระบบ',
      steps: 'สมัครด้วยบัตรผู้ชาย + ใบหน้าผู้หญิง (ตอนสมัครไม่ตรงกัน) → ตีกลับบัตรและใบหน้า → แนบบัตรผู้ชาย + ใบหน้าผู้ชายเจ้าของบัตร → กดตกลง → ดูผลใน BO',
      expected: 'Face Compare ตอนสมัครเป็น Not Pass แต่รอบล่าสุดเป็น Pass (ถ้าระบบไปดึงใบหน้าเก่ามาเทียบ จะได้ Not Pass)',
      data: `ตอนสมัคร ${WRONG_FACE_AT_APPLY.idCard} + ${WRONG_FACE_AT_APPLY.selfie} · แนบใหม่ ${CLEAR_ID_CARD} + ${FACE_ONE}`,
    });
    const returned = await openReturned(page, 'borrower', 'BOTH', WRONG_FACE_AT_APPLY);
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
    const returned = await openReturned(page, 'borrower', 'ID_ONLY', WRONG_FACE_AT_APPLY);
    const { popup } = await attachLogged(returned, 'idCard', current.idCardFile, 6000);
    test.info().annotations.push({ type: 'ผลจริง', description: `ข้อความตอนแนบ: ${popup ?? '(ไม่มี)'}` });
    if (popup) {
      expect(popup).toContain('ไม่ตรงกับภาพ');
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
    const returned = await openReturned(page, 'borrower', 'FACE_ONLY', WRONG_FACE_AT_APPLY);
    const { popup } = await attachLogged(returned, 'face', FACE_ONE);
    test.info().annotations.push({ type: 'ผลจริง', description: `ข้อความตอนแนบ: ${popup ?? '(ไม่มี)'}` });
    expect(popup, 'ใบหน้าตรงบัตรแต่ระบบเตือน').toBeUndefined();
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    const r = await boResults(page);
    expect(r.faceCompareAtApply).toMatch(/^Not Pass/);
    expect(r.faceCompare).toMatch(/^Pass/);
  });

  // ---------- เพิ่มเติม: ผู้ค้ำ และบัตรเบลอตอนตีกลับ 2 อย่าง (TC_034–037) ----------
  const BLUR_WARNING = 'เห็นข้อมูลชัดเจน';

  /** Attaches the blurry card three times and notes what each attempt showed. */
  async function attachBlurryThrice(returned: ReturnedDocumentsPage): Promise<(string | undefined)[]> {
    const popups: (string | undefined)[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) popups.push((await attachLogged(returned, 'idCard', BLURRY_ID_CARD)).popup);
    test.info().annotations.push({
      type: 'ผลจริง',
      description: popups.map((p, i) => `ครั้งที่ ${i + 1}: ${p ?? '(ไม่มีข้อความ)'}`).join(' | '),
    });
    return popups;
  }

  test('TC_034 ผู้ค้ำ: บัตรอ่านไม่ได้ เตือน 2 ครั้ง ครั้งที่ 3 ปล่อยให้ส่งต่อได้', async ({ page }) => {
    describeCase({
      id: 'TC_034',
      rule: 'ผู้ค้ำแนบบัตรที่อ่านไม่ได้ ระบบเตือนเหมือนผู้กู้ 2 ครั้ง แล้วปล่อย',
      steps: 'login ด้วยผู้ค้ำที่ถูกตีกลับบัตร แนบรูปบัตรเบลอ 3 ครั้ง แล้วกดตกลง และดูผล OCR ใน BO',
      expected: 'ครั้งที่ 1 และ 2 มีข้อความเตือน ครั้งที่ 3 ไม่มีข้อความและส่งต่อได้',
      data: BLURRY_ID_CARD,
    });
    const returned = await openReturned(page, 'guarantor', 'GUARANTOR_ID_ONLY');
    const popups = await attachBlurryThrice(returned);
    expect(popups[0], 'ครั้งที่ 1 ต้องเตือน').toContain(BLUR_WARNING);
    expect(popups[1], 'ครั้งที่ 2 ต้องเตือน').toContain(BLUR_WARNING);
    expect(popups[2], 'ครั้งที่ 3 ต้องปล่อย').toBeUndefined();
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    await boResults(page);
  });

  const guarantorMismatch: { id: string; key: string; card: boolean; what: string }[] = [
    { id: 'TC_035', key: 'GUARANTOR_BOTH', card: true, what: 'ตีกลับบัตรและใบหน้า' },
    { id: 'TC_036', key: 'GUARANTOR_FACE_ONLY', card: false, what: 'ตีกลับใบหน้าอย่างเดียว (เทียบกับบัตรเดิม)' },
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
      const returned = await openReturned(page, 'guarantor', c.key);
      if (c.card) await attachLogged(returned, 'idCard', current.idCardFile);
      const { popup } = await attachLogged(returned, 'face', FACE_OTHER_PERSON);
      test.info().annotations.push({ type: 'ผลจริง', description: `ข้อความตอนแนบ: ${popup ?? '(ไม่มี)'}` });
      if (popup) {
        expect(popup).toContain('ไม่ตรงกับภาพบัตรประชาชน');
        await expect(returned.confirmButton).toBeDisabled();
        return;
      }
      expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
      expect((await boResults(page)).faceCompare, 'ใบหน้าคนละคนแต่ผลเป็น Pass').not.toMatch(/^Pass/);
    });
  }

  test('TC_037 ผู้กู้: ตีกลับ 2 อย่าง บัตรอ่านไม่ได้ แล้วใบหน้าไม่ตรง ครั้งที่ 3 ระบบไม่ตรวจแล้ว ส่งผลเป็น N', async ({ page }) => {
    describeCase({
      id: 'TC_037',
      rule: 'ตีกลับทั้งบัตรและใบหน้า บัตรอ่านไม่ได้ เตือน 2 ครั้ง ครั้งที่ 3 ปล่อย; ใบหน้าที่เทียบกับบัตรนั้นไม่ผ่าน เตือน 2 ครั้ง ครั้งที่ 3 ปล่อย และส่งผลเปรียบเทียบเป็น N',
      steps: 'login ด้วยผู้กู้ที่ถูกตีกลับบัตรและใบหน้า แนบบัตรเบลอ 3 ครั้ง แนบใบหน้าผู้ชายเจ้าของบัตร 3 ครั้ง แล้วกดตกลง และดูผลใน BO',
      expected: 'บัตรและใบหน้าเตือนครั้งที่ 1 และ 2 ครั้งที่ 3 ระบบไม่ตรวจ แนบได้ ส่งสำเร็จ และ Face Compare รอบล่าสุดใน BO เป็น Not Pass (N)',
      data: `${BLURRY_ID_CARD} · ${FACE_ONE}`,
    });
    const returned = await openReturned(page, 'borrower', 'BOTH');
    const cardPopups = await attachBlurryThrice(returned);
    expect(cardPopups[0], 'บัตรครั้งที่ 1 ต้องเตือน').toContain(BLUR_WARNING);
    expect(cardPopups[1], 'บัตรครั้งที่ 2 ต้องเตือน').toContain(BLUR_WARNING);
    expect(cardPopups[2], 'บัตรครั้งที่ 3 ต้องปล่อย').toBeUndefined();

    const facePopups: (string | undefined)[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) facePopups.push((await attachLogged(returned, 'face', FACE_ONE)).popup);
    test.info().annotations.push({
      type: 'ผลจริง',
      description: 'ใบหน้า ' + facePopups.map((p, i) => `ครั้งที่ ${i + 1}: ${p ?? '(ไม่มีข้อความ)'}`).join(' | '),
    });
    expect(facePopups[0], 'ใบหน้าครั้งที่ 1 ต้องเตือน').toContain('ไม่ตรงกับภาพบัตรประชาชน');
    expect(facePopups[1], 'ใบหน้าครั้งที่ 2 ต้องเตือน').toContain('ไม่ตรงกับภาพบัตรประชาชน');
    expect(facePopups[2], 'ใบหน้าครั้งที่ 3 ต้องปล่อย').toBeUndefined();
    expect(await returned.submitAndExpectLeft(), 'ส่งไม่สำเร็จ').toBe(true);
    const r = await boResults(page);
    expect(r.faceCompare, 'ผลเปรียบเทียบใบหน้าต้องเป็น N').toMatch(/^Not Pass/);
  });

  // ---------- ตรวจความถูกต้องของการแนบ ----------
  test('TC_025 ผู้กู้: ไม่แนบรูปแล้วกดตกลง ต้องส่งไม่ได้', async ({ page }) => {
    describeCase({
      id: 'TC_025',
      rule: 'ต้องแนบรูปที่ถูกตีกลับก่อนจึงส่งได้',
      steps: 'login เปิดสัญญาที่ตีกลับใบหน้าอย่างเดียว ไม่แนบรูป แล้วดูปุ่มตกลง',
      expected: 'ส่งไม่ได้ ยังอยู่หน้าแนบเอกสาร (ปุ่มกดไม่ได้ หรือกดแล้วไม่ไปต่อ)',
    });

    const returned = await openReturned(page, 'borrower', 'FACE_ONLY');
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

    const returned = await openReturned(page, 'borrower', 'FACE_ONLY');
    const { popup } = await returned.attach('face', txt);
    test.info().annotations.push({ type: 'ผลจริง', description: `ข้อความ: ${popup ?? '(ไม่มี)'}` });
    expect(await returned.confirmButton.isEnabled(), 'ระบบไม่ควรรับไฟล์ .txt').toBe(false);
  });
});
