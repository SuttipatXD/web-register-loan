import { test } from '@playwright/test';
import { applicationDetails, getPersonalInfo, getStorefrontChoice } from '../utils/loan/testData';
import { applyForStorefrontLoan } from '../utils/loan/storefrontFlow';
import { describeCase } from '../utils/describeCase';

test('สมัครสินเชื่อเครื่องใช้ไฟฟ้า: เลือกสินค้าจากหน้าร้านและสมัครจนได้ผลการสมัคร', async ({ page }) => {
  const personalInfo = getPersonalInfo('applianceLoan');
  test.skip(!personalInfo, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'สมัครผ่านแบนเนอร์ผ่อนสินค้า (bnpl) ต้องเลือกสินค้าและระยะผ่อน (ตัวอย่าง ผ่อน 24 เดือน) ก่อนกรอกใบสมัคร ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
    steps: 'หน้าแรก → แบนเนอร์ผ่อนสินค้า → เลือกสินค้าและระยะผ่อน → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  await applyForStorefrontLoan(page, {
    entry: { landingBannerAlt: 'bnpl' },
    product: getStorefrontChoice('applianceLoan'),
    personalInfo: personalInfo!,
    applicationDetails,
  });
});
