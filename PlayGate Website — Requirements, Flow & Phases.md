# PlayGate Website — Requirements, Flow & Phases

A zero-cost, static website (hosted free on **GitHub Pages / Cloudflare Pages / Vercel**) built on top of `DemoDesign`'s theme and **connected directly to your existing PlayGate backend** (`backend/Code.gs`, Google Sheets, and `tools/issue_key.mjs`).

---

## 1. Architecture & Backend Connection (Not Standalone)

The website is **not** a separate system — it shares the exact same backend as `PlayGate.exe`:

| Layer | Existing Piece | Website Connection |
| :--- | :--- | :--- |
| **Frontend** | Adapted from `DemoDesign/` (`#7541B8` purple theme + `play gate logo.png`) | Static HTML/CSS/JS with Download, UPI Checkout, and Order Status sections |
| **API** | `backend/Code.gs` (Google Apps Script Web App) | Add `action: "create_order"` and `action: "order_status"` alongside `activate` & `issue` |
| **Database** | Google Sheet (`PlayGate Keys`) | Keep `Keys` tab; add an **`Orders`** tab (`OrderID \| Email \| UTR \| Amount \| Status \| CreatedAt`) |
| **Emailer** | `tools/issue_key.mjs` (Brevo + Nodemailer) | Used after you verify the UPI UTR to register the key in `Keys` & email the buyer |
| **Binary Host** | `dist/PlayGate.exe` | Uploaded to **GitHub Releases** (free) and linked from the website's Download button |

---

## 2. Actual Requirements

### Functional Requirements
1. **Hero & Product Preview (from `DemoDesign`)**
   - Showcases PlayGate branding (`play gate logo.png`), what the package includes, system requirements (Windows 10/11 64-bit), and a clear **1-PC License** notice.
2. **Software Download (`PlayGate.exe`)**
   - Direct download button pointing to your hosted `PlayGate.exe` (GitHub Releases).
   - Displays version, file size (`~26 MB`), SHA-256 checksum, and a brief note for Windows SmartScreen (*"More info → Run anyway"*).
3. **Free UPI Payment & Order Submission**
   - Displays your **UPI QR code image**, UPI ID (with one-click copy), and exact price.
   - Checkout form fields:
     - **Email** (real-time format validation — must match the email the buyer will use in `PlayGate.exe`)
     - **UPI Transaction / UTR ID** (12-digit alphanumeric/numeric reference from their UPI app)
     - **Buyer Name** (optional)
   - Submits `POST { action: "create_order", email, utr, name }` to `APPS_SCRIPT_URL`.
4. **Order Status Check**
   - Lets a buyer check their order (`PENDING` vs `APPROVED`) using `Email + UTR` without messaging you.
5. **Owner Verification & Key Issuance**
   - You check your UPI app for the matching UTR → mark the order `APPROVED` in the `Orders` tab → run `node tools/issue_key.mjs buyer@gmail.com` to add the key to `Keys` and email it via Brevo.

### Security & Non-Functional Requirements
- **Zero secrets in website code:** `DECRYPT_KEY`, `ADMIN_SECRET`, `DRIVE_FILE_ID`, and `SMTP_PASS` must **never** appear in website HTML/JS.
- **Duplicate UTR protection:** `Code.gs` must reject a `create_order` request if that `UTR` already exists in the `Orders` tab (prevents reusing one payment screenshot/UTR for multiple keys).
- **Concurrency safety:** `Code.gs` uses `LockService.getScriptLock()` for all sheet writes.
- **Basic anti-spam:** Honeypot hidden field + client-side validation + email/UTR format checks in `Code.gs`.
- **Zero hosting cost:** 100% static frontend + free Google Apps Script + free GitHub Releases.

---

## 3. End-to-End Connected Flow

1. **Browse & Download:** Buyer visits your website → reads package details → clicks **Download PlayGate.exe** (downloads from GitHub Releases).
2. **Pay via UPI:** Buyer scans your **UPI QR code** on the website and completes payment in GPay/PhonePe/Paytm.
3. **Submit Order:** Buyer enters their **Email** + **12-digit UPI UTR** on the website and clicks **Submit Payment**.
4. **Backend Logs Order:** Website sends `POST { action: "create_order", email, utr }` → `Code.gs` checks for duplicate UTR → saves a `PENDING` row in the `Orders` tab → returns an `OrderID` confirmation.
5. **Verify & Issue Key (You):** You verify the UTR in your UPI app → run `node tools/issue_key.mjs buyer@gmail.com` → `Code.gs` writes `ACTIVE` key to `Keys` tab and **Brevo/Nodemailer** emails the activation key to the buyer.
6. **Activate & Extract:** Buyer opens `PlayGate.exe` → enters Email + Key → `Code.gs` (`action: "activate"`) binds their PC's `DeviceHash` and streams `bundle_b64` → `PlayGate.exe` extracts files into their chosen folder.

---

## 4. Phased Implementation Plan

### Phase W1: Backend Order Support (`backend/Code.gs` + Google Sheet)
- [ ] Add **`Orders`** tab to your Google Sheet: `OrderID | Email | UTR | Name | Status | CreatedAt`
- [ ] Update `backend/Code.gs`:
  - Add `handleCreateOrder_(body)` with `LockService`, email/UTR validation, and duplicate-UTR rejection
  - Add `handleOrderStatus_(body)` to return `PENDING` / `APPROVED` / `REJECTED`
- [ ] Re-deploy Apps Script Web App (**Manage deployments → Edit → New version**)
- [ ] Test `create_order` and duplicate-UTR rejection from PowerShell

### Phase W2: Website Structure & UI (`web/` from `DemoDesign`)
- [ ] Create `web/` folder reusing `DemoDesign`'s `#7541B8` purple theme and `app/assets/play gate logo.png`
- [ ] Build sections in `web/index.html` & `web/style.css`:
  - **Header / Nav:** Logo + quick links (`Features`, `Download`, `Buy Now`, `Order Status`)
  - **Hero & Preview:** Product overview, 1-PC license badge, system requirements
  - **Download Section:** `PlayGate.exe` download button, version, size, SHA-256, SmartScreen guide
  - **Payment Section:** Your UPI QR image, copyable UPI ID, price, and Email + UTR submission form
  - **Order Status Section:** Check status by Email + UTR

### Phase W3: Connect Website to Apps Script (`web/app.js`)
- [ ] Wire checkout form `fetch(APPS_SCRIPT_URL, { method: "POST", ... })` (note: use `Content-Type: text/plain` or standard JSON supported by Apps Script CORS)
- [ ] Add real-time email & UTR validation, loading spinner, and clear success/error states
- [ ] Wire Order Status lookup to `action: "order_status"`
- [ ] *(Optional)* Update `tools/issue_key.mjs` so passing `--order <ORDER_ID>` also marks that row `APPROVED` in the `Orders` tab

### Phase W4: Host Binary, Deploy Site & End-to-End Test
- [ ] Upload `dist/PlayGate.exe` to **GitHub Releases** (or Cloudflare R2) and set the download URL in `web/app.js`
- [ ] Deploy `web/` to **GitHub Pages / Cloudflare Pages / Vercel** (HTTPS)
- [ ] End-to-end test:
  - [ ] Download `PlayGate.exe` from the live website
  - [ ] Submit a test order + verify duplicate UTR is blocked
  - [ ] Issue key via `tools/issue_key.mjs` and activate inside `PlayGate.exe`
