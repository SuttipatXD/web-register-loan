import { Page, Locator, Response } from '@playwright/test';
import { BasePage } from './basePage';

export class RegisterPage extends BasePage {
  readonly path = '';

  readonly brandHeading: Locator;
  readonly loadingIndicator: Locator;
  readonly footerImage: Locator;

  constructor(page: Page) {
    super(page);
    this.brandHeading = page.getByText(/moih wallet|บุญเติม easy cash/i);
    this.loadingIndicator = page.getByText('กำลังโหลด...');
    this.footerImage = page.locator('img[src*="footer.png"]');
  }

  async goto(): Promise<Response | null> {
    return this.page.goto(this.urlFor(this.path));
  }

  /** Opens the group landing page and waits for it to finish loading. */
  async open(): Promise<void> {
    await this.goto();
    await this.waitForAppLoad();
  }

  async waitForAppLoad(): Promise<void> {
    // The page's own brand or footer, rather than a quiet network ("networkidle").
    await this.brandHeading.first().or(this.footerImage.first()).waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    await this.loadingIndicator.waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  }

  async isPageLoaded(): Promise<boolean> {
    const brandVisible = await this.brandHeading.first().isVisible().catch(() => false);
    const footerVisible = await this.footerImage.first().isVisible().catch(() => false);
    return brandVisible || footerVisible;
  }
}
