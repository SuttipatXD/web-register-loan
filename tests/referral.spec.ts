import { test } from '@playwright/test';
import { getLoanTestData } from '../utils/loan/testData';
import { applyForProduct } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

const referralSources = [
  'พนักงานสินเชื่อในพื้นที่',
  'ผู้ช่วยพนักงานสินเชื่อ',
  'ตัวแทนอสม., กำนัน, ผู้ใหญ่บ้าน, ภาคีเครือข่าย',
  'พนักงานติดตามหนี้',
  'สื่อออนไลน์ เช่น แอปสมาร์ท อสม., เฟสบุ๊ค, ไลน์, Tiktok',
  'เพื่อนแนะนำ',
];

for (const referralSource of referralSources) {
  test(`สมัครสินเชื่อเงินสดสุขใจ โดยรู้จักสินเชื่อจาก "${referralSource}"`, { tag: '@apply' }, async ({ page }) => {
    const data = getLoanTestData('happyTavikoon');
    test.skip(!data, SKIP_NO_PERSONAL_INFO);
    describeCase({
      rule: 'ใบสมัครมีช่อง "รู้จักสินเชื่อจากช่องทางไหน" ต้องเลือกช่องทางใดช่องทางหนึ่งได้ทุกตัวเลือก (ทั้งหมด 6 ตัวเลือก เคสนี้ทดสอบทีละตัวเลือก)',
      prerequisite: PERSONAL_INFO_PREREQUISITE,
      steps: `สมัครสินเชื่อเงินสดสุขใจตามปกติ โดยในหน้ารายละเอียดเลือกช่องทางที่รู้จัก = "${referralSource}"`,
      expected: 'สมัครได้จนขึ้นหน้าผลการสมัครว่าสำเร็จ',
      data: `ช่องทางที่รู้จัก: ${referralSource}`,
    });

    await applyForProduct(page, 'happyTavikoon', {
      ...data!,
      applicationDetails: { ...data!.applicationDetails, referralSource },
    });
  });
}
