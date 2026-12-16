import path from 'path';
import { test } from '@playwright/test';
import { currentLoanGroup } from '../utils/loan/testData';
import { applyForOsm } from '../utils/loan/osmApplyFlow';
import { OSM_APPLY_FORM, readOsmApplyForm } from '../utils/loan/osmApplyForm';
import { drawApplicantCard } from '../utils/loan/returnFlow';
import type { IdCardHolder } from '../utils/loan/idCardImage';
import { describeCase } from '../utils/describeCase';

test.describe.configure({ timeout: 420_000 });

test('สมัครสินเชื่อ Smart อสม. (แฮปปี้ทวีคูณ) ด้วยข้อมูลทดสอบจริง: สมัครจนขึ้นหน้าสมัครสำเร็จ', async ({ page, browser }) => {
  test.skip(currentLoanGroup !== 'osm', 'เฉพาะกลุ่ม Smart อสม. (รันด้วย LOAN_GROUP=osm)');
  const formFile = path.relative(process.cwd(), OSM_APPLY_FORM);
  const form = readOsmApplyForm();
  test.skip(!form, `ยังไม่มีฟอร์มข้อมูล: คัดลอก test-data/osm-apply.example.json เป็น ${formFile} แล้วกรอกข้อมูล`);
  const { data, idCard, selfie } = form!;
  const p = data.personalInfo;

  describeCase({
    id: 'OSM_APPLY_001',
    rule: `ผู้สมัครตามข้อมูลทดสอบจริงที่กรอกใน ${formFile} สมัครผ่านเว็บ Smart อสม. โดยกดตามหน้าจอทุกขั้น (เลขบัตรใช้สมัครบน SIT ได้ครั้งเดียว)`,
    prerequisite: `กรอก ${formFile} ครบ (ผู้กู้ ผู้ค้ำ วงเงิน รูป) และเลขบัตรผู้กู้ยังไม่เคยสมัคร`,
    steps:
      'เปิดเมนูสินเชื่อ → ยอมรับเงื่อนไข → กรอกข้อมูลผู้กู้และผู้ค้ำ → ยินยอมข้อตกลง → กรอกรายละเอียดและกดส่ง → ' +
      'แนบรูปบัตรประชาชนและรูปใบหน้า → ยืนยันประกัน → ใส่ OTP 123456 → กดถัดไปที่หน้าสัญญา',
    expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
    data: `ผู้กู้ เลขบัตร ${p.idNumber} เบอร์ ${p.primaryPhone} · ผู้ค้ำ เลขบัตร ${p.guarantor!.idNumber} เบอร์ ${p.guarantor!.primaryPhone} · วงเงิน ${data.desiredCreditAmount}`,
  });

  page.setDefaultTimeout(90_000);
  // No card photo in the form: draw one that prints the borrower's details (else OCR answers "ไม่ตรงกับที่กรอก").
  const card = idCard ?? (await drawApplicantCard(browser, p as unknown as IdCardHolder, 'ผู้กู้'));
  await applyForOsm(page, { data, kycPhotos: { idCard: card, selfie } });
});
