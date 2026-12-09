import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../api";
import LocaleLink from "../components/LocaleLink";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import { fill, useI18n } from "../i18n/I18nProvider";
import { GAME_TEXT } from "../premium/content";
import { LANG_NAMES } from "./AssessmentPage";
import { DOMAINS } from "./domains";
import "./assessment.css";

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/** Overall share as a ring; the number next to it carries the meaning. */
function Ring({ value }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <svg className="rp-ring" viewBox="0 0 128 128" aria-hidden="true" focusable="false">
      <circle cx="64" cy="64" r={r} fill="none" stroke="#e3f1ee" strokeWidth="14" />
      <circle
        cx="64"
        cy="64"
        r={r}
        fill="none"
        stroke="#14595b"
        strokeWidth="14"
        strokeLinecap="round"
        strokeDasharray={`${(value / 100) * c} ${c}`}
        transform="rotate(-90 64 64)"
      />
      <text x="64" y="72" textAnchor="middle" fontSize="26" fontWeight="700" fill="#192b33">
        {value}%
      </text>
    </svg>
  );
}

/**
 * /results/:attemptId: the purchased report. Aggregates only, from the
 * server; shares are within this attempt, never against other people.
 */
export default function ReportPage() {
  const { attemptId } = useParams();
  const { t, lang } = useI18n();
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    document.title = t("report.pageTitle", "Your reasoning report · yourIQ");
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    api(`/assessment/results/${attemptId}`)
      .then((report) => !cancelled && setState({ status: "ok", report }))
      .catch((err) => !cancelled && setState({ status: err.status === 401 ? "login" : err.status === 402 ? "locked" : err.status === 404 ? "missing" : "error" }));
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  let body;
  if (state.status === "loading") {
    body = <p className="as-loading">{t("assessment.loading", "Loading…")}</p>;
  } else if (state.status !== "ok") {
    const copy = {
      login: [t("report.login.title", "Log in to see your report"), t("report.login.text", "Reports are shown only in the account they belong to. Log in with the email you used at checkout."), "/login", t("report.login.cta", "Log in")],
      locked: [t("report.locked.title", "This report isn't unlocked"), t("report.locked.text", "The full report is part of the purchase after the assessment."), "/account", t("report.toAccount", "Go to my account")],
      missing: [t("report.missing.title", "Report not found"), t("report.missing.text", "This report doesn't exist or belongs to another account."), "/account", t("report.toAccount", "Go to my account")],
      error: [t("report.error.title", "We couldn't load the report"), t("report.error.text", "Please check your connection and try again."), "/account", t("report.toAccount", "Go to my account")],
    }[state.status];
    body = (
      <section className="as-card" role={state.status === "error" ? "alert" : undefined}>
        <h1>{copy[0]}</h1>
        <p>{copy[1]}</p>
        <LocaleLink to={copy[2]} className="as-btn as-btn-primary">
          {copy[3]}
        </LocaleLink>
      </section>
    );
  } else {
    body = <Report report={state.report} t={t} lang={lang} />;
  }

  return (
    <div className="rp">
      <SiteHeader />
      <main className="rp-main">{body}</main>
      <SiteFooter />
    </div>
  );
}

