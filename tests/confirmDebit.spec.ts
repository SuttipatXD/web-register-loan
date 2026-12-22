import { writeFileSync } from 'node:fs';
import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { getLoanTestData, currentLoanGroup, type LoanProduct } from '../utils/loan/testData';
import { applyForProduct } from '../utils/loan/products';
import { applyOsmProduct } from '../utils/loan/returnFlow';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';
import { BewalletUatToolsPage, BewalletBank } from '../pages/bewalletUatToolsPage';
import { drawCardForTest } from '../utils/loan/idCardImage';
import { cancelContract, missingCancelSettings } from '../utils/loan/cancelContract';
import { BANK_CODE, expectBanksSent, hasHook, readDebitRecords } from '../utils/loan/confirmDebitResult';

/**
 * Confirm Debit to every bank bound in BeWallet (not only KTB, then BAAC). 10 scenarios (TC_001–007,
 * 009, 017, 018) × every loan group, each group with its own loan product (see PAIRS); the case
 * number is `<scenario>-<position of the group/product pair>` (e.g. TC_003-07), the same in every run.
 * Run one group at a time: LOAN_GROUP=<group> (npm run test:confirm-debit:all-groups for all).
 *
 * Scenarios that need a way to read Loan Core, simulate a failure, resend or send BeWallet's callback
 * were removed until the developers give one (TC_008, 010–016, 019–023).
 *
 * Each case: create a BeWallet test member (uat-tools) with the applicant's ID number — the SAME
 * number the application and the ID-card photo use — bind the banks, apply for the loan, then check
 * what was sent. With no CONFIRM_DEBIT_RESULT_URL (utils/loan/confirmDebitResult.ts) a case still
 * proves that the setup and the application succeed, and says in the report that the send was not
 * checked. Smart อสม. uses a fixed BAAC account, so for it the records are only written in the report.
 */
test.describe.configure({ timeout: 300_000 });

const isOsm = currentLoanGroup === 'osm';
const { KTB, BAAC } = BANK_CODE;
type Data = NonNullable<ReturnType<typeof getLoanTestData>>;

/** One test member: the applicant, their BeWallet account list, and the page the application runs in. */
interface Member {
  idNumber: string;
  data: Data;
  /** The uat-tools page; none for a member that was prepared in BeWallet beforehand (`fixedId`). */
  tool?: BewalletUatToolsPage;
  page: Page;
  request: APIRequestContext;
  browser: Browser;
  product: LoanProduct;
}

const label = (banks: BewalletBank[]): string => banks.join(' แล้ว ') || '(ไม่ผูก)';

async function bind(m: Member, banks: BewalletBank[], note: string): Promise<void> {
  for (const bank of banks) {
    const r = await m.tool!.addBank(bank);
    test.info().annotations.push({ type: `${note} ${bank}`, description: `BeWallet ${r.bankStatus} / Loan ${r.loanStatus} ${r.loanMessage}` });
  }
}

async function applyLoan(m: Member): Promise<void> {
  if (isOsm) return applyOsmProduct(m.page, m.product, m.data);
  const card = await drawCardForTest(m.browser, m.data.personalInfo);
  test.info().attachments.push({ name: `บัตรประชาชนที่แนบ ${m.idNumber}`, path: card, contentType: 'image/jpeg' });
  // recordGuarantor off: this test does not touch the guarantor the other tests remember.
  return applyForProduct(m.page, m.product, m.data, { recordGuarantor: false, kycPhotos: { idCard: card } });
}

interface Setup {
  /** Banks bound BEFORE applying, in this order. */
  before: BewalletBank[];
  product?: LoanProduct;
  /**
   * An ID number whose BeWallet member was prepared beforehand with the banks the case needs (what
   * uat-tools cannot bind: another bank, three banks). Used as is for the application and the card;
   * no member is created or bound. SIT takes one application per ID number, so once the case has
   * run the contract is cancelled (utils/loan/cancelContract.ts) and the ID can be used again.
   */
  fixedId?: string;
}

