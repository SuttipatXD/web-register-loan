import { PersonalInfo, ApplicationDetails, LoanApplicationData } from "./types";
import type { AccidentInsuranceApplicant } from "../../pages/accidentInsurancePage";
import { sharedInsuranceInfo } from "./insurance";
import { generateThaiIdNumber } from "./generateThaiId";
import { resolveLoanGroup } from "./loanGroup";

/**
 * SYNTHETIC PLACEHOLDER DATA — not a real person.
 * idNumber is randomly generated each run (passes the Thai national-ID mod-11 checksum, so
 * client-side format validation accepts it) and logged below. It will very likely fail the
 * real ID-verification/credit-check step, so the flow won't reach a genuine "success" result.
 * Replace with QA-approved values from your team to run the flow end-to-end for real.
 */
export const personalInfo: PersonalInfo = {
  titlePrefix: "นาย",
  // Overridden per loan product — see loanApplicantNames / getPersonalInfo().
  firstname: "ทดสอบ",
  surname: "ทดสอบ",
  dateOfBirth: "01/01/2540",
  idNumber: generateThaiIdNumber(),
  idLaserCode: "AA2222222222",
  primaryPhone: "0993928695",
  secondaryPhone: "",
  monthlyIncome: "15000",
};

/** The phone every test's guarantor uses (different from the borrower's, which the forms require). */
export const GUARANTOR_PHONE = "0845331548";

/**
 * Each loan test applies under its product's name (firstname) with surname "ทดสอบ", so test
 * applications are easy to tell apart on SIT.
 */
export type LoanProduct =
  | "happyTavikoon"
  | "mobileInstallment"
  | "mobileTanjai"
  | "applianceLoan"
  | "kasetSukjai"
  | "carTitleLoan"
  | "landTitleLoan";

export const loanApplicantNames: Record<LoanProduct, string> = {
  happyTavikoon: "แฮปปี้ทวีคูณ",
  mobileInstallment: "มือถือผ่อนสินค้า",
  mobileTanjai: "มือถือทันใจ",
  applianceLoan: "เครื่องใช้ไฟฟ้า",
  kasetSukjai: "เกษตรสุขใจ",
  carTitleLoan: "ทะเบียนรถแลกเงิน",
  landTitleLoan: "โฉนดแลกเงิน",
};

/**
 * Products tested with a specific, provided applicant instead of the generated one (the identity
 * check on SIT accepts only certain people). Overrides the name/ID fields from `personalInfo`.
 */
const applicantOverrides: Partial<Record<LoanProduct, Partial<PersonalInfo>>> =
  {
    applianceLoan: {
      firstname: "เอคือ",
      surname: "อาศิระกุล",
      // No idNumber here: a value set here is drawn once per worker and overrides the fresh one
      // getPersonalInfo draws per call, so the next test in the worker applied with the same ID
      // (BeWallet uat-tools: 409 "มีในระบบแล้ว", Confirm Debit TC_004/006/018-01).
      idLaserCode: "JC4187585306",
      // Born 1990-04-01 (พ.ศ. 2533); the full date is picked — no "ไม่ทราบวันที่เกิด" checkbox.
      dateOfBirth: "01/04/2533",
      monthlyIncome: "50000",
    },
  };

/** The loan group under test (LOAN_GROUP env var), e.g. "moih", "ddpm"; defaults to "moih". */
export const currentLoanGroup = resolveLoanGroup();

/**
 * What to pick on the storefront (product list → product detail), per product and loan group.
 * - `itemAlt`: the product image's alt text on the list.
 * - `term`: the installment-term button, e.g. /ผ่อนชำระ 24 เดือน/.
 * Leave a group (or a field) out to take the storefront's default: the first product listed
 * and the first term offered — each group's storefront stocks different items.
 */
export interface StorefrontChoice {
  itemAlt?: string;
  term?: RegExp;
}

const storefrontChoices: Partial<
  Record<LoanProduct, Record<string, StorefrontChoice>>
> = {
  // No `term` for the phone: SIT now offers it over 36 months only (seen 16/12/2026), so take what is offered.
  mobileInstallment: {
    moih: { itemAlt: "Galaxy A17 8/128" },
  },
  applianceLoan: {
    moih: { itemAlt: "LED Smart TV Aconatic 32 นิ้ว", term: /ผ่อนชำระ 24 เดือน/ },
    ddpm: { itemAlt: "ตู้เย็นสองประตู รุ่น AN-FR112", term: /ผ่อนชำระ 24 เดือน/ },
  },
};

