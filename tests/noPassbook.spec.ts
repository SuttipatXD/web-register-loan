import { test, expect } from '@playwright/test';
import { PASSBOOK_DOCUMENT } from '../pages/documentUploadPage';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyForLoan } from '../utils/loan/applyFlow';
import { describeCase } from '../utils/describeCase';

/** Groups whose application form has no guarantor section, so there is nothing to confirm. */
const GROUPS_WITHOUT_GUARANTOR = ['moih'];

test('สมัครสินเชื่อเงินสดสุขใจโดยไม่แนบรูปหน้าสมุดบัญชี แล้วผู้ค้ำยืนยันการค้ำประกัน (ถ้ากลุ่มมีผู้ค้ำ)', async ({ page }) => {
  test.setTimeout(300_000);
  const data = getLoanTestData('happyTavikoon');
  test.skip(!data, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'รูปหน้าสมุดบัญชีเป็นเอกสารไม่บังคับ ต้องสมัครได้โดยไม่แนบ',
    steps: 'เมนูสุขใจ → กรอกข้อมูล → แนบเอกสารทุกช่องยกเว้นหน้าสมุดบัญชี → (ประกัน) → OTP → สัญญา → ผู้ค้ำยืนยันการค้ำประกัน (เฉพาะกลุ่มที่มีผู้ค้ำ)',
    expected: 'สมัครสำเร็จ และกลุ่มที่มีผู้ค้ำต้องขึ้น "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ"',
  });

  await applyForLoan(page, {
    menuSlug: 'sukjai',
    hasInsurance: true,
    data: data!,
    skipDocuments: [PASSBOOK_DOCUMENT],
    confirmGuarantor: true,
  });

  // applyForLoan only notes a missing guarantor section, so check it matches what the group should have:
  // a guarantor section that disappears must fail, not silently skip the confirmation.
  const skipped = test.info().annotations.some((a) => a.description?.startsWith('ไม่ยืนยันผู้ค้ำ'));
  expect(skipped, 'ส่วนผู้ค้ำในฟอร์มของกลุ่มนี้ไม่ตรงกับที่คาดไว้').toBe(GROUPS_WITHOUT_GUARANTOR.includes(currentLoanGroup));
});
