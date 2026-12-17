import { test } from '@playwright/test';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('สมัครสินเชื่อมือถือผ่อนสินค้า: เลือกมือถือจากหน้าร้านและสมัครจนได้ผลการสมัคร', async ({ page }) => {
  const data = getLoanTestData('mobileInstallment');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'สมัครผ่านแบนเนอร์มือถือ ต้องเลือกรุ่นมือถือและระยะผ่อน (ตัวอย่าง Galaxy A17 ผ่อน 24 เดือน) ก่อนกรอกใบสมัคร ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'หน้าแรก → แบนเนอร์มือถือ → เลือกรุ่นและระยะผ่อน → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  // Smart อสม. has its own application pages.
  if (currentLoanGroup === 'osm') await applyOsmProduct(page, 'mobileInstallment', data!);
  else await applyForProduct(page, 'mobileInstallment', data!);
});
