import { Page, Locator } from "@playwright/test";
import { BasePage } from "./basePage";
import { succeeds } from "../utils/wait";

/** A loan product's menu page (/menu/<slug>); defaults to "สินเชื่อ แฮปปี้ ทวีคูณ" (sukjai). */
export class LoanMenuPage extends BasePage {
  readonly path: string;
  readonly applyBanner: Locator;

  constructor(page: Page, slug = "sukjai") {
    super(page);
    this.path = `/menu/${slug}`;
    this.applyBanner = page.getByAltText(slug, { exact: true });
  }

  async goto(): Promise<void> {
    // "load", then the banner itself: a quiet network ("networkidle") can take long, or never come.
    await this.page.goto(this.urlFor(this.path), { waitUntil: "load" });
    await this.applyBanner.waitFor({ state: "visible", timeout: 30000 });
  }

  /** Clicks the "สมัครเลย" banner and waits for the eligibility/T&C screen (or `nextUrl`, e.g. โฉนดแลกเงิน's own consent page). */
  async clickApply(nextUrl = "**/eligibility"): Promise<void> {
    // A click landing before the page is fully interactive can be lost: click again (up to 3 times)
    // while the app has not moved on.
    for (let attempt = 0; attempt < 2; attempt++) {
      await this.applyBanner.click();
      if (await succeeds(this.page.waitForURL(nextUrl, { timeout: 10000 }))) return;
      // Already on its way (banner gone): just wait for it below.
      if (!(await this.applyBanner.isVisible())) break;
    }
    if (await this.applyBanner.isVisible()) await this.applyBanner.click();
    await this.page.waitForURL(nextUrl);
  }
}
