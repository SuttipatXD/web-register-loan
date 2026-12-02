import { test } from '@playwright/test';
import { getLoanTestData } from '../utils/loan/testData';
import { applyForLoan } from '../utils/loan/applyFlow';
import { describeCase } from '../utils/describeCase';

test('สมัครสินเชื่อเกษตรสุขใจ (มีผู้ค้ำ): สมัครจนได้ผลการสมัคร', async ({ page }) => {
  const data = getLoanTestData('kasetSukjai');
  test.skip(!data, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'สินเชื่อนี้มีส่วน "ข้อมูลผู้ค้ำ" ในใบสมัคร ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง ผู้ค้ำใช้ข้อมูลที่กรอกใน personalInfo.guarantor ถ้ามี ไม่เช่นนั้นสุ่มใหม่',
    prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
    steps: 'เมนูเกษตรสุขใจ → ยอมรับเงื่อนไข → กรอกข้อมูลส่วนบุคคลและข้อมูลผู้ค้ำ → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ (สัญญารอผู้ค้ำยืนยันต่อ)',
  });

  await applyForLoan(page, {
    menuSlug: 'kasetsukjai',
    hasInsurance: true,
    data: data!,
  });
});
