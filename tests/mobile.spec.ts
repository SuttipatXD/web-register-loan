import { test } from '@playwright/test';
import { applicationDetails, getPersonalInfo, getStorefrontChoice } from '../utils/loan/testData';
import { applyForStorefrontLoan } from '../utils/loan/storefrontFlow';
import { describeCase } from '../utils/describeCase';

test('สมัครสินเชื่อมือถือผ่อนสินค้า: เลือกมือถือจากหน้าร้านและสมัครจนได้ผลการสมัคร', async ({ page }) => {
  const personalInfo = getPersonalInfo('mobileInstallment');
  test.skip(!personalInfo, 'Set QA-approved personal info in utils/loan/testData.ts first.');
  describeCase({
    rule: 'สมัครผ่านแบนเนอร์มือถือ ต้องเลือกรุ่นมือถือและระยะผ่อน (ตัวอย่าง Galaxy A17 ผ่อน 24 เดือน) ก่อนกรอกใบสมัคร ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
    steps: 'หน้าแรก → แบนเนอร์มือถือ → เลือกรุ่นและระยะผ่อน → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ใส่ OTP 123456 → ตรวจสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
  });

  await applyForStorefrontLoan(page, {
    entry: { landingBannerAlt: 'mobile' },
    product: getStorefrontChoice('mobileInstallment'),
    personalInfo: personalInfo!,
    applicationDetails,
  });
});
