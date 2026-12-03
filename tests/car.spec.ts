import { test } from '@playwright/test';
import { getLoanTestData } from '../utils/loan/testData';
import { applyForLoan } from '../utils/loan/applyFlow';
import { describeCase } from '../utils/describeCase';

test('สมัครสินเชื่อทะเบียนรถแลกเงิน: สมัครจนได้ผลการสมัคร (มีหน้าภาระหนี้และขั้นประกัน)', async ({ page }) => {
  const data = getLoanTestData('carTitleLoan');
  test.skip(!data, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'สินเชื่อนี้มีหน้า "ภาระหนี้" ก่อนกรอกใบสมัคร มีขั้นประกัน (ถ้ากลุ่มนั้นมี) และหลังส่งเอกสารชุดแรกต้องแนบเอกสารเพิ่มอีกหลายช่วง (เอกสารประกอบ รูปรถ) ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
    steps: 'เมนูทะเบียนรถแลกเงิน → ยอมรับเงื่อนไข → หน้าภาระหนี้ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียดและข้อมูลรถ → แนบเอกสาร → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  await applyForLoan(page, {
    menuSlug: 'rotleakngern',
    hasDebtBurdenPage: true,
    hasInsurance: true,
    data: data!,
  });
});
