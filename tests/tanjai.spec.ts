import { test } from '@playwright/test';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('สมัครสินเชื่อมือถือทันใจ: สมัครจนได้ผลการสมัคร แล้วเลือกสินค้าหลังสมัครจนได้หน้าสมัครสำเร็จ', async ({ page }) => {
  const data = getLoanTestData('mobileTanjai');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'เมนูนี้ (tgf) สมัครก่อน แล้วหน้าผลการสมัครให้กด "เลือกสินค้า" (เลือกมือถือ สี ระยะผ่อน ยืนยันรายการ) จึงขึ้นหน้าสมัครสำเร็จ ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'เมนูมือถือทันใจ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ใส่ OTP 123456 → ตรวจสัญญา → เลือกสินค้า → ยืนยันรายการ',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  // Smart อสม. has its own application pages.
  if (currentLoanGroup === 'osm') await applyOsmProduct(page, 'mobileTanjai', data!);
  else await applyForProduct(page, 'mobileTanjai', data!);
});
