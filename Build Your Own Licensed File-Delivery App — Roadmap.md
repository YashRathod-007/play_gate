# Build Your Own Licensed File-Delivery App — Roadmap

Dec 7, 2026

A self-build roadmap for a Windows app that gates bundled files (journal/practical code) behind a login + one-time activation key, locked to one PC, with a zero-cost backend.

## What you want

A Windows desktop app that lets you sell your own journal/practical code to classmates (friend-group scale, not public), where:

- A person must log in with an email + a paid activation key before they can get any files
- Each key works on exactly one PC (device-locked) — no sharing a key across machines
- Payment happens via a UPI QR code; after paying, the buyer gets an activation key by email
- The files themselves should not be easy to pull out of the app directly (no plain extraction, no easy decompile-and-grab)
- Everything should run at zero ongoing cost — no paid server, no subscription

## Solution overview

The design that satisfies all of this moves the real gatekeeping to a free cloud backend, and treats the desktop app as a thin, mostly empty shell:

| Piece | What it does | Tech |
| --- | --- | --- |
| Desktop app | Login screen, device fingerprinting, folder picker, calls the backend, downloads + decrypts files on success | Python + Tkinter, packaged with PyInstaller/Cython |
| Backend | Validates email + key, locks a key to one device, issues temporary download tokens, emails new keys | Google Apps Script (free) + a Google Sheet as the database |
| File storage | Holds the actual files, encrypted, never shipped inside the .exe | Google Drive (free), accessed only through the backend |
| Payment | Collects money, triggers key issuance | UPI QR code (manual) or Razorpay Payment Links (semi-automated) |

The key architectural decision: **files are not bundled into the app.** They live encrypted in the cloud and are only downloaded — briefly, then deleted locally after extraction — once the backend confirms a valid, correctly-device-locked key. This closes the biggest hole in a simpler "bundle files in the exe" design, where anyone could pull the files straight out of the installer without ever logging in.

The honest limit: no local check is unbreakable forever, but for friend-group distribution, server-side validation plus never shipping the real content client-side is enough deterrence that casual bypassing isn't realistic.

## 1. Learn the basics you'll need

- **Python fundamentals** — variables, functions, file I/O
- **Tkinter** — Python's built-in GUI library (windows, buttons, labels, text entry)
- **HTTP requests** — how a Python app can call a web URL and get JSON back (`urllib` or `requests`)

## 2. Build the GUI first (no login yet)

- Open a Tkinter window with a title
- Add two text boxes (email, key) and a button
- Get the button to print what's typed, just to confirm the UI works
- Add a second "screen" (you destroy/rebuild widgets, or use separate `Frame`s) for after login

## 3. Add the device fingerprint

- Research what uniquely identifies a Windows PC (motherboard UUID, disk serial)
- Use Python's `subprocess` module to run Windows commands like `wmic csproduct get uuid` and capture the output
- Hash that output (`hashlib.sha256`) so you get one consistent string per machine

## 4. Build the backend (Google Apps Script)

- Create a Google Sheet with columns: Email, Key, DeviceFingerprint, Status, CreatedAt
- Learn Apps Script basics (it's JavaScript running inside Google's servers, free)
- Write a `doPost(e)` function — this is what runs when your app sends it data
- Logic: look up the email+key in the sheet; if the DeviceFingerprint cell is empty, save the fingerprint there (first login); if it's filled and matches, allow; if it's filled and doesn't match, reject
- Deploy it as a **Web App** (Apps Script menu → Deploy → New deployment) to get a URL

## 5. Connect the GUI to the backend

- From your Python app, send a POST request to that URL with `{email, key, device}` as JSON
- Read back the JSON response and show success/error in your GUI

## 6. Add the folder-memory feature

- On first successful login, pop open a folder picker (`tkinter.filedialog.askdirectory`)
- Save the chosen path to a small JSON file (e.g. in `%APPDATA%`)
- On later runs, read that JSON file instead of asking again
- Add a "Change folder" button that re-opens the picker and overwrites the saved path

## 7. Add the file-copy feature

- Put your journal/practical files in a folder next to your script
- Use Python's `shutil.copy2` / `shutil.copytree` to copy them into the saved destination folder when the button is clicked

## 8. Package it as an .exe

- Install PyInstaller (`pip install pyinstaller`)
- Run it with `--onefile --windowed` and `--add-data` to bundle your files folder into the exe
- Must be run **on Windows** to produce a Windows exe

## 9. Set up key issuing

- Write one more Apps Script function that generates a random code, adds a new row to the sheet, and emails it (`MailApp.sendEmail`)
- Trigger it manually at first (run it from the Apps Script editor after you confirm a UPI payment yourself) before trying to automate it with a payment gateway webhook

## Requirements spec (for handing to a build agent)

Copy this section to brief a developer or coding agent. It states what to build, not how a specific existing app does it.

### Project summary

A Windows desktop app that gates access to a set of bundled digital files (owner's own content — journal/practical code, or similar) behind a paid login. One activation key = one buyer = one PC. Files are never shipped inside the app itself; they are fetched from a cloud backend only after login succeeds, then the local copy is deleted once extracted.

### Functional requirements

1. **Login screen**

- Fields: email, activation key
- On submit, validates against a remote backend (not a local check)
- Clear error states: invalid key, key already used on another device, network error

2. **Device lock**

- On first successful login, the app generates a fingerprint unique to that PC (e.g. hash of motherboard UUID + disk serial)
- The backend permanently associates that key with that one fingerprint
- Any later login attempt with the same key from a different fingerprint is rejected
- Support a manual reset path (owner can clear a key's device lock by hand) for legitimate PC changes

3. **Destination folder**

- On first successful login, prompt the user to choose a folder (standard OS folder picker)
- Remember that folder for all future sessions (small local settings file)
- Provide a "change folder" control to update it later

4. **File delivery**

- After login validates, request a short-lived, single-use download token/link from the backend
- Download the (encrypted) file bundle to a temp location
- Decrypt it locally using a key supplied only after validation
- Extract/copy the decrypted files into the chosen destination folder
- Delete the temporary downloaded/encrypted copy immediately after extraction
- Require a fresh login (and fresh download) each time the user wants the files again — nothing is cached locally between sessions

5. **Key issuance / payment**

- Buyer pays via a UPI QR code (or a payment link)
- Owner (or a webhook) triggers key generation on the backend
- Backend emails the activation key to the buyer's email address

### Non-functional requirements

- **Zero ongoing hosting cost** — backend and storage must run on free tiers
- **No secrets in the client** — the compiled app must not contain the decryption master key, issuing secret, or the files themselves in any extractable form
- **Small-scale trust model** — designed for distribution to a private group (friends/classmates), not the public; security needs to deter casual key-sharing and casual decompilation, not withstand a dedicated attacker
- **Single executable** — end users should be able to just download and run one .exe, no separate installs beyond the app itself

### Explicitly out of scope

- No modification of antivirus/Windows Defender settings or exclusions, by the app or its installer
- No bundling, scraping, or distribution of any third-party copyrighted content (games, software, media) — this app only delivers content the owner has the rights to distribute
- No public storefront or anonymous signup — keys are issued individually by the owner

### Suggested stack

| Layer | Choice |
| --- | --- |
| Client | Python + Tkinter, packaged with PyInstaller or Cython |
| Backend | Google Apps Script (Web App deployment) |
| Database | Google Sheet (email, key, device fingerprint, status) |
| File storage | Google Drive, accessed only through the backend, files stored encrypted |
| Payment | UPI QR code (manual) or Razorpay Payment Links (semi-automated) |
