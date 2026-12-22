import { expect, test } from '@playwright/test';
import * as path from 'path';
import { drawCardForTest } from '../utils/loan/idCardImage';
import { KycPhotos } from '../pages/documentUploadPage';
import { productSpec, type LoanProduct } from '../utils/loan/catalog';
import { applyForProduct } from '../utils/loan/products';
import { confirmGuarantee, toGuaranteeConfirmer } from '../utils/loan/guaranteeFlow';
import { describeCase } from '../utils/describeCase';
import { generateThaiIdNumber } from '../utils/loan/generateThaiId';
import {
  applicationDetails,
  currentLoanGroup,
  getLoanTestData,
  personalInfo,
  GUARANTOR_PHONE,
} from '../utils/loan/testData';
import {
  consentMenuCases,
  guaranteeDefaults,
  guaranteeLoanProduct,
  hasSheetData,
  idCardGlareCases,
  IMAGES_DIR,
  KycCase,
  kycProductGroups,
  kycScenarios,
  missingPhotos,
} from '../utils/loan/kycTestData';
import { PERSONAL_INFO_PREREQUISITE, SKIP_NO_PERSONAL_INFO } from '../utils/constants';

/**
 * UAT sheet "KYC เขตสุขภาพ เขต 5" — run with `npm run test:kyc:<group>` (rpho, rpho_other, fda).
 * Each test submits one application with the case's applicant (and guarantor) and the
 * scenario's photos. The OCR / Face Compare / AI result can only be seen in AMLO, so the
 * expected result is attached to each test in the HTML report for checking there.
 * Applicants get freshly generated ID numbers every run (SIT accepts one application per ID), so
 * the suite can be re-run; look the numbers up in AMLO from each test's "ข้อมูลทดสอบ" note.
 */

// Evidence for the UAT report: a full-page screenshot of where each test ended (the result page,
// or the failure point), on top of the video every test records.
test.use({ screenshot: { mode: 'on', fullPage: true } });

// SIT is sometimes slow to move on after a submit (e.g. the application-details form under
// parallel load), so a failed case is run once more. A retry starts a fresh worker, so it gets
// newly generated ID numbers. The retry also records a trace (config: trace 'on-first-retry').
// mode 'default': this file's tests run one after another in a single worker, not in parallel
// (config has fullyParallel), so SIT isn't loaded with several applications at once. A failed
// test doesn't stop the ones after it.
// timeout 4 min (config default is 2): SIT sometimes takes over 2 min to process the uploaded
// photos or save the contract; a normal case still takes ~45s.
test.describe.configure({ mode: 'default', retries: 1, timeout: 240_000 });

/** The product's usual test data with the case's applicant / guarantor ID and phone. */
function dataFor(product: LoanProduct, kase: KycCase) {
  const data = getLoanTestData(product)!;
  const info = data.personalInfo;
  return {
    ...data,
    personalInfo: {
      ...info,
      idNumber: kase.applicant.idNumber,
      primaryPhone: kase.applicant.phone,
      guarantor:
        info.guarantor && kase.guarantor
          ? { ...info.guarantor, idNumber: kase.guarantor.idNumber, primaryPhone: kase.guarantor.phone }
          : info.guarantor,
    },
  };
}

const KYC_PREREQUISITE = PERSONAL_INFO_PREREQUISITE.replace(
  'ไม่เช่นนั้น',
  'และมีไฟล์รูปในโฟลเดอร์ utils/images ไม่เช่นนั้น',
);

/** The three KYC checks in plain words, for the HTML report. */
const KYC_RULE =
  'ระบบ KYC ตรวจรูปที่แนบ 3 อย่าง: OCR (ข้อมูลบนบัตรตรงกับที่กรอก), Face Compare (หน้าในรูปถ่ายตรงกับหน้าบนบัตร), AI (รูปชัดเจนและไม่ผิดปกติ) ' +
  'ผลตรวจดูได้ใน AMLO เท่านั้น ไม่แสดงบนหน้าเว็บ เลขบัตรผู้กู้ผู้ค้ำสุ่มใหม่ทุกครั้งเพราะ SIT รับสมัคร 1 ครั้งต่อเลขบัตร';

