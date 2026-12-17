import { Page } from '@playwright/test';
import { applyForLoan, ApplyFlowOptions } from './applyFlow';
import { applyForStorefrontLoan, StorefrontFlowOptions } from './storefrontFlow';
import { getStorefrontChoice, LoanProduct } from './testData';
import { LoanApplicationData } from './types';

type MenuProduct = 'happyTavikoon' | 'kasetSukjai' | 'carTitleLoan' | 'landTitleLoan';
type StorefrontProduct = Exclude<LoanProduct, MenuProduct>;

/** Products on the shared menu flow (applyForLoan). */
const menuProducts: Record<MenuProduct, Omit<ApplyFlowOptions, 'data'>> = {
  happyTavikoon: { menuSlug: 'sukjai', hasInsurance: true },
  kasetSukjai: { menuSlug: 'kasetsukjai', hasInsurance: true },
  carTitleLoan: { menuSlug: 'rotleakngern', hasDebtBurdenPage: true, hasInsurance: true },
  landTitleLoan: { menuSlug: 'landforcash', ownConsentPage: true, hasDebtBurdenPage: true, hasInsurance: false },
};

/** Products on the storefront flow (applyForStorefrontLoan). */
const storefrontProducts: Record<StorefrontProduct, { entry: StorefrontFlowOptions['entry']; choosesProduct: boolean; pickProductAfterApply?: boolean }> = {
  mobileInstallment: { entry: { landingBannerAlt: 'mobile' }, choosesProduct: true },
  applianceLoan: { entry: { landingBannerAlt: 'bnpl' }, choosesProduct: true },
  // No product step before the application; the phone is picked on the result page after it (pickProductAfterApply).
  mobileTanjai: { entry: { menuSlug: 'tgf', bannerAlt: 'tgf' }, choosesProduct: false, pickProductAfterApply: true },
};

export type ApplyOverrides = Pick<
  ApplyFlowOptions,
  'kycPhotos' | 'confirmGuarantor' | 'recordGuarantor' | 'skipDocuments' | 'atDocuments'
>;

/**
 * Applies for `product` with its own flow and settings. Of the overrides, storefront products
 * only take `kycPhotos`.
 */
export function applyForProduct(
  page: Page,
  product: LoanProduct,
  data: LoanApplicationData,
  overrides: ApplyOverrides = {},
): Promise<void> {
  if (product in menuProducts) {
    return applyForLoan(page, { ...menuProducts[product as MenuProduct], data, ...overrides });
  }
  const { entry, choosesProduct, pickProductAfterApply } = storefrontProducts[product as StorefrontProduct];
  return applyForStorefrontLoan(page, {
    entry,
    product: choosesProduct ? getStorefrontChoice(product) : undefined,
    personalInfo: data.personalInfo,
    applicationDetails: data.applicationDetails,
    kycPhotos: overrides.kycPhotos,
    pickProductAfterApply,
  });
}