function Report({ report, t, lang }) {
  const overall = pct(report.correct, report.valid);
  const date = new Date(report.completedAt).toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" });
  const domains = DOMAINS.map((d) => ({ ...d, ...report.domains.find((x) => x.id === d.id) }));
  const scored = domains.filter((d) => d.sufficient);
  const best = scored.length > 1 ? Math.max(...scored.map((d) => pct(d.correct, d.valid))) : null;
  const least = scored.length > 1 ? Math.min(...scored.map((d) => pct(d.correct, d.valid))) : null;
  const name = (d) => t(`assessment.domain.${d.id}.name`, d.name);

  return (
    <article className="rp-report">
      <header className="as-card rp-hero">
        <p className="as-eyebrow">{t("report.eyebrow", "Reasoning assessment report")}</p>
        <div className="rp-overall">
          <Ring value={overall} />
          <div>
            <h1>{fill(t("report.overall", "{correct} of {valid} questions correct"), { correct: report.correct, valid: report.valid })}</h1>
            <p className="as-hint">
              {report.invalid > 0
                ? fill(t("report.invalidNote", "{invalid} memory questions were interrupted and are not counted."), { invalid: report.invalid })
                : t("report.allValid", "Every question counted.")}
            </p>
          </div>
        </div>
        <p className="rp-meta">
          {fill(t("report.meta", "Completed {date} · questions in {language} · version {version}"), {
            date,
            language: LANG_NAMES[report.lang] ?? report.lang,
            version: report.version,
          })}
        </p>
      </header>

      <section className="as-card">
        <h2>{t("report.byArea", "Results by area")}</h2>
        <p className="as-hint">{t("report.byAreaNote", "Each bar shows the share of that area's valid questions you answered correctly.")}</p>
        <ul className="rp-bars">
          {domains.map((d) => {
            const share = pct(d.correct, d.valid);
            return (
              <li key={d.id} className={d.sufficient ? "" : "is-insufficient"}>
                <div className="rp-bar-head">
                  <span className="rp-bar-name">{name(d)}</span>
                  <span className="rp-bar-value">
                    {d.sufficient
                      ? fill(t("report.areaValue", "{correct} of {valid}"), { correct: d.correct, valid: d.valid })
                      : t("report.insufficient", "Not enough valid questions")}
                  </span>
                </div>
                <div className="rp-bar" aria-hidden="true">
                  <div style={{ width: d.sufficient ? `${share}%` : 0 }} />
                </div>
                {d.sufficient && (best === share || least === share) && best !== least && (
                  <span className="rp-tag">
                    {best === share ? t("report.relativeHigh", "Your highest area in this attempt") : t("report.relativeLow", "Your lowest area in this attempt")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="as-card">
        <h2>{t("report.areas", "What each area involved")}</h2>
        <dl className="rp-areas">
          {domains.map((d) => (
            <div key={d.id}>
              <dt>{name(d)}</dt>
              <dd>{t(`assessment.domain.${d.id}.about`, d.about)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="as-card">
        <h2>{t("report.practice", "Related training exercises")}</h2>
        <p className="as-hint">
          {t("report.practiceNote", "These games use tasks similar to each area. Practising a game improves your play in that game; it doesn't change this assessment's result or your IQ.")}
        </p>
        <ul className="rp-recs">
          {domains.map((d) => (
            <li key={d.id}>
              <span className="rp-rec-area">{name(d)}</span>
              <span className="rp-rec-games">
                {d.games.map((g, i) => (
                  <span key={g}>
                    {i > 0 && " · "}
                    <LocaleLink to={`/train/games/${g}`}>{t(`game.${g}.name`, GAME_TEXT[g].name)}</LocaleLink>
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <LocaleLink to="/train" className="as-btn as-btn-primary">
          {t("report.toTraining", "Go to training")}
        </LocaleLink>
      </section>

      <section className="as-card rp-limits">
        <h2>{t("report.limits.title", "What this result can and can't tell you")}</h2>
        <ul>
          <li>{t("report.limits.pilot", "This is a pilot reasoning assessment. It has not been psychometrically validated and has no population norms.")}</li>
          <li>{t("report.limits.noIq", "The result is not an IQ score, a percentile or a ranking, and it is not a diagnosis of any kind.")}</li>
          <li>{t("report.limits.conditions", "Results depend on conditions such as language, device, time of day, attention and familiarity with this kind of question.")}</li>
          <li>{t("report.limits.areas", "Each area has only a few questions, so differences between areas are rough indications.")}</li>
        </ul>
      </section>
    </article>
  );
}
