import { Page } from '@playwright/test';
import { succeeds } from '../utils/wait';

export class BasePage {
  readonly page: Page;
  // Full URL of the loan group landing page (e.g. https://host/register/moih).
  // LOAN_GROUP (moih, osm, ...) picks BASE_URL_<GROUP> from .env; falls back to BASE_URL.
  readonly baseURL =
    (process.env.LOAN_GROUP && process.env[`BASE_URL_${process.env.LOAN_GROUP.toUpperCase()}`]) ||
    process.env.BASE_URL ||
    'https://app-sit.boontermeasycash.com:8443/register/moih';

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Full URL for a page under the group landing page. baseURL may carry a query string
   * (e.g. ?referer=btmart&openExternalBrowser=1), so the path goes into the pathname
   * rather than being appended after the query.
   */
  urlFor(path: string): string {
    const url = new URL(this.baseURL);
    url.pathname = url.pathname.replace(/\/$/, '') + path;
    return url.toString();
  }

  /** Waits for the app to move off `startUrl`; false if it is still there after `timeout`. */
  leftUrl(startUrl: string, timeout: number): Promise<boolean> {
    return succeeds(this.page.waitForURL((url) => url.toString() !== startUrl, { timeout }));
  }

  async waitForNetworkIdle(): Promise<void> {
    await this.page.waitForLoadState('networkidle');
  }

  async getTitle(): Promise<string> {
    return this.page.title();
  }
}
