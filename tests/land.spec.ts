import { test } from '@playwright/test';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('สมัครสินเชื่อโฉนดแลกเงิน: สมัครจนได้ผลการสมัคร (ไม่มีขั้นประกัน วงเงินเริ่ม 30,000 บาท)', async ({ page }) => {
  test.setTimeout(420_000); // Smart อสม. takes longer than the other groups (camera, OCR)
  const data = getLoanTestData('landTitleLoan');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'สินเชื่อนี้มีหน้ายินยอมของตัวเอง มีหน้าภาระหนี้ ไม่มีขั้นประกัน และวงเงินเริ่มที่ 30,000 บาท (สินเชื่ออื่นเริ่ม 10,000) ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'เมนูโฉนดแลกเงิน → หน้ายินยอม (ติ๊กยอมรับ) → หน้าภาระหนี้ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบเอกสาร → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  // Smart อสม. has its own application pages.
  if (currentLoanGroup === 'osm') await applyOsmProduct(page, 'landTitleLoan', data!);
  else await applyForProduct(page, 'landTitleLoan', data!);
});
