import { test, expect } from '@playwright/test';
import { AccidentInsurancePage } from '../pages/accidentInsurancePage';
import { currentLoanGroup, getAccidentInsuranceApplicant } from '../utils/loan/testData';

/**
 * CR IT-SV-20260925-03 — Flow ประกันอุบัติเหตุฟรี (TQM / Generali) for อปพร. (ddpm) and
 * กรมปกครอง (moih). Figma "FlowประกอบCR", page IT-SV-20260925-03; consent text from the Google Doc
 * "ประกันฟรีอปพร Coverage and Consent". Run with `npm run test:accident:ddpm` / `test:accident:moih`.
 * The happy-path test sends a real OTP SMS to `primaryPhone` and registers the applicant on SIT.
 */
const SIT_OTP = '123456';

test.describe(`CR IT-SV-20260925-03 ประกันอุบัติเหตุฟรี (TQM) กลุ่ม ${currentLoanGroup}`, () => {
  let insurance: AccidentInsurancePage;

  test.beforeEach(async ({ page }) => {
    insurance = new AccidentInsurancePage(page);
  });

  test('TC01 หน้าแนะนำ: แสดงแบนเนอร์ประกันฟรีและขั้นตอนสมัคร 3 ขั้น กด "ยืนยันรับสิทธิ์ฟรีทันที" แล้วไปหน้ากรอกข้อมูล', async ({ page }) => {
    await insurance.gotoIntro();

    await expect(page.getByAltText(/ประกันฟรี ไม่มีค่าใช้จ่าย/)).toBeVisible();
    await expect(page.getByText('สมัครง่ายใน 3 ขั้นตอน')).toBeVisible();
    for (const step of ['กรอกข้อมูลยืนยันตัวตน', 'ยืนยันเบอร์โทรศัพท์ด้วย OTP', 'รับ SMS ยืนยันการรับสิทธิ์']) {
      await expect(page.getByText(step, { exact: true })).toBeVisible();
    }

    await insurance.startRegistration();
    await expect(page.getByRole('heading', { name: 'ข้อมูลส่วนบุคคล' })).toBeVisible();
  });

  test('TC02 หน้ากรอกข้อมูล: แสดงข้อความยินยอมและเงื่อนไขประกันครบ และยังไม่มีการเลือก "รับสิทธิ์" หรือ "ไม่รับสิทธิ์" ไว้ก่อน', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });

    await expect(page.getByRole('heading', { name: 'สังกัดกรมปกครอง/ศูนย์ อปพร.' })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /ตกลงรับสิทธิประกันภัยอุบัติเหตุฟรี และยินยอมให้เปิดเผยข้อมูล/ }),
    ).toBeVisible();
    const consent = page.getByText(/^ข้าพเจ้ารับทราบเงื่อนไขของประกันภัยฟรี/);
    await expect(consent).toContainText('บริษัท ฟอร์ท สมาร์ท แคปปิตอล จำกัด');
    await expect(consent).toContainText('บริษัท เจนเนอราลี่ ประกันภัย (ไทยแลนด์) จำกัด (มหาชน)');
    await expect(consent).toContainText('บริษัท ทีคิวเอ็ม อินชัวร์รันส์ โบรคเกอร์ จำกัด');

    const conditions = page.getByRole('heading', { name: 'เงื่อนไขประกันภัยอุบัติเหตุ' }).locator('xpath=following-sibling::ul[1]');
    await expect(conditions.getByRole('listitem')).toHaveText([
      'อายุ 18 - 60 ปี',
      'สัญชาติไทย',
      'ระยะเวลาความคุ้มครอง 30 วัน',
      /สงวนสิทธิ์ความคุ้มครองเฉพาะ/,
    ]);

    // Figma comment #9: the customer must opt in themselves — nothing is pre-selected.
    await expect(insurance.acceptConsentRadio).not.toBeChecked();
    await expect(insurance.declineConsentRadio).not.toBeChecked();
  });

  test('TC03 ไม่กรอกข้อมูลแล้วกด "รับรหัส OTP": ทุกช่องแจ้ง "กรุณากรอกข้อมูลให้ครบถ้วน" ส่วนยินยอมแจ้ง "กรุณายอมรับข้อตกลง" และไม่ส่ง OTP', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
    let otpSent = false;
    page.on('request', (r) => { if (r.url().includes('/api/otp/send')) otpSent = true; });

    await insurance.requestOtpButton.click();

    // ID, first name, surname, birthday, phone, affiliation.
    await expect(insurance.requiredFieldErrors).toHaveCount(6);
    await expect(insurance.consentRequiredError).toBeVisible();
    await expect(page).toHaveURL(/\/accident-insurance\/register$/);
    expect(otpSent).toBe(false);
  });

  test('TC04 กรอกครบแต่เลือก "ไม่รับสิทธิ์" แล้วกด "รับรหัส OTP": แจ้ง "กรุณายอมรับข้อตกลง" ไปต่อไม่ได้ และไม่ส่ง OTP', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
    let otpSent = false;
    page.on('request', (r) => { if (r.url().includes('/api/otp/send')) otpSent = true; });

    await insurance.fill(getAccidentInsuranceApplicant());
    await insurance.chooseConsent(false);
    await insurance.requestOtpButton.click();

    await expect(insurance.consentRequiredError).toBeVisible();
    await expect(insurance.requiredFieldErrors).toHaveCount(0);
    await expect(page).toHaveURL(/\/accident-insurance\/register$/);
    expect(otpSent).toBe(false);
  });

  test('TC05 กรอกครบ เลือก "รับสิทธิ์" และยืนยัน OTP: ลงทะเบียนสำเร็จ ข้อมูลที่ส่งตรงกับที่กรอก และแสดงหน้าแจ้งว่าจะได้รับ SMS ยืนยัน', async ({ page }) => {
    const applicant = getAccidentInsuranceApplicant();
    test.info().annotations.push({ type: 'ข้อมูลทดสอบ', description: `เลขบัตร ${applicant.idNumber}` });

    await insurance.gotoIntro();
    await insurance.startRegistration();
    await insurance.fill(applicant);
    await insurance.chooseConsent(true);
    await insurance.requestOtp();

    const confirm = await insurance.confirmOtp(SIT_OTP);
    expect(confirm.postDataJSON()).toMatchObject({
      cus_id_number: applicant.idNumber,
      cus_firstname: applicant.firstname,
      cus_lastname: applicant.surname,
      cus_birthday: '1997/01/01', // 01/01/2540 sent as a Gregorian date
      cus_mobile: applicant.primaryPhone,
      cus_office_name: applicant.affiliation,
      is_consent_pdpa: 'Y',
    });
    const response = await confirm.response();
    expect(await response!.json()).toMatchObject({ registered: true, already_registered: false });

    await expect(insurance.successHeading).toBeVisible();
    await expect(page.getByRole('link', { name: 'สมัครสินเชื่อออนไลน์' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'ตกลง' })).toHaveAttribute('href', `/register/${currentLoanGroup}`);
  });
});
