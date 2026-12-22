# web-register-loan

ชุดทดสอบอัตโนมัติ (Playwright + TypeScript) สำหรับขั้นตอนสมัครสินเชื่อผ่านเว็บ "บุญเติม เงินพร้อมใช้"
บนสภาพแวดล้อม **SIT** รันบนอุปกรณ์มือถือจำลอง (Pixel 5 / Mobile Chrome) มี 2 เว็บ

- **EasyCash** (`app-sit.boontermeasycash.com`): กลุ่ม moih, ddpm, subdistrict, rpho, rpho_other, fda
- **Smart อสม.** (`smartosm-sit.boontermeasycash.com`): กลุ่ม osm ใช้หน้าจอคนละชุด สคริปต์เลือกให้เองตามกลุ่ม

## เทสที่มี

กลุ่มละ 110 เคส (osm 120 เพราะ Confirm Debit ทดสอบ 2 สินเชื่อ) บางเคสข้ามเองถ้าไม่ใช่ของกลุ่มนั้นหรือข้อมูลไม่ครบ

| ไฟล์ | เคสต่อกลุ่ม | ทดสอบอะไร |
|---|---|---|
| [tests/register.spec.ts](tests/register.spec.ts) | 2 | เปิดหน้าลงทะเบียน และสมัคร **เงินสดสุขใจ (แฮปปี้ทวีคูณ)** แล้วผู้ค้ำยืนยันต่อ |
| [tests/apply.spec.ts](tests/apply.spec.ts) | 6 | สมัครสินเชื่ออื่นอีก 6 แบบ (ตารางถัดไป) |
| [tests/noPassbook.spec.ts](tests/noPassbook.spec.ts) | 1 | สมัครเงินสดสุขใจโดยไม่แนบหน้าสมุดบัญชี แล้วผู้ค้ำยืนยันต่อ |
| [tests/referral.spec.ts](tests/referral.spec.ts) | 6 | สมัครเงินสดสุขใจ เลือก "รู้จักสินเชื่อจากช่องทางไหน" ทีละตัวเลือก (หน้าจอของ EasyCash) |
| [tests/osmApply.spec.ts](tests/osmApply.spec.ts) | 1 | สมัคร Smart อสม. ด้วยข้อมูลสุ่ม หรือข้อมูลจริงจาก `test-data/osm-apply.json` (เฉพาะ osm) |
| [tests/guarantorConsent.spec.ts](tests/guarantorConsent.spec.ts) | 1 | ผู้ค้ำยืนยันการค้ำประกันอย่างเดียว (ต้องมีสัญญารออยู่) |
| [tests/kyc.spec.ts](tests/kyc.spec.ts) | 33 | แนบรูปชัด/ไม่ชัด/คนละคน แล้วดูผล KYC ใน AMLO |
| [tests/returnDocuments.spec.ts](tests/returnDocuments.spec.ts) | 35 | แนบเอกสารเพิ่มหลังทีม CP ตีกลับ ([รายละเอียด](docs/return-documents-testcases.md)) |
| [tests/confirmDebit.spec.ts](tests/confirmDebit.spec.ts) | 10 (osm 20) | Confirm Debit หลายธนาคาร ([รายละเอียด](docs/confirm-debit-test-summary.md)) |
| [tests/accidentInsurance.spec.ts](tests/accidentInsurance.spec.ts) | 15 | **ประกันอุบัติเหตุฟรี** (CR IT-SV-20260925-03, TQM) ใช้กับกลุ่ม ddpm / moih |

สินเชื่อใน `tests/apply.spec.ts` (ขั้นตอนของเว็บ EasyCash)

