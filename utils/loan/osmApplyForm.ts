import fs from 'fs';
import path from 'path';
import { getLoanTestData } from './testData';
import { generateThaiIdNumber } from './generateThaiId';
import type { LoanApplicationData } from './types';

/**
 * Real test data for the Smart อสม. application case, kept apart from utils/loan/testData.ts:
 * a QA fills test-data/osm-apply.json (copied from osm-apply.example.json; not committed).
 * Fields the form does not ask for (address, bank, references, insurance) keep the defaults.
 */
export const OSM_APPLY_FORM = path.resolve(__dirname, '../../test-data/osm-apply.json');
const FORM_DIR = path.dirname(OSM_APPLY_FORM);

interface FormPerson {
  คำนำหน้า?: string;
  ชื่อ?: string;
  นามสกุล?: string;
  วันเกิด?: string;
  เลขบัตรประชาชน?: string;
  เลขหลังบัตร?: string;
  เบอร์มือถือ?: string;
  รายได้ต่อเดือน?: string;
}

interface OsmApplyFormFile {
  ผู้กู้?: FormPerson;
  ผู้ค้ำ?: FormPerson;
  วงเงินที่ขอ?: string;
  รูป?: { รูปบัตรประชาชนผู้กู้?: string; รูปใบหน้าผู้กู้?: string };
}

export interface OsmApplyForm {
  data: LoanApplicationData;
  /** Absolute path or a file in utils/images; undefined = draw the card from the borrower's details. */
  idCard?: string;
  selfie: string;
}

const digits = (v?: string) => (v ?? '').replace(/[\s-]/g, '');

/** A fresh guarantor ID that is never the borrower's own. */
function randomGuarantorId(borrowerId: string): string {
  let id = generateThaiIdNumber();
  while (id === borrowerId) id = generateThaiIdNumber();
  return id;
}

/** Null when the form file is missing (the test skips); throws, naming every field, when it is filled wrong. */
export function readOsmApplyForm(): OsmApplyForm | null {
  if (!fs.existsSync(OSM_APPLY_FORM)) return null;
  const form = JSON.parse(fs.readFileSync(OSM_APPLY_FORM, 'utf8')) as OsmApplyFormFile;
  const b = form.ผู้กู้ ?? {};
  const g = form.ผู้ค้ำ ?? {};

  const problems: string[] = [];
  const need = (label: string, value: string | undefined, ok = (v: string) => v.trim() !== '', hint = 'ยังไม่ได้กรอก') => {
    if (!value || !ok(value)) problems.push(`${label}: ${hint}`);
  };
  const thirteen = (v: string) => /^\d{13}$/.test(digits(v));
  const phone = (v: string) => /^0\d{9}$/.test(digits(v));
  const date = (v: string) => /^\d{2}\/\d{2}\/25\d{2}$/.test(v.trim());
  for (const [who, p] of [['ผู้กู้', b], ['ผู้ค้ำ', g]] as const) {
    need(`${who}.คำนำหน้า`, p.คำนำหน้า);
    need(`${who}.ชื่อ`, p.ชื่อ);
    need(`${who}.นามสกุล`, p.นามสกุล);
    need(`${who}.วันเกิด`, p.วันเกิด, date, 'ต้องเป็น วว/ดด/ปปปป พ.ศ. เช่น 01/01/2530');
    need(`${who}.เบอร์มือถือ`, p.เบอร์มือถือ, phone, 'ต้องเป็นเบอร์ 10 หลักขึ้นต้นด้วย 0');
  }
  // The guarantor's ID is random on every run, so only the borrower's is asked for.
  need('ผู้กู้.เลขบัตรประชาชน', b.เลขบัตรประชาชน, thirteen, 'ต้องเป็นตัวเลข 13 หลัก');
  need('ผู้กู้.เลขหลังบัตร', b.เลขหลังบัตร);
  need('ผู้กู้.รายได้ต่อเดือน', b.รายได้ต่อเดือน, (v) => /^\d+$/.test(digits(v)), 'ต้องเป็นตัวเลข');
  if (problems.length) {
    throw new Error(`กรอกฟอร์ม ${path.relative(process.cwd(), OSM_APPLY_FORM)} ไม่ครบ/ไม่ถูกต้อง:\n- ${problems.join('\n- ')}`);
  }

  // Defaults for what the form does not ask (address, bank, references, insurance).
  const base = getLoanTestData('happyTavikoon');
  if (!base) throw new Error('ยังไม่มีข้อมูลพื้นฐานใน utils/loan/testData.ts (ที่อยู่ บัญชี บุคคลอ้างอิง)');

  const data: LoanApplicationData = {
    ...base,
    desiredCreditAmount: digits(form.วงเงินที่ขอ) || base.desiredCreditAmount,
    personalInfo: {
      ...base.personalInfo,
      titlePrefix: b.คำนำหน้า!.trim(),
      firstname: b.ชื่อ!.trim(),
      surname: b.นามสกุล!.trim(),
      dateOfBirth: b.วันเกิด!.trim(),
      idNumber: digits(b.เลขบัตรประชาชน),
      idLaserCode: b.เลขหลังบัตร!.trim(),
      primaryPhone: digits(b.เบอร์มือถือ),
      monthlyIncome: digits(b.รายได้ต่อเดือน),
      guarantor: {
        titlePrefix: g.คำนำหน้า!.trim(),
        firstname: g.ชื่อ!.trim(),
        surname: g.นามสกุล!.trim(),
        dateOfBirth: g.วันเกิด!.trim(),
        // Random on every run (a valid check digit): SIT takes each guarantor ID once. The form's value is not used.
        idNumber: randomGuarantorId(digits(b.เลขบัตรประชาชน)),
        primaryPhone: digits(g.เบอร์มือถือ),
      },
    },
  };

  // A photo path in the form is relative to test-data/ when such a file exists, else a file in utils/images.
  const photo = (file?: string) => {
    const f = file?.trim();
    if (!f) return undefined;
    const local = path.resolve(FORM_DIR, f);
    return fs.existsSync(local) ? local : f;
  };
  return {
    data,
    idCard: photo(form.รูป?.รูปบัตรประชาชนผู้กู้),
    selfie: photo(form.รูป?.รูปใบหน้าผู้กู้) ?? 'selfie-male.png',
  };
}
