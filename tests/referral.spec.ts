import { test } from '@playwright/test';
import { getLoanTestData } from '../utils/loan/testData';
import { applyForLoan } from '../utils/loan/applyFlow';
import { describeCase } from '../utils/describeCase';

const referralSources = [
  'พนักงานสินเชื่อในพื้นที่',
  'ผู้ช่วยพนักงานสินเชื่อ',
  'ตัวแทนอสม., กำนัน, ผู้ใหญ่บ้าน, ภาคีเครือข่าย',
  'พนักงานติดตามหนี้',
  'สื่อออนไลน์ เช่น แอปสมาร์ท อสม., เฟสบุ๊ค, ไลน์, Tiktok',
  'เพื่อนแนะนำ',
];

for (const referralSource of referralSources) {
  test(`สมัครสินเชื่อเงินสดสุขใจ โดยรู้จักสินเชื่อจาก "${referralSource}"`, async ({ page }) => {
    const data = getLoanTestData('happyTavikoon');
    test.skip(!data, 'Set QA-approved personal info in utils/loan/testData.ts first.');
    describeCase({
      rule: 'ใบสมัครมีช่อง "รู้จักสินเชื่อจากช่องทางไหน" ต้องเลือกช่องทางใดช่องทางหนึ่งได้ทุกตัวเลือก (ทั้งหมด 6 ตัวเลือก เคสนี้ทดสอบทีละตัวเลือก)',
      prerequisite: 'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม',
      steps: `สมัครสินเชื่อเงินสดสุขใจตามปกติ โดยในหน้ารายละเอียดเลือกช่องทางที่รู้จัก = "${referralSource}"`,
      expected: 'สมัครได้จนขึ้นหน้าผลการสมัครว่าสำเร็จ',
      data: `ช่องทางที่รู้จัก: ${referralSource}`,
    });

    await applyForLoan(page, {
      menuSlug: 'sukjai',
      hasInsurance: true,
      data: { ...data!, applicationDetails: { ...data!.applicationDetails, referralSource } },
    });
  });
}