/** Runs `body` with a fresh member (member created, banks bound, failure set up, application done). */
async function withApplied(
  { page, browser, request }: { page: Page; browser: Browser; request: APIRequestContext },
  setup: Setup,
  body: (m: Member) => Promise<void>,
): Promise<void> {
  const product = setup.product ?? 'happyTavikoon';
  const data = getLoanTestData(product);
  test.skip(!data, SKIP_NO_PERSONAL_INFO);
  if (setup.fixedId) data!.personalInfo = { ...data!.personalInfo, idNumber: setup.fixedId };
  const idNumber = data!.personalInfo.idNumber;
  test.info().annotations.push({ type: 'ข้อมูลที่ใช้', description: `เลขบัตร ${idNumber}` });

  let applied = false;
  let m0: () => Member = () => ({ idNumber, data: data!, page, request, browser, product });
  // BeWallet's tool in its own (desktop-size) context, away from the phone-size loan page.
  const toolContext = setup.fixedId ? undefined : await browser.newContext();
  try {
    const tool = toolContext ? new BewalletUatToolsPage(await toolContext.newPage()) : undefined;
    const m: Member = { idNumber, data: data!, tool, page, request, browser, product };
    m0 = () => m;
    if (tool) {
      await test.step('สร้างสมาชิก BeWallet และผูกธนาคาร', async () => {
        await tool.open();
        test.info().annotations.push({ type: 'BeWallet Member ID', description: await tool.createMember(idNumber, data!.personalInfo) });
        await bind(m, setup.before, 'ผูก');
      });
    } else {
      test.info().annotations.push({ type: 'BeWallet', description: `ใช้สมาชิกที่เตรียมไว้แล้วของเลขบัตร ${idNumber} (ไม่สร้างใหม่)` });
      // Cancel what an earlier run left on this ID first, so SIT lets it apply (a refusal here is only noted: there may be nothing to cancel).
      await test.step(`ยกเลิกสัญญาเดิมของเลขบัตร ${idNumber} ก่อนสมัคร`, async () => {
        try {
          const r = await cancelContract(request, idNumber);
          test.info().annotations.push({ type: 'ยกเลิกสัญญาเดิม', description: `HTTP ${r.status} ${r.answer}` });
        } catch (e) {
          test.info().annotations.push({ type: 'คำเตือน', description: `ยกเลิกสัญญาเดิมก่อนสมัครไม่ได้: ${String(e).slice(0, 200)}` });
        }
      });
    }
    await test.step('สมัครสินเชื่อจนสำเร็จ', () => applyLoan(m));
    applied = true;
    await body(m);
  } finally {
    await toolContext?.close();
    if (setup.fixedId) await cancelAfterRun(m0()); // also when the case failed half-way, so the ID is not left taken
  }
}

/** Cancels the contract the case made, so its fixed ID number can apply again. A failure fails the case (softly). */
async function cancelAfterRun(m: Member): Promise<void> {
  await test.step(`ยกเลิกสัญญาของเลขบัตร ${m.idNumber}`, async () => {
    const missing = missingCancelSettings();
    if (missing.length) {
      test.info().annotations.push({ type: 'คำเตือน', description: `ยังไม่ได้ยกเลิกสัญญา: ยังไม่ได้ตั้ง ${missing.join(', ')} ใน .env เลขบัตรนี้สมัครซ้ำไม่ได้จนกว่าจะยกเลิก` });
      return;
    }
    try {
      const r = await cancelContract(m.request, m.idNumber);
      test.info().annotations.push({ type: 'ยกเลิกสัญญา', description: `HTTP ${r.status} ${r.answer}` });
    } catch (e) {
      expect.soft(false, String(e)).toBeTruthy();
    }
  });
}

/** The sent banks must be `codes`; with no result hook, says so in the report instead. */
async function checkSent(m: Member, codes: number[]): Promise<void> {
  await test.step(`ตรวจธนาคารที่ถูกส่งยืนยัน [${codes}]`, async () => {
    if (!hasHook('RESULT')) {
      test.info().annotations.push({ type: 'คำเตือน', description: 'ยังไม่ได้ตรวจผลการส่งยืนยัน (ไม่มี CONFIRM_DEBIT_RESULT_URL) ผ่านเฉพาะขั้นเตรียมข้อมูลและสมัคร' });
      return;
    }
    await expectBanksSent(m.request, m.idNumber, codes);
  });
}

