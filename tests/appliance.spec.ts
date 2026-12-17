import { test } from '@playwright/test';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('สมัครสินเชื่อเครื่องใช้ไฟฟ้า: เลือกสินค้าจากหน้าร้านและสมัครจนได้ผลการสมัคร', async ({ page }) => {
  const data = getLoanTestData('applianceLoan');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'สมัครผ่านแบนเนอร์ผ่อนสินค้า (bnpl) ต้องเลือกสินค้าและระยะผ่อน (ตัวอย่าง ผ่อน 24 เดือน) ก่อนกรอกใบสมัคร ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'หน้าแรก → แบนเนอร์ผ่อนสินค้า → เลือกสินค้าและระยะผ่อน → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  // Smart อสม. has its own application pages.
  if (currentLoanGroup === 'osm') await applyOsmProduct(page, 'applianceLoan', data!);
  else await applyForProduct(page, 'applianceLoan', data!);
});
