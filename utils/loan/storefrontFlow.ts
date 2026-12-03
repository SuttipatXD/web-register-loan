import { Page, expect, test } from "@playwright/test";
import * as path from "path";
import { RegisterPage } from "../../pages/registerPage";
import { LoanMenuPage } from "../../pages/loanMenuPage";
import { MobileLoanCheckPage } from "../../pages/mobileLoanCheckPage";
import { DataConsentPage } from "../../pages/dataConsentPage";
import { ApplicationDetailsPage } from "../../pages/applicationDetailsPage";
import { DocumentUploadPage, KycPhotos } from "../../pages/documentUploadPage";
import { OtpPage } from "../../pages/otpPage";
import { ContractPage } from "../../pages/contractPage";
import { ApplicationResultPage } from "../../pages/applicationResultPage";
import { PersonalInfo, ApplicationDetails } from "./types";
import { currentLoanGroup, StorefrontChoice } from "./testData";

const IMAGES_DIR = path.join(__dirname, "..", "images");

export interface StorefrontFlowOptions {
  /** Where the flow starts: a banner on the group landing page, or a product menu page. */
  entry: { landingBannerAlt: string } | { menuSlug: string; bannerAlt: string };
  /**
   * Pick a product on the storefront list (see getStorefrontChoice in testData.ts); {} takes the
   * first product and term. Omit when the product is already fixed (tgf).
   */
  product?: StorefrontChoice;
  personalInfo: PersonalInfo;
  applicationDetails: ApplicationDetails;
  /** ID-card / selfie photos to upload; defaults to idCard2.jpeg + face.png. */
  kycPhotos?: KycPhotos;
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
    const registerPage = new RegisterPage(page);
    await registerPage.goto();
    await registerPage.waitForAppLoad();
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
  await detailsPage.submitAndContinue();

  const documentUploadPage = new DocumentUploadPage(page);
  await documentUploadPage.triggerCameraAndExpectDenied();
  const attachedCount =
    await documentUploadPage.attachPhotosUntilQuotaReached(IMAGES_DIR, options.kycPhotos);
  expect(attachedCount).toBeGreaterThan(0);
  await documentUploadPage.submit();

  // Sends a real SMS to personalInfo.primaryPhone. '123456' per QA's SIT-environment guidance.
  await new OtpPage(page).enterCodeAndConfirm("123456");
  await new ContractPage(page).continue();

  expect(await new ApplicationResultPage(page).isSuccess()).toBeTruthy();
}
