# PlayGate — Implementation Plan & Phases

A complete blueprint for building **Approach 1**: a lightweight, zero-cost Windows desktop app (`.exe`) that gates access to your digital files (journals, practical code, etc.) behind an **Email + Activation Key** login, permanently **locked to one PC per key**.

---

## 1. Key Architectural Decisions & Fixes

1. **No files bundled inside the `.exe`:**
   - Do **not** use `PyInstaller --add-data` to pack your content into the executable (anyone can extract it with 7-Zip/PyInstxtractor).
   - Your files are zipped and encrypted locally into `bundle.enc`, stored on **Google Drive**, and downloaded/decrypted **only after** the backend validates the key and device fingerprint.
2. **No secrets in the client:**
   - The `DECRYPT_KEY` lives only in your **Google Apps Script** backend and is returned to the client in memory only after a valid, device-matched login.
3. **Windows 11–safe hardware fingerprinting:**
   - Instead of `wmic` (deprecated/removed in newer Windows 11 builds), use PowerShell (`Get-CimInstance Win32_ComputerSystemProduct`) + Windows Registry (`HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid`), hashed with SHA-256.
4. **Why not fork `Project-Lightning` or use a password-protected `.zip`?**
   - `LightnigFast/Project-Lightning` is **All Rights Reserved (proprietary)** on GitHub and is a heavy Electron/Node.js/C# game manager — legally restricted and far more complex than building a ~300-line purpose-built app.
   - A standard `.zip` (even AES-256) cannot check hardware IDs; anyone with the password can open it on any PC.

---

## 2. Tech Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Language** | Python 3.11+ | Client & local encryption tooling |
| **Desktop GUI** | `customtkinter` (or built-in `tkinter`) | Login screen, folder picker, status messages |
| **HTTP Client** | `requests` | Calls the Google Apps Script Web App API |
| **Encryption** | `cryptography` (Fernet / AES) | Encrypts `bundle.enc` locally and decrypts on the buyer's PC |
| **Fingerprinting** | `winreg` + `subprocess` (PowerShell) + `hashlib` | Generates a consistent SHA-256 `device_hash` per Windows PC |
| **Packager** | `Nuitka` *(recommended)* or `PyInstaller` | Compiles Python into a single Windows `.exe` |
| **Backend API** | Google Apps Script (Web App) | Key validation, device-lock enforcement, key issuance emails |
| **Database** | Google Sheets | Stores `Email`, `Key`, `DeviceHash`, `Status`, `CreatedAt` |
| **File Storage** | Google Drive | Hosts the encrypted `bundle.enc` file |
| **Payments** | Manual UPI QR + Google Form / WhatsApp | Zero-fee payment collection for friend-group scale |

---

## 3. End-to-End System Flow

### Flow A: Owner Setup & Key Issuance
1. You run `tools/encrypt_bundle.py` on your PC to zip your content folder into `bundle.enc` and generate a `DECRYPT_KEY`.
2. You upload `bundle.enc` to **Google Drive** and note its `FILE_ID`.
3. You store `DECRYPT_KEY` and `FILE_ID` in your Google Apps Script configuration (`PropertiesService`).
4. A buyer pays via **UPI QR** and sends their email.
5. You run `issueKey("buyer@gmail.com")` in Apps Script → it generates a random key, appends a row (`ACTIVE`) to the Google Sheet, and emails the key to the buyer.

### Flow B: Buyer Login & File Delivery
1. Buyer opens `PlayGate.exe` and enters **Email** + **Activation Key**.
2. The app computes `device_hash = SHA256(Motherboard_UUID + MachineGuid)`.
3. The app sends `POST { email, key, device_hash }` to the Apps Script Web App URL.
4. **Backend validates against Google Sheet:**
   - Email + Key not found, or `Status != ACTIVE` → **Reject** (`Invalid key or email`).
   - `DeviceHash` is blank (first login) → **Save `device_hash` into the sheet** (locks key to this PC) → **Allow**.
   - `DeviceHash` matches → **Allow**.
   - `DeviceHash` does not match → **Reject** (`Key already bound to another PC`).
