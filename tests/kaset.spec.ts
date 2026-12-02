import { test } from '@playwright/test';
import { getLoanTestData } from '../utils/loan/testData';
import { applyForLoan } from '../utils/loan/applyFlow';
import { describeCase } from '../utils/describeCase';

test('สมัครสินเชื่อเกษตรสุขใจ (มีผู้ค้ำ) จนสำเร็จ แล้วผู้ค้ำยืนยันการค้ำประกันต่อทันที', async ({ page }) => {
  const data = getLoanTestData('kasetSukjai');
  test.skip(!data, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'สินเชื่อนี้มีส่วน "ข้อมูลผู้ค้ำ" ในใบสมัคร ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง ผู้ค้ำใช้ข้อมูลที่กรอกใน personalInfo.guarantor ถ้ามี ไม่เช่นนั้นสุ่มใหม่',
    prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
    steps: 'เมนูเกษตรสุขใจ → ยอมรับเงื่อนไข → กรอกข้อมูลส่วนบุคคลและข้อมูลผู้ค้ำ → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา → ผู้ค้ำยืนยันการค้ำประกันต่อทันที (กดแบนเนอร์ผู้ค้ำ ใส่เบอร์และเลขบัตรผู้ค้ำ → OTP 123456 → กรอกข้อมูล → แนบรูปบัตรและเซลฟี่ → ยืนยัน)',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ แล้วขึ้น "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ" (ถ้าฟอร์มของกลุ่มนั้นไม่มีส่วนผู้ค้ำ จะข้ามการยืนยันผู้ค้ำและระบุไว้ใน annotation)',
  });

  await applyForLoan(page, {
    menuSlug: 'kasetsukjai',
    hasInsurance: true,
    data: data!,
    confirmGuarantor: true,
  });
});