function plainKycResult(scenario: (typeof kycScenarios)[keyof typeof kycScenarios]): string {
  const r = (ok: boolean) => (ok ? 'ผ่าน' : 'ไม่ผ่าน');
  const { ocr, faceCompare, ai } = scenario.expected;
  return `ใน AMLO: อ่านข้อมูลบัตร (OCR) ${r(ocr)} / เทียบใบหน้า (Face Compare) ${r(faceCompare)} / AI ตรวจรูป ${r(ai)}`;
}

function testTypeLabel(type: 'Positive' | 'Negative'): string {
  return type === 'Positive' ? 'กรณีปกติ' : 'กรณีที่ต้องไม่ผ่าน';
}

function annotate(kase: KycCase): void {
  const scenario = kycScenarios[kase.scenario];
  const people = [`ผู้กู้ ${kase.applicant.idNumber} / ${kase.applicant.phone}`];
  if (kase.guarantor) people.push(`ผู้ค้ำ ${kase.guarantor.idNumber} / ${kase.guarantor.phone}`);
  describeCase({
    rule: KYC_RULE,
    prerequisite: KYC_PREREQUISITE,
    steps: `สมัครสินเชื่อตามปกติ แล้วแนบรูปชุดทดสอบ: ${scenario.photoDescription} ${kase.guarantor ? '(ใบสมัครระบุผู้ค้ำด้วย)' : ''}`,
    expected: `สมัครได้จนส่งใบสมัครสำเร็จ ${plainKycResult(scenario)}`,
  });
  const notes = test.info().annotations;
  const source = hasSheetData ? kase.dataId : 'สุ่มเลขบัตรใหม่';
  notes.push({ type: 'กลุ่ม', description: currentLoanGroup });
  notes.push({ type: 'ข้อมูลทดสอบ', description: `${source}: ${people.join(', ')}` });
  const card = scenario.idCardFromApplicant
    ? `บัตรสร้างจาก ${scenario.photos.idCard} พิมพ์เลขบัตร ชื่อ นามสกุล วันเกิดตามที่กรอก`
    : scenario.photos.idCard;
  notes.push({ type: 'รูปที่ใช้', description: `${scenario.photoDescription} (${card}, ${scenario.photos.selfie})` });
}

/** Adds an uploaded photo to the HTML report. */
async function attachPhoto(name: string, file: string): Promise<void> {
  const full = path.resolve(IMAGES_DIR, file);
  const contentType = /\.png$/i.test(full) ? 'image/png' : 'image/jpeg';
  await test.info().attach(name, { path: full, contentType });
}

for (const group of kycProductGroups) {
  test.describe(`[${currentLoanGroup}] ${group.name}`, { tag: '@kyc' }, () => {
    for (const kase of group.cases) {
      const scenario = kycScenarios[kase.scenario];
      test(`${kase.id} ${scenario.title} (${testTypeLabel(scenario.testType)})`, async ({ page, browser }) => {
        const missing = missingPhotos(scenario);
        test.skip(missing.length > 0, `ยังไม่มีรูปใน utils/images: ${missing.join(', ')}`);
        test.skip(!getLoanTestData(group.product), SKIP_NO_PERSONAL_INFO);
        annotate(kase);

        let photos: KycPhotos = scenario.photos;
        if (scenario.idCardFromApplicant) {
          // OCR checks ID number, first name, surname and date of birth against the form, so
          // the card prints exactly what the form is filled with.
          const glare = idCardGlareCases.has(kase.id);
          if (glare) test.info().annotations.push({ type: 'รูปบัตร', description: 'มีแสงสะท้อนบนบัตร (ภาพชัด อ่านข้อมูลได้)' });
          const card = await drawCardForTest(browser, dataFor(group.product, kase).personalInfo, { glare });
          photos = { ...photos, idCard: card };
        }
        await attachPhoto('รูปบัตรที่แนบ', photos.idCard!);
        await attachPhoto('รูปถ่ายตัวเองที่แนบ', photos.selfie!);

        await applyForProduct(page, group.product, dataFor(group.product, kase), { kycPhotos: photos });
      });
    }
  });
}