interface CaseInfo {
  id: string;
  title: string;
  steps: string;
  expected: string;
}

function startCase(c: CaseInfo): void {
  describeCase({
    id: c.id,
    rule: c.title,
    prerequisite: `${PERSONAL_INFO_PREREQUISITE} เลขบัตร ชื่อ ที่สุ่มต้องเหมือนกันในหน้า uat-tools ของ BeWallet ในใบสมัคร และในรูปบัตรที่แนบ`,
    steps: c.steps,
    expected: c.expected,
  });
}

// ---------------------------------------------------------------------------------------------
// The 10 scenarios × every loan group × every loan product of the group
// ---------------------------------------------------------------------------------------------

/**
 * Members prepared in BeWallet beforehand for the scenarios uat-tools cannot set up (another bank,
 * three banks). SIT takes one application per ID, so each such scenario reuses ONE ID, one product
 * after another: the contract is cancelled before applying and again after the run
 * (utils/loan/cancelContract.ts).
 */
const PREPARED_ID = {
  otherBank: '1181246696581',
  threeBanks: '2189983164821',
};

/**
 * One loan product per group, a different one for each group (อสม. has two: sukjai and tanjai, so
 * tanjai is also run in fda). อสม. gets a product whose application steps are scripted for it (see
 * applyOsmProduct: sukjai, mobile, tanjai, appliance; อสม. runs sukjai and tanjai); kasetsukjai / rotleakngern / landforcash of อสม.
 * are not scripted.
 */
const PAIRS: Array<{ group: string; groupName: string; product: LoanProduct; productName: string }> = [
  { group: 'moih', groupName: 'moih', product: 'applianceLoan', productName: 'เครื่องใช้ไฟฟ้า' },
  { group: 'ddpm', groupName: 'ddpm', product: 'kasetSukjai', productName: 'เกษตรสุขใจ' },
  { group: 'subdistrict', groupName: 'subdistrict', product: 'carTitleLoan', productName: 'ทะเบียนรถแลกเงิน' },
  { group: 'rpho', groupName: 'rpho', product: 'landTitleLoan', productName: 'โฉนดแลกเงิน' },
  { group: 'rpho_other', groupName: 'rpho_other', product: 'mobileInstallment', productName: 'ผ่อนมือถือ' },
  { group: 'fda', groupName: 'fda', product: 'mobileTanjai', productName: 'มือถือทันใจ' },
  { group: 'osm', groupName: 'อสม.', product: 'happyTavikoon', productName: 'สุขใจ (แฮปปี้ทวีคูณ)' },
  { group: 'osm', groupName: 'อสม.', product: 'mobileTanjai', productName: 'มือถือทันใจ' },
];

/** The sent banks must be `codes`. For อสม. (a fixed BAAC account) the records are only written in the report. */
async function verifySent(m: Member, codes: number[]): Promise<void> {
  if (!isOsm) return checkSent(m, codes);
  await recordSent(m);
}

/** Lists what was sent in the report; with a result hook it must at least not be empty. */
async function recordSent(m: Member): Promise<void> {
  if (!hasHook('RESULT')) {
    test.info().annotations.push({ type: 'คำเตือน', description: 'ยังไม่ได้ตรวจผลการส่งยืนยัน (ไม่มี CONFIRM_DEBIT_RESULT_URL) ผ่านเฉพาะการสมัคร' });
    return;
  }
  const records = await readDebitRecords(m.request, m.idNumber);
  test.info().annotations.push({ type: 'รายการที่ส่ง', description: records.map((r) => `${r.bankCode}:${r.status}`).join(', ') || '(ไม่มี)' });
}

interface Scenario {
  id: string;
  title: string;
  steps: string;
  expected: string;
  setup: Omit<Setup, 'product'>;
  /** The checks after the application. */
  body: (m: Member) => Promise<void>;
  /** The ID number it needs, when it has one: all its cases share it, so they run one after another. */
  fixedId?: string;
}

