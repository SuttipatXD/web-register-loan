import { test, expect, Page } from '@playwright/test';
import { describeCase } from '../utils/describeCase';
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

test.describe(`ประกันอุบัติเหตุฟรี (TQM) กลุ่ม ${currentLoanGroup}`, () => {
  let insurance: AccidentInsurancePage;

  test.beforeEach(async ({ page }) => {
    insurance = new AccidentInsurancePage(page);
  });

  test('เปิดหน้าแนะนำประกันฟรี แล้วกด "ยืนยันรับสิทธิ์ฟรีทันที" ไปหน้ากรอกข้อมูลได้ [TC_001-003]', async ({ page }) => {
    describeCase({
      id: 'TC01',
      rule: 'หน้าแนะนำต้องแสดงแบนเนอร์ประกันฟรี (คุ้มครอง 10,000 บาท ภายใน 24 ชม. นาน 30 วัน) และขั้นตอนสมัคร 3 ขั้น',
      steps: 'เข้าเมนูหน้าหลัก → กดแบนเนอร์ประกันฟรี → ดูหน้าแนะนำ → กด "ยืนยันรับสิทธิ์ฟรีทันที"',
      expected: 'เห็นแบนเนอร์และขั้นตอน 3 ขั้น (กรอกข้อมูล, ยืนยัน OTP, รับ SMS) และไปหน้า "ข้อมูลส่วนบุคคล"',
    });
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

  test('หน้ากรอกข้อมูลแสดงข้อความยินยอมและเงื่อนไขประกันครบ และยังไม่เลือก "รับสิทธิ์/ไม่รับสิทธิ์" ไว้ให้ [TC_004-006]', async ({ page }) => {
    describeCase({
      id: 'TC02',
      rule: 'ผู้สมัครต้องเลือกยินยอมเอง ระบบห้ามติ๊กไว้ล่วงหน้า และต้องแสดงบริษัทที่เกี่ยวข้องกับข้อมูลที่ยินยอมครบ',
      steps: 'เปิดหน้ากรอกข้อมูลโดยตรง → ตรวจช่องกรอก ข้อความยินยอม และเงื่อนไขประกัน',
      expected: 'มีช่องกรอกครบ ข้อความยินยอมระบุ 3 บริษัท เงื่อนไขอายุ 18-60 ปี/สัญชาติไทย/คุ้มครอง 30 วัน และไม่มีตัวเลือกใดถูกเลือก',
    });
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

  test('ไม่กรอกอะไรเลยแล้วกด "รับรหัส OTP" ระบบต้องเตือนทุกช่องและไม่ส่ง OTP [TC_007]', async ({ page }) => {
    describeCase({
      id: 'TC03',
      rule: 'ต้องกรอกข้อมูลครบทุกช่องและยอมรับข้อตกลงก่อน จึงจะขอ OTP ได้ (ปุ่มกดได้เสมอ ระบบตรวจตอนกด)',
      steps: 'เปิดหน้ากรอกข้อมูล → ไม่กรอกอะไร → กด "รับรหัส OTP"',
      expected: 'เตือน "กรุณากรอกข้อมูลให้ครบถ้วน" 6 ช่อง และ "กรุณายอมรับข้อตกลง" อยู่หน้าเดิม ไม่ส่ง OTP',
    });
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

  test('กรอกครบแต่เลือก "ไม่รับสิทธิ์" แล้วกด "รับรหัส OTP" ต้องไปต่อไม่ได้ [TC_015]', async ({ page }) => {
    describeCase({
      id: 'TC04',
      rule: 'ผู้ที่ไม่ยอมรับข้อตกลงจะไม่ได้รับสิทธิ์ประกันฟรี จึงขอ OTP ไม่ได้',
      steps: 'กรอกข้อมูลครบ → เลือก "ไม่รับสิทธิ์" → กด "รับรหัส OTP"',
      expected: 'เตือน "กรุณายอมรับข้อตกลง" อยู่หน้าเดิม ไม่ส่ง OTP',
    });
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

  test('ไม่กรอกชื่อสังกัดแล้วกด "รับรหัส OTP" ต้องเตือนเฉพาะช่องสังกัด [TC_008]', async ({ page }) => {
    describeCase({
      id: 'TC06',
      rule: 'ชื่อสังกัด/ตำบล/อำเภอเป็นช่องบังคับ',
      steps: 'กรอกทุกช่องยกเว้นชื่อสังกัด → เลือก "รับสิทธิ์" → กด "รับรหัส OTP"',
      expected: 'เตือน "กรุณากรอกข้อมูลให้ครบถ้วน" เฉพาะช่องสังกัด 1 ช่อง ไม่ส่ง OTP',
    });
    await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
    const otp = trackOtpSends(page);

    await insurance.fillAndAccept(getAccidentInsuranceApplicant({ affiliation: '' }));
    await insurance.requestOtpButton.click();

    await expect(insurance.requiredFieldErrors).toHaveCount(1);
    await expect(insurance.affiliationInput).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(/\/accident-insurance\/register$/);
    expect(otp.count).toBe(0);
    await insurance.requiredFieldErrors.scrollIntoViewIfNeeded();
    await evidence(page, 'เว้นช่องชื่อสังกัด');
  });

  test('ช่องเลขบัตรรับไม่เกิน 13 หลัก ช่องเบอร์โทรไม่เกิน 10 หลัก และรับเฉพาะตัวเลข [TC_009, TC_011]', async ({ page }) => {
    describeCase({
      id: 'TC07',
      rule: 'เลขบัตรประชาชน 13 หลัก เบอร์โทร 10 หลัก รับเฉพาะตัวเลข',
      steps: 'พิมพ์เลขเกินความยาว และพิมพ์ตัวอักษรปนตัวเลข ในช่องเลขบัตรและเบอร์โทร',
      expected: 'ช่องตัดเหลือ 13 และ 10 หลักตามลำดับ และตัวอักษรไม่ถูกรับเข้าช่อง',
    });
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
    test(`กรอกเลขบัตรประชาชนไม่ถูกต้อง (${name}) ระบบต้องเตือนและไม่ส่ง OTP [TC_010]`, async ({ page }) => {
      describeCase({
        id: 'TC08',
        rule: 'เลขบัตรประชาชนต้องครบ 13 หลักและตัวเลขตรวจสอบ (check digit) ถูกต้อง',
        steps: 'กรอกข้อมูลครบแต่ใช้เลขบัตรที่ผิด → เลือก "รับสิทธิ์" → กด "รับรหัส OTP"',
        expected: 'เตือน "เลขบัตรประชาชนไม่ถูกต้อง" อยู่หน้าเดิม ไม่ส่ง OTP',
        data: `เลขบัตรที่ใช้: ${idNumber} (${name})`,
      });
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      const otp = trackOtpSends(page);

      await insurance.fillAndAccept(getAccidentInsuranceApplicant({ idNumber }));
      await insurance.requestOtpButton.click();

      await expect(page.getByText('เลขบัตรประชาชนไม่ถูกต้อง')).toBeVisible();
      await expect(page).toHaveURL(/\/accident-insurance\/register$/);
      expect(otp.count).toBe(0);
      await page.getByText('เลขบัตรประชาชนไม่ถูกต้อง').scrollIntoViewIfNeeded();
      await evidence(page, `เลขบัตรไม่ถูกต้อง (${name})`);
    });
  }

  test('วันเกิดแบบไม่ทราบวันที่/เดือน แสดงเป็น --/--/ปี และ --/เดือน/ปี [TC_012, TC_013]', async ({ page }) => {
    describeCase({
      id: 'TC09',
      rule: 'ผู้สมัครที่ไม่ทราบวันเกิดเลือกเฉพาะปี หรือเดือนกับปีได้ (ติ๊กช่อง "ไม่ทราบวันที่...")',
      steps: 'ติ๊ก "ไม่ทราบวันที่ และ เดือนเกิด" เลือกปี 2540 แล้วโหลดหน้าใหม่ ติ๊ก "ไม่ทราบวันที่เกิด อย่างเดียว" เลือกเดือนมี.ค. ปี 2540',
      expected: 'ช่องวันเกิดแสดง --/--/2540 และ --/03/2540 ตามลำดับ',
    });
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

    test('สมัครรับสิทธิ์สำเร็จ: กรอกครบ ยืนยัน OTP แล้วขึ้นหน้าแจ้งว่าจะได้รับ SMS [TC_016, TC_019, TC_020, TC_023]', async ({ page }) => {
      describeCase({
        id: 'TC05',
        rule: 'ผู้สมัครที่กรอกครบและเลือก "รับสิทธิ์" ยืนยัน OTP แล้วต้องลงทะเบียนสำเร็จ (SIT ใช้ OTP 123456 ไม่ส่ง SMS จริง)',
        steps: 'เข้าหน้าแนะนำ → กดเริ่มสมัคร → กรอกข้อมูล → เลือก "รับสิทธิ์" → รับ OTP → ใส่ 123456 → ยืนยัน',
        expected: 'ระบบลงทะเบียนสำเร็จ (registered: true) ข้อมูลที่ส่งตรงกับที่กรอก ขึ้นหน้า "ท่านจะได้รับ SMS ยืนยันการรับสิทธิ์" และกด "ตกลง" กลับหน้ากลุ่ม',
        data: 'สร้างเลขบัตรใหม่ทุกครั้ง (ดู annotation "ข้อมูลทดสอบ")',
      });
      const applicant = getAccidentInsuranceApplicant();
      test.info().annotations.push({ type: 'ข้อมูลทดสอบ', description: `เลขบัตร ${applicant.idNumber}` });

      await insurance.gotoIntro();
      await insurance.startRegistration();
      await insurance.fillAndAccept(applicant);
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

    test('ใส่รหัส OTP ผิด ระบบต้องแจ้งเตือนและไม่ลงทะเบียน [TC_017]', async ({ page }) => {
      describeCase({
        id: 'TC10',
        rule: 'รหัส OTP ที่ผิดหรือหมดอายุต้องไม่ผ่าน',
        steps: 'กรอกข้อมูลครบ → รับ OTP → ใส่รหัส 000000 → ยืนยัน',
        expected: 'ระบบตอบ 422 แจ้ง "รหัส OTP ไม่ถูกต้องหรือหมดอายุ" อยู่หน้า OTP ไม่ลงทะเบียน',
      });
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fillAndAccept(getAccidentInsuranceApplicant());
      await insurance.requestOtp();

      const response = await insurance.submitOtp('000000');

      expect(response.status()).toBe(422);
      await expect(page.getByText('รหัส OTP ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบ OTP อีกครั้ง')).toBeVisible();
      await expect(page).toHaveURL(/\/accident-insurance\/otp$/);
      await evidence(page, 'รหัส OTP ผิด');
    });

    for (const [name, dateOfBirth] of [
      ['อายุ 17 ปี (อีก 1 วันครบ 18)', buddhistDateYearsAgo(18, 1)],
      ['อายุ 61 ปี', buddhistDateYearsAgo(61)],
    ]) {
      test(`ผู้สมัคร${name} ไม่อยู่ในเงื่อนไขอายุ 18-60 ปี ต้องไม่ได้รับสิทธิ์ [TC_014]`, async ({ page }) => {
        describeCase({
          id: 'TC12',
          rule: 'ผู้รับสิทธิ์ต้องอายุ 18-60 ปี (17 ปี 364 วัน และ 61 ปีไม่ผ่าน)',
          steps: 'กรอกข้อมูลด้วยวันเกิดที่อยู่นอกช่วงอายุ → เลือก "รับสิทธิ์" → รับ OTP → ใส่ 123456',
          expected: 'ระบบต้องไม่ลงทะเบียนสำเร็จ (ไม่ถึงหน้า success) ไม่ว่าจะเตือนที่ฟอร์มหรือปฏิเสธหลัง OTP',
          data: `วันเกิดที่ใช้: ${dateOfBirth} (${name})`,
        });
        await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
        await insurance.fillAndAccept(getAccidentInsuranceApplicant({ dateOfBirth }));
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

    test('ลงทะเบียนซ้ำด้วยเลขบัตรเดิม ต้องแจ้ง "เลขบัตรประชาชนนี้ลงทะเบียนประกันฟรีแล้ว" [TC_022]', async ({ page }) => {
      describeCase({
        id: 'TC13',
        rule: '1 เลขบัตรประชาชนรับสิทธิ์ได้ครั้งเดียว ต้องใช้เลขบัตรที่ลงทะเบียนสำเร็จจริงมาก่อนเท่านั้น (ไม่จำลองผล) ผลที่ได้ขึ้นกับเว็บที่ dev ต้องปรับให้แสดงข้อความ',
        steps: 'ลงทะเบียนสำเร็จด้วยเลขบัตรใหม่ (ขึ้นหน้า success) → กลับมากรอกข้อมูลด้วยเลขบัตรเดิม → เลือก "รับสิทธิ์" → ขอ OTP → ใส่ 123456 → ยืนยัน',
        expected: 'ครั้งแรกสำเร็จ ครั้งที่สองขึ้นข้อความ "เลขบัตรประชาชนนี้ลงทะเบียนประกันฟรีแล้ว" และไม่ไปหน้า success',
        data: 'เลขบัตรที่ลงทะเบียนสำเร็จในครั้งแรก (ดู annotation "ข้อมูลทดสอบ")',
      });
      const applicant = getAccidentInsuranceApplicant();
      test.info().annotations.push({ type: 'ข้อมูลทดสอบ', description: `เลขบัตร ${applicant.idNumber}` });

      // 1) A real, successful registration — the ID the second attempt must be refused for.
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fillAndAccept(applicant);
      await insurance.requestOtp();
      await insurance.confirmOtp(SIT_OTP);
      await expect(insurance.successHeading).toBeVisible();

      // 2) The same ID again.
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fillAndAccept(applicant);
      await insurance.requestOtp();
      await insurance.submitOtp(SIT_OTP);

      await expect(page.getByText('เลขบัตรประชาชนนี้ลงทะเบียนประกันฟรีแล้ว')).toBeVisible();
      await expect(page).not.toHaveURL(/\/accident-insurance\/success$/);
      await evidence(page, 'เลขบัตรลงทะเบียนแล้ว');
    });

    test('สิทธิ์ประกันฟรีเต็มโควต้าแล้ว ต้องแจ้ง "ขออภัย สิทธิ์ประกันฟรีเต็มแล้ว"', async ({ page }) => {
      test.skip(!process.env.QUOTA_FULL, 'ข้ามไว้ก่อน: ต้อง config โควต้าบนระบบให้เต็มก่อน แล้วรันด้วย QUOTA_FULL=1');
      describeCase({
        id: 'TC14',
        rule: 'เมื่อโควต้าสิทธิ์ประกันฟรีเต็ม ผู้สมัครใหม่ต้องไม่ได้รับสิทธิ์ (รอ dev ปรับเว็บ ยังไม่นับผล)',
        steps: 'จำลองผลยืนยัน OTP ว่าโควต้าเต็ม → กรอกข้อมูล → ยืนยัน OTP',
        expected: 'ขึ้นข้อความ "ขออภัย สิทธิ์ประกันฟรีเต็มแล้ว" และไม่ไปหน้า success',
      });
      await page.route('**/api/accident-insurance/confirm', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ registered: false, quota_full: true }) }),
      );
      await page.goto(insurance.portalUrl('/register'), { waitUntil: 'networkidle' });
      await insurance.fillAndAccept(getAccidentInsuranceApplicant());
      await insurance.requestOtp();
      await insurance.submitOtp(SIT_OTP);

      await expect(page.getByText('ขออภัย สิทธิ์ประกันฟรีเต็มแล้ว')).toBeVisible();
      await expect(page).not.toHaveURL(/\/accident-insurance\/success$/);
      await evidence(page, 'โควต้าเต็ม');
    });
  });
});
