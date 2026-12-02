import { test } from '@playwright/test';
import { drawIdCard } from '../utils/loan/idCardImage';
import { KycPhotos } from '../pages/documentUploadPage';
import { confirmGuarantee } from '../utils/loan/guaranteeFlow';
import { applicationDetails, currentLoanGroup, personalInfo } from '../utils/loan/testData';
import { loadLastGuarantor } from '../utils/loan/lastGuarantor';
import { guaranteeDefaults, kycScenarios, missingPhotos } from '../utils/loan/kycTestData';

/**
 * ยินยอมผู้ค้ำ (ยืนยันการค้ำประกันสินเชื่อ) — ทำเฉพาะขั้นยินยอม ไม่สมัครสินเชื่อให้ และไม่สุ่มเลขบัตร.
 * ใช้ผู้ค้ำตามลำดับนี้:
 *   1) `personalInfo.guarantor` ใน utils/loan/testData.ts ถ้ากรอกไว้ (ต้องมี idNumber และ primaryPhone)
 *   2) ผู้ค้ำจากการสมัครสินเชื่อที่สำเร็จล่าสุดของกลุ่มนี้ (applyForLoan บันทึกไว้ใน .last-guarantor.json)
 * ไม่มีทั้งสองอย่าง = ข้ามเคส. ผู้ค้ำต้องอยู่ในสัญญาที่รอยืนยัน และสัญญาหนึ่งยืนยันได้ครั้งเดียว
 * ถ้ารันซ้ำต้องสมัครสินเชื่อใหม่ก่อน. รันเคสนี้แยก: npm run test:guarantor:rpho
 * The guarantor works for every product (sukjai, kasetsukjai, …) — the flow starts from the
 * guarantor banner and the contract waiting for this ID, not from the loan product.
 */
test.describe.configure({ mode: 'default', timeout: 240_000 });

// Guarantor's KYC photos: scenario A (everything passes), so only the consent flow is under test.
const scenario = kycScenarios.A;

test(`[${currentLoanGroup}] ผู้ค้ำยืนยันการค้ำประกันสินเชื่อได้สำเร็จ ด้วยผู้ค้ำจาก testData หรือจากการสมัครสินเชื่อล่าสุด`, async ({ page, browser }) => {
  // A guarantor filled in testData wins; otherwise the one named in the latest loan application that succeeded.
  const filled = personalInfo.guarantor?.idNumber && personalInfo.guarantor?.primaryPhone ? personalInfo.guarantor : undefined;
  const last = filled ? null : loadLastGuarantor(currentLoanGroup);
  const guarantor = filled ?? last?.guarantor;
  test.skip(
    !guarantor,
    `ยังไม่มีผู้ค้ำ: กรอก personalInfo.guarantor (idNumber, primaryPhone) ใน utils/loan/testData.ts หรือรันสมัครสินเชื่อที่มีผู้ค้ำกลุ่ม ${currentLoanGroup} ให้สำเร็จก่อน`,
  );
  const missing = missingPhotos(scenario);
  test.skip(missing.length > 0, `ยังไม่มีรูปใน utils/images: ${missing.join(', ')}`);

  test.info().annotations.push(
    { type: 'เงื่อนไข', description: 'ผู้ค้ำต้องถูกระบุในสัญญาที่สมัครไว้แล้วและยังรอการยืนยันอยู่ สัญญายืนยันได้ครั้งเดียว ถ้ารันซ้ำต้องสมัครสินเชื่อที่ระบุผู้ค้ำคนเดิมใหม่' },
    { type: 'ขั้นตอน', description: 'กดแบนเนอร์ผู้ค้ำ → กรอกเบอร์โทรและเลขบัตรผู้ค้ำ → ใส่ OTP 123456 → เลือกสัญญา → กรอกข้อมูลผู้ค้ำ → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ตรวจสัญญา → ยืนยัน' },
    { type: 'ผลที่คาดหวัง', description: 'ขึ้นหน้า "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ" และไม่มีข้อความผิดพลาดระหว่างทาง (ผลตรวจรูป KYC ดูใน AMLO รูปที่ใช้คือชุดที่ผ่านทุกอย่าง)' },
    { type: 'ข้อมูลที่ต้องเตรียม', description: 'ใช้ผู้ค้ำจาก personalInfo.guarantor ใน utils/loan/testData.ts ถ้ากรอกไว้ ถ้าไม่กรอกใช้ผู้ค้ำจากการสมัครสินเชื่อที่สำเร็จล่าสุด (ไฟล์ .last-guarantor.json) ถ้าไม่มีทั้งสองอย่างเคสจะถูกข้าม' },
    { type: 'กลุ่ม', description: currentLoanGroup },
    {
      type: 'ข้อมูลทดสอบ',
      description: `ผู้ค้ำ ${guarantor!.idNumber} / ${guarantor!.primaryPhone} (${filled ? 'กรอกใน testData' : `จากการสมัครสินเชื่อล่าสุด ${last!.menuSlug} เมื่อ ${last!.appliedAt}`})`,
    },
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