| Tag | สินเชื่อ | ขั้นตอนที่ต่างจากเงินสดสุขใจ |
|---|---|---|
| `@kasetSukjai` | เกษตรสุขใจ | เหมือนเงินสดสุขใจ และผู้ค้ำยืนยันต่อทันที |
| `@carTitleLoan` | ทะเบียนรถแลกเงิน | หน้าภาระหนี้ → ฟอร์มมีข้อมูลรถ → เอกสารหลายช่วง (เอกสารประกอบ รูปรถ และยินยอมครอบครองรถ) → ประกัน |
| `@landTitleLoan` | โฉนดแลกเงิน | หน้ายินยอมของตัวเอง → หน้าภาระหนี้ → ฟอร์มมีข้อมูลโฉนด (เลขโฉนดสุ่มใหม่ทุกครั้ง) ไม่มีประกัน วงเงินเริ่ม 30,000 บาท |
| `@mobileInstallment` | มือถือผ่อนสินค้า | เลือกมือถือก่อนกรอกใบสมัคร (moih ใช้ Galaxy A17 กลุ่มอื่นใช้รุ่นแรก) ระยะผ่อนใช้ตัวเลือกแรกที่ระบบมี ไม่มีประกัน |
| `@applianceLoan` | เครื่องใช้ไฟฟ้า | เลือกสินค้าก่อนกรอกใบสมัคร ผู้สมัครคือ "เอคือ อาศิระกุล" ไม่มีประกัน |
| `@mobileTanjai` | มือถือทันใจ | สมัครก่อน แล้วหน้าผลให้กด "เลือกสินค้า" → "ยืนยันรายการ" จึงขึ้น "สมัครสินเชื่อ สำเร็จ" ไม่มีประกัน |

## ติดตั้ง

```bash
npm install
npx playwright install chromium
cp .env.example .env     # แล้วกรอกค่าตามหัวข้อถัดไป
```

## ตั้งค่า `.env`

URL แยกตาม **กลุ่มสินเชื่อ** (ตัว URL รวม path ของกลุ่มไว้แล้ว):

```
BASE_URL_MOIH=https://app-sit.boontermeasycash.com:8443/register/moih
BASE_URL_OSM=...
```

กลุ่ม osm ต้องมี `BASE_URL_OSM` เพื่อให้เลือกกลุ่มได้ แต่การสมัครเปิดเว็บ Smart อสม. จาก URL ที่กำหนดใน [pages/osmApplyPage.ts](pages/osmApplyPage.ts) (เปลี่ยนได้ด้วย `OSM_URL`)

ตัวแปร `LOAN_GROUP` (`moih` / `osm` / `subdistrict` / `ddpm` / `rpho` / `rpho_other` / `fda`) เป็นตัวเลือกว่าใช้ `BASE_URL_<กลุ่ม>` ตัวไหน ถ้าไม่ตั้งจะใช้ `BASE_URL` และถ้าไม่มีอีกจะใช้ค่า default ของ moih
ถ้าพิมพ์ชื่อกลุ่มผิด หรือกลุ่มนั้นยังไม่มี `BASE_URL_<กลุ่ม>` ใน `.env` เทสจะหยุดทันทีพร้อมบอกชื่อกลุ่มที่ใช้ได้
การเลือกทำใน [utils/loan/loanGroup.ts](utils/loan/loanGroup.ts) เพิ่มกลุ่มใหม่ได้โดยเพิ่ม `BASE_URL_<ชื่อ>` ใน `.env`

ค่าอื่นที่ใช้เฉพาะบางเทส (ไม่ commit)

| ตัวแปร | ใช้กับ |
|---|---|
| `BO_URL`, `BO_USERNAME`, `BO_PASSWORD` | แนบเอกสารหลังตีกลับ (ไม่ตั้งบัญชี เคสจะถูกข้าม) |
| `LOAN_API_USER`, `LOAN_API_KEY`, `LOAN_CANCEL_URL` | ยกเลิกสัญญาของเคส Confirm Debit ที่ใช้เลขบัตรกำหนดเอง (TC_005, TC_009) |
| `BEWALLET_UAT_TOOLS_URL` | หน้าสร้างสมาชิก BeWallet มีค่าเริ่มต้นแล้ว ตั้งเมื่อต้องการเปลี่ยน |
| `CONFIRM_DEBIT_RESULT_URL`, `CONFIRM_DEBIT_RESULT_TOKEN` | อ่านรายการ Confirm Debit ที่ส่งธนาคาร **ยังไม่มี URL จากทีมพัฒนา** |

## คำสั่งรันเทส

