import { test } from '@playwright/test';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('สมัครสินเชื่อทะเบียนรถแลกเงิน: สมัครจนได้ผลการสมัคร (มีหน้าภาระหนี้และขั้นประกัน)', async ({ page }) => {
  test.setTimeout(420_000); // Smart อสม. takes longer than the other groups (camera, OCR)
  const data = getLoanTestData('carTitleLoan');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'สินเชื่อนี้มีหน้า "ภาระหนี้" ก่อนกรอกใบสมัคร มีขั้นประกัน (ถ้ากลุ่มนั้นมี) และหลังส่งเอกสารชุดแรกต้องแนบเอกสารเพิ่มอีกหลายช่วง (เอกสารประกอบ รูปรถ) ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'เมนูทะเบียนรถแลกเงิน → ยอมรับเงื่อนไข → หน้าภาระหนี้ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียดและข้อมูลรถ → แนบเอกสาร → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  // Smart อสม. has its own application pages.
  if (currentLoanGroup === 'osm') await applyOsmProduct(page, 'carTitleLoan', data!);
  else await applyForProduct(page, 'carTitleLoan', data!);
});
