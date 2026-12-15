import { test } from '@playwright/test';
import * as fs from 'fs';
import { BackOfficePage } from '../pages/backOfficePage';
const OUT = '/private/tmp/claude-501/s/714307837171/scratchpad/osm/defect2';
const BO = 'https://bo-sit.fsmartcapital.co.th:8445';
test('guarantor rows of contracts (read only)', async ({ page }) => {
  test.setTimeout(400_000);
  const bo = new BackOfficePage(page);
  await bo.login();
  for (const no of ['2026120311005241', '2026120311005247', '2026120311005251', '2026120311005254', '2026120311005258', '2026120311005262']) {
    await bo.openReview(no);
    await page.goto(`${BO}/risk/loan_kyc_list`);
    await page.locator('select').filter({ has: page.locator('option[value="C_CODE"]') }).selectOption('C_CODE');
    await page.locator('#date_start').evaluate((el: HTMLInputElement) => { el.value = '01-01-2020'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.getByPlaceholder(/พิมพ์คำค้น/).fill(no);
    await page.locator('button[onclick="onSearch()"]').first().evaluate((el: HTMLElement) => el.click());
    await page.locator('a[href*="/risk/loan_kyc_add/"]').first().waitFor({ state: 'attached', timeout: 20000 });
    await page.waitForTimeout(1500);
    const hrefs = [...new Set(await page.locator('a[href*="/risk/loan_kyc_add/"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href')!)))];
    for (const h of hrefs) {
      await page.goto(new URL(h, BO).toString());
      await page.locator('#btnSave').waitFor();
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      const role = /ผู้ค้ำประกัน คนที่/.test(text) ? 'guarantor' : 'borrower';
      const id = text.match(/หมายเลขบัตรประชาชน\s*(\d{13})/)?.[1];
      const phone = text.match(/โทรศัพท์มือถือ\s*(0\d{9})/)?.[1] ?? [...new Set(text.match(/\b0\d{9}\b/g) ?? [])].join('/');
      const asked = text.match(/รอบที่ 1 (ขอรูป[^ ]+(?: และ [^ ]+)?)/)?.[1] ?? '';
      console.log('ROW', JSON.stringify({ no, role, id, phone, asked, waiting: /รอลูกค้าส่งรูปใหม่/.test(text) }));
      if (role === 'guarantor') fs.writeFileSync(`${OUT}/bo-guarantor-${no}.png`, await bo.resultsPanelScreenshot().catch(async () => page.screenshot({ fullPage: true })));
    }
  }
});
