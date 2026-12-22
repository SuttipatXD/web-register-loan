import { Browser, BrowserContext, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { MONTH_ABBR_TH } from '../thaiDate';

/**
 * Builds a TEST ID-card photo whose printed details match what the applicant types, so the app's
 * OCR check can pass. OCR compares 4 fields with the form — ID number, first name, surname and
 * date of birth — and fails on any mismatch ("…ไม่ตรงกับที่กรอก"). This takes the synthetic card
 * template (utils/images/id-card-male.jpeg), paints over those printed values and writes the
 * applicant's in the same places. Rendering happens in a throwaway browser page (canvas), so no
 * image library is needed.
 *
 * For SIT testing of our own KYC flow only — the output goes to the test's output folder.
 */

const TEMPLATE = path.join(__dirname, '..', 'images', 'id-card-male.jpeg');

/** The applicant details printed on the card — the same values typed on the form. */
export interface IdCardHolder {
  idNumber: string;
  titlePrefix: string;
  firstname: string;
  surname: string;
  /** 'DD/MM/YYYY', Buddhist era (as on the form). */
  dateOfBirth: string;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TextRun {
  text: string;
  x: number;
  baseline: number;
  font: string;
  color: string;
  /** Squeeze the text to this width (the card's condensed digits), if set. */
  maxWidth?: number;
  /** Extra stroke to thicken thin system-font glyphs. */
  stroke?: number;
}

const BLACK = '#2b2b31';
const NAVY = '#2c2f86';
const DIGITS = '400 88px Arial, Helvetica, sans-serif';
const THAI_NAME = '700 78px Tahoma, Thonburi, "Sukhumvit Set", sans-serif';
const THAI_DATE = '400 58px Tahoma, Thonburi, "Sukhumvit Set", sans-serif';
const EN_DATE = '700 56px Georgia, "Times New Roman", serif';
const CARD_DATE_TH = '700 40px Tahoma, Thonburi, "Sukhumvit Set", sans-serif';
const CARD_DATE_EN = '400 41px Tahoma, Verdana, sans-serif';

/**
 * Areas holding the template's own values (pixels of the 2390×1792 original, measured from
 * id-card-male.jpeg). Labels such as "Name" / "เกิดวันที่" are outside them and kept.
 */
const CLEAR: Record<string, Rect> = {
  idNumber: { x: 1255, y: 543, w: 560, h: 75 },
  // Tall enough for the old name's below-line vowels (ู).
  thaiName: { x: 1000, y: 625, w: 560, h: 112 },
  // No English name in the test data: "Mr. Mayutee" / "Etae" are cleared and left blank.
  englishName: { x: 1160, y: 735, w: 420, h: 65 },
  englishSurname: { x: 1265, y: 810, w: 315, h: 60 },
  thaiDob: { x: 1220, y: 878, w: 400, h: 68 },
  englishDob: { x: 1350, y: 960, w: 370, h: 66 },
  // Issue / expiry dates (Thai above, English below), between their labels.
  thaiIssued: { x: 650, y: 1246, w: 255, h: 45 },
  englishIssued: { x: 650, y: 1346, w: 255, h: 42 },
  thaiExpiry: { x: 1414, y: 1270, w: 250, h: 44 },
  englishExpiry: { x: 1414, y: 1361, w: 250, h: 41 },
};

const EN_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];

/** Day, month (0-11) and A.D. year → { th: "1 ม.ค. 2540", en: "1 Jan. 1997" } as on Thai ID cards. */
function formatCardDate(day: number, month: number, yearAD: number): { th: string; en: string } {
  return {
    th: `${day} ${MONTH_ABBR_TH[month]} ${yearAD + 543}`,
    en: `${day} ${EN_MONTHS[month]} ${yearAD}`,
  };
}

/** "01/01/2540" (B.E., as on the form) → { th: "1 ม.ค. 2540", en: "1 Jan. 1997" }. */
function formatDob(dateOfBirth: string): { th: string; en: string } {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateOfBirth);
  if (!m) throw new Error(`Date of birth must be DD/MM/YYYY (B.E.): ${dateOfBirth}`);
  return formatCardDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 543);
}

/** `date` shifted by `years`, printed as on the card. */
function cardDateYearsFrom(date: Date, years: number): { th: string; en: string } {
  return formatCardDate(date.getDate(), date.getMonth(), date.getFullYear() + years);
}

/** The card stays valid: expires 5 years after the test date, issued 3 years before it (8-year card). */
const EXPIRES_IN_YEARS = 5;
const ISSUED_YEARS_AGO = 3;

/** What to write on the card for this holder. */
function textRuns(holder: IdCardHolder, testDate: Date): TextRun[] {
  const id = holder.idNumber;
  // Thai ID card grouping 1-4-5-2-1, each group at the template's [x, width].
  const idGroups: Array<[string, number, number]> = [
    [id.slice(0, 1), 1266, 32],
    [id.slice(1, 5), 1325, 132],
    [id.slice(5, 10), 1484, 168],
    [id.slice(10, 12), 1692, 50],
    [id.slice(12), 1764, 33],
  ];
  const dob = formatDob(holder.dateOfBirth);
  const issued = cardDateYearsFrom(testDate, -ISSUED_YEARS_AGO);
  const expiry = cardDateYearsFrom(testDate, EXPIRES_IN_YEARS);
  return [
    ...idGroups.map(([text, x, maxWidth]) => ({
      text, x, baseline: 611, font: DIGITS, color: BLACK, maxWidth, stroke: 2.5,
    })),
    {
      text: `${holder.titlePrefix} ${holder.firstname}  ${holder.surname}`,
      x: 1005, baseline: 695, font: THAI_NAME, color: BLACK, maxWidth: 550,
    },
    { text: dob.th, x: 1226, baseline: 934, font: THAI_DATE, color: BLACK, stroke: 1.5 },
    { text: dob.en, x: 1356, baseline: 1017, font: EN_DATE, color: NAVY },
    { text: issued.th, x: 655, baseline: 1283, font: CARD_DATE_TH, color: BLACK, stroke: 1 },
    { text: issued.en, x: 655, baseline: 1381, font: CARD_DATE_EN, color: NAVY, stroke: 1 },
    { text: expiry.th, x: 1420, baseline: 1305, font: CARD_DATE_TH, color: BLACK, stroke: 1 },
    { text: expiry.en, x: 1420, baseline: 1396, font: CARD_DATE_EN, color: NAVY, stroke: 1 },
  ];
}