test.describe(`[${currentLoanGroup}] เมนู ยืนยันการค้ำประกันสินเชื่อ`, { tag: '@kyc' }, () => {
  for (const kase of consentMenuCases) {
    const scenario = kycScenarios[kase.scenario];
    test(`${kase.id} ผู้ค้ำยืนยันการค้ำประกัน: ${scenario.title} (${testTypeLabel(scenario.testType)})`, async ({ page, browser }) => {
      const missing = missingPhotos(scenario);
      test.skip(missing.length > 0, `ยังไม่มีรูปใน utils/images: ${missing.join(', ')}`);
      test.skip(!getLoanTestData(guaranteeLoanProduct), SKIP_NO_PERSONAL_INFO);
      describeCase({
        rule: KYC_RULE + ' ผู้ค้ำต้องถูกระบุในสัญญาที่สมัครไว้แล้วและรออยู่ สัญญายืนยันได้ครั้งเดียว จึงต้องสมัครสินเชื่อใหม่ก่อนทุกครั้ง',
        prerequisite: KYC_PREREQUISITE,
        steps: `สมัคร${productSpec(guaranteeLoanProduct).applicantName}ที่ระบุผู้ค้ำก่อน → ผู้ค้ำกดแบนเนอร์ผู้ค้ำ ใส่เบอร์และเลขบัตร → OTP 123456 → กรอกข้อมูล → แนบรูปชุดทดสอบ: ${scenario.photoDescription} → ยืนยันค้ำประกัน`,
        expected: `ขึ้นหน้า "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ" ${plainKycResult(scenario)}`,
      });
      const notes = test.info().annotations;
      notes.push({ type: 'กลุ่ม', description: currentLoanGroup });
      notes.push({
        type: 'ข้อมูลทดสอบ',
        description:
          `สมัคร ${productSpec(guaranteeLoanProduct).applicantName} ก่อน — ผู้กู้ ${kase.applicant.idNumber}, ` +
          `ผู้ค้ำ ${kase.guarantor!.idNumber} / ${kase.guarantor!.phone} (สุ่มเลขบัตรใหม่) แล้วยืนยันการค้ำประกันในนามผู้ค้ำ`,
      });
      const card = scenario.idCardFromApplicant
        ? `บัตรสร้างจาก ${scenario.photos.idCard} พิมพ์เลขบัตร ชื่อ นามสกุล วันเกิดของผู้ค้ำตามที่ฟอร์มแสดง`
        : scenario.photos.idCard;
      notes.push({ type: 'รูปที่ใช้ (ผู้ค้ำ)', description: `${scenario.photoDescription} (${card}, ${scenario.photos.selfie})` });

      // 1) The loan that needs this guarantor. The applicant's own photos aren't under test here,
      //    so they're the usual pass set (a card printed with the applicant's details + selfie-male.png).
      const base = dataFor(guaranteeLoanProduct, kase);
      const guarantor = {
        ...base.personalInfo.guarantor!,
        firstname: guaranteeDefaults.firstname,
        surname: guaranteeDefaults.surname,
      };
      const loan = { ...base, personalInfo: { ...base.personalInfo, guarantor } };
      await test.step(`สมัครสินเชื่อ ${productSpec(guaranteeLoanProduct).applicantName} (มีผู้ค้ำ)`, async () => {
        const applicantCard = await drawCardForTest(browser, loan.personalInfo, { label: 'applicant' });
        // The guarantor's name was changed above.
        await applyForProduct(page, guaranteeLoanProduct, loan, {
          recordGuarantor: false, // confirmed right below, nothing left waiting
          kycPhotos: { idCard: applicantCard, selfie: 'selfie-male.png' },
        });
      });

      // 2) The guarantor confirms it — the KYC photos under test are uploaded here.
      await test.step('ยืนยันการค้ำประกันในนามผู้ค้ำ', () => confirmGuarantee(page, {
        guarantor: toGuaranteeConfirmer(guarantor),
        applicationDetails,
        photosFor: async (holder) => {
          let photos: KycPhotos = scenario.photos;
          if (scenario.idCardFromApplicant) {
            const idCard = await drawCardForTest(browser, holder);
            photos = { ...photos, idCard };
          }
          await attachPhoto('รูปบัตรที่แนบ', photos.idCard!);
          await attachPhoto('รูปถ่ายตัวเองที่แนบ', photos.selfie!);
          return photos;
        },
      }));
    });
  }
});

