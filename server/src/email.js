import { config } from "./config.js";

const COPY = {
  en: {
    subject: (code) => `${code} is your IQSona login code`,
    body: "Your login code is:",
    note: "It expires in 10 minutes. If you didn't request it, you can ignore this email.",
  },
  he: {
    subject: (code) => `${code} הוא קוד הכניסה שלך ל-IQSona`,
    body: "קוד הכניסה שלך:",
    note: "הקוד בתוקף ל-10 דקות. אם לא ביקשת אותו, אפשר להתעלם מהמייל הזה.",
  },
};

export async function sendLoginCode(email, code, lang) {
  const copy = COPY[lang] || COPY.en;
  const dir = lang === "he" ? "rtl" : "ltr";

  if (!config.resendApiKey) {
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
    throw new Error(`Resend failed: ${res.status} ${await res.text()}`);
  }
}
