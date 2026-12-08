import * as path from 'path';

export const IMAGES_DIR = path.join(__dirname, 'images');

/** SIT accepts this fixed OTP and sends no real SMS. */
export const SIT_OTP = '123456';

export const SKIP_NO_PERSONAL_INFO = 'Set QA-approved personal info in utils/loan/testData.ts first.';

export const PERSONAL_INFO_PREREQUISITE =
  'ต้องใส่เลขบัตร laser code และเบอร์โทร (ข้อมูลที่ QA อนุมัติ) ใน utils/loan/testData.ts ไม่เช่นนั้นเคสถูกข้าม';
