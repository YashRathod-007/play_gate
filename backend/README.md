# PlayGate Phase 2 — Cloud Backend & Nodemailer Setup

## 1. Create the Google Sheet

1. Create a new Google Sheet named **PlayGate Keys**.
2. Rename the bottom tab to **`Keys`**.
3. Set Row 1 headers exactly:
   `Email` | `Key` | `DeviceHash` | `Status` | `CreatedAt`

## 2. Upload `bundle.enc` to Google Drive (Keep It Private)

1. Encrypt your files using Phase 1 (keep `bundle.enc` under **35 MB**):
   ```powershell
   .\.venv\Scripts\python.exe tools\encrypt_bundle.py <your_content_folder> -o bundle.enc
   ```
   Copy the printed **`DECRYPT_KEY`**.
2. Upload `bundle.enc` to Google Drive.
3. **Keep sharing as Restricted (Private)** — do **not** make it "Anyone with the link". `Code.gs` reads it using your own Drive permissions and streams it directly so your Drive account and file ID are never exposed.
4. Open the file's details/URL (`https://drive.google.com/file/d/<DRIVE_FILE_ID>/view`) and copy `<DRIVE_FILE_ID>`.

## 3. Deploy `backend/Code.gs`

1. In your Google Sheet, open **Extensions → Apps Script**.
2. Replace `Code.gs` with the contents of `backend/Code.gs`.
3. Open **Project Settings** (gear icon) → **Script Properties** → **Add script property** for these 3 keys:
   - `DECRYPT_KEY`: the key from `encrypt_bundle.py`
   - `DRIVE_FILE_ID`: your `bundle.enc` Google Drive file ID
   - `ADMIN_SECRET`: a long random secret string (e.g. `pg_admin_9f8e7d6c5b4a`)
4. Click **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Authorize when prompted and copy the **Web App URL** (`https://script.google.com/macros/s/.../exec`).

## 4. Configure Nodemailer (`tools/issue_key.mjs`)

1. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. In your Google Account (**Security → 2-Step Verification → App passwords**), generate a 16-character App Password for Mail.
3. Fill in `.env` with `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `APPS_SCRIPT_URL`, and `ADMIN_SECRET`.
4. Issue and email a key to a buyer:
   ```powershell
   node tools/issue_key.mjs buyer@gmail.com
   ```

## 5. Test `doPost` from PowerShell

Replace `$url`, `$email`, and `$key` with your test values:

```powershell
$url = "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"

# 1) First activation (binds to pc-1)
Invoke-RestMethod -Method Post -Uri $url -ContentType "application/json" -Body '{"email":"buyer@gmail.com","key":"PG-XXXX-XXXX-XXXX","device_hash":"pc-1"}'

# 2) Repeat on same PC (allowed)
Invoke-RestMethod -Method Post -Uri $url -ContentType "application/json" -Body '{"email":"buyer@gmail.com","key":"PG-XXXX-XXXX-XXXX","device_hash":"pc-1"}'

# 3) Different PC (rejected)
Invoke-RestMethod -Method Post -Uri $url -ContentType "application/json" -Body '{"email":"buyer@gmail.com","key":"PG-XXXX-XXXX-XXXX","device_hash":"pc-2"}'
```
