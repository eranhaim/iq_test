# Translations awaiting review

All five languages (he, en, es, ru, it) have every site key
(`npm run check:i18n -- --strict` passes, placeholders match). That is a
completeness check, not a quality check. Nothing below has been reviewed by a
native speaker or a lawyer.

| Area | Files | Needs |
|---|---|---|
| Site interface (es, ru, it; new he keys) | `src/lang/*.json` | Native-speaker review |
| Consent, pricing, renewal and cancellation text | keys `checkout.*`, `pricing.*`, `paywall.*` in `src/lang/*.json`; `server/src/billing/plan.js` | **Legal review** (Israeli consumer-protection law on recurring charges) and native review |
| Billing emails | `server/src/mailer.js` (en, he), `server/src/email/billingTemplates.js` (es, ru, it) | Legal and native review |
| Login email | `server/src/email/billingTemplates.js` (`LOGIN_COPY`) | Native review |
| Premium game and article texts (es, ru, it) | `src/premium/content.js`, `src/premium/articleTranslations.js` (from the premium package) | Native review |
| Assessment items | private content folder, not in the repo | Native review **and** psychometric equivalence across languages before results are compared between languages |

Known wording issues:
- Hebrew "ב{language}" is filled with the language's own name (e.g. "בEspañol"); a Hebrew name list would read better.
- The brand shown in the header is "yourIQ"; the product and emails say "IQSona". The owner should choose one.

Assessment questions, payment disclosures and consent never fall back silently:
an assessment in a language without content refuses to start, and the
`server/test/i18n.test.js` test fails if a consent or pricing key is missing.
