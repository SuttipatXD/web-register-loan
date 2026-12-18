import { test, expect } from '@playwright/test';
import { PASSBOOK_DOCUMENT } from '../pages/documentUploadPage';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyForProduct } from '../utils/loan/products';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO } from '../utils/constants';

/** Groups whose application form has no guarantor section, so there is nothing to confirm. */
const GROUPS_WITHOUT_GUARANTOR: string[] = [];

test('สมัครสินเชื่อเงินสดสุขใจโดยไม่แนบรูปหน้าสมุดบัญชี แล้วผู้ค้ำยืนยันการค้ำประกัน (ถ้ากลุ่มมีผู้ค้ำ)', async ({ page }) => {
  test.setTimeout(420_000); // Smart อสม. takes longer (camera, OCR, guarantor)
  const data = getLoanTestData('happyTavikoon');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'รูปหน้าสมุดบัญชีเป็นเอกสารไม่บังคับ ต้องสมัครได้โดยไม่แนบ',
    steps: 'เมนูสุขใจ → กรอกข้อมูล → แนบเอกสารทุกช่องยกเว้นหน้าสมุดบัญชี → (ประกัน) → OTP → สัญญา → ผู้ค้ำยืนยันการค้ำประกัน (เฉพาะกลุ่มที่มีผู้ค้ำ)',
    expected: 'สมัครสำเร็จ และกลุ่มที่มีผู้ค้ำต้องขึ้น "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ"',
  });

  // Smart อสม. has its own pages, and its form never asks for the passbook photo (only ID card + selfie).
  if (currentLoanGroup === 'osm') {
    await applyOsmProduct(page, 'happyTavikoon', data!, { confirmGuarantor: true });
  } else {
    await applyForProduct(page, 'happyTavikoon', data!, {
      skipDocuments: [PASSBOOK_DOCUMENT],
      confirmGuarantor: true,
    });
  }

  // The flow only notes a missing guarantor section, so check it matches what the group should have:
  // a guarantor section that disappears must fail, not silently skip the confirmation.
  const skipped = test.info().annotations.some((a) => a.description?.startsWith('ไม่ยืนยันผู้ค้ำ'));
  expect(skipped, 'ส่วนผู้ค้ำในฟอร์มของกลุ่มนี้ไม่ตรงกับที่คาดไว้').toBe(GROUPS_WITHOUT_GUARANTOR.includes(currentLoanGroup));
});