export interface IdCardImageOptions {
  /**
   * Adds one soft spot of light reflecting off the card, as in a photo
   * taken under a lamp. Kept soft enough that every printed value can still be read.
   */
  glare?: boolean;
}

/**
 * Renders the template with `holder`'s ID number, name and date of birth printed on it, plus
 * issue / expiry dates that keep the card valid on `testDate`, and saves it as a JPEG at
 * `outFile`. Returns `outFile`.
 */
export async function renderIdCardImage(
  context: BrowserContext,
  holder: IdCardHolder,
  outFile: string,
  testDate: Date = new Date(),
  options: IdCardImageOptions = {},
): Promise<string> {
  if (!/^\d{13}$/.test(holder.idNumber)) throw new Error(`Not a 13-digit ID number: ${holder.idNumber}`);

  const templateDataUrl = `data:image/jpeg;base64,${fs.readFileSync(TEMPLATE).toString('base64')}`;
  const page = await context.newPage();
  try {
    const jpegDataUrl = await page.evaluate(
      async ({ src, clears, runs, glare }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);

        // Clear each old value: fill each column with the card colour sampled in a band just
        // above and just below it. Taking an upper-middle value of those samples skips the dark
        // pixels of nearby text without going whiter than the card around it.
        const ROWS = 8;
        for (const { x, y, w, h } of clears) {
          const above = ctx.getImageData(x, y - ROWS - 2, w, ROWS).data;
          const below = ctx.getImageData(x, y + h + 2, w, ROWS).data;
          for (let i = 0; i < w; i++) {
            const samples: number[][] = [];
            for (const d of [above, below]) {
              for (let r = 0; r < ROWS; r++) {
                const o = (r * w + i) * 4;
                samples.push([d[o], d[o + 1], d[o + 2]]);
              }
            }
            samples.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
            const [r, g, b] = samples[Math.floor(samples.length * 0.65)];
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(x + i, y, 1, h);
          }
          // Soften the patch's column-to-column steps.
          ctx.filter = 'blur(4px)';
          ctx.drawImage(canvas, x, y, w, h, x, y, w, h);
          ctx.filter = 'none';
        }

        // Print the new values like the card does: slightly soft (a photo of a card).
        ctx.textBaseline = 'alphabetic';
        ctx.filter = 'blur(0.8px)';
        for (const run of runs) {
          ctx.font = run.font;
          ctx.fillStyle = run.color;
          ctx.fillText(run.text, run.x, run.baseline, run.maxWidth);
          if (run.stroke) {
            ctx.strokeStyle = run.color;
            ctx.lineWidth = run.stroke;
            ctx.strokeText(run.text, run.x, run.baseline, run.maxWidth);
          }
        }
        ctx.filter = 'none';

        if (glare) {
          // 'screen' only brightens, so dark text stays darker than the card around it.
          ctx.globalCompositeOperation = 'screen';
          const W = canvas.width;
          const H = canvas.height;
          // One small, soft spot of light on the card, between the chip and the birth date.
          const [cx, cy, r] = [W * 0.44, H * 0.47, W * 0.11];
          const spot = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          spot.addColorStop(0, 'rgba(255,255,250,0.55)');
          spot.addColorStop(0.5, 'rgba(255,255,250,0.22)');
          spot.addColorStop(1, 'rgba(255,255,250,0)');
          ctx.fillStyle = spot;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
          ctx.globalCompositeOperation = 'source-over';
        }

        return canvas.toDataURL('image/jpeg', 0.92);
      },
      {
        src: templateDataUrl,
        clears: Object.values(CLEAR),
        runs: textRuns(holder, testDate),
        glare: options.glare ?? false,
      },
    );
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, Buffer.from(jpegDataUrl.split(',')[1], 'base64'));
    return outFile;
  } finally {
    await page.close();
  }
}

/**
 * `renderIdCardImage` in a throwaway browser context, so the drawing page isn't recorded as a
 * second video of the test. Returns the saved JPEG's path.
 */
export async function drawIdCard(
  browser: Browser,
  holder: IdCardHolder,
  outFile: string,
  options: IdCardImageOptions = {},
): Promise<string> {
  const context = await browser.newContext();
  try {
    return await renderIdCardImage(context, holder, outFile, new Date(), options);
  } finally {
    await context.close();
  }
}

/** `drawIdCard` into the running test's output folder, as idCard-[<label>-]<ID number>.jpeg. */
export function drawCardForTest(
  browser: Browser,
  holder: IdCardHolder,
  options: IdCardImageOptions & { label?: string } = {},
): Promise<string> {
  const { label, ...imageOptions } = options;
  const name = ['idCard', label, holder.idNumber].filter(Boolean).join('-');
  return drawIdCard(browser, holder, test.info().outputPath(`${name}.jpeg`), imageOptions);
}
