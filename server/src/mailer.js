/**
 * Billing emails. Delivery is mocked: each email is written to the
 * email_outbox table (and logged outside production). A real sender only has
 * to read unsent rows. `dedupeKey` makes every email idempotent, so a retried
 * job or a duplicate notification never sends the same email twice.
 */
import { clock } from "./clock.js";
import { config } from "./config.js";
import { EXTRA_TEMPLATES } from "./email/billingTemplates.js";

export const EMAIL_LANGS = ["en", "he", "es", "ru", "it"];
const LOCALE = { en: "en-GB", he: "he-IL", es: "es-ES", ru: "ru-RU", it: "it-IT" };

const money = (minor, currency, lang) =>
  new Intl.NumberFormat(LOCALE[lang] ?? "en-GB", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).format(minor / 100);

const date = (value, lang) =>
  new Date(value).toLocaleDateString(LOCALE[lang] ?? "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jerusalem",
  });

const accountUrl = (lang) => `${config.siteUrl}${lang && lang !== "en" ? `/${lang}` : ""}/account`;

/** template -> lang -> (data) => { subject, body } */
const TEMPLATES = {
  payment_confirmation: {
    en: (d) => ({
      subject: "Your IQSona payment is confirmed",
      body:
        `Thank you. We received ${d.amount}.\n\n` +
        `Your assessment report is unlocked and stays yours.\n` +
        `Premium access is active until ${d.renewsOn}.\n\n` +
        `Unless you cancel before ${d.renewsOn}, we will charge ${d.renewal} on ${d.renewsOn} ` +
        `and then ${d.renewal} every month until you cancel.\n\n` +
        `Cancel any time in your account: ${d.accountUrl}`,
    }),
    he: (d) => ({
      subject: "התשלום שלך ל-IQSona אושר",
      body:
        `תודה. קיבלנו ${d.amount}.\n\n` +
        `דוח ההערכה שלך נפתח ונשאר שלך.\n` +
        `הגישה לפרימיום פעילה עד ${d.renewsOn}.\n\n` +
        `אם לא תבטל לפני ${d.renewsOn}, נחייב ${d.renewal} ב-${d.renewsOn} ` +
        `ולאחר מכן ${d.renewal} בכל חודש עד שתבטל.\n\n` +
        `אפשר לבטל בכל עת בחשבון שלך: ${d.accountUrl}`,
    }),
  },
  renewal_reminder: {
    en: (d) => ({
      subject: `Reminder: ${d.renewal} will be charged on ${d.renewsOn}`,
      body:
        `Your 7 days of premium access end on ${d.renewsOn}.\n\n` +
        `On ${d.renewsOn} we will charge ${d.renewal}, and then ${d.renewal} every month until you cancel.\n\n` +
        `If you don't want to continue, cancel before ${d.renewsOn} in your account: ${d.accountUrl}\n` +
        `Your purchased report stays yours either way.`,
    }),
    he: (d) => ({
      subject: `תזכורת: ב-${d.renewsOn} יחויבו ${d.renewal}`,
      body:
        `7 ימי הגישה לפרימיום מסתיימים ב-${d.renewsOn}.\n\n` +
        `ב-${d.renewsOn} נחייב ${d.renewal}, ולאחר מכן ${d.renewal} בכל חודש עד שתבטל.\n\n` +
        `אם אינך רוצה להמשיך, בטל לפני ${d.renewsOn} בחשבון שלך: ${d.accountUrl}\n` +
        `הדוח שרכשת נשאר שלך בכל מקרה.`,
    }),
  },
  renewal_receipt: {
    en: (d) => ({
      subject: "Your IQSona membership was renewed",
      body:
        `We charged ${d.amount}. Premium access is active until ${d.periodEnd}.\n` +
        `Next charge: ${d.amount} on ${d.periodEnd}, unless you cancel.\n\n` +
        `Manage or cancel: ${d.accountUrl}`,
    }),
    he: (d) => ({
      subject: "המנוי שלך ל-IQSona חודש",
      body:
        `חייבנו ${d.amount}. הגישה לפרימיום פעילה עד ${d.periodEnd}.\n` +
        `החיוב הבא: ${d.amount} ב-${d.periodEnd}, אלא אם תבטל.\n\n` +
        `ניהול או ביטול: ${d.accountUrl}`,
    }),
  },
  payment_failed: {
    en: (d) => ({
      subject: "We couldn't renew your IQSona membership",
      body: d.retryOn
        ? `Your payment of ${d.amount} was declined. Premium access is paused.\n` +
          `We will try again on ${d.retryOn}. You can also cancel instead: ${d.accountUrl}\n` +
          `Your purchased report stays available.`
        : `Your payment of ${d.amount} was declined again, so your membership has ended. ` +
          `You won't be charged again.\nYour purchased report stays available: ${d.accountUrl}`,
    }),
    he: (d) => ({
      subject: "לא הצלחנו לחדש את המנוי שלך ל-IQSona",
      body: d.retryOn
        ? `התשלום בסך ${d.amount} נדחה. הגישה לפרימיום מושהית.\n` +
          `ננסה שוב ב-${d.retryOn}. אפשר גם לבטל במקום זאת: ${d.accountUrl}\n` +
          `הדוח שרכשת נשאר זמין.`
        : `התשלום בסך ${d.amount} נדחה שוב, ולכן המנוי הסתיים. לא תחויב שוב.\n` +
          `הדוח שרכשת נשאר זמין: ${d.accountUrl}`,
    }),
  },
  cancellation_confirmation: {
    en: (d) => ({
      subject: "Your IQSona membership is canceled",
      body:
        `Your membership is canceled. You won't be charged again.\n` +
        (d.accessUntil ? `Premium access continues until ${d.accessUntil}.\n` : "") +
        `Your purchased report stays yours: ${d.accountUrl}`,
    }),
    he: (d) => ({
      subject: "המנוי שלך ל-IQSona בוטל",
      body:
        `המנוי שלך בוטל. לא תחויב שוב.\n` +
        (d.accessUntil ? `הגישה לפרימיום נמשכת עד ${d.accessUntil}.\n` : "") +
        `הדוח שרכשת נשאר שלך: ${d.accountUrl}`,
    }),
  },
  refund_issued: {
    en: (d) => ({
      subject: `We refunded ${d.amount}`,
      body:
        `A renewal charge of ${d.amount} went through just as you cancelled your membership. ` +
        `We have refunded it in full; it can take a few days to appear on your statement.\n\n` +
        `Your account: ${d.accountUrl}`,
    }),
    he: (d) => ({
      subject: `החזרנו לך ${d.amount}`,
      body:
        `חיוב חידוש בסך ${d.amount} עבר בדיוק כשביטלת את המנוי. ` +
        `החזרנו אותו במלואו; ייתכן שיחלפו כמה ימים עד שיופיע בפירוט החיובים.\n\n` +
        `החשבון שלך: ${d.accountUrl}`,
    }),
  },
};

