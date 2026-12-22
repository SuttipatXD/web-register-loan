import * as fs from "fs";
import * as path from "path";
import { KycPhotos } from "../../pages/documentUploadPage";
import type { LoanProduct } from "./catalog";
import { currentLoanGroup, GUARANTOR_PHONE, personalInfo } from "./testData";
import { generateThaiIdNumber } from "./generateThaiId";
import { IMAGES_DIR, SIT_OTP } from "../constants";

/**
 * KYC test cases from the UAT sheet "KYC เขตสุขภาพ เขต 5" (CR IT-SV-20260904-01, group rpho).
 * Each loan product runs the same 4 KYC scenarios; the result is checked by a person in AMLO
 * (loan menu) — this suite only drives each application through with the right photos and data.
 */

export { IMAGES_DIR };

export type KycScenarioKey = "A" | "B" | "C" | "D";

export interface KycScenario {
  /** Test case name as in the sheet. */
  title: string;
  testType: "Positive" | "Negative";
  /** Expected AMLO result: OCR Check / Face Compare / AI. */
  expected: { ocr: boolean; faceCompare: boolean; ai: boolean };
  /** What the photos must show (sheet's "Data Test" column). */
  photoDescription: string;
  /** Photo files, relative to utils/images. */
  photos: Required<KycPhotos>;
  /**
   * Print the applicant's ID number, name, surname and date of birth on the ID-card photo (see
   * idCardImage.ts), so they match the form — needed by every scenario expecting OCR Pass.
   * `photos.idCard` is then the template they're drawn on.
   */
  idCardFromApplicant?: boolean;
}

/**
 * Photos per scenario. The kyc/ files are derived from id-card-male.jpeg / selfie-male.png / selfie-female-gray-bg.png:
 * id-card-male-blurry = the card blurred until unreadable, selfie-two-people = selfie-male.png + selfie-female-gray-bg.png
 * side by side, selfie-reflection = selfie-male.png defocused with glare and a ghost reflection.
 * A scenario whose files are missing is skipped.
 */
export const kycScenarios: Record<KycScenarioKey, KycScenario> = {
  A: {
    title: "บัตรและรูปถ่ายชัดเจน เป็นคนเดียวกับบนบัตร ต้องผ่านการตรวจทุกอย่าง",
    testType: "Positive",
    expected: { ocr: true, faceCompare: true, ai: true },
    photoDescription:
      "บัตรประชาชนชัดเจน + รูปถ่ายตัวเองชัดเจน เป็นคนเดียวกับบนบัตร",
    // selfie-male.png is the same man as on the card in id-card-male.jpeg.
    photos: { idCard: "id-card-male.jpeg", selfie: "selfie-male.png" },
    idCardFromApplicant: true,
  },
  B: {
    title: "บัตรไม่ชัดและรูปถ่ายมี 2 คน ต้องไม่ผ่านการตรวจทุกอย่าง",
    testType: "Negative",
    expected: { ocr: false, faceCompare: false, ai: false },
    photoDescription: "บัตรประชาชนไม่ชัดเจน + รูปถ่ายตัวเองมี 2 คน",
    photos: {
      idCard: "kyc/id-card-male-blurry.jpeg",
      selfie: "kyc/selfie-two-people.jpeg",
    },
  },
  C: {
    title: "บัตรชัดแต่รูปถ่ายไม่ชัดมีเงาสะท้อน ต้องผ่านเฉพาะการอ่านบัตร",
    testType: "Negative",
    expected: { ocr: true, faceCompare: false, ai: false },
    photoDescription:
      "บัตรประชาชนชัดเจน + รูปถ่ายตัวเองไม่ชัดเจน มีเงาสะท้อน",
    photos: { idCard: "id-card-male.jpeg", selfie: "kyc/selfie-reflection.jpeg" },
    idCardFromApplicant: true,
  },
  D: {
    title: "บัตรและรูปถ่ายชัดแต่เป็นคนละคนกัน ต้องไม่ผ่านการเทียบใบหน้า",
    testType: "Negative",
    expected: { ocr: true, faceCompare: false, ai: true },
    photoDescription:
      "บัตรประชาชนชัดเจน + รูปถ่ายตัวเองชัดเจน แต่เป็นคนละคนกับบนบัตร",
    // selfie-female-gray-bg.png is a woman — a different person from the man on the card.
    photos: { idCard: "id-card-male.jpeg", selfie: "selfie-female-gray-bg.png" },
    idCardFromApplicant: true,
  },
};

