# web-register-loan

ชุดทดสอบอัตโนมัติ (Playwright + TypeScript) สำหรับขั้นตอนสมัครสินเชื่อผ่านเว็บ "บุญเติม เงินพร้อมใช้"
บนสภาพแวดล้อม **SIT** (`app-sit.boontermeasycash.com`) รันบนอุปกรณ์มือถือจำลอง (Pixel 5 / Mobile Chrome)

## เทสที่มี

| ไฟล์ | เทส | ขั้นตอน |
|---|---|---|
| [tests/register.spec.ts](tests/register.spec.ts) | เปิดหน้าลงทะเบียน | หน้าโหลดสำเร็จ |
| | สมัครสินเชื่อ **แฮปปี้ทวีคูณ** | เมนู sukjai → เงื่อนไข → ตรวจสอบคุณสมบัติ → PDPA → รายละเอียดใบสมัคร → เอกสาร → ประกัน → OTP → สัญญา → ผลลัพธ์ |
| [tests/apply.spec.ts](tests/apply.spec.ts) `@kasetSukjai` | สมัครสินเชื่อ **เกษตรสุขใจ** | เหมือนแฮปปี้ทวีคูณ (เมนู kasetsukjai) |
| [tests/apply.spec.ts](tests/apply.spec.ts) `@carTitleLoan` | สมัครสินเชื่อ **ทะเบียนรถแลกเงิน** | เมนู rotleakngern → เงื่อนไข → หน้าภาระหนี้ → ฟอร์มมีข้อมูลรถ → เอกสารหลายขั้น (รวมรูปรถ 4 ด้าน, เลขตัวถัง, เลขไมล์ + consent ครอบครองรถ) → ประกัน → OTP → สัญญา |
| [tests/apply.spec.ts](tests/apply.spec.ts) `@landTitleLoan` | สมัครสินเชื่อ **โฉนดแลกเงิน** | เมนู landforcash → consent ของตัวเอง → หน้าภาระหนี้ → ฟอร์มมีข้อมูลโฉนด (เลขโฉนดสุ่มใหม่ทุกครั้ง) → เอกสาร → OTP → สัญญา (ไม่มีประกัน) |
| [tests/apply.spec.ts](tests/apply.spec.ts) `@mobileTanjai` | สมัครสินเชื่อ **มือถือทันใจ** | เมนู tgf → storefront consent → ตรวจสอบคุณสมบัติ → PDPA → รายละเอียดใบสมัคร (ไม่มีหน้าเลือกสินค้า เลือกที่ร้านภายหลัง) → เอกสาร → OTP → สัญญา → "ระบบได้รับการสมัครแล้ว" |
| [tests/apply.spec.ts](tests/apply.spec.ts) `@applianceLoan` | สมัครสินเชื่อ **เครื่องใช้ไฟฟ้า** (แบนเนอร์ bnpl) | เหมือนมือถือผ่อนสินค้า แต่เลือกสินค้าเป็นเครื่องใช้ไฟฟ้า ผู้สมัครคือ เอคือ อาศิระกุล (ไม่ทราบวัน/เดือนเกิด ระบุเฉพาะปี) |
| [tests/apply.spec.ts](tests/apply.spec.ts) `@mobileInstallment` | สมัครสินเชื่อ **มือถือผ่อนสินค้า** | storefront → ตรวจสอบคุณสมบัติ → PDPA → เลือกสินค้า (Galaxy A17, ผ่อน 24 เดือน) → รายละเอียดใบสมัคร → เอกสาร → OTP → สัญญา → ผลลัพธ์ (ไม่มีขั้นประกัน) |
| [tests/accidentInsurance.spec.ts](tests/accidentInsurance.spec.ts) | **ประกันอุบัติเหตุฟรี** (CR IT-SV-20260925-03, TQM) กลุ่ม ddpm / moih | หน้าแนะนำ → ฟอร์มข้อมูลส่วนบุคคล + สังกัด + consent (เช็กข้อความ, ไม่มีค่าเลือกไว้ก่อน, ฟอร์มว่าง, ไม่รับสิทธิ์) → OTP → หน้าสำเร็จ (`/portal/<กลุ่ม>/accident-insurance`) |

## ติดตั้ง

```bash
npm install
npx playwright install chromium
cp .env.example .env     # แล้วกรอก URL ของแต่ละกลุ่มสินเชื่อ
```

## ตั้งค่า `.env`

URL แยกตาม **กลุ่มสินเชื่อ** (ตัว URL รวม path ของกลุ่มไว้แล้ว):

```
BASE_URL_MOIH=https://app-sit.boontermeasycash.com:8443/register/moih
BASE_URL_OSM=https://app-sit.boontermeasycash.com:8443/register/osm
```