/** The storefront choice for `product` in the current loan group; {} means "use the defaults". */
export function getStorefrontChoice(product: LoanProduct): StorefrontChoice {
  return storefrontChoices[product]?.[currentLoanGroup] ?? {};
}

export const desiredCreditAmount = "10000";

export const applicationDetails: ApplicationDetails = {
  homeAddress: {
    provinceLabel: "กรุงเทพมหานคร",
    houseNumber: "99",
  },
  monthlyDebtDeduction: "0",
  bankAccountNumber: "1234567890",
  bankBranch: "สาขาทดสอบ",
  reference1: {
    firstname: "อ้างอิง",
    lastname: "หนึ่ง",
    phone: "0898765432",
  },
  reference2: {
    firstname: "อ้างอิง",
    lastname: "สอง",
    phone: "0898765433",
  },
  reference3: {
    firstname: "อ้างอิง",
    lastname: "สาม",
    phone: "0898765434",
  },
};

/**
 * Personal info calls a real ID-verification/credit-check API (SIT and production alike), so
 * this returns null (tests skip) until the identity fields are filled with QA-approved values.
 */
export function getPersonalInfo(product: LoanProduct): PersonalInfo | null {
  if (
    !personalInfo.idNumber ||
    !personalInfo.idLaserCode ||
    !personalInfo.primaryPhone
  ) {
    return null;
  }

  return {
    ...personalInfo,
    // A fresh ID per call: tests in the same worker share this module, and SIT rejects a second
    // application for an ID that already applied ("ไม่ผ่านการตรวจสอบ").
    idNumber: generateThaiIdNumber(),
    firstname: loanApplicantNames[product],
    surname: "ทดสอบ",
    // The guarantor filled in `personalInfo.guarantor` (also used by tests/guarantorConsent.spec.ts)
    // wins; fields left out, and the whole guarantor when none is filled, fall back to generated ones.
    guarantor: {
      titlePrefix: "นาย",
      firstname: "ผู้ค้ำ",
      surname: "ทดสอบ",
      dateOfBirth: "01/01/2530",
      primaryPhone: GUARANTOR_PHONE,
      ...personalInfo.guarantor,
      idNumber: personalInfo.guarantor?.idNumber || generateThaiIdNumber(),
    },
    ...applicantOverrides[product],
  };
}

/**
 * Credit amount per product — the options differ (e.g. โฉนดแลกเงิน starts at 30,000), so the
 * default 10,000 isn't valid everywhere.
 */
const creditAmountFor: Record<LoanProduct, string> = {
  happyTavikoon: desiredCreditAmount,
  mobileInstallment: desiredCreditAmount,
  mobileTanjai: desiredCreditAmount,
  applianceLoan: desiredCreditAmount,
  kasetSukjai: desiredCreditAmount,
  carTitleLoan: desiredCreditAmount,
  landTitleLoan: "30000",
};

/** Full test data for any loan product using the shared flow; null until personal info is set. */
export function getLoanTestData(
  product: LoanProduct,
): LoanApplicationData | null {
  const info = getPersonalInfo(product);
  if (!info) {
    return null;
  }

  return {
    desiredCreditAmount: creditAmountFor[product],
    personalInfo: info,
    insurance: sharedInsuranceInfo,
    applicationDetails,
  };
}

/**
 * Applicant for the free accident insurance (CR IT-SV-20260925-03). A fresh ID each call, so
 * every run is a first-time registration; the phone receives the real OTP SMS. Born 2540, so
 * within the insurance's 18–60 age condition.
 */
export function getAccidentInsuranceApplicant(
  overrides: Partial<AccidentInsuranceApplicant> = {},
): AccidentInsuranceApplicant {
  return {
    idNumber: generateThaiIdNumber(),
    firstname: "ประกันอุบัติเหตุ",
    surname: "ทดสอบ",
    dateOfBirth: "01/01/2540",
    primaryPhone: personalInfo.primaryPhone,
    affiliation: "ศูนย์ อปพร. ทดสอบ",
    ...overrides,
  };
}
