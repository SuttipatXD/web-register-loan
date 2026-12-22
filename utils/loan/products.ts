import { Page } from '@playwright/test';
import { applyForLoan, ApplyFlowOptions } from './applyFlow';
import { groupSpec, productSpec, type LoanProduct } from './catalog';
import { applyOsmProduct } from './osmApplyFlow';
import { applyForStorefrontLoan } from './storefrontFlow';
import { currentLoanGroup } from './testData';
import { LoanApplicationData } from './types';

export type ApplyOverrides = Pick<
  ApplyFlowOptions,
  'kycPhotos' | 'confirmGuarantor' | 'recordGuarantor' | 'skipDocuments' | 'atDocuments'
>;

/**
 * Applies for `product` on the site of the group under test: the one call a test needs, whatever the
 * group. The Smart อสม. site draws its own card photo and never asks for the passbook, so of the
 * overrides it takes `confirmGuarantor` (`skipDocuments` has nothing to skip there).
 */
export async function applyLoan(
  page: Page,
  product: LoanProduct,
  data: LoanApplicationData,
  overrides: ApplyOverrides = {},
): Promise<void> {
  if (groupSpec(currentLoanGroup).site !== 'smartOsm') return applyForProduct(page, product, data, overrides);
  if (overrides.atDocuments || overrides.kycPhotos) throw new Error('applyLoan: อสม. ยังไม่รองรับ atDocuments / kycPhotos');
  return applyOsmProduct(page, product, data, { confirmGuarantor: overrides.confirmGuarantor });
}

/**
 * Applies for `product` on the EasyCash site with its own flow and settings (utils/loan/catalog.ts).
 * Of the overrides, storefront products only take `kycPhotos`.
 */
export function applyForProduct(
  page: Page,
  product: LoanProduct,
  data: LoanApplicationData,
  overrides: ApplyOverrides = {},
): Promise<void> {
  const { web } = productSpec(product);
  if (web.kind === 'menu') {
    return applyForLoan(page, { ...web, data, ...overrides });
  }
  return applyForStorefrontLoan(page, {
    entry: web.entry,
    product: web.choosesProduct ? (web.items?.[currentLoanGroup] ?? {}) : undefined,
    personalInfo: data.personalInfo,
    applicationDetails: data.applicationDetails,
    kycPhotos: overrides.kycPhotos,
    pickProductAfterApply: web.pickProductAfterApply,
  });
}