test.describe(`[${currentLoanGroup}] สมัครสินเชื่อเงินสด`, { tag: '@kyc' }, () => {
  // TC_033: applying for the cash loan, the selfie slot gets the very same file as the ID card
  // (same file name). Expected: a warning popup, and the photo isn't accepted in that slot. The
  // application stops there (nothing is submitted), so it doesn't use up a contract.
  test('TC_033 แนบรูปเดียวกันทั้งช่องบัตรประชาชนและช่องถ่ายรูปตนเอง ระบบต้องเตือนและไม่รับรูปในช่องถ่ายรูปตนเอง', async ({ page, browser }) => {
    describeCase({
      rule: 'ห้ามใช้รูปไฟล์เดียวกันทั้งช่องรูปบัตรประชาชนและช่องรูปถ่ายตนเอง ระบบต้องขึ้นข้อความเตือนและไม่รับรูปในช่องถ่ายรูปตนเอง',
      steps: 'สมัครสินเชื่อเงินสดสุขใจจนถึงหน้าแนบเอกสาร → แนบรูปบัตรในช่องบัตรประชาชน → แนบรูปไฟล์เดียวกันในช่องถ่ายรูปตนเอง',
      expected: 'ช่องบัตรรับรูป ช่องถ่ายรูปตนเองมี popup เตือนและไม่รับรูป การสมัครหยุดที่หน้านี้ ไม่ส่งใบสมัคร จึงไม่ใช้สัญญา',
    });
    const kase: KycCase = {
      id: 'TC_033',
      dataId: 'สุ่ม',
      scenario: 'A',
      applicant: { idNumber: generateThaiIdNumber(), phone: personalInfo.primaryPhone },
      guarantor: { idNumber: generateThaiIdNumber(), phone: GUARANTOR_PHONE },
    };
    const loan = dataFor(guaranteeLoanProduct, kase);
    const notes = test.info().annotations;
    notes.push({ type: 'กลุ่ม', description: currentLoanGroup });
    notes.push({
      type: 'ข้อมูลทดสอบ',
      description: `สมัคร ${productSpec(guaranteeLoanProduct).applicantName} — ผู้กู้ ${kase.applicant.idNumber} / ${kase.applicant.phone} (สุ่มเลขบัตรใหม่)`,
    });
    notes.push({ type: 'ผลที่คาด', description: 'มี popup แจ้งเตือน และแนบรูปซ้ำในช่อง "ถ่ายรูปตนเอง" ไม่ได้' });

    const card = await drawCardForTest(browser, loan.personalInfo);
    notes.push({ type: 'รูปที่ใช้', description: `${path.basename(card)} ทั้งช่องบัตรประชาชนและช่องถ่ายรูปตนเอง` });
    await attachPhoto('รูปบัตรที่แนบ (ใช้ซ้ำในช่องรูปตนเอง)', card);

    await applyForProduct(page, guaranteeLoanProduct, loan, {
      atDocuments: async (documents) => {
        const idCard = await documents.attachOnce(0, card);
        notes.push({ type: 'ช่องบัตรประชาชน', description: idCard.previewed ? 'รับรูป' : `ไม่รับรูป — ${idCard.popup ?? ''}` });
        expect(idCard.previewed, 'the ID card slot should take the card').toBeTruthy();

        const selfie = await documents.attachOnce(1, card);
        notes.push({
          type: 'ช่องถ่ายรูปตนเอง (รูปเดียวกัน)',
          description: `${selfie.previewed ? 'รับรูป' : 'ไม่รับรูป'} — popup: ${selfie.popup ?? '(ไม่มี)'}`,
        });
        await page.screenshot({ path: test.info().outputPath('same-photo.png'), fullPage: true });
        expect(selfie.popup, 'a warning popup should show for the same photo').toBeTruthy();
        expect(selfie.previewed, 'the selfie slot should not take the same photo').toBeFalsy();
      },
    });
  });
});