5. On success, backend reads the private `bundle.enc` from Google Drive and returns `{ ok: true, decrypt_key, bundle_b64 }` (so your Drive account/link is never exposed).
6. On first run, the app opens a folder picker and saves the destination path in `%APPDATA%\PlayGate\config.json` (with a **Change Folder** option for future runs).
7. The app decodes `bundle_b64` in `%TEMP%`/memory, decrypts and extracts the files to the chosen folder, and **immediately deletes** any temp file.
8. `decrypt_key` is discarded from memory when the app closes; nothing sensitive is cached locally.

---

## 4. Phased Implementation Plan

### Phase 1: Workspace Setup & Encryption Tooling
**Goal:** Prepare the project structure and build the owner-side script to package and encrypt your content.
- [x] Create project folders: `app/`, `backend/`, `tools/`
- [x] Create `requirements.txt` (`customtkinter`, `requests`, `cryptography`)
- [x] Build `tools/encrypt_bundle.py`:
  - Takes a source folder path
  - Zips it in memory/temp
  - Generates (or reuses) a Fernet key and writes `bundle.enc`
  - Prints the `DECRYPT_KEY` for you to copy into Apps Script
- [x] Test encrypting and decrypting a dummy folder locally

### Phase 2: Cloud Backend (Google Sheet + Apps Script + Drive)
**Goal:** Stand up the free backend that validates keys, enforces the 1-PC lock, and emails buyers.
- [x] Create a Google Sheet with columns: `Email | Key | DeviceHash | Status | CreatedAt`
- [x] Upload `bundle.enc` to Google Drive and get its `FILE_ID`
- [x] Write `backend/Code.gs` + `tools/issue_key.mjs` (Brevo + Nodemailer)
- [x] Deploy as a **Web App** (Execute as: *Me*, Who has access: *Anyone*) and save the Web App URL
- [x] Test `doPost` and key issuance end-to-end

### Phase 3: Core Client Modules
**Goal:** Build the non-UI Python modules for hardware fingerprinting, config persistence, and secure download/decryption.
- [x] `app/fingerprint.py`:
  - Read `MachineGuid` from Windows Registry (`winreg`)
  - Read Motherboard UUID via PowerShell `Get-CimInstance Win32_ComputerSystemProduct` (with graceful fallback)
  - Return `hashlib.sha256` hex digest
- [x] `app/config.py`:
  - Read/write `%APPDATA%\PlayGate\config.json` to remember the user's chosen destination folder
- [x] `app/crypto.py`:
  - Call the backend `POST` endpoint and handle network/API errors cleanly
  - Decode `bundle_b64` and decrypt in memory with `cryptography.fernet.Fernet(decrypt_key)`
  - Extract zip contents safely into the destination folder and clear buffers in `finally`

### Phase 4: Desktop GUI
**Goal:** Build a clean, user-friendly Windows interface that ties Phase 3 together.
- [x] `app/main.py` using `customtkinter` (styled after `DemoDesign` + `app/assets/play gate logo.png`):
  - **Screen 1 (Login):** Email input, Activation Key input, Activate button, inline error banner
  - **Screen 2 (Delivery / Settings):** Shows saved destination folder, **Change Folder** button, **Extract Files** button, progress indicator, **Sign Out**
  - Run network + decryption work in a background thread so the UI doesn't freeze

### Phase 5: Packaging, Testing & Launch
**Goal:** Compile to a single `.exe` and verify security and edge cases before sharing.
- [x] Build `PlayGate.exe` on Windows using `tools/build_exe.ps1` (PyInstaller `--onefile --windowed` + `tools/make_icon.py`, with `-Nuitka` option available)
- [ ] **Verification Tests:**
  - [ ] Fresh login in `dist\PlayGate.exe` binds `DeviceHash` in the Google Sheet and extracts files
  - [ ] Repeat login on the **same PC** succeeds
  - [x] Login with the same key and a **different `device_hash`** is rejected (verified in Phase 3)
  - [x] `%TEMP%` contains no leftover `bundle.enc` or decrypted archive after extraction (decryption runs in memory)
  - [x] Decompile/inspect check: confirmed neither `ADMIN_SECRET`, `SMTP_PASS`, nor content files exist inside `dist\PlayGate.exe`
- [ ] Set up your UPI QR code + payment confirmation workflow and test `issue_key.mjs` end-to-end
