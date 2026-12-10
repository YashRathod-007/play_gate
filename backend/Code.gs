/**
 * PlayGate Backend — Google Apps Script (Web App)
 *
 * Required Sheet tabs:
 *   1. "Keys"   -> Email | Key | DeviceHash | Status | CreatedAt
 *   2. "Orders" -> OrderID | Email | UTR | Name | Status | CreatedAt
 *      (auto-created if missing; Name column stores optional user description)
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   - DECRYPT_KEY   : Fernet key printed by tools/encrypt_bundle.py
 *   - DRIVE_FILE_ID : Google Drive File ID of bundle.enc
 *   - ADMIN_SECRET  : Shared secret for admin panel & tools/issue_key.mjs
 *
 * Optional Script Properties (for Brevo HTTP email on Admin Approve):
 *   - BREVO_API_KEY : Brevo API key (xkeysib-...) — if omitted, falls back to MailApp
 *   - SENDER_EMAIL  : Verified Brevo sender email (defaults to games.playgate@gmail.com)
 *   - SENDER_NAME   : Display name (defaults to PlayGate)
 */

const SHEET_NAME = "Keys";
const ORDERS_SHEET_NAME = "Orders";
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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

    if (action === "activate") {
      return handleActivate_(body, props);
    }
    if (action === "issue") {
      return handleIssue_(body, props);
    }
    if (action === "create_request" || action === "create_order") {
      return handleCreateRequest_(body);
    }
    if (action === "order_status") {
      return handleOrderStatus_(body);
    }
    if (action === "list_requests") {
      return handleListRequests_(body, props);
    }
    if (action === "approve_request") {
      return handleApproveRequest_(body, props);
    }
    if (action === "reject_request") {
      return handleRejectRequest_(body, props);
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
      error: "Email, key, and device_hash are required."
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
        sheet.getRange(i + 1, 3).setValue(deviceHash);
        SpreadsheetApp.flush();
      } else if (rowDevice !== deviceHash) {
        return jsonResponse_({
          ok: false,
          error: "Key is already locked to another PC."
        });
      }

      const decryptKey = props.getProperty("DECRYPT_KEY");
      const driveFileId = props.getProperty("DRIVE_FILE_ID");
      if (!decryptKey || !driveFileId) {
        return jsonResponse_({
          ok: false,
          error: "Backend is missing DECRYPT_KEY or DRIVE_FILE_ID configuration."
        });
      }

      const file = DriveApp.getFileById(driveFileId);
      const maxBytes = 35 * 1024 * 1024;
      if (file.getSize() > maxBytes) {
        return jsonResponse_({
          ok: false,
          error: "Bundle exceeds 35 MB Apps Script streaming limit."
        });
      }

      const bundleB64 = Utilities.base64Encode(file.getBlob().getBytes());
      return jsonResponse_({
        ok: true,
        decrypt_key: decryptKey,
        bundle_b64: bundleB64
      });
    }
  }

  return jsonResponse_({
    ok: false,
    error: "Invalid email or activation key."
  });
}

function handleIssue_(body, props) {
  if (!isAdminAuthorized_(body, props)) {
    return jsonResponse_({ ok: false, error: "Unauthorized." });
  }

  const email = (body.email || "").toString().trim().toLowerCase();
  const key = (body.key || "").toString().trim().toUpperCase();

  if (!email || !key) {
    return jsonResponse_({ ok: false, error: "Email and key are required." });
  }

  const sheet = getKeysSheet_();
  sheet.appendRow([email, key, "", "ACTIVE", new Date().toISOString()]);

  const orderId = (body.order_id || "").toString().trim().toUpperCase();
  if (orderId) {
    setOrderStatusById_(orderId, "APPROVED");
  }

  SpreadsheetApp.flush();
  return jsonResponse_({ ok: true, email: email, key: key, order_id: orderId || null });
}

