import { test } from '@playwright/test';
import { getLoanTestData } from '../utils/loan/testData';
import { applyForLoan } from '../utils/loan/applyFlow';
import { describeCase } from '../utils/describeCase';

test('สมัครสินเชื่อโฉนดแลกเงิน: สมัครจนได้ผลการสมัคร (ไม่มีขั้นประกัน วงเงินเริ่ม 30,000 บาท)', async ({ page }) => {
  const data = getLoanTestData('landTitleLoan');
  test.skip(!data, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'สินเชื่อนี้มีหน้ายินยอมของตัวเอง มีหน้าภาระหนี้ ไม่มีขั้นประกัน และวงเงินเริ่มที่ 30,000 บาท (สินเชื่ออื่นเริ่ม 10,000) ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
    steps: 'เมนูโฉนดแลกเงิน → หน้ายินยอม (ติ๊กยอมรับ) → หน้าภาระหนี้ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบเอกสาร → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  await applyForLoan(page, {
    menuSlug: 'landforcash',
    ownConsentPage: true,
    hasDebtBurdenPage: true,
    hasInsurance: false,
    data: data!,
  });
});
