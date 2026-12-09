/**
 * PlayGate Backend — Google Apps Script (Web App)
 *
 * Required Sheet:
 *   Tab name: "Keys"
 *   Row 1 headers: Email | Key | DeviceHash | Status | CreatedAt
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   - DECRYPT_KEY   : Fernet key printed by tools/encrypt_bundle.py
 *   - DRIVE_FILE_ID : Google Drive File ID of bundle.enc
 *   - ADMIN_SECRET  : Shared secret used by tools/issue_key.mjs
 */

const SHEET_NAME = "Keys";

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: "Empty request body." });
    }

    const body = JSON.parse(e.postData.contents);
    const action = (body.action || "activate").toString().trim().toLowerCase();
    const props = PropertiesService.getScriptProperties();

    if (action === "issue") {
      return handleIssue_(body, props);
    }
    if (action === "activate") {
      return handleActivate_(body, props);
    }

    return jsonResponse_({ ok: false, error: "Unknown action." });
  } catch (err) {
    return jsonResponse_({ ok: false, error: "Server error: " + err.message });
  } finally {
    lock.releaseLock();
  }
}

function handleActivate_(body, props) {
  const email = (body.email || "").toString().trim().toLowerCase();
  const key = (body.key || "").toString().trim().toUpperCase();
  const deviceHash = (body.device_hash || "").toString().trim();

  if (!email || !key || !deviceHash) {
    return jsonResponse_({
      ok: false,
      error: "Email, key, and device_hash are required.",
    });
  }

  const sheet = getKeysSheet_();
  const data = sheet.getDataRange().getValues();

  for (let i = 1; i < data.length; i++) {
    const rowEmail = (data[i][0] || "").toString().trim().toLowerCase();
    const rowKey = (data[i][1] || "").toString().trim().toUpperCase();
    const rowDevice = (data[i][2] || "").toString().trim();
    const rowStatus = (data[i][3] || "").toString().trim().toUpperCase();

    if (rowEmail === email && rowKey === key) {
      if (rowStatus !== "ACTIVE") {
        return jsonResponse_({ ok: false, error: "This key is disabled." });
      }

      if (!rowDevice) {
        // First activation: bind this key permanently to this PC
        sheet.getRange(i + 1, 3).setValue(deviceHash);
        SpreadsheetApp.flush();
      } else if (rowDevice !== deviceHash) {
        return jsonResponse_({
          ok: false,
          error: "Key is already locked to another PC.",
        });
      }

      const decryptKey = props.getProperty("DECRYPT_KEY");
      const driveFileId = props.getProperty("DRIVE_FILE_ID");
      if (!decryptKey || !driveFileId) {
        return jsonResponse_({
          ok: false,
          error:
            "Backend is missing DECRYPT_KEY or DRIVE_FILE_ID configuration.",
        });
      }

      const file = DriveApp.getFileById(driveFileId);
      const maxBytes = 35 * 1024 * 1024; // ~35 MB binary limit (~47 MB Base64, under 50 MB Apps Script cap)
      if (file.getSize() > maxBytes) {
        return jsonResponse_({
          ok: false,
          error: "Bundle exceeds 35 MB Apps Script streaming limit.",
        });
      }

      const bundleB64 = Utilities.base64Encode(file.getBlob().getBytes());

      return jsonResponse_({
        ok: true,
        decrypt_key: decryptKey,
        bundle_b64: bundleB64,
      });
    }
  }

  return jsonResponse_({
    ok: false,
    error: "Invalid email or activation key.",
  });
}

function handleIssue_(body, props) {
  const adminSecret = (body.admin_secret || "").toString();
  const expectedSecret = props.getProperty("ADMIN_SECRET");

  if (!expectedSecret || adminSecret !== expectedSecret) {
    return jsonResponse_({ ok: false, error: "Unauthorized." });
  }

  const email = (body.email || "").toString().trim().toLowerCase();
  const key = (body.key || "").toString().trim().toUpperCase();

  if (!email || !key) {
    return jsonResponse_({ ok: false, error: "Email and key are required." });
  }

  const sheet = getKeysSheet_();
  sheet.appendRow([email, key, "", "ACTIVE", new Date().toISOString()]);
  SpreadsheetApp.flush();

  return jsonResponse_({ ok: true, email: email, key: key });
}

/**
 * Run manually from the Apps Script editor if a buyer legitimately changes PCs.
 */
function resetDevice(key) {
  const targetKey = (key || "").toString().trim().toUpperCase();
  if (!targetKey) {
    throw new Error("Provide a key to reset.");
  }

  const sheet = getKeysSheet_();
  const data = sheet.getDataRange().getValues();

  for (let i = 1; i < data.length; i++) {
    const rowKey = (data[i][1] || "").toString().trim().toUpperCase();
    if (rowKey === targetKey) {
      sheet.getRange(i + 1, 3).setValue("");
      SpreadsheetApp.flush();
      Logger.log("Cleared DeviceHash for key: " + targetKey);
      return;
    }
  }

  throw new Error("Key not found: " + targetKey);
}

function getKeysSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    throw new Error('Sheet tab "' + SHEET_NAME + '" not found.');
  }
  return sheet;
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