/** Photo files of a scenario that aren't in utils/images yet. */
export function missingPhotos(scenario: KycScenario): string[] {
  return Object.values(scenario.photos).filter(
    (name) => !fs.existsSync(path.join(IMAGES_DIR, name)),
  );
}

export function expectedAmloText(scenario: KycScenario): string {
  const r = (ok: boolean) => (ok ? "Pass" : "Not Pass");
  const { ocr, faceCompare, ai } = scenario.expected;
  return `OCR Check ${r(ocr)} / Face Compare ${r(faceCompare)} / AI ${r(ai)}`;
}

export interface KycPerson {
  idNumber: string;
  phone: string;
}

export interface KycCase {
  /** e.g. "TC_001". */
  id: string;
  /** Data set from the sheet's Data tab, e.g. "D1"; "สุ่ม" when generated for this run. */
  dataId: string;
  scenario: KycScenarioKey;
  applicant: KycPerson;
  guarantor?: KycPerson;
}

export interface KycProductGroup {
  /** Test scenario name in the sheet. */
  name: string;
  product: LoanProduct;
  cases: KycCase[];
}

const SCENARIO_ORDER: KycScenarioKey[] = ["A", "B", "C", "D"];

/** Builds the 4 cases (A–D) of a product from its data sets, numbered from firstTc. */
function cases(
  firstTc: number,
  firstData: number,
  people: Array<[KycPerson, KycPerson?]>,
): KycCase[] {
  return people.map(([applicant, guarantor], i) => ({
    id: `TC_${String(firstTc + i).padStart(3, "0")}`,
    dataId: `D${firstData + i}`,
    scenario: SCENARIO_ORDER[i],
    applicant,
    guarantor,
  }));
}

const p = (idNumber: string, phone: string): KycPerson => ({ idNumber, phone });

/** Guarantors D21–D24 (เกษตรสุขใจ ทวีคูณ). */
const kasetGuarantors = [
  p("5271300518714", "0966787394"),
  p("2163456660133", "0978975622"),
  p("2832189236753", "0989995112"),
  p("8072953355273", "0654983422"),
];

/** Data sets from the rpho sheet ("KYC เขตสุขภาพ เขต 5"). */
const rphoProductGroups: KycProductGroup[] = [
  {
    name: "สมัครสินเชื่อ เอนกประสงค์",
    product: "happyTavikoon",
    cases: cases(1, 1, [
      [p("3426201531468", "0619363782"), p("3866570357317", "0628682724")],
      [p("4622330988769", "0926722553"), p("5130100434622", "0638543494")],
      [p("4290415817430", "0988489984"), p("3299269321447", "0807646488")],
      [p("7704279654558", "0620868130"), p("2128318633861", "0675551000")],
    ]),
  },
  {
    name: "สมัครสินเชื่อ มือถือและอุปกรณ์สื่อสาร (TPN)",
    product: "mobileInstallment",
    cases: cases(5, 5, [
      [p("8025827233914", "0614334939")],
      [p("7267340903386", "0661950629")],
      [p("3020846052703", "0802379034")],
      [p("7432604657531", "0878858139")],
    ]),
  },
  {
    name: "สมัครสินเชื่อ มือถือทันใจ",
    product: "mobileTanjai",
    cases: cases(9, 9, [
      [p("5696816137162", "0916752699")],
      [p("1325559351445", "0608279647")],
      [p("7156119855650", "0801105553")],
      [p("7584971438206", "0814531088")],
    ]),
  },
  {
    name: "สมัครสินเชื่อ โฉนดที่ดิน",
    product: "landTitleLoan",
    cases: cases(13, 13, [
      [p("1179728519491", "0625652401")],
      [p("3132495182481", "0888195749")],
      [p("1461750273408", "0912722069")],
      [p("5129056549201", "0647371423")],
    ]),
  },
  {
    name: "สมัครสินเชื่อ เครื่องใช้ไฟฟ้า",
    product: "applianceLoan",
    cases: cases(17, 17, [
      [p("3378352093250", "0637069882")],
      [p("5476574414668", "0601631062")],
      [p("7921459948873", "0972108154")],
      [p("2590052514384", "0901526686")],
    ]),
  },
  {
    name: "สมัครสินเชื่อ เกษตรสุขใจ ทวีคูณ",
    product: "kasetSukjai",
    cases: cases(21, 21, [
      [p("4179781056501", "0863158062"), kasetGuarantors[0]],
      [p("4556065961947", "0645948218"), kasetGuarantors[1]],
      [p("3507527932881", "0873300616"), kasetGuarantors[2]],
      [p("5753786758918", "0663841270"), kasetGuarantors[3]],
    ]),
  },
  {
    name: "สมัครสินเชื่อ ทะเบียนรถ",
    product: "carTitleLoan",
    cases: cases(25, 25, [
      [p("2196182412866", "0824663696")],
      [p("4419197185620", "0895440096")],
      [p("4028825720443", "0930431706")],
      [p("7664185047969", "0964323831")],
    ]),
  },
];