const scenarios: Scenario[] = [
  {
    id: 'TC_001',
    title: 'ผู้กู้ผูกเฉพาะกรุงไทย ระบบต้องส่งยืนยันกรุงไทยเพียงรายการเดียว',
    steps: 'สร้างสมาชิก BeWallet → ผูกกรุงไทย → สมัครสินเชื่อจนสำเร็จ → ตรวจธนาคารที่ถูกส่งยืนยัน',
    expected: `ส่งยืนยันตามรหัสธนาคาร [${KTB}] และสมัครสำเร็จ`,
    setup: { before: ['KTB'] },
    body: (m) => verifySent(m, [KTB]),
  },
  {
    id: 'TC_002',
    title: 'ผู้กู้ผูกเฉพาะ ธ.ก.ส. ระบบต้องส่งยืนยัน ธ.ก.ส. เพียงรายการเดียว',
    steps: 'สร้างสมาชิก BeWallet → ผูก ธ.ก.ส. → สมัครสินเชื่อจนสำเร็จ → ตรวจธนาคารที่ถูกส่งยืนยัน',
    expected: `ส่งยืนยันตามรหัสธนาคาร [${BAAC}] และสมัครสำเร็จ`,
    setup: { before: ['BAAC'] },
    body: (m) => verifySent(m, [BAAC]),
  },
  {
    id: 'TC_003',
    title: 'ผู้กู้ผูกทั้งกรุงไทยและ ธ.ก.ส. ระบบต้องส่งยืนยันครบทั้งสองธนาคาร',
    steps: 'สร้างสมาชิก BeWallet → ผูกกรุงไทยแล้ว ธ.ก.ส. → สมัครสินเชื่อจนสำเร็จ → ตรวจธนาคารที่ถูกส่งยืนยัน',
    expected: `ส่งยืนยันตามรหัสธนาคาร [${KTB},${BAAC}] และสมัครสำเร็จ`,
    setup: { before: ['KTB', 'BAAC'] },
    body: (m) => verifySent(m, [KTB, BAAC]),
  },
  {
    id: 'TC_004',
    title: 'ผู้กู้ไม่ได้ผูกบัญชีธนาคารไว้เลย ระบบต้องไม่ส่งและยังสมัครสำเร็จ',
    steps: 'สร้างสมาชิก BeWallet (ไม่ผูกธนาคาร) → สมัครสินเชื่อจนสำเร็จ → ตรวจธนาคารที่ถูกส่งยืนยัน',
    expected: 'ไม่มีรายการส่งยืนยัน และสมัครสำเร็จ',
    setup: { before: [] },
    body: (m) => verifySent(m, []),
  },
  {
    id: 'TC_005',
    title: 'ผู้กู้ผูกธนาคารอื่นที่ไม่ใช่กรุงไทยหรือ ธ.ก.ส. ระบบต้องทำตามที่ตกลงไว้',
    steps: `ใช้สมาชิก BeWallet ที่เตรียมไว้แล้วของเลขบัตร ${PREPARED_ID.otherBank} (ผูกธนาคารอื่น) → ยกเลิกสัญญาเดิม → สมัครสินเชื่อจนสำเร็จ → ดูรายการที่ส่ง → ยกเลิกสัญญา`,
    expected: 'สมัครสำเร็จ และบันทึกรายการที่ส่งไว้ในรายงาน (สิ่งที่ต้องส่งเมื่อเป็นธนาคารอื่นยังไม่ได้ตกลง TBD)',
    setup: { before: [], fixedId: PREPARED_ID.otherBank },
    body: recordSent,
    fixedId: PREPARED_ID.otherBank,
  },
  {
    id: 'TC_006',
    title: 'ผู้กู้ผูกบัญชีกรุงไทยมากกว่า 1 บัญชี ระบบต้องส่งตามที่ตกลงไว้',
    steps: 'สร้างสมาชิก BeWallet → ผูกกรุงไทย 2 บัญชี → สมัครสินเชื่อจนสำเร็จ → ดูรายการที่ส่ง',
    expected: 'สมัครสำเร็จ และส่งยืนยันกรุงไทย (รหัส 3) อย่างน้อย 1 รายการ ไม่มีธนาคารอื่น (ว่าส่ง 1 รายการต่อธนาคารหรือต่อบัญชี TBD)',
    setup: { before: ['KTB', 'KTB'] },
    body: async (m) => {
      await recordSent(m);
      if (isOsm || !hasHook('RESULT')) return;
      await expect.poll(async () => (await readDebitRecords(m.request, m.idNumber)).length, { timeout: 60_000 }).toBeGreaterThan(0);
      const records = await readDebitRecords(m.request, m.idNumber);
      expect(records.every((r) => r.bankCode === KTB), 'มีรายการธนาคารอื่นที่ไม่ได้ผูก').toBeTruthy();
    },
  },
  {
    id: 'TC_007',
    title: 'ผู้กู้ผูก ธ.ก.ส. ก่อนกรุงไทย ระบบต้องส่งครบทั้งสองและไม่เลือกกรุงไทยก่อนอีกต่อไป',
    steps: 'สร้างสมาชิก BeWallet → ผูก ธ.ก.ส. แล้วกรุงไทย → สมัครสินเชื่อจนสำเร็จ → ตรวจธนาคารที่ถูกส่งยืนยัน',
    expected: `ส่งยืนยันตามรหัสธนาคาร [${KTB},${BAAC}] และสมัครสำเร็จ`,
    setup: { before: ['BAAC', 'KTB'] },
    body: (m) => verifySent(m, [KTB, BAAC]),
  },
  {
    id: 'TC_009',
    title: 'ผู้กู้ผูกสามธนาคารขึ้นไป ระบบต้องส่งครบทุกธนาคารที่สัญญารองรับ',
    steps: `ใช้สมาชิก BeWallet ที่เตรียมไว้แล้วของเลขบัตร ${PREPARED_ID.threeBanks} (ผูกสามธนาคาร) → ยกเลิกสัญญาเดิม → สมัครสินเชื่อจนสำเร็จ → ดูรายการที่ส่ง → ยกเลิกสัญญา`,
    expected: 'สมัครสำเร็จ และบันทึกรายการที่ส่งไว้ในรายงาน (จำนวนธนาคารที่สัญญารองรับยังไม่ได้ตกลง TBD)',
    setup: { before: [], fixedId: PREPARED_ID.threeBanks },
    body: recordSent,
    fixedId: PREPARED_ID.threeBanks,
  },
  {
    id: 'TC_017',
    title: 'ผู้กู้ไม่มีบัญชีตอนสมัคร แล้วผูกกรุงไทยทีหลัง ระบบต้องส่งยืนยันเมื่อ BeWallet แจ้งกลับ',
    steps: 'สร้างสมาชิก BeWallet (ยังไม่ผูก) → สมัครสินเชื่อจนสำเร็จ → ผูกกรุงไทย → ตรวจธนาคารที่ถูกส่งยืนยัน',
    expected: 'ตอนสมัครไม่มีรายการส่ง หลังผูกกรุงไทยมี 1 รายการ (รหัส 3)',
    setup: { before: [] },
    body: async (m) => {
      await verifySent(m, []);
      await bind(m, ['KTB'], 'ผูกทีหลัง');
      await verifySent(m, [KTB]);
    },
  },
  {
    id: 'TC_018',
    title: 'ผู้กู้ผูกกรุงไทยตอนสมัคร แล้วผูก ธ.ก.ส. เพิ่มทีหลัง ระบบต้องส่งเฉพาะ ธ.ก.ส. ที่เพิ่มมา',
    steps: 'ผูกกรุงไทย → สมัครสินเชื่อจนสำเร็จ → ผูก ธ.ก.ส. เพิ่ม → ตรวจธนาคารที่ถูกส่งยืนยัน',
    expected: 'หลังสมัครมี 1 รายการ (รหัส 3) หลังผูกเพิ่มมี 2 รายการ (รหัส 3 และ 5) กรุงไทยไม่ถูกส่งซ้ำ',
    setup: { before: ['KTB'] },
    body: async (m) => {
      await verifySent(m, [KTB]);
      await bind(m, ['BAAC'], 'ผูกเพิ่ม');
      await verifySent(m, [KTB, BAAC]);
    },
  },
];

