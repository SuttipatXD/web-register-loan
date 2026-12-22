import { Page, expect, test } from "@playwright/test";
import { RegisterPage } from "../../pages/registerPage";
import { LoanMenuPage } from "../../pages/loanMenuPage";
import { MobileLoanCheckPage } from "../../pages/mobileLoanCheckPage";
import { DataConsentPage } from "../../pages/dataConsentPage";
import { ApplicationDetailsPage } from "../../pages/applicationDetailsPage";
import { PersonalInfo, ApplicationDetails } from "./types";
import type { StorefrontChoice } from "./catalog";
import { currentLoanGroup } from "./testData";
import { KycPhotos } from "../../pages/documentUploadPage";
import { attachAndSubmit, confirmOtpAndExpectSuccess, openDocuments } from "./commonSteps";
import { recordBankChoices } from "./bankChoices";

export interface StorefrontFlowOptions {
  /** Where the flow starts: a banner on the group landing page, or a product menu page. */
  entry: { landingBannerAlt: string } | { menuSlug: string; bannerAlt: string };
  /**
   * Pick a product on the storefront list (`items` in catalog.ts); {} takes the
   * first product and term. Omit when the product is already fixed (tgf).
   */
  product?: StorefrontChoice;
  personalInfo: PersonalInfo;
  applicationDetails: ApplicationDetails;
  /** ID-card / selfie photos to upload; defaults to id-card-male.jpeg + selfie-male.png. */
  kycPhotos?: KycPhotos;
  /**
   * tgf (มือถือทันใจ): the application comes first; its result page then asks "กรุณาเลือกมือถือที่ต้องการ"
   * with a "เลือกสินค้า" button. Pick the first phone, colour and term, confirm, and expect the final success page.
   */
  pickProductAfterApply?: boolean;
}

/**
 * The "storefront" loan flow (installment purchase of a device): banner → storefront consent →
 * eligibility form → PDPA → [choose product + term] → application details → documents → OTP →
 * contract → result. There is no insurance step.
 */
export async function applyForStorefrontLoan(
  page: Page,
  options: StorefrontFlowOptions,
): Promise<void> {
  await page.context().clearPermissions();

  if ("landingBannerAlt" in options.entry) {
    await new RegisterPage(page).open();
    await page.getByAltText(options.entry.landingBannerAlt).click();
  } else {
    await new LoanMenuPage(page, options.entry.menuSlug).goto();
    await page.getByAltText(options.entry.bannerAlt).click();
  }
  await page.waitForURL("**/storefront/consent");
  await page.getByRole("button", { name: "ยินยอม", exact: true }).click();
  await page.waitForURL("**/check");

  const checkPage = new MobileLoanCheckPage(page);
  await checkPage.fillMobile({
    ...options.personalInfo,
    monthlyDebt: "0",
    workYearsLabel: "1ปี - 3ปี",
    sideJobLabel: "พนักงานบริษัท",
    provinceLabel: "กรุงเทพมหานคร",
    houseNumber: "99",
  });
  await checkPage.submitForm();
  await expect(page).not.toHaveURL(/\/check$/);
  await new DataConsentPage(page).acceptAllAndContinue();

  if (options.product) {
    const { itemAlt, term } = options.product;
    // No configured item for this group → the first product the storefront lists.
    const item = itemAlt
      ? page.getByAltText(itemAlt, { exact: true })
      : page.locator('a[href*="product-detail?product="] img').first();
    await item.waitFor({ timeout: 30000 });
    const pickedItem = (await item.getAttribute("alt")) ?? "(unknown)";
    await item.click();
    await page.waitForURL("**/product-detail?product=*");
    // Phones have a colour choice; appliances don't.
    const colour = page.locator('input[name="color"]').first();
    if (await colour.count()) {
      await colour.check({ force: true });
    }
    // No configured term → the first term offered.
    const termButton = page
      .getByRole("button", { name: term ?? /ผ่อนชำระ\s*\d+\s*เดือน/ })
      .first();
    const pickedTerm = ((await termButton.textContent()) ?? "").trim();
    await termButton.click();
    test.info().annotations.push({
      type: "สินค้า",
      description: `${pickedItem} / ${pickedTerm}${itemAlt ? "" : " (ค่าเริ่มต้นของระบบ)"}`,
    });
    await page.getByRole("button", { name: "ถัดไป", exact: true }).click();
  }

  await page.waitForURL(`**/register/${currentLoanGroup}/form`);
  const detailsPage = new ApplicationDetailsPage(page);
  await detailsPage.fill(options.applicationDetails);
  await recordBankChoices(page);
  await detailsPage.submitAndContinue();

  await attachAndSubmit(await openDocuments(page), options.kycPhotos);
  await confirmOtpAndExpectSuccess(page);
  if (options.pickProductAfterApply) await pickProductAfterApplication(page);
}

/** After the application of tgf: "เลือกสินค้า" → first phone → colour → term → "ยืนยันรายการ" → final "สมัครสินเชื่อ สำเร็จ". */
async function pickProductAfterApplication(page: Page): Promise<void> {
  await test.step("เลือกสินค้าหลังสมัคร (มือถือทันใจ)", async () => {
    await expect(page.getByText("กรุณาเลือกมือถือที่ต้องการ")).toBeVisible({ timeout: 30000 });
    await page.getByRole("button", { name: "เลือกสินค้า" }).click();
    const item = page.locator('a[href*="product-detail?product="] img').first();
    await item.waitFor({ timeout: 30000 });
    const pickedItem = (await item.getAttribute("alt")) ?? "(unknown)";
    await item.click();
    await page.waitForURL("**/product-detail?product=*");
    const colour = page.locator('input[name="color"]').first();
    if (await colour.count()) await colour.check({ force: true });
    const termButton = page.getByRole("button", { name: /ผ่อนชำระ\s*\d+\s*เดือน/ }).first();
    const pickedTerm = ((await termButton.textContent()) ?? "").trim();
    await termButton.click();
    test.info().annotations.push({ type: "สินค้า", description: `${pickedItem} / ${pickedTerm} (ค่าเริ่มต้นของระบบ)` });
    await page.getByRole("button", { name: "ยืนยันรายการ" }).click();
    await page.waitForURL("**/success?step=1", { timeout: 60000 });
    await expect(page.getByText("สมัครสินเชื่อ สำเร็จ")).toBeVisible({ timeout: 30000 });
  });
}