function handleCreateRequest_(body) {
  if ((body.website || "").toString().trim() !== "") {
    return jsonResponse_({ ok: false, error: "Invalid submission." });
  }

  const email = (body.email || "").toString().trim().toLowerCase();
  const note = (body.note || body.description || body.name || "").toString().trim().slice(0, 300);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse_({ ok: false, error: "Please enter a valid email address." });
  }

  const ordersSheet = getOrdersSheet_();
  const data = ordersSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const rowEmail = (data[i][1] || "").toString().trim().toLowerCase();
    const rowStatus = (data[i][4] || "").toString().trim().toUpperCase();
    if (rowEmail === email && rowStatus === "PENDING") {
      return jsonResponse_({
        ok: false,
        error: "You already have a pending request (" + data[i][0] + "). Please wait for approval."
      });
    }
  }

  const reqId = "REQ-" + Utilities.getUuid().replace(/-/g, "").slice(0, 8).toUpperCase();
  ordersSheet.appendRow([reqId, email, "", note, "PENDING", new Date().toISOString()]);
  SpreadsheetApp.flush();

  return jsonResponse_({ ok: true, request_id: reqId, status: "PENDING" });
}

function handleOrderStatus_(body) {
  const email = (body.email || "").toString().trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse_({ ok: false, error: "Please enter a valid email address." });
  }

  const ordersSheet = getOrdersSheet_();
  const data = ordersSheet.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    const rowEmail = (data[i][1] || "").toString().trim().toLowerCase();
    if (rowEmail === email) {
      return jsonResponse_({
        ok: true,
        request_id: data[i][0],
        status: data[i][4],
        created_at: data[i][5]
      });
    }
  }

  return jsonResponse_({ ok: false, error: "No request found for that email." });
}

function handleListRequests_(body, props) {
  if (!isAdminAuthorized_(body, props)) {
    return jsonResponse_({ ok: false, error: "Invalid admin secret." });
  }

  const ordersSheet = getOrdersSheet_();
  const data = ordersSheet.getDataRange().getValues();
  const requests = [];

  for (let i = data.length - 1; i >= 1; i--) {
    requests.push({
      request_id: (data[i][0] || "").toString(),
      email: (data[i][1] || "").toString(),
      note: (data[i][3] || "").toString(),
      status: (data[i][4] || "").toString().toUpperCase(),
      created_at: (data[i][5] || "").toString()
    });
  }

  return jsonResponse_({ ok: true, requests: requests });
}

function handleApproveRequest_(body, props) {
  if (!isAdminAuthorized_(body, props)) {
    return jsonResponse_({ ok: false, error: "Unauthorized." });
  }

  const requestId = (body.request_id || "").toString().trim().toUpperCase();
  if (!requestId) {
    return jsonResponse_({ ok: false, error: "request_id is required." });
  }

  const ordersSheet = getOrdersSheet_();
  const data = ordersSheet.getDataRange().getValues();

  for (let i = 1; i < data.length; i++) {
    const rowId = (data[i][0] || "").toString().trim().toUpperCase();
    if (rowId === requestId) {
      const email = (data[i][1] || "").toString().trim().toLowerCase();
      const currentStatus = (data[i][4] || "").toString().trim().toUpperCase();
      if (currentStatus === "APPROVED") {
        return jsonResponse_({ ok: false, error: "Request is already approved." });
      }

      const key = generateActivationKey_();
      const emailVia = sendActivationEmail_(email, key, props);

      const keysSheet = getKeysSheet_();
      keysSheet.appendRow([email, key, "", "ACTIVE", new Date().toISOString()]);
      ordersSheet.getRange(i + 1, 5).setValue("APPROVED");
      SpreadsheetApp.flush();

      return jsonResponse_({
        ok: true,
        request_id: requestId,
        email: email,
        key: key,
        email_via: emailVia
      });
    }
  }

  return jsonResponse_({ ok: false, error: "Request not found." });
}

function handleRejectRequest_(body, props) {
  if (!isAdminAuthorized_(body, props)) {
    return jsonResponse_({ ok: false, error: "Unauthorized." });
  }

  const requestId = (body.request_id || "").toString().trim().toUpperCase();
  if (!requestId) {
    return jsonResponse_({ ok: false, error: "request_id is required." });
  }

  if (!setOrderStatusById_(requestId, "REJECTED")) {
    return jsonResponse_({ ok: false, error: "Request not found." });
  }

  SpreadsheetApp.flush();
  return jsonResponse_({ ok: true, request_id: requestId, status: "REJECTED" });
}

