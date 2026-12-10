import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";

const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Generate a random activation key formatted as PG-XXXX-XXXX-XXXX.
 */
function generateActivationKey() {
  const bytes = crypto.randomBytes(12);
  let chars = "";
  for (let i = 0; i < 12; i++) {
    chars += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
  }
  return `PG-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function getRequiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Check your .env file.`);
  }
  return value;
}

async function registerKeyInSheet({ appsScriptUrl, adminSecret, email, key, orderId }) {
  const payload = {
    action: "issue",
    admin_secret: adminSecret,
    email,
    key,
  };
  if (orderId) {
    payload.order_id = orderId;
  }
  const response = await fetch(appsScriptUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "follow",
  });

  if (!response.ok) {
    throw new Error(`Apps Script HTTP ${response.status}: ${await response.text()}`);
  }

  const data = await response.json();
  if (!data.ok) {
    throw new Error(`Backend rejected key issuance: ${data.error || "Unknown error"}`);
  }
  return data;
}

async function sendKeyEmail({ smtpHost, smtpPort, smtpUser, smtpPass, senderName, senderEmail, bannerPath, toEmail, key }) {
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: Number(smtpPort),
    secure: Number(smtpPort) === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  const attachments = [];
  let bannerCellHtml = "";
  if (bannerPath) {
    const resolvedBanner = path.resolve(bannerPath);
    if (!fs.existsSync(resolvedBanner)) {
      throw new Error(`EMAIL_BANNER_PATH not found: ${resolvedBanner}`);
    }
    attachments.push({
      filename: path.basename(resolvedBanner),
      path: resolvedBanner,
      cid: "playgate-banner",
    });
    bannerCellHtml = `
      <td width="210" valign="middle" style="padding:24px 20px 24px 0; text-align:center;">
        <img src="cid:playgate-banner" alt="${senderName}" width="190" style="display:block; width:190px; max-width:100%; height:auto; border-radius:6px; border:1px solid #e5e7eb;" />
      </td>
    `;
  }

  const subject = `${senderName} — Your Activation Key`;
  const text = [
    `${senderName} — Activate`,
    "",
    "Please enter your Activation Code in PlayGate.exe to unlock and extract your files.",
    "",
    `Email: ${toEmail}`,
    `Activation Code: ${key}`,
    "",
    "Important: This key locks permanently to the first Windows PC you activate it on.",
  ].join("\n");

  const cardWidth = bannerPath ? "680" : "560";
  const html = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#111827; padding:24px 12px; font-family:Segoe UI, Arial, sans-serif;">
      <tr>
        <td align="center">
          <table role="presentation" width="${cardWidth}" cellpadding="0" cellspacing="0" style="max-width:${cardWidth}px; width:100%; background:#ffffff; border-radius:10px; overflow:hidden; border:2px solid #7c3aed;">
            <tr>
              <td colspan="${bannerPath ? "2" : "1"}" style="background:#09090b; padding:16px 24px; border-bottom:3px solid #7c3aed;">
                <span style="font-size:20px; font-weight:700; color:#ffffff; letter-spacing:0.5px;">${senderName}</span>
                <span style="font-size:13px; color:#a78bfa; margin-left:8px;">Activation</span>
              </td>
            </tr>
            <tr>
              <td valign="top" style="padding:28px 24px;">
                <h1 style="margin:0 0 10px 0; font-size:26px; color:#111827;">Activate</h1>
                <p style="margin:0 0 14px 0; font-size:14px; line-height:1.5; color:#374151;">
                  Please enter your <strong>${senderName} Activation Code</strong> inside <strong>PlayGate.exe</strong> to activate and extract your files. A valid internet connection is required.
                </p>
                <p style="margin:0 0 18px 0; font-size:12px; line-height:1.5; color:#6b7280;">
                  This key will be permanently locked to the first Windows PC you activate it on. Please make sure you sign in with the exact email address below.
                </p>

                <p style="margin:0 0 6px 0; font-size:14px; font-weight:700; color:#111827;">
                  Activation Code for <span style="color:#6d28d9;">${toEmail}</span>
                </p>
                <div style="border:2px solid #7c3aed; background:#f5f3ff; border-radius:6px; padding:14px 16px; margin-bottom:18px; text-align:center;">
                  <code style="font-family:Consolas, 'Courier New', monospace; font-size:22px; font-weight:700; letter-spacing:2px; color:#4c1d95; user-select:all;">${key}</code>
                </div>

                <p style="margin:0; font-size:12px; color:#6b7280;">
                  Tip: Select the code above to copy it, then paste it into <strong>PlayGate.exe</strong>. Do not share this key.
                </p>
              </td>
              ${bannerCellHtml}
            </tr>
          </table>
        </td>
      </tr>
    </table>
  `;

  return transporter.sendMail({
    from: `"${senderName}" <${senderEmail}>`,
    to: toEmail,
    subject,
    text,
    html,
    attachments,
  });
}

async function main() {
  const args = process.argv.slice(2);
  const rawEmail = args[0]?.trim().toLowerCase();
  if (!rawEmail || !rawEmail.includes("@")) {
    console.error("Usage: node tools/issue_key.mjs <buyer-email@example.com> [--order ORD-XXXXXXXX]");
    process.exit(1);
  }
  const orderFlagIdx = args.indexOf("--order");
  const orderId = orderFlagIdx !== -1 ? args[orderFlagIdx + 1]?.trim().toUpperCase() : "";

  const smtpHost = getRequiredEnv("SMTP_HOST");
  const smtpPort = getRequiredEnv("SMTP_PORT");
  const smtpUser = getRequiredEnv("SMTP_USER");
  const smtpPass = getRequiredEnv("SMTP_PASS");
  const senderName = process.env.SENDER_NAME?.trim() || "PlayGate";
  const senderEmail = getRequiredEnv("SENDER_EMAIL");
  const bannerPath = process.env.EMAIL_BANNER_PATH?.trim() || "";
  const appsScriptUrl = getRequiredEnv("APPS_SCRIPT_URL");
  const adminSecret = getRequiredEnv("ADMIN_SECRET");

  const key = generateActivationKey();

  console.log(`Registering key ${key} for ${rawEmail} in Google Sheets...`);
  await registerKeyInSheet({ appsScriptUrl, adminSecret, email: rawEmail, key, orderId });

  console.log(`Sending activation email via Nodemailer (${smtpHost}) to ${rawEmail}...`);
  const info = await sendKeyEmail({
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    senderName,
    senderEmail,
    bannerPath,
    toEmail: rawEmail,
    key,
  });

  console.log(`Done! Key ${key} issued and emailed (messageId: ${info.messageId}).`);
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
