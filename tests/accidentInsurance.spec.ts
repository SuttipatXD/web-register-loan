import { test, expect, Page } from '@playwright/test';
import { AccidentInsurancePage } from '../pages/accidentInsurancePage';
import { currentLoanGroup, getAccidentInsuranceApplicant } from '../utils/loan/testData';

/**
 * CR IT-SV-20260925-03 — Flow ประกันอุบัติเหตุฟรี (TQM / Generali) for อปพร. (ddpm) and
 * กรมปกครอง (moih). Figma "FlowประกอบCR", page IT-SV-20260925-03; consent text from the Google Doc
 * "ประกันฟรีอปพร Coverage and Consent". Run with `npm run test:accident:ddpm` / `test:accident:moih`.
 * The OTP tests register applicants on SIT; SIT accepts the fixed OTP 123456 and sends no real SMS.
 * Each test name's [TC_xxx] refers to the UAT sheet's test case it covers.
 */
const SIT_OTP = '123456';

/** Full-page screenshot attached to the report as UAT evidence (shows under the test in the HTML report). */
async function evidence(page: Page, label: string): Promise<void> {
  await test.info().attach(label, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

/** Today minus `years` years plus `days` days, as a Buddhist-era 'DD/MM/YYYY' date. */
function buddhistDateYearsAgo(years: number, days = 0): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear() + 543}`;
}

/** Records every POST to /api/otp/send made by the page, so a test can check that no OTP was requested. */
function trackOtpSends(page: Page): { count: number } {
  const sent = { count: 0 };
  page.on('request', (r) => { if (r.url().includes('/api/otp/send')) sent.count++; });
  return sent;
}

test.describe(`CR IT-SV-20260925-03 ประกันอุบัติเหตุฟรี (TQM) กลุ่ม ${currentLoanGroup}`, () => {
  let insurance: AccidentInsurancePage;

  test.beforeEach(async ({ page }) => {
    insurance = new AccidentInsurancePage(page);
  });

  test('TC01 หน้าแนะนำ: เข้าจากเมนูหน้าหลัก แสดงแบนเนอร์ประกันฟรีและขั้นตอนสมัคร 3 ขั้น กด "ยืนยันรับสิทธิ์ฟรีทันที" แล้วไปหน้ากรอกข้อมูล [TC_001-003]', async ({ page }) => {
    await page.goto(insurance.urlFor(''), { waitUntil: 'networkidle' });
    await page.locator('a[href$="/accident-insurance"]').click();
    await page.waitForURL(/\/portal\/[^/]+\/accident-insurance$/);

    await expect(page.getByAltText('สมัครสินเชื่อออนไลน์')).toBeVisible();
    await expect(page.getByAltText(/ประกันฟรี ไม่มีค่าใช้จ่าย.*10,000 บาท.*24 ชม\. 30 วัน/)).toBeVisible();
    await expect(page.getByText('สมัครง่ายใน 3 ขั้นตอน')).toBeVisible();
    for (const step of ['กรอกข้อมูลยืนยันตัวตน', 'ยืนยันเบอร์โทรศัพท์ด้วย OTP', 'รับ SMS ยืนยันการรับสิทธิ์']) {
      await expect(page.getByText(step, { exact: true })).toBeVisible();
    }
    await evidence(page, 'หน้าแนะนำ');

    await insurance.startRegistration();
    await expect(page.getByRole('heading', { name: 'ข้อมูลส่วนบุคคล' })).toBeVisible();
    await evidence(page, 'หน้ากรอกข้อมูล');
  });

  test('TC02 หน้ากรอกข้อมูล: แสดงข้อความยินยอมและเงื่อนไขประกันครบ และยังไม่มีการเลือก "รับสิทธิ์" หรือ "ไม่รับสิทธิ์" ไว้ก่อน [TC_004-006]', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });

    for (const label of ['เลขบัตรประชาชน *', 'ชื่อ * (ไม่ต้องใส่คำนำหน้าชื่อ)', 'นามสกุล *', 'หมายเลขโทรศัพท์หลัก *', 'ระบุ ชื่อสังกัด/ตำบล/อำเภอ *']) {
      await expect(page.getByRole('textbox', { name: label, exact: true })).toBeVisible();
    }
    await expect(page.getByText('วัน/เดือน/ปี พ.ศ. เกิด ตามบัตรประชาชน')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /ไม่ทราบวันที่ และ เดือนเกิด/ })).toBeAttached();
    await expect(page.getByRole('checkbox', { name: /ไม่ทราบวันที่เกิด อย่างเดียว/ })).toBeAttached();
    await expect(insurance.birthdayInput).toBeVisible();
    await expect(page.getByRole('heading', { name: 'สังกัดกรมปกครอง/ศูนย์ อปพร.' })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /ตกลงรับสิทธิประกันภัยอุบัติเหตุฟรี และยินยอมให้เปิดเผยข้อมูล/ }),
    ).toBeVisible();
    const consent = page.getByText(/^ข้าพเจ้ารับทราบเงื่อนไขของประกันภัยฟรี/);
    await expect(consent).toContainText('บริษัท ฟอร์ท สมาร์ท แคปปิตอล จำกัด');
    await expect(consent).toContainText('บริษัท เจนเนอราลี่ ประกันภัย (ไทยแลนด์) จำกัด (มหาชน)');
    await expect(consent).toContainText('บริษัท ทีคิวเอ็ม อินชัวร์รันส์ โบรคเกอร์ จำกัด');
    await expect(page.getByText(/หมายเหตุ: การไม่ให้ความยินยอมจะทำให้ท่านไม่สามารถรับสิทธิ/)).toBeVisible();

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
    await evidence(page, 'หน้ากรอกข้อมูลและความยินยอม');
  });

  test('TC03 ไม่กรอกข้อมูลแล้วกด "รับรหัส OTP": ทุกช่องแจ้ง "กรุณากรอกข้อมูลให้ครบถ้วน" ส่วนยินยอมแจ้ง "กรุณายอมรับข้อตกลง" และไม่ส่ง OTP [TC_007]', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
    const otp = trackOtpSends(page);

    await insurance.requestOtpButton.click();

    // ID, first name, surname, birthday, phone, affiliation.
    await expect(insurance.requiredFieldErrors).toHaveCount(6);
    await expect(insurance.consentRequiredError).toBeVisible();
    await expect(page).toHaveURL(/\/accident-insurance\/register$/);
    expect(otp.count).toBe(0);
    await evidence(page, 'แจ้งเตือนเมื่อไม่กรอกข้อมูล');
  });

  test('TC04 กรอกครบแต่เลือก "ไม่รับสิทธิ์" แล้วกด "รับรหัส OTP": แจ้ง "กรุณายอมรับข้อตกลง" ไปต่อไม่ได้ และไม่ส่ง OTP [TC_015]', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
    const otp = trackOtpSends(page);

    await insurance.fill(getAccidentInsuranceApplicant());
    await insurance.chooseConsent(false);
    await insurance.requestOtpButton.click();

    await expect(insurance.consentRequiredError).toBeVisible();
    await expect(insurance.requiredFieldErrors).toHaveCount(0);
    await expect(page).toHaveURL(/\/accident-insurance\/register$/);
    expect(otp.count).toBe(0);
    await insurance.consentRequiredError.scrollIntoViewIfNeeded();
    await evidence(page, 'เลือกไม่รับสิทธิ์');
  });

  test('TC06 กรอกไม่ครบ (เว้นชื่อสังกัด) แล้วกด "รับรหัส OTP": เฉพาะช่องสังกัดแจ้ง "กรุณากรอกข้อมูลให้ครบถ้วน" และไม่ส่ง OTP [TC_008]', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
    const otp = trackOtpSends(page);

    await insurance.fill(getAccidentInsuranceApplicant({ affiliation: '' }));
    await insurance.chooseConsent(true);
    await insurance.requestOtpButton.click();

    await expect(insurance.requiredFieldErrors).toHaveCount(1);
    await expect(insurance.affiliationInput).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(/\/accident-insurance\/register$/);
    expect(otp.count).toBe(0);
    await insurance.requiredFieldErrors.scrollIntoViewIfNeeded();
    await evidence(page, 'เว้นช่องชื่อสังกัด');
  });

  test('TC07 ช่องเลขบัตรรับได้ไม่เกิน 13 หลัก และช่องเบอร์โทรไม่เกิน 10 หลัก (รับเฉพาะตัวเลข) [TC_009, TC_011]', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });

    await insurance.idNumberInput.pressSequentially('12345678901234');
    await insurance.primaryPhoneInput.pressSequentially('09939286951');
    await expect(insurance.idNumberInput).toHaveValue('1234567890123');
    await expect(insurance.primaryPhoneInput).toHaveValue('0993928695');
    await evidence(page, 'ความยาวเลขบัตรและเบอร์โทร');

    await insurance.idNumberInput.fill('');
    await insurance.idNumberInput.pressSequentially('12ab34');
    await insurance.primaryPhoneInput.fill('');
    await insurance.primaryPhoneInput.pressSequentially('09ab12');
    await expect(insurance.idNumberInput).toHaveValue('1234');
    await expect(insurance.primaryPhoneInput).toHaveValue('0912');
  });

  for (const [name, idNumber] of [['ไม่ครบ 13 หลัก', '123456789012'], ['check digit ผิด', '1234567890123']]) {
    test(`TC08 เลขบัตรประชาชนไม่ถูกต้อง (${name}): แจ้ง "เลขบัตรประชาชนไม่ถูกต้อง" และไม่ส่ง OTP [TC_010]`, async ({ page }) => {
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      const otp = trackOtpSends(page);

      await insurance.fill(getAccidentInsuranceApplicant({ idNumber }));
      await insurance.chooseConsent(true);
      await insurance.requestOtpButton.click();

      await expect(page.getByText('เลขบัตรประชาชนไม่ถูกต้อง')).toBeVisible();
      await expect(page).toHaveURL(/\/accident-insurance\/register$/);
      expect(otp.count).toBe(0);
      await page.getByText('เลขบัตรประชาชนไม่ถูกต้อง').scrollIntoViewIfNeeded();
      await evidence(page, `เลขบัตรไม่ถูกต้อง (${name})`);
    });
  }

  test('TC09 วันเกิดแบบไม่ทราบวันที่: เลือกเฉพาะปี ได้ --/--/ปี และเลือกเดือนกับปี ได้ --/เดือน/ปี [TC_012, TC_013]', async ({ page }) => {
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
    await insurance.fillBirthYearOnly(2540);
    await expect(insurance.birthdayInput).toHaveValue('--/--/2540');
    await evidence(page, 'วันเกิดเฉพาะปี');

    await page.reload({ waitUntil: 'networkidle' });
    await insurance.fillBirthMonthYear(3, 2540);
    await expect(insurance.birthdayInput).toHaveValue('--/03/2540');
    await evidence(page, 'วันเกิดเฉพาะเดือนและปี');
  });

  // Everything below confirms an OTP. SIT throttles confirms that land close together (429), so these
  // run one at a time in a single worker; a failure does not skip the rest.
  test.describe('ยืนยัน OTP', () => {
    test.describe.configure({ mode: 'default' });

    test('TC05 กรอกครบ เลือก "รับสิทธิ์" และยืนยัน OTP: ลงทะเบียนสำเร็จ ข้อมูลที่ส่งตรงกับที่กรอก และแสดงหน้าแจ้งว่าจะได้รับ SMS ยืนยัน [TC_016, TC_019, TC_020, TC_023]', async ({ page }) => {
      const applicant = getAccidentInsuranceApplicant();
      test.info().annotations.push({ type: 'ข้อมูลทดสอบ', description: `เลขบัตร ${applicant.idNumber}` });

      await insurance.gotoIntro();
      await insurance.startRegistration();
      await insurance.fill(applicant);
      await insurance.chooseConsent(true);
      const otpSend = page.waitForResponse((r) => r.url().includes('/api/otp/send'));
      await insurance.requestOtp();

      // OTP page: shows the Ref from /api/otp/send, confirm disabled until a code is entered, resend counting down.
      const { ref_code } = await (await otpSend).json();
      await expect(page.getByText(ref_code)).toBeVisible();
      await expect(insurance.confirmButton).toBeDisabled();
      await expect(page.getByRole('button', { name: /ส่งหมายเลข OTP อีกครั้ง \(\d+\s*วินาที\)/ })).toBeDisabled();
      await evidence(page, 'หน้ายืนยัน OTP');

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
      await expect(
        page.getByText(/เป็นไปตามที่บริษัท ทีคิวเอ็ม อินชัวร์รันส์ โบรคเกอร์ จำกัด กำหนด/),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'สมัครสินเชื่อออนไลน์' })).toHaveAttribute(
        'href',
        `/register/${currentLoanGroup}/menu/sukjai`,
      );
      await evidence(page, 'หน้าลงทะเบียนสำเร็จ');

      await page.getByRole('link', { name: 'ตกลง' }).click();
      await expect(page).toHaveURL(new RegExp(`/register/${currentLoanGroup}$`));
    });

    test('TC10 กรอกรหัส OTP ผิด: แจ้ง "รหัส OTP ไม่ถูกต้องหรือหมดอายุ" อยู่หน้าเดิม และไม่ลงทะเบียน [TC_017]', async ({ page }) => {
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fill(getAccidentInsuranceApplicant());
      await insurance.chooseConsent(true);
      await insurance.requestOtp();

      const response = await insurance.submitOtp('000000');

      expect(response.status()).toBe(422);
      await expect(page.getByText('รหัส OTP ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบ OTP อีกครั้ง')).toBeVisible();
      await expect(page).toHaveURL(/\/accident-insurance\/otp$/);
      await evidence(page, 'รหัส OTP ผิด');
    });

    test('TC11 ขอรหัส OTP ใหม่หลังครบ 60 วินาที: ได้ Ref ใหม่ และปุ่มเริ่มนับถอยหลังอีกครั้ง [TC_018]', async ({ page }) => {
      test.setTimeout(180_000);
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fill(getAccidentInsuranceApplicant());
      await insurance.chooseConsent(true);
      const firstSend = page.waitForResponse((r) => r.url().includes('/api/otp/send'));
      await insurance.requestOtp();
      let first = await (await firstSend).json();

      // OTPs are per phone number: within 60 s of an earlier test's OTP, SIT hands back that one
      // (resent: false) with a shorter countdown. Start from a fresh OTP so this test measures its own.
      if (first.resent === false) {
        await expect(insurance.resendOtpButton).toBeEnabled({ timeout: 70_000 });
        await page.waitForTimeout(3000);
        const freshSend = page.waitForResponse((r) => r.url().includes('/api/otp/send'));
        await insurance.resendOtpButton.click();
        first = await (await freshSend).json();
      }

      await expect(insurance.resendOtpButton).toBeEnabled({ timeout: 70_000 });
      const secondSend = page.waitForResponse((r) => r.url().includes('/api/otp/send'));
      await insurance.resendOtpButton.click();
      const second = await (await secondSend).json();

      expect(second.ref_code).not.toBe(first.ref_code);
      await expect(page.getByText(second.ref_code)).toBeVisible();
      await expect(page.getByRole('button', { name: /ส่งหมายเลข OTP อีกครั้ง \(\d+\s*วินาที\)/ })).toBeDisabled();
      await evidence(page, 'ขอรหัส OTP ใหม่');
    });

    for (const [name, dateOfBirth] of [
      ['อายุ 17 ปี (อีก 1 วันครบ 18)', buddhistDateYearsAgo(18, 1)],
      ['อายุ 61 ปี', buddhistDateYearsAgo(61)],
    ]) {
      test(`TC12 ${name} ซึ่งไม่อยู่ในเงื่อนไข 18 - 60 ปี: ระบบต้องไม่ลงทะเบียนรับสิทธิ์ [TC_014]`, async ({ page }) => {
        await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
        await insurance.fill(getAccidentInsuranceApplicant({ dateOfBirth }));
        await insurance.chooseConsent(true);
        await insurance.requestOtpButton.click();

        // Either the form refuses the age, or the registration is not accepted after the OTP.
        const otpPage = page.waitForURL('**/accident-insurance/otp', { timeout: 5000 }).then(() => true, () => false);
        if (await otpPage) {
          const response = await insurance.submitOtp(SIT_OTP);
          await page.waitForLoadState('networkidle');
          await evidence(page, `ผลการลงทะเบียน ${name}`);
          const body = await response.json().catch(() => ({}));
          expect(body.registered, `ลงทะเบียนสำเร็จทั้งที่ ${name} (วันเกิด ${dateOfBirth})`).not.toBe(true);
        } else {
          await evidence(page, `ผลการลงทะเบียน ${name}`);
        }
        await expect(page).not.toHaveURL(/\/accident-insurance\/success$/);
      });
    }

    test('TC13 ลงทะเบียนซ้ำด้วยเลขบัตรเดิม: ระบบต้องรู้ว่าเคยลงทะเบียนแล้ว และไม่ลงทะเบียนซ้ำ [TC_022]', async ({ page }) => {
      const applicant = getAccidentInsuranceApplicant();
      test.info().annotations.push({ type: 'ข้อมูลทดสอบ', description: `เลขบัตร ${applicant.idNumber}` });

      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fill(applicant);
      await insurance.chooseConsent(true);
      await insurance.requestOtp();
      await insurance.confirmOtp(SIT_OTP);

      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fill(applicant);
      await insurance.chooseConsent(true);
      await insurance.requestOtp();
      const response = await insurance.submitOtp(SIT_OTP);
      await page.waitForLoadState('networkidle');
      await evidence(page, 'ผลการลงทะเบียนครั้งที่ 2');

      expect(await response.json(), 'การลงทะเบียนครั้งที่ 2 ต้องได้ already_registered: true').toMatchObject({
        already_registered: true,
      });
    });
  });
});