function sendActivationEmail_(toEmail, key, props) {
  const senderName = (props.getProperty("SENDER_NAME") || "PlayGate").toString().trim();
  const senderEmail = (props.getProperty("SENDER_EMAIL") || "games.playgate@gmail.com").toString().trim();
  const brevoApiKey = (props.getProperty("BREVO_API_KEY") || "").toString().trim();

  const subject = senderName + " — Your Activation Key";
  const text = [
    senderName + " — Activate",
    "",
    "Your access request has been approved!",
    "Email: " + toEmail,
    "Activation Code: " + key,
    "",
    "Important: This key locks permanently to the first Windows PC you activate it on."
  ].join("\n");

  const html =
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#111827; padding:24px 12px; font-family:Segoe UI, Arial, sans-serif;">' +
      '<tr><td align="center">' +
        '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px; width:100%; background:#ffffff; border-radius:10px; overflow:hidden; border:2px solid #7c3aed;">' +
          '<tr><td style="background:#09090b; padding:16px 24px; border-bottom:3px solid #7c3aed;">' +
            '<span style="font-size:20px; font-weight:700; color:#ffffff;">' + senderName + '</span>' +
            '<span style="font-size:13px; color:#a78bfa; margin-left:8px;">Activation</span>' +
          '</td></tr>' +
          '<tr><td style="padding:28px 24px;">' +
            '<h1 style="margin:0 0 10px 0; font-size:26px; color:#111827;">Activate</h1>' +
            '<p style="margin:0 0 14px 0; font-size:14px; line-height:1.5; color:#374151;">Your access request has been approved. Enter your <strong>' + senderName + ' Activation Code</strong> inside <strong>PlayGate.exe</strong>.</p>' +
            '<p style="margin:0 0 6px 0; font-size:14px; font-weight:700; color:#111827;">Activation Code for <span style="color:#6d28d9;">' + toEmail + '</span></p>' +
            '<div style="border:2px solid #7c3aed; background:#f5f3ff; border-radius:6px; padding:14px 16px; margin-bottom:18px; text-align:center;">' +
              '<code style="font-family:Consolas, monospace; font-size:22px; font-weight:700; letter-spacing:2px; color:#4c1d95;">' + key + '</code>' +
            '</div>' +
            '<p style="margin:0; font-size:12px; color:#6b7280;">This key permanently locks to the first Windows PC you activate it on. Do not share it.</p>' +
          '</td></tr>' +
        '</table>' +
      '</td></tr>' +
    '</table>';

  if (!brevoApiKey) {
    throw new Error("BREVO_API_KEY is not set in Script Properties.");
  }

  const res = UrlFetchApp.fetch("https://api.brevo.com/v3/smtp/email", {
    method: "post",
    contentType: "application/json",
    headers: { "api-key": brevoApiKey },
    payload: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: toEmail }],
      subject: subject,
      htmlContent: html,
      textContent: text
    }),
    muteHttpExceptions: true
  });

  const code = res.getResponseCode();
  if (code >= 300) {
    throw new Error("Brevo API error (" + code + "): " + res.getContentText());
  }
  return "brevo";
}

function generateActivationKey_() {
  let chars = "";
  for (let i = 0; i < 12; i++) {
    chars += KEY_ALPHABET.charAt(Math.floor(Math.random() * KEY_ALPHABET.length));
  }
  return "PG-" + chars.slice(0, 4) + "-" + chars.slice(4, 8) + "-" + chars.slice(8, 12);
}

function isAdminAuthorized_(body, props) {
  const adminSecret = (body.admin_secret || "").toString();
  const expectedSecret = props.getProperty("ADMIN_SECRET");
  return Boolean(expectedSecret && adminSecret === expectedSecret);
}

function setOrderStatusById_(orderId, status) {
  const ordersSheet = getOrdersSheet_();
  const data = ordersSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if ((data[i][0] || "").toString().trim().toUpperCase() === orderId) {
      ordersSheet.getRange(i + 1, 5).setValue(status);
      return true;
    }
  }
  return false;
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

function getOrdersSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(ORDERS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(ORDERS_SHEET_NAME);
    sheet.appendRow(["OrderID", "Email", "UTR", "Name", "Status", "CreatedAt"]);
  }
  return sheet;
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
