import { config } from "./config.js";
import { LOGIN_COPY as COPY } from "./email/billingTemplates.js";

export async function sendLoginCode(email, code, lang) {
  const copy = COPY[lang] || COPY.en;
  const dir = lang === "he" ? "rtl" : "ltr";

  // Outside production no email ever leaves the machine, even with a key set.
  if (!config.isProd || !config.resendApiKey) {
    console.log(`[dev] login code for ${email}: ${code}`);
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: config.emailFrom,
      to: [email],
      subject: copy.subject(code),
      text: `${copy.body} ${code}\n\n${copy.note}`,
      html: `<div dir="${dir}" style="font-family:Arial,sans-serif;font-size:16px;color:#111827">
  <p>${copy.body}</p>
  <p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:16px 0">${code}</p>
  <p style="color:#5b6470;font-size:14px">${copy.note}</p>
</div>`,
    }),
  });
  if (!res.ok) {
    // Status only: the response may echo the address.
    throw new Error(`Resend failed: ${res.status}`);
  }
}