/**
 * CD_PRODUCT=<product> runs the scenarios with that loan product for the current group instead of the
 * group's own pair(s), e.g. CD_PRODUCT=happyTavikoon LOAN_GROUP=moih. Those cases are numbered
 * `<scenario>-<group>-<product>` (not one of the 80 numbered cases of the UAT sheet).
 */
const PRODUCT_NAMES: Record<LoanProduct, string> = {
  happyTavikoon: 'เงินสดสุขใจ',
  mobileInstallment: 'ผ่อนมือถือ',
  mobileTanjai: 'มือถือทันใจ',
  applianceLoan: 'เครื่องใช้ไฟฟ้า',
  kasetSukjai: 'เกษตรสุขใจ',
  carTitleLoan: 'ทะเบียนรถแลกเงิน',
  landTitleLoan: 'โฉนดแลกเงิน',
};
const chosenProduct = process.env.CD_PRODUCT as LoanProduct | undefined;
if (chosenProduct && !(chosenProduct in PRODUCT_NAMES)) {
  throw new Error(`CD_PRODUCT ต้องเป็นหนึ่งใน: ${Object.keys(PRODUCT_NAMES).join(', ')}`);
}
const RUN_PAIRS = chosenProduct
  ? [
      {
        pair: {
          group: currentLoanGroup,
          groupName: PAIRS.find((p) => p.group === currentLoanGroup)?.groupName ?? currentLoanGroup,
          product: chosenProduct,
          productName: PRODUCT_NAMES[chosenProduct],
        },
        suffix: `${currentLoanGroup}-${chosenProduct}`,
      },
    ]
  : PAIRS.map((pair, index) => ({ pair, suffix: String(index + 1).padStart(2, '0') }));