| คำสั่ง | ความหมาย |
|---|---|
| `npm run loan -- <กลุ่ม> [tag]` | คำสั่งกลาง รันกลุ่มใดก็ได้ เช่น `npm run loan -- moih smoke`, `npm run loan -- moih,osm apply`, `npm run loan -- all confirm-debit` (รันทีละกลุ่ม) |
| `npm run test:moih` | เทสทั้งหมดของกลุ่ม moih |
| `npm run test:<กลุ่ม>` (osm / ddpm / subdistrict / rpho / rpho_other / fda) | เทสทั้งหมดของกลุ่มนั้น |
| `npm run test:register:<กลุ่ม>` (moih / osm / ddpm / rpho / rpho_other / fda) | เฉพาะเงินสดสุขใจ + เปิดหน้าลงทะเบียน |
| `npm run test:mobile:moih` | เฉพาะมือถือผ่อนสินค้า (moih) |
| `npm run test:tanjai:moih` | เฉพาะมือถือทันใจ (moih) |
| `npm run test:kaset:moih` / `test:car:moih` / `test:land:moih` | เฉพาะเกษตรสุขใจ / ทะเบียนรถแลกเงิน / โฉนดแลกเงิน (moih) |
| `npm run test:appliance:moih` / `test:referral:moih` | เฉพาะเครื่องใช้ไฟฟ้า / ช่องทางที่รู้จักสินเชื่อ (moih) |
| `npm run test:apply:osm` / `test:apply:osm:form` | สมัคร Smart อสม. ด้วยข้อมูลสุ่ม / ด้วยข้อมูลใน `test-data/osm-apply.json` |
| `npm run test:no-passbook:<กลุ่ม>` | สมัครโดยไม่แนบหน้าสมุดบัญชี |
| `npm run test:guarantor:<กลุ่ม>` (moih / ddpm / rpho / rpho_other / fda) | ผู้ค้ำยืนยันอย่างเดียว |
| `npm run test:kyc:<กลุ่ม>` (rpho / rpho_other / fda) | ตรวจรูป KYC กลุ่มอื่นใช้ `npm run loan -- <กลุ่ม> kyc` |
| `npm run test:confirm-debit:<กลุ่ม>` | Confirm Debit ของกลุ่มนั้น |
| `npm run test:return:<กลุ่ม>` | แนบเอกสารหลังตีกลับของกลุ่มนั้น |
| `npm run test:accident:ddpm` / `test:accident:moih` | เฉพาะประกันอุบัติเหตุฟรี (อปพร. / กรมปกครอง) |
| `npm test` | เทสทั้งหมดของกลุ่มใน `LOAN_GROUP` (ไม่ตั้ง = moih) |
| `npm run test:headed` | เปิดเบราว์เซอร์ให้เห็นระหว่างรัน |
| `npm run report` | เปิดรายงาน HTML |
| `npm run clean` | **ลบ** รายงานและหลักฐานเดิม (`playwright-report`, `test-results`, `test-reports`) |
| `npm run check` | ตรวจโค้ด (TypeScript + ESLint) โดยไม่รันเทส ใช้ก่อน commit |
| `npm run format -- <ไฟล์>` | จัดรูปแบบไฟล์ที่ระบุด้วย Prettier |

ตัวอย่างรันเทสเดียวแบบเห็นหน้าจอ: `npm run loan -- moih mobileInstallment --headed`
(คำสั่ง `test:*` ที่ระบุกลุ่มตั้งตัวแปรนำหน้าแบบ macOS/Linux บน Windows ให้ใช้ `npm run loan` แทน)

ตัวเลือกเพิ่ม: ใส่ `VIDEO=on` นำหน้าเพื่ออัดวิดีโอทุกเคส และ `--workers=1` เพื่อรันทีละเคส (ปกติรันพร้อมกัน 3 เคส)

### Tag

| tag | เคส |
|---|---|
| `@smoke` | เปิดหน้าลงทะเบียน + สมัครเงินสดสุขใจ 1 เคส ใช้ตรวจเร็ว (2 เคส) |
| `@apply` | สมัครสินเชื่อทุกแบบ รวมไม่แนบสมุดบัญชีและช่องทางที่รู้จัก (15 เคส) |
| `@kasetSukjai`, `@carTitleLoan`, ... | สมัครสินเชื่อนั้นอย่างเดียว (ชื่อตาม `utils/loan/catalog.ts`) |
| `@confirm-debit` / `@return-docs` / `@kyc` / `@guarantor` / `@insurance` | Confirm Debit / แนบเอกสารหลังตีกลับ / ตรวจรูป KYC / ผู้ค้ำยืนยัน / ประกันอุบัติเหตุฟรี |

