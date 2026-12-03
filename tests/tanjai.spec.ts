import { test } from '@playwright/test';
import { applicationDetails, getPersonalInfo } from '../utils/loan/testData';
import { applyForStorefrontLoan } from '../utils/loan/storefrontFlow';
import { describeCase } from '../utils/describeCase';

test('สมัครสินเชื่อมือถือทันใจ: สมัครจนได้ผลการสมัคร (สินค้าถูกกำหนดไว้แล้ว ไม่มีขั้นเลือกสินค้า)', async ({ page }) => {
  const personalInfo = getPersonalInfo('mobileTanjai');
  test.skip(!personalInfo, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'เมนูนี้ (tgf) กำหนดสินค้าไว้แล้ว จึงไม่มีขั้นเลือกสินค้า ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
    steps: 'เมนูมือถือทันใจ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  // The product is fixed for this menu, so there is no product-selection step.
  await applyForStorefrontLoan(page, {
    entry: { menuSlug: 'tgf', bannerAlt: 'tgf' },
    personalInfo: personalInfo!,
    applicationDetails,
  });
});