// The case number is `<scenario>-<position of the group/product pair>`, the same in every run (LOAN_GROUP only
// picks which group runs), e.g. TC_003-07 = scenario TC_003 for the 7th/8th pair (อสม.).
for (const sc of scenarios) {
  // Scenarios with a fixed ID number run one after another (a single worker), not in parallel.
  const group = (fn: () => void) => (sc.fixedId ? test.describe(`${sc.id} เลขบัตรกำหนดเอง`, () => { test.describe.configure({ mode: 'default' }); fn(); }) : fn());
  group(() => {
    RUN_PAIRS.forEach(({ pair, suffix }) => {
      if (pair.group !== currentLoanGroup) return;
      const id = `${sc.id}-${suffix}`;
      const title = `${sc.title} · กลุ่ม ${pair.groupName} · ${pair.productName}`;
      test(`${id} ${title}`, async ({ page, browser, request }) => {
        startCase({ id, title, steps: `${sc.steps} (กลุ่ม ${pair.groupName} ประเภท ${pair.productName})`, expected: sc.expected });
        await withApplied({ page, browser, request }, { ...sc.setup, product: pair.product }, sc.body);
      });
    });
  });
}

// Writes every case (all groups, not only the one being run) for the UAT sheet: EXPORT_CD_CASES=<file.json> playwright test --list
if (process.env.EXPORT_CD_CASES) {
  const rows = scenarios.flatMap((sc) =>
    PAIRS.map((pair, index) => ({
      id: `${sc.id}-${String(index + 1).padStart(2, '0')}`,
      scenario: sc.id,
      group: pair.groupName,
      product: pair.productName,
      title: `${sc.title} · กลุ่ม ${pair.groupName} · ${pair.productName}`,
      steps: `${sc.steps} (กลุ่ม ${pair.groupName} ประเภท ${pair.productName})`,
      expected: sc.expected,
    })),
  );
  writeFileSync(process.env.EXPORT_CD_CASES, JSON.stringify(rows, null, 1));
}
