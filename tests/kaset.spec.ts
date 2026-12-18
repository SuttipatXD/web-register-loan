import { test } from '@playwright/test';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('สมัครสินเชื่อเกษตรสุขใจ (มีผู้ค้ำ) จนสำเร็จ แล้วผู้ค้ำยืนยันการค้ำประกันต่อทันที', async ({ page }) => {
  test.setTimeout(420_000); // Smart อสม. takes longer than the other groups (camera, OCR, guarantor)
  const data = getLoanTestData('kasetSukjai');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'สินเชื่อนี้มีส่วน "ข้อมูลผู้ค้ำ" ในใบสมัคร ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง ผู้ค้ำใช้ข้อมูลที่กรอกใน personalInfo.guarantor ถ้ามี ไม่เช่นนั้นสุ่มใหม่',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'เมนูเกษตรสุขใจ → ยอมรับเงื่อนไข → กรอกข้อมูลส่วนบุคคลและข้อมูลผู้ค้ำ → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา → ผู้ค้ำยืนยันการค้ำประกันต่อทันที (กดแบนเนอร์ผู้ค้ำ ใส่เบอร์และเลขบัตรผู้ค้ำ → OTP 123456 → กรอกข้อมูล → แนบรูปบัตรและเซลฟี่ → ยืนยัน)',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ แล้วขึ้น "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ" (ถ้าฟอร์มของกลุ่มนั้นไม่มีส่วนผู้ค้ำ จะข้ามการยืนยันผู้ค้ำและระบุไว้ใน annotation)',
  });

  // Smart อสม. has its own application pages.
  if (currentLoanGroup === 'osm') await applyOsmProduct(page, 'kasetSukjai', data!, { confirmGuarantor: true });
  else await applyForProduct(page, 'kasetSukjai', data!, { confirmGuarantor: true });
});
