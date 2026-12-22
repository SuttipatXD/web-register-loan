import type { ApplyFlowOptions } from './applyFlow';
import type { StorefrontFlowOptions } from './storefrontFlow';
import type { OsmCashProduct } from '../../pages/osmApplyPage';

/**
 * Every loan product and what differs between them, in one table. A new product that uses the existing
 * pages needs only a row here: its test data, both sites' flows and its case in tests/apply.spec.ts
 * all come from it.
 */

/** What to pick on the storefront list; {} takes the first product and term. */
export interface StorefrontChoice {
  itemAlt?: string;
  term?: RegExp;
}

/** The EasyCash site (/register/<group>): the menu flow (applyForLoan) or the storefront flow. */
export type WebFlow =
  | ({ kind: 'menu' } & Pick<ApplyFlowOptions, 'menuSlug' | 'hasInsurance' | 'ownConsentPage' | 'hasDebtBurdenPage'>)
  | {
      kind: 'storefront';
      entry: StorefrontFlowOptions['entry'];
      /** The item is picked before the application; `items` names it per group, else the first one is taken. */
      choosesProduct: boolean;
      items?: Record<string, StorefrontChoice>;
      /** The item is picked on the result page instead, after the application. */
      pickProductAfterApply?: boolean;
    };

/** The Smart อสม. site, which has its own pages: a cash loan or an installment loan. */
export type OsmFlow = { kind: 'cash'; product: OsmCashProduct } | { kind: 'installment'; category: 'mobile' | 'bnpl' | 'tgf' };

/** The plain "apply until it succeeds" case of tests/apply.spec.ts. */
export interface ApplyCase {
  title: string;
  rule: string;
  steps: string;
  /** The guarantor confirms right after the application. */
  confirmGuarantor?: boolean;
  /** For a journey longer than the default test timeout. */
  timeoutMs?: number;
}

interface ProductSpec {
  /** Short Thai name, for case titles. */
  label: string;
  /** The applicant's first name, so a contract in the BO shows which product it came from. */
  applicantName: string;
  creditAmount: string;
  web: WebFlow;
  osm: OsmFlow;
  /** None for a product whose plain application has a spec of its own (เงินสดสุขใจ: register.spec.ts). */
  applyCase?: ApplyCase;
}

const ONE_ID_ONCE = 'ผู้กู้ 1 เลขบัตรสมัครได้ครั้งเดียวบน SIT จึงสุ่มเลขบัตรใหม่ทุกครั้ง';
const DEFAULT_AMOUNT = '10000';
const LONG_JOURNEY_MS = 420_000;