ตัวแปร `LOAN_GROUP` (`moih` / `osm` / `subdistrict` / `ddpm` / `rpho` / `rpho_other` / `fda`) เป็นตัวเลือกว่าใช้ `BASE_URL_<กลุ่ม>` ตัวไหน ถ้าไม่ตั้งจะใช้ `BASE_URL` และถ้าไม่มีอีกจะใช้ค่า default ของ moih
ถ้าพิมพ์ชื่อกลุ่มผิด หรือกลุ่มนั้นยังไม่มี `BASE_URL_<กลุ่ม>` ใน `.env` เทสจะหยุดทันทีพร้อมบอกชื่อกลุ่มที่ใช้ได้
การเลือกทำใน [utils/loan/loanGroup.ts](utils/loan/loanGroup.ts) เพิ่มกลุ่มใหม่ได้โดยเพิ่ม `BASE_URL_<ชื่อ>` ใน `.env`

## คำสั่งรันเทส

| คำสั่ง | ความหมาย |
|---|---|
| `npm run loan -- <กลุ่ม> [tag]` | คำสั่งกลาง รันกลุ่มใดก็ได้ เช่น `npm run loan -- moih smoke`, `npm run loan -- moih,osm apply`, `npm run loan -- all confirm-debit` (รันทีละกลุ่ม) |
| `npm run test:moih` | เทสทั้งหมดของกลุ่ม moih |
| `npm run test:osm` | เทสทั้งหมดของกลุ่ม osm |
| `npm run test:rpho` / `test:rpho_other` / `test:fda` | เทสทั้งหมดของกลุ่ม rpho / rpho_other / fda |
| `npm run test:register:<กลุ่ม>` (moih / osm / ddpm / rpho / rpho_other / fda) | เฉพาะแฮปปี้ทวีคูณ + เปิดหน้าลงทะเบียน |
| `npm run test:mobile:moih` | เฉพาะมือถือผ่อนสินค้า (moih) |
| `npm run test:tanjai:moih` | เฉพาะมือถือทันใจ (moih) |
| `npm run test:kaset:moih` / `test:car:moih` / `test:land:moih` | เฉพาะเกษตรสุขใจ / ทะเบียนรถแลกเงิน / โฉนดแลกเงิน (moih) |
| `npm run test:accident:ddpm` / `test:accident:moih` | เฉพาะประกันอุบัติเหตุฟรี (อปพร. / กรมปกครอง) |
| `npm test` | ทั้งหมด ใช้ `BASE_URL` / ค่า default |
| `npm run test:headed` | เปิดเบราว์เซอร์ให้เห็นระหว่างรัน |
| `npm run report` | เปิดรายงาน HTML |
| `npm run check` | ตรวจโค้ด (TypeScript + ESLint) โดยไม่รันเทส ใช้ก่อน commit |
| `npm run format -- <ไฟล์>` | จัดรูปแบบไฟล์ที่ระบุด้วย Prettier |

ตัวอย่างรันเทสเดียวแบบเห็นหน้าจอ: `npm run loan -- moih mobileInstallment --headed`
(คำสั่งตั้งตัวแปรนำหน้าแบบนี้ใช้ได้บน macOS/Linux; บน Windows ต้องใช้ `cross-env`)

### Tag

| tag | เคส |
|---|---|
| `@smoke` | เปิดหน้าลงทะเบียน + สมัครเงินสดสุขใจ 1 เคส ใช้ตรวจเร็ว |
| `@apply` | สมัครสินเชื่อทุกแบบ |
| `@kasetSukjai`, `@carTitleLoan`, ... | สมัครสินเชื่อนั้นอย่างเดียว (ชื่อตาม `utils/loan/catalog.ts`) |
| `@confirm-debit` / `@return-docs` / `@kyc` / `@guarantor` / `@insurance` | Confirm Debit / แนบเอกสารหลังตีกลับ / ตรวจรูป KYC / ผู้ค้ำยืนยัน / ประกันอุบัติเหตุฟรี |

## ข้อมูลทดสอบ

ข้อมูลผู้สมัครอยู่ที่ [utils/loan/testData.ts](utils/loan/testData.ts) ส่วนที่ต่างกันตามสินเชื่อและกลุ่มอยู่ที่ [utils/loan/catalog.ts](utils/loan/catalog.ts)

- **ผู้สมัคร:** ชื่อ = ชื่อสินเชื่อ (`applicantName` ใน catalog.ts) นามสกุล = "ทดสอบ" เช่น "แฮปปี้ทวีคูณ ทดสอบ"
- **เลขบัตรประชาชน:** สุ่มใหม่ทุกครั้งที่รัน (ผ่าน checksum ฝั่งหน้าเว็บ) จาก [utils/loan/generateThaiId.ts](utils/loan/generateThaiId.ts)
- **เบอร์โทร / รหัสหลังบัตร / รายได้ / ที่อยู่ / ผู้อ้างอิง:** แก้ได้ในไฟล์เดียวกัน
- **รูปเอกสาร:** [utils/images/](utils/images/) (`id-card-male.jpeg`, `selfie-male.png`, `supporting-document.png`)
- ฟังก์ชัน `getPersonalInfo(product)` และ `getHappyTavikoonTestData()` คืน `null` ถ้าข้อมูลผู้สมัครไม่ครบ เทสจะ skip เอง

