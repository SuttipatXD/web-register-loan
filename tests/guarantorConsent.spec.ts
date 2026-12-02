import { test } from '@playwright/test';
import { drawIdCard } from '../utils/loan/idCardImage';
import { KycPhotos } from '../pages/documentUploadPage';
import { confirmGuarantee } from '../utils/loan/guaranteeFlow';
import { applicationDetails, currentLoanGroup, personalInfo } from '../utils/loan/testData';
import { guaranteeDefaults, kycScenarios, missingPhotos } from '../utils/loan/kycTestData';

/**
 * ยินยอมผู้ค้ำ (ยืนยันการค้ำประกันสินเชื่อ) — ทำเฉพาะขั้นยินยอม ไม่สมัครสินเชื่อให้ และไม่สุ่มเลขบัตร.
 * กรอกผู้ค้ำใน `personalInfo.guarantor` (utils/loan/testData.ts) — ต้องมี idNumber และ primaryPhone —
 * ซึ่งเป็นเลขบัตรของผู้ค้ำที่ถูกระบุในสัญญาที่สมัครไว้แล้วและรอการยืนยันอยู่ แล้วรันเคสนี้แยก:
 *   LOAN_GROUP=rpho npx playwright test tests/guarantorConsent.spec.ts
 * ยังไม่ได้กรอก = ข้ามเคส. สัญญาหนึ่งยืนยันได้ครั้งเดียว ถ้ารันซ้ำต้องสมัครสินเชื่อใหม่ก่อน.
 * The guarantor works for every product (sukjai, kasetsukjai, …) — the flow starts from the
 * guarantor banner and the contract waiting for this ID, not from the loan product.
 */
test.describe.configure({ mode: 'default', timeout: 240_000 });

// Guarantor's KYC photos: scenario A (everything passes), so only the consent flow is under test.
const scenario = kycScenarios.A;

test(`[${currentLoanGroup}] ผู้ค้ำยืนยันการค้ำประกันสินเชื่อได้สำเร็จ ด้วยเลขบัตรที่กรอกไว้ใน testData`, async ({ page, browser }) => {
  const guarantor = personalInfo.guarantor;
  test.skip(!guarantor?.idNumber || !guarantor?.primaryPhone, 'กรอก personalInfo.guarantor (idNumber, primaryPhone) ใน utils/loan/testData.ts ก่อน');
  const missing = missingPhotos(scenario);
  test.skip(missing.length > 0, `ยังไม่มีรูปใน utils/images: ${missing.join(', ')}`);

  test.info().annotations.push(
    { type: 'เงื่อนไข', description: 'ผู้ค้ำต้องถูกระบุในสัญญาที่สมัครไว้แล้วและยังรอการยืนยันอยู่ สัญญายืนยันได้ครั้งเดียว ถ้ารันซ้ำต้องสมัครสินเชื่อที่ระบุผู้ค้ำคนนี้ใหม่' },
    { type: 'ขั้นตอน', description: 'กดแบนเนอร์ผู้ค้ำ → กรอกเบอร์โทรและเลขบัตรผู้ค้ำ → ใส่ OTP 123456 → เลือกสัญญา → กรอกข้อมูลผู้ค้ำ → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ตรวจสัญญา → ยืนยัน' },
    { type: 'ผลที่คาดหวัง', description: 'ขึ้นหน้า "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ" และไม่มีข้อความผิดพลาดระหว่างทาง (ผลตรวจรูป KYC ดูใน AMLO รูปที่ใช้คือชุดที่ผ่านทุกอย่าง)' },
    { type: 'ข้อมูลที่ต้องเตรียม', description: 'กรอก personalInfo.guarantor (idNumber, primaryPhone) ใน utils/loan/testData.ts ถ้าไม่กรอก เคสจะถูกข้าม' },
    { type: 'กลุ่ม', description: currentLoanGroup },
    { type: 'ข้อมูลทดสอบ', description: `ผู้ค้ำ ${guarantor!.idNumber} / ${guarantor!.primaryPhone}` },
  );

  await confirmGuarantee(page, {
    guarantor: {
      ...guaranteeDefaults,
      idNumber: guarantor!.idNumber,
      phone: guarantor!.primaryPhone,
      titlePrefix: guarantor!.titlePrefix || personalInfo.titlePrefix,
      dateOfBirth: guarantor!.dateOfBirth || personalInfo.dateOfBirth,
    },
    applicationDetails,
    photosFor: async (holder) => {
      const idCard = await drawIdCard(browser, holder, test.info().outputPath(`idCard-${holder.idNumber}.jpeg`));
      const photos: KycPhotos = { ...scenario.photos, idCard };
      return photos;
    },
  });
});
