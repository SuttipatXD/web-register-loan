import { test } from '@playwright/test';
import { getLoanTestData } from '../utils/loan/testData';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('สมัครสินเชื่อมือถือทันใจ: สมัครจนได้ผลการสมัคร (สินค้าถูกกำหนดไว้แล้ว ไม่มีขั้นเลือกสินค้า)', async ({ page }) => {
  const data = getLoanTestData('mobileTanjai');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'เมนูนี้ (tgf) กำหนดสินค้าไว้แล้ว จึงไม่มีขั้นเลือกสินค้า ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'เมนูมือถือทันใจ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  await applyForProduct(page, 'mobileTanjai', data!);
});