## ข้อมูลทดสอบ

ข้อมูลผู้สมัครอยู่ที่ [utils/loan/testData.ts](utils/loan/testData.ts) ส่วนที่ต่างกันตามสินเชื่อและกลุ่มอยู่ที่ [utils/loan/catalog.ts](utils/loan/catalog.ts)

- **ผู้สมัคร:** ชื่อ = ชื่อสินเชื่อ (`applicantName` ใน catalog.ts) นามสกุล = "ทดสอบ" เช่น "แฮปปี้ทวีคูณ ทดสอบ" ยกเว้นเครื่องใช้ไฟฟ้าที่ใช้ "เอคือ อาศิระกุล"
- **เลขบัตรประชาชน:** สุ่มใหม่ทุกครั้งที่รัน (ผ่าน checksum ฝั่งหน้าเว็บ) จาก [utils/loan/generateThaiId.ts](utils/loan/generateThaiId.ts) ยกเว้น Confirm Debit TC_005 และ TC_009 ที่ใช้เลขกำหนดเอง
- **รูปบัตร:** เคสที่ระบบอ่านบัตร (OCR) จะวาดเลขบัตรและชื่อของผู้สมัครลงบนรูปบัตรให้เอง
- **บัญชีรับเงิน:** เว็บ EasyCash สุ่มธนาคารจากตัวเลือกในฟอร์ม (กรุงไทย 10 หลัก, ธ.ก.ส. 12 หลัก) ส่วน Smart อสม. ใช้ ธ.ก.ส. เสมอ ธนาคารที่ใช้ดูได้ในรายงาน HTML
- **เบอร์โทร / รหัสหลังบัตร / รายได้ / ที่อยู่ / ผู้อ้างอิง:** แก้ได้ในไฟล์เดียวกัน
- **รูปเอกสาร:** [utils/images/](utils/images/) (`id-card-male.jpeg`, `selfie-male.png`, `supporting-document.png`)
- ฟังก์ชัน `getPersonalInfo(product)` และ `getLoanTestData(product)` คืน `null` ถ้าข้อมูลผู้สมัครไม่ครบ เทสจะ skip เอง
- **ข้อมูลจริงของ อสม.:** คัดลอก `test-data/osm-apply.example.json` เป็น `test-data/osm-apply.json` แล้วกรอก (ไฟล์นี้ไม่ขึ้น git และเลขบัตรสมัครบน SIT ได้ครั้งเดียว)

**เพิ่มสินเชื่อใหม่:** เพิ่ม 1 รายการใน `PRODUCTS` ของ [utils/loan/catalog.ts](utils/loan/catalog.ts) (ชื่อ วงเงิน เมนู ขั้นตอนพิเศษ และ `applyCase`) เคสสมัครจะถูกสร้างใน `tests/apply.spec.ts` ให้เอง ถ้าหน้าจอต่างจากที่มีอยู่ ต้องเขียนโฟลว์เพิ่ม

**เขียนเคสใหม่ที่ต้องสมัครก่อน:** เรียก `applyLoan(page, '<สินเชื่อ>', getLoanTestData('<สินเชื่อ>')!)` จาก [utils/loan/products.ts](utils/loan/products.ts) ใช้ได้ทุกกลุ่มรวม อสม. ไม่ต้องแยกเอง

## โครงสร้างโปรเจกต์

