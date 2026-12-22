import path from 'path';
import { test } from '@playwright/test';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { drawApplicantCard } from '../utils/loan/applicantCard';
import { applyForOsm, applyOsmProduct } from '../utils/loan/osmApplyFlow';
import { OSM_APPLY_FORM, readOsmApplyForm } from '../utils/loan/osmApplyForm';
import type { IdCardHolder } from '../utils/loan/idCardImage';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO } from '../utils/constants';

/**
 * The applicant comes from random test data (a fresh ID each run, so it can run again and again).
 * OSM_APPLY_DATA=form (npm run test:apply:osm:form) applies with the real test data a QA filled in
 * test-data/osm-apply.json instead: that ID can apply on SIT only once.
 */
const useForm = process.env.OSM_APPLY_DATA === 'form';
const formFile = path.relative(process.cwd(), OSM_APPLY_FORM);
const STEPS =
  'เปิดเมนูสินเชื่อ → ยอมรับเงื่อนไข → กรอกข้อมูลผู้กู้และผู้ค้ำ → ยินยอมข้อตกลง → กรอกรายละเอียดและกดส่ง → ' +
  'แนบรูปบัตรประชาชนและรูปใบหน้า → ยืนยันประกัน → ใส่ OTP 123456 → กดถัดไปที่หน้าสัญญา';

test.describe.configure({ timeout: 420_000 });

test(
  useForm
    ? 'สมัครสินเชื่อ Smart อสม. (แฮปปี้ทวีคูณ) ด้วยข้อมูลทดสอบจริงจาก osm-apply.json: สมัครจนขึ้นหน้าสมัครสำเร็จ'
    : 'สมัครสินเชื่อ Smart อสม. (แฮปปี้ทวีคูณ) ด้วยข้อมูลสุ่ม: สมัครจนขึ้นหน้าสมัครสำเร็จ',
  { tag: '@apply' },
  async ({ page, browser }) => {
    test.skip(currentLoanGroup !== 'osm', 'เฉพาะกลุ่ม Smart อสม. (รันด้วย LOAN_GROUP=osm)');
    page.setDefaultTimeout(90_000);

    if (!useForm) {
      const data = getLoanTestData('happyTavikoon');
      test.skip(!data, SKIP_NO_PERSONAL_INFO);
      const p = data!.personalInfo;
      describeCase({
        id: 'OSM_APPLY_001',
        rule: 'ผู้สมัครข้อมูลสุ่ม (เลขบัตรใหม่ทุกครั้ง) สมัครผ่านเว็บ Smart อสม. โดยกดตามหน้าจอทุกขั้น',
        steps: STEPS,
        expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
        data: `ผู้กู้ เลขบัตร ${p.idNumber} · ผู้ค้ำ เลขบัตร ${p.guarantor!.idNumber} · วงเงิน ${data!.desiredCreditAmount}`,
      });
      // The card photo prints the borrower's details (else OCR answers "ไม่ตรงกับที่กรอก").
      await applyOsmProduct(page, 'happyTavikoon', data!);
      return;
    }

    const form = readOsmApplyForm();
    test.skip(!form, `ยังไม่มีฟอร์มข้อมูล: คัดลอก test-data/osm-apply.example.json เป็น ${formFile} แล้วกรอกข้อมูล`);
    const { data, idCard, selfie } = form!;
    const p = data.personalInfo;
    describeCase({
      id: 'OSM_APPLY_002',
      rule: `ผู้สมัครตามข้อมูลทดสอบจริงที่กรอกใน ${formFile} สมัครผ่านเว็บ Smart อสม. โดยกดตามหน้าจอทุกขั้น (เลขบัตรใช้สมัครบน SIT ได้ครั้งเดียว)`,
      prerequisite: `กรอก ${formFile} ครบ (ผู้กู้ ผู้ค้ำ วงเงิน รูป) และเลขบัตรผู้กู้ยังไม่เคยสมัคร`,
      steps: STEPS,
      expected: 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
      data: `ผู้กู้ เลขบัตร ${p.idNumber} เบอร์ ${p.primaryPhone} · ผู้ค้ำ เลขบัตร ${p.guarantor!.idNumber} เบอร์ ${p.guarantor!.primaryPhone} · วงเงิน ${data.desiredCreditAmount}`,
    });
    // No card photo in the form: draw one that prints the borrower's details (else OCR answers "ไม่ตรงกับที่กรอก").
    const card = idCard ?? (await drawApplicantCard(browser, p as unknown as IdCardHolder, 'ผู้กู้'));
    await applyForOsm(page, { data, kycPhotos: { idCard: card, selfie } });
  },
);