for (const [name, langs] of Object.entries(EXTRA_TEMPLATES)) TEMPLATES[name] = { ...TEMPLATES[name], ...langs };
export const TEMPLATE_NAMES = Object.keys(TEMPLATES);
export const renderTemplate = (template, lang, data) => TEMPLATES[template][lang](data);

/**
 * Queues one email. `data` may hold raw values; money ({ minor, currency })
 * and dates (Date) are formatted for the recipient's language.
 */
export async function queueEmail(sql, { to, userId = null, template, lang, data = {}, dedupeKey = null }) {
  // Every template exists in every language; only an unknown language falls back to English.
  const l = EMAIL_LANGS.includes(lang) ? lang : "en";
  const formatted = { accountUrl: accountUrl(lang) };
  for (const [key, value] of Object.entries(data)) {
    if (value instanceof Date) formatted[key] = date(value, l);
    else if (value && typeof value === "object" && "minor" in value) formatted[key] = money(value.minor, value.currency, l);
    else formatted[key] = value;
  }
  const { subject, body } = TEMPLATES[template][l](formatted);
  const rows = await sql`
    INSERT INTO email_outbox (user_id, to_email, template, lang, subject, body, dedupe_key, next_attempt_at)
    VALUES (${userId}, ${to}, ${template}, ${l}, ${subject}, ${body}, ${dedupeKey}, ${clock.now()})
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING id`;
  if (rows.length && !config.isProd && process.env.NODE_ENV !== "test") {
    console.log(`[mock email] ${template} -> ${to}: ${subject}`);
  }
  return rows.length > 0;
}