```
tests/                    เคสทดสอบ (รายการอยู่ด้านบน)
api/                      เรียก API โดยตรง ไม่ผ่านหน้าเว็บ (ไฟล์ละ 1 API)
  cancelContract.ts         ยกเลิกสัญญาทดสอบ (loan_cancel.php)
pages/                    Page Object ของแต่ละหน้า
  basePage.ts               ส่วนที่ทุกหน้าใช้ร่วมกัน
  osmApplyPage.ts / osmGuarantorPage.ts   หน้าของเว็บ Smart อสม. (ผู้กู้ / ผู้ค้ำ)
  returnedDocumentsPage.ts / backOfficePage.ts   พอร์ทัลแนบเอกสารเพิ่ม / BO
  bewalletUatToolsPage.ts   หน้าสร้างสมาชิก BeWallet
  (ที่เหลือคือหน้าของเว็บ EasyCash)
utils/loan/               ข้อมูลทดสอบและโฟลว์
  catalog.ts                ตารางกลางของสินเชื่อทุกตัว และกลุ่มที่ใช้หน้าจอต่างจากปกติ
  products.ts               applyLoan: จุดเริ่มสมัครจุดเดียว เลือกโฟลว์ตามกลุ่มและสินเชื่อ
  loanGroup.ts              เลือกกลุ่มและ URL จาก LOAN_GROUP
  applyFlow.ts              โฟลว์ EasyCash (เงินสดสุขใจ / เกษตรสุขใจ / ทะเบียนรถ / โฉนด)
  storefrontFlow.ts         โฟลว์ EasyCash แบบหน้าร้าน (มือถือ / เครื่องใช้ไฟฟ้า / มือถือทันใจ)
  osmApplyFlow.ts           โฟลว์ของเว็บ Smart อสม. ทุกสินเชื่อ และผู้ค้ำของ อสม.
  guaranteeFlow.ts          ผู้ค้ำยืนยันบน EasyCash
  returnFlow.ts             สมัคร → BO ตีกลับ → อ่านผลใน BO
  applicantCard.ts / idCardImage.ts   วาดข้อมูลผู้สมัครลงรูปบัตร
utils/images/             รูปสำหรับอัปโหลด (kyc/ = รูปของเคสที่ต้องไม่ผ่าน)
scripts/run-loan.js       คำสั่ง npm run loan
docs/                     เงื่อนไขและสรุปผลทดสอบ
playwright.config.ts      timeout 120 วินาที (บางเคสตั้งนานกว่า), 3 workers, ไม่รันซ้ำเองเมื่อล้ม,
                          เก็บวิดีโอและ trace เฉพาะเคสที่ล้ม, ปฏิเสธสิทธิ์กล้อง
```

## ข้อควรรู้

- **OTP บน SIT เป็นรหัสจำลอง `123456` ไม่มี SMS OTP ส่งจริง** ทุกเคสจึงใช้เบอร์ทดสอบเดียวกันได้ ส่วนการตีกลับเอกสารจาก BO ส่ง SMS แจ้งลูกค้าทุกครั้ง
- **สร้างใบสมัครจริงบน SIT** ทุกครั้งที่รัน ใบสมัครทดสอบจะสะสมเพิ่มขึ้น และเลขบัตรหนึ่งเลขสมัครได้ครั้งเดียวจนกว่าจะยกเลิกสัญญา ห้ามชี้ URL ไป production
- **กล้อง:** เทสตั้งใจไม่ให้สิทธิ์กล้อง (`--deny-permission-prompts` ใน config) เพราะแอปมีหน้าถ่ายภาพสดที่ต้องถูกปฏิเสธก่อน จึงจะเข้าหน้าเลือกรูปจากเครื่องได้ ถ้าไม่ปฏิเสธ โหมด headed จะค้างรอผู้ใช้กดสิทธิ์
- **อัปโหลดเอกสาร:** ช่องแรกใช้รูปบัตร ช่องสองรูปเซลฟี่ ที่เหลือใช้ `supporting-document.png` นับว่าสำเร็จเมื่อเห็นปุ่ม "เปลี่ยนรูปภาพ" ถ้าถูกปฏิเสธจะแนบรูปเดิมซ้ำ รวมไม่เกิน 3 ครั้งต่อช่อง
- **เทสค้างหรือล้ม:** เปิด `npm run report` หรือดูวิดีโอ, `trace.zip` และ `error-context.md` ใน `test-results/` ว่ามีหน้าหรือช่องใหม่ที่ยังไม่ถูกกรอกหรือไม่ SIT ตอบ 502 หรือช้าเป็นบางช่วง ให้รันเคสนั้นซ้ำทีละเคสก่อนสรุปว่าเป็นบั๊ก
- **ผลรันสมัครสินเชื่อล่าสุด (22/12/2026):** moih 9 เคส และ osm 10 เคส (register, apply, noPassbook และ osmApply) รัน 3 รอบ ผ่าน 57 จาก 57 ใช้เวลาเฉลี่ยรอบละประมาณ 7 นาที (moih, 1 worker) และ 5 นาที (osm, 2 workers) เงินสดสุขใจของ subdistrict ผ่าน 1 เคส ส่วน ddpm, rpho, rpho_other และ fda ยังไม่ได้รันกับโค้ดชุดนี้