/**
 * Cases whose ID-card photo gets light reflecting off it (still sharp and readable), per QA
 * (30/11/2026). All scenario C (OCR Pass / Face Compare Not Pass / AI Not Pass).
 */
export const idCardGlareCases = new Set(["TC_003", "TC_011", "TC_023", "TC_027"]);

/**
 * TC_029–TC_032 ("ยืนยันการค้ำประกันสินเชื่อ" banner → /guarantee/<group>): a guarantor can only
 * confirm a contract that names them, and confirming uses it up. So each case first applies for
 * `guaranteeLoanProduct` with a freshly generated applicant and guarantor, then confirms as that
 * guarantor. The guarantee form pre-fills the ID, name and phone from the contract; the rest is
 * filled with `guaranteeDefaults`.
 */
export const guaranteeLoanProduct: LoanProduct = "happyTavikoon";

export const guaranteeDefaults = {
  /**
   * The guarantor's name on the loan (and so on the guarantee form and the drawn ID card). The
   * usual "ผู้ค้ำ" has stacked marks (ู+้, ้+ำ) that OCR reads back in a different character order,
   * so AMLO reported "ชื่อไม่ตรงกับที่กรอก" on TC_029 (30/11/2026); a name without stacked marks.
   */
  firstname: "สมชาย",
  surname: "ทดสอบ",
  otp: SIT_OTP,
  idLaserCode: "AA2222222222",
  monthlyIncome: "15000",
};

/** The 4 KYC scenarios on the guarantor's confirmation. TC_033 (same photo twice) is in kyc.spec.ts. */
export const consentMenuCases: KycCase[] = SCENARIO_ORDER.map((scenario, i) => ({
  id: `TC_${String(29 + i).padStart(3, "0")}`,
  dataId: "สมัครสินเชื่อใหม่ก่อน",
  scenario,
  applicant: { idNumber: generateThaiIdNumber(), phone: personalInfo.primaryPhone },
  guarantor: { idNumber: generateThaiIdNumber(), phone: GUARANTOR_PHONE },
}));

/**
 * Loan groups (LOAN_GROUP) that run on their UAT sheet's own data sets instead of generated people.
 * Empty: every group generates fresh ID numbers, because SIT accepts one application per ID and
 * the rpho sheet's D1–D32 already have applications there (verified 27/11/2026: D5's ID was
 * rejected with any phone, while a generated ID passed with D5's phone). To use a sheet again
 * once its IDs are unused, add e.g. `rpho: rphoProductGroups`.
 */
const sheetDataByGroup: Record<string, KycProductGroup[]> = {};

/**
 * The same cases with a freshly generated, checksum-valid ID number per person (new every run)
 * and the default test phone. The ID-card photo is drawn from that number, so OCR still matches.
 */
function withGeneratedPeople(groups: KycProductGroup[]): KycProductGroup[] {
  const person = (phone = personalInfo.primaryPhone): KycPerson => ({
    idNumber: generateThaiIdNumber(),
    phone,
  });
  return groups.map((g) => ({
    ...g,
    cases: g.cases.map((c) => ({
      ...c,
      dataId: "สุ่ม",
      applicant: person(),
      guarantor: c.guarantor ? person(GUARANTOR_PHONE) : undefined,
    })),
  }));
}

/** Whether the current group runs on its own sheet's data (true) or generated people (false). */
export const hasSheetData = currentLoanGroup in sheetDataByGroup;

/** KYC cases for the current loan group: the rpho sheet's cases with generated people (see above). */
export const kycProductGroups: KycProductGroup[] =
  sheetDataByGroup[currentLoanGroup] ?? withGeneratedPeople(rphoProductGroups);
