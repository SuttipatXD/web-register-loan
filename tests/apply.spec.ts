import { test } from '@playwright/test';
import { groupSpec, LOAN_PRODUCTS, productSpec } from '../utils/loan/catalog';
import { applyLoan } from '../utils/loan/products';
import { currentLoanGroup, getLoanTestData } from '../utils/loan/testData';
import { describeCase } from '../utils/describeCase';
import { SKIP_NO_PERSONAL_INFO, PERSONAL_INFO_PREREQUISITE } from '../utils/constants';

/**
 * One case per loan product: apply until it succeeds. The cases come from `applyCase` in
 * utils/loan/catalog.ts, so a new product is added there, not here. Each is also tagged with its
 * product, e.g. --grep @kasetSukjai. (เงินสดสุขใจ has its own specs: register, noPassbook, referral.)
 */
for (const product of LOAN_PRODUCTS) {
  const kase = productSpec(product).applyCase;
  if (!kase) continue;

  test(kase.title, { tag: ['@apply', `@${product}`] }, async ({ page }) => {
    const timeoutMs = Math.max(kase.timeoutMs ?? 0, groupSpec(currentLoanGroup).timeoutMs ?? 0);
    if (timeoutMs) test.setTimeout(timeoutMs);
    const data = getLoanTestData(product);
    test.skip(!data, SKIP_NO_PERSONAL_INFO);
    describeCase({
      rule: kase.rule,
      prerequisite: PERSONAL_INFO_PREREQUISITE,
      steps: kase.steps,
      expected: kase.confirmGuarantor
        ? 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ แล้วขึ้น "บันทึกข้อมูลผู้ค้ำประกันสำเร็จ" (ถ้าฟอร์มของกลุ่มนั้นไม่มีส่วนผู้ค้ำ จะข้ามการยืนยันผู้ค้ำและระบุไว้ใน annotation)'
        : 'ขึ้นหน้าผลการสมัครว่าสมัครสำเร็จ',
    });

    await applyLoan(page, product, data!, { confirmGuarantor: kase.confirmGuarantor });
  });
}
