import { test, type Page } from '@playwright/test';
import { OsmApplyPage, osmGuarantorPhone, type OsmCashProduct } from '../../pages/osmApplyPage';
import { OsmGuarantorPage } from '../../pages/osmGuarantorPage';
import type { KycPhotos } from '../../pages/documentUploadPage';
import type { LoanApplicationData } from './types';

export interface OsmApplyOptions {
  data: LoanApplicationData;
  /** The photos the system keeps on file (card + selfie), relative to utils/images or absolute. */
  kycPhotos: Required<KycPhotos>;
  /** How often to attach the selfie when the page warns about it (see OsmApplyPage.attachPhotos). */
  faceAttempts?: number;
  /** Which cash loan of the app (default เงินสดสุขใจ ทวีคูณ). */
  product?: OsmCashProduct;
}

/**
 * The same journey as applyForLoan (apply → documents → insurance → OTP), on the Smart อสม. site:
 * terms → personal info + guarantor → consent → details → documents → insurance → OTP.
 * The guarantor is named on the form but confirms separately ("ยินยอมการค้ำประกัน").
 */
export async function applyForOsm(page: Page, { data, kycPhotos, faceAttempts, product }: OsmApplyOptions): Promise<void> {
  const osm = new OsmApplyPage(page, product);
  await test.step('อสม.: เปิดเมนู → เงื่อนไข', () => osm.openTerms());
  await test.step('อสม.: กรอกข้อมูลผู้กู้และผู้ค้ำ', () => osm.fillPersonalInfo(data));
  await test.step('อสม.: ยินยอมข้อตกลง', () => osm.acceptConsent());
  await test.step('อสม.: กรอกรายละเอียดและส่ง', async () => {
    // The other cash loans' forms lack some of the sukjai fields (e.g. the bank): skip what is not there.
    await osm.fillDetails(data, { optionalFields: !!product && product !== 'sukjai' });
    await osm.submitApplication();
  });
  await test.step('อสม.: แนบบัตรและใบหน้า', async () => {
    await osm.skipCamera();
    await osm.attachPhotos(kycPhotos, faceAttempts);
  });
  // The other cash loans may or may not have the insurance step: confirmOtp does it only when it is there.
  await test.step('อสม.: ประกัน + OTP', () => (!product || product === 'sukjai' ? osm.confirmInsuranceAndOtp() : osm.confirmOtp()));
}

/** Smart อสม. installment loan (มือถือ / เครื่องใช้ไฟฟ้า): product first, then the form, photos and OTP. */
export async function applyForOsmInstallment(
  page: Page,
  { data, kycPhotos, category }: OsmApplyOptions & { category: 'mobile' | 'bnpl' | 'tgf' },
): Promise<void> {
  const osm = new OsmApplyPage(page);
  await test.step('อสม.: ตรวจคุณสมบัติ → เลือกสินค้า', () => osm.chooseInstallmentProduct(data, category));
  await test.step('อสม.: กรอกรายละเอียดและส่ง', async () => {
    await osm.fillDetails(data, { optionalFields: true });
    await osm.submitInstallment();
  });
  await test.step('อสม.: แนบบัตรและใบหน้า', async () => {
    if (!/attach-document/.test(page.url())) await osm.skipCamera();
    await osm.attachPhotos(kycPhotos);
  });
  await test.step('อสม.: OTP', () => osm.confirmOtp());
  // มือถือทันใจ: the application comes first, then its result page asks to pick the phone.
  if (category === 'tgf') await test.step('อสม.: เลือกสินค้าหลังสมัคร', () => osm.pickProductAfterApplication());
}

/**
 * The guarantor named on the application confirms it ("ยินยอมการค้ำประกัน"), with `idCard` printing
 * the guarantor's own details. Nothing is final until the last page, which says the guarantor's
 * details were saved.
 */
export async function confirmOsmGuarantor(page: Page, data: LoanApplicationData, idCard: string): Promise<void> {
  const guarantor = new OsmGuarantorPage(page);
  await test.step('อสม.: ผู้ค้ำเข้าสู่ระบบ', async () => {
    await guarantor.login(data.personalInfo.guarantor!, osmGuarantorPhone(data));
    await guarantor.openContract();
  });
  await test.step('อสม.: ผู้ค้ำกรอกข้อมูลและยินยอม', async () => {
    await guarantor.fillPersonalInfo(data);
    await guarantor.acceptConsent();
    await guarantor.fillDetails(data, { guarantor: true });
    await guarantor.submitApplication();
  });
  await test.step('อสม.: ผู้ค้ำแนบบัตรและใบหน้า', async () => {
    await guarantor.skipCamera();
    await guarantor.attachPhotos({ idCard, selfie: 'selfie-male.png' });
  });
  await test.step('อสม.: ผู้ค้ำยืนยันสัญญา', async () => {
    const end = await guarantor.confirmToEnd();
    if (!/สำเร็จ/.test(end)) throw new Error(`ผู้ค้ำยืนยันไม่สำเร็จ: ${end.slice(0, 120)}`);
  });
}