**เพิ่มสินเชื่อใหม่:** เพิ่ม 1 รายการใน `PRODUCTS` ของ [utils/loan/catalog.ts](utils/loan/catalog.ts) (ชื่อ วงเงิน เมนู ขั้นตอนพิเศษ และ `applyCase`) เคสสมัครจะถูกสร้างใน `tests/apply.spec.ts` ให้เอง ถ้าหน้าจอต่างจากที่มีอยู่ ต้องเขียนโฟลว์เพิ่ม

**เขียนเคสใหม่ที่ต้องสมัครก่อน:** เรียก `applyLoan(page, '<สินเชื่อ>', getLoanTestData('<สินเชื่อ>')!)` จาก [utils/loan/products.ts](utils/loan/products.ts) ใช้ได้ทุกกลุ่มรวม อสม. ไม่ต้องแยกเอง

## โครงสร้างโปรเจกต์

```
tests/                  เทสของแต่ละสินเชื่อ
api/                    เรียก API โดยตรง ไม่ผ่านหน้าเว็บ (ไฟล์ละ 1 API)
  cancelContract.ts       ยกเลิกสัญญาทดสอบ (loan_cancel.php)
pages/                  Page Object ของแต่ละหน้า
  BasePage.ts             เลือก base URL ตาม LOAN_GROUP
  MobileLoanCheckPage.ts  ฟอร์มตรวจสอบคุณสมบัติของมือถือผ่อนสินค้า
  ApplicationDetailsPage.ts  ฟอร์มรายละเอียดใบสมัคร (ใช้ร่วมกันทั้งสองสินเชื่อ)
  DocumentUploadPage.ts   อัปโหลดเอกสาร
  InsurancePage.ts / OtpPage.ts / ContractPage.ts / ApplicationResultPage.ts ...
utils/loan/             ข้อมูลทดสอบ + ตัวสร้างเลขบัตร
  catalog.ts              ตารางกลางของสินเชื่อทุกตัว และกลุ่มที่ใช้หน้าจอต่างจากปกติ
  products.ts             applyLoan: จุดเริ่มสมัครจุดเดียว เลือกโฟลว์ตามกลุ่มและสินเชื่อ
  osmApplyFlow.ts         โฟลว์ของเว็บ Smart อสม.
  applyFlow.ts            โฟลว์สมัครกลาง (ใช้กับ แฮปปี้ทวีคูณ / เกษตรสุขใจ / ทะเบียนรถ / โฉนด)
  storefrontFlow.ts       โฟลว์ storefront (ใช้กับ มือถือผ่อนสินค้า / มือถือทันใจ)
utils/images/           รูปสำหรับอัปโหลด
playwright.config.ts    timeout 120 วินาที, วิดีโอเปิดตลอด, deny สิทธิ์กล้อง
```

## ข้อควรรู้

- **ส่ง SMS OTP จริง** ไปที่เบอร์ใน `primaryPhone` ทุกครั้งที่รันเทสจนถึงขั้น OTP ใช้เบอร์ที่คุณควบคุมได้เท่านั้น เทสกรอกรหัส `123456` ตามแนวทาง QA ของ SIT
- **สร้างใบสมัครจริงบน SIT** ทุกครั้งที่รัน ใบสมัครทดสอบจะสะสมเพิ่มขึ้น
- **กล้อง:** เทสตั้งใจไม่ให้สิทธิ์กล้อง (`--deny-permission-prompts` ใน config) เพราะแอปมีหน้าถ่ายภาพสดที่ต้องถูกปฏิเสธก่อน จึงจะเข้าหน้าเลือกรูปจากเครื่องได้ ถ้าไม่ปฏิเสธ โหมด headed จะค้างรอผู้ใช้กดสิทธิ์
- **อัปโหลดเอกสาร:** ช่องแรกใช้รูปบัตร ช่องสองรูปเซลฟี่ ที่เหลือรูปอื่น นับว่าสำเร็จเมื่อเห็นปุ่ม "เปลี่ยนรูปภาพ" (preview) ถ้าถูกปฏิเสธจะลองรูปอื่นในช่องเดิม
- **ขั้นหน้า consent/ฟอร์มบน SIT เปลี่ยนได้:** ถ้าเทสค้างที่ปุ่ม "ถัดไป" ไม่เปิด ให้ดูวิดีโอและ `error-context.md` ใน `test-results/` ว่ามี consent หรือฟิลด์ใหม่ที่ยังไม่ถูกกรอก
- กลุ่ม **osm** ยังใช้งานไม่ได้บน SIT: เรียก API ของกลุ่มนี้แล้วได้ 404 `No query results for model [CustomerGroup] osm` และหน้า landing `/register/osm` ว่างเปล่า script `test:osm` จึงยังรันเทสไม่ได้จนกว่าจะมีกลุ่มนี้ใน SIT
