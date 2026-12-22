import { test, expect } from '@playwright/test';
import { RegisterPage } from '../pages/registerPage';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { groupSpec } from '../utils/loan/catalog';
import { applyLoan } from '../utils/loan/products';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

test('เปิดหน้าสมัครสินเชื่อของกลุ่มได้ และหน้าโหลดขึ้นปกติ', { tag: '@smoke' }, async ({ page }) => {
  describeCase({
    rule: 'หน้าแรกของกลุ่มสินเชื่อ (/register/<กลุ่ม>) ต้องเปิดได้และแสดงเมนูสินเชื่อ',
    steps: 'เปิดหน้า /register/<กลุ่ม> → รอหน้าโหลดเสร็จ',
    expected: 'เซิร์ฟเวอร์ตอบสำเร็จ และหน้าแสดงขึ้นครบ',
  });
  const registerPage = new RegisterPage(page);

  const response = await registerPage.goto();
  expect(response?.ok()).toBeTruthy();

  await registerPage.waitForAppLoad();

  expect(await registerPage.isPageLoaded()).toBeTruthy();
});

test('สมัครสินเชื่อเงินสดสุขใจ: ไม่ให้สิทธิ์กล้อง อัปโหลดรูปจากแกลเลอรีจนครบโควต้า สมัครจนสำเร็จ แล้วผู้ค้ำยืนยันการค้ำประกันต่อทันที', { tag: ['@smoke', '@apply'] }, async ({ page }) => {
  const data = getLoanTestData('happyTavikoon');
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  describeCase({
    rule: 'ถ้าไม่ให้สิทธิ์กล้อง ระบบต้องให้ผู้สมัครเลือกรูปจากแกลเลอรีแทน แต่ละช่องอัปโหลดได้ 3 ครั้ง ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง',
    prerequisite: PERSONAL_INFO_PREREQUISITE,
    steps: 'เมนูสุขใจ → ยอมรับเงื่อนไข → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → กดถ่ายภาพ (ปฏิเสธกล้อง) → เลือกรูปบัตรและเซลฟี่จากแกลเลอรี → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา → ผู้ค้ำยืนยันการค้ำประกันต่อทันที',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ แล้วขึ้น "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ" (ถ้าฟอร์มของกลุ่มนั้นไม่มีส่วนผู้ค้ำ จะข้ามการยืนยันผู้ค้ำและระบุไว้ใน annotation)',
  });

  const { timeoutMs } = groupSpec(currentLoanGroup);
  if (timeoutMs) test.setTimeout(timeoutMs);
  await applyLoan(page, 'happyTavikoon', data!, { confirmGuarantor: true });
});
