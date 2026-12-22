import { Page, Locator } from '@playwright/test';
import { BasePage } from './basePage';

/** Loan contract preview shown after OTP confirmation (PDF download link + "ถัดไป"). */
export class ContractPage extends BasePage {
  readonly downloadLink: Locator;
  readonly nextButton: Locator;

  constructor(page: Page) {
    super(page);
    this.downloadLink = page.getByRole('link', { name: 'ดาวน์โหลด PDF' });
    this.nextButton = page.getByRole('button', { name: /ถัดไป/ });
  }

  /** `hasPdfLink: false` for a site whose contract page never has the link, so it is not waited for. */
  async continue({ hasPdfLink = true } = {}): Promise<void> {
    if (!hasPdfLink) {
      const startUrl = this.page.url();
      await this.nextButton.click();
      // Pressed before the page listens, nothing happens: press once more. The next page can take
      // several seconds, so give it plenty of time before that.
      if (!(await this.leftUrl(startUrl, 20_000))) await this.nextButton.click();
      return;
    }
    // Some groups (e.g. subdistrict) render the contract page without the PDF link, so it is
    // only given a chance to show up rather than required.
    await this.downloadLink.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    await this.nextButton.click();
  }
}