export const PRODUCTS = {
  happyTavikoon: {
    label: 'เงินสดสุขใจ',
    applicantName: 'แฮปปี้ทวีคูณ',
    creditAmount: DEFAULT_AMOUNT,
    web: { kind: 'menu', menuSlug: 'sukjai', hasInsurance: true },
    osm: { kind: 'cash', product: 'sukjai' },
  },
  mobileInstallment: {
    label: 'ผ่อนมือถือ',
    applicantName: 'มือถือผ่อนสินค้า',
    creditAmount: DEFAULT_AMOUNT,
    web: {
      kind: 'storefront',
      entry: { landingBannerAlt: 'mobile' },
      choosesProduct: true,
      // No `term`: SIT now offers it over 36 months only (seen 16/12/2026), so take what is offered.
      items: { moih: { itemAlt: 'Galaxy A17 8/128' } },
    },
    osm: { kind: 'installment', category: 'mobile' },
    applyCase: {
      title: 'สมัครสินเชื่อมือถือผ่อนสินค้า: เลือกมือถือจากหน้าร้านและสมัครจนได้ผลการสมัคร',
      rule: `สมัครผ่านแบนเนอร์มือถือ ต้องเลือกรุ่นมือถือและระยะผ่อน (ตัวอย่าง Galaxy A17) ก่อนกรอกใบสมัคร ${ONE_ID_ONCE}`,
      steps:
        'หน้าแรก → แบนเนอร์มือถือ → เลือกรุ่นและระยะผ่อน → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ใส่ OTP 123456 → ตรวจสัญญา',
    },
  },
  mobileTanjai: {
    label: 'มือถือทันใจ',
    applicantName: 'มือถือทันใจ',
    creditAmount: DEFAULT_AMOUNT,
    // No product step before the application; the phone is picked on the result page after it.
    web: { kind: 'storefront', entry: { menuSlug: 'tgf', bannerAlt: 'tgf' }, choosesProduct: false, pickProductAfterApply: true },
    osm: { kind: 'installment', category: 'tgf' },
    applyCase: {
      title: 'สมัครสินเชื่อมือถือทันใจ: สมัครจนได้ผลการสมัคร แล้วเลือกสินค้าหลังสมัครจนได้หน้าสมัครสำเร็จ',
      rule: `เมนูนี้ (tgf) สมัครก่อน แล้วหน้าผลการสมัครให้กด "เลือกสินค้า" (เลือกมือถือ สี ระยะผ่อน ยืนยันรายการ) จึงขึ้นหน้าสมัครสำเร็จ ${ONE_ID_ONCE}`,
      steps:
        'เมนูมือถือทันใจ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → ใส่ OTP 123456 → ตรวจสัญญา → เลือกสินค้า → ยืนยันรายการ',
    },
  },
  applianceLoan: {
    label: 'เครื่องใช้ไฟฟ้า',
    applicantName: 'เครื่องใช้ไฟฟ้า',
    creditAmount: DEFAULT_AMOUNT,
    web: {
      kind: 'storefront',
      entry: { landingBannerAlt: 'bnpl' },
      choosesProduct: true,
      items: {
        moih: { itemAlt: 'LED Smart TV Aconatic 32 นิ้ว', term: /ผ่อนชำระ 24 เดือน/ },
        ddpm: { itemAlt: 'ตู้เย็นสองประตู รุ่น AN-FR112', term: /ผ่อนชำระ 24 เดือน/ },
      },
    },
    osm: { kind: 'installment', category: 'bnpl' },
    applyCase: {
      title: 'สมัครสินเชื่อเครื่องใช้ไฟฟ้า: เลือกสินค้าจากหน้าร้านและสมัครจนได้ผลการสมัคร',
      rule: `สมัครผ่านแบนเนอร์ผ่อนสินค้า (bnpl) ต้องเลือกสินค้าและระยะผ่อน (ตัวอย่าง ผ่อน 24 เดือน) ก่อนกรอกใบสมัคร ${ONE_ID_ONCE}`,
      steps:
        'หน้าแรก → แบนเนอร์ผ่อนสินค้า → เลือกสินค้าและระยะผ่อน → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา',
    },
  },
  kasetSukjai: {
    label: 'เกษตรสุขใจ',
    applicantName: 'เกษตรสุขใจ',
    creditAmount: DEFAULT_AMOUNT,
    web: { kind: 'menu', menuSlug: 'kasetsukjai', hasInsurance: true },
    osm: { kind: 'cash', product: 'kasetsukjai' },
    applyCase: {
      title: 'สมัครสินเชื่อเกษตรสุขใจ (มีผู้ค้ำ) จนสำเร็จ แล้วผู้ค้ำยืนยันการค้ำประกันต่อทันที',
      rule: `สินเชื่อนี้มีส่วน "ข้อมูลผู้ค้ำ" ในใบสมัคร ${ONE_ID_ONCE} ผู้ค้ำใช้ข้อมูลที่กรอกใน personalInfo.guarantor ถ้ามี ไม่เช่นนั้นสุ่มใหม่`,
      steps:
        'เมนูเกษตรสุขใจ → ยอมรับเงื่อนไข → กรอกข้อมูลส่วนบุคคลและข้อมูลผู้ค้ำ → ยินยอมข้อมูล → กรอกรายละเอียด → แนบรูปบัตรและเซลฟี่ → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา → ผู้ค้ำยืนยันการค้ำประกันต่อทันที (กดแบนเนอร์ผู้ค้ำ ใส่เบอร์และเลขบัตรผู้ค้ำ → OTP 123456 → กรอกข้อมูล → แนบรูปบัตรและเซลฟี่ → ยืนยัน)',
      confirmGuarantor: true,
      timeoutMs: LONG_JOURNEY_MS,
    },
  },
  carTitleLoan: {
    label: 'ทะเบียนรถแลกเงิน',
    applicantName: 'ทะเบียนรถแลกเงิน',
    creditAmount: DEFAULT_AMOUNT,
    web: { kind: 'menu', menuSlug: 'rotleakngern', hasDebtBurdenPage: true, hasInsurance: true },
    osm: { kind: 'cash', product: 'rotleakngern' },
    applyCase: {
      title: 'สมัครสินเชื่อทะเบียนรถแลกเงิน: สมัครจนได้ผลการสมัคร (มีหน้าภาระหนี้และขั้นประกัน)',
      rule: `สินเชื่อนี้มีหน้า "ภาระหนี้" ก่อนกรอกใบสมัคร มีขั้นประกัน (ถ้ากลุ่มนั้นมี) และหลังส่งเอกสารชุดแรกต้องแนบเอกสารเพิ่มอีกหลายช่วง (เอกสารประกอบ รูปรถ) ${ONE_ID_ONCE}`,
      steps:
        'เมนูทะเบียนรถแลกเงิน → ยอมรับเงื่อนไข → หน้าภาระหนี้ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียดและข้อมูลรถ → แนบเอกสาร → (ประกัน) → ใส่ OTP 123456 → ตรวจสัญญา',
      timeoutMs: LONG_JOURNEY_MS,
    },
  },
  landTitleLoan: {
    label: 'โฉนดแลกเงิน',
    applicantName: 'โฉนดแลกเงิน',
    creditAmount: '30000',
    web: { kind: 'menu', menuSlug: 'landforcash', ownConsentPage: true, hasDebtBurdenPage: true, hasInsurance: false },
    osm: { kind: 'cash', product: 'landforcash' },
    applyCase: {
      title: 'สมัครสินเชื่อโฉนดแลกเงิน: สมัครจนได้ผลการสมัคร (ไม่มีขั้นประกัน วงเงินเริ่ม 30,000 บาท)',
      rule: `สินเชื่อนี้มีหน้ายินยอมของตัวเอง มีหน้าภาระหนี้ ไม่มีขั้นประกัน และวงเงินเริ่มที่ 30,000 บาท (สินเชื่ออื่นเริ่ม 10,000) ${ONE_ID_ONCE}`,
      steps:
        'เมนูโฉนดแลกเงิน → หน้ายินยอม (ติ๊กยอมรับ) → หน้าภาระหนี้ → กรอกข้อมูลส่วนบุคคล → ยินยอมข้อมูล → กรอกรายละเอียด → แนบเอกสาร → ใส่ OTP 123456 → ตรวจสัญญา',
      timeoutMs: LONG_JOURNEY_MS,
    },
  },
} satisfies Record<string, ProductSpec>;

export type LoanProduct = keyof typeof PRODUCTS;

export const LOAN_PRODUCTS = Object.keys(PRODUCTS) as LoanProduct[];

/** The product's row, typed the same for every product. */
export const productSpec = (product: LoanProduct): ProductSpec => PRODUCTS[product];

interface GroupSpec {
  /** Which site its customers apply on. */
  site: 'easycash' | 'smartOsm';
  /** Test timeout of an application, when the group's journey is longer than the default. */
  timeoutMs?: number;
}

/** Only the groups that differ from the usual EasyCash pages; their URLs are BASE_URL_<GROUP> in .env. */
const SPECIAL_GROUPS: Record<string, GroupSpec> = {
  // Its own pages, and its guarantor confirms on a separate site.
  osm: { site: 'smartOsm', timeoutMs: LONG_JOURNEY_MS },
};

export const groupSpec = (group: string): GroupSpec => SPECIAL_GROUPS[group] ?? { site: 'easycash' };
