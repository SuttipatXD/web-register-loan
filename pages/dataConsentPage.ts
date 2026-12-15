import { Page, Locator } from '@playwright/test';
import { BasePage } from './basePage';

/**
 * PDPA data-disclosure consent screen ("ความยินยอมเปิดเผยข้อมูล") shown after the personal-info
 * form. The "select all" radio (#select_consent_all) is styled so its native input is covered by
 * a custom visual, which fails Playwright's default actionability check — force:true is required.
 * Clicking it (after scrolling it into view) flips all four individual consent items and enables
 * the next button as a side effect (verified live).
 */
export class DataConsentPage extends BasePage {
  readonly acceptAllRadio: Locator;
  readonly nextButton: Locator;

  constructor(page: Page) {
    super(page);
    this.acceptAllRadio = page.locator('#select_consent_all');
    this.nextButton = page.getByRole('button', { name: /ถัดไป/ });
  }

  async acceptAllAndContinue(): Promise<void> {
    await this.acceptAllRadio.scrollIntoViewIfNeeded();
    // A click before the page is ready does not stick (seen 15/12/2026: the radio stayed empty and
    // "ถัดไป" disabled). Re-click only while it is still unchecked, for up to ~15 s instead of 1.5 s.
    for (let attempt = 0; attempt < 30; attempt++) {
      if (!(await this.acceptAllRadio.isChecked().catch(() => false))) {
        await this.acceptAllRadio.click({ force: true }).catch(() => {});
      }
      if (await this.nextButton.isEnabled().catch(() => false)) {
        break;
      }
      await this.page.waitForTimeout(500);
    }
    await this.nextButton.click();
  }
}
