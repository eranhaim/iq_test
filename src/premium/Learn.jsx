import { useParams } from "react-router-dom";
import { fill, useI18n } from "../i18n/I18nProvider";
import LocaleLink from "../components/LocaleLink";
import { ARTICLES, GAME_TEXT, MEASUREMENT_NOTE, articleText } from "./content";

/** The five strategy articles and what the scores can and can't tell you. */
export function Learn() {
  const { t, lang } = useI18n();
  return (
    <div className="tr-page">
      <h1 className="tr-h1">{t("nav.learn", "Learn")}</h1>
      <ul className="tr-articles">
        {ARTICLES.map((a) => {
          const text = articleText(a, lang);
          return (
            <li key={a.id}>
              <LocaleLink to={`/train/learn/${a.id}`} className="tr-card tr-article-card">
                <strong>{text.title}</strong>
                <span className="tr-small tr-muted">
                  {fill(t("learn.minutes", "{n} min read"), { n: a.minutes })} ·{" "}
                  {fill(t("learn.forGame", "For {game}"), { game: t(`game.${a.game}.name`, GAME_TEXT[a.game].name) })}
                </span>
              </LocaleLink>
            </li>
          );
        })}
      </ul>
      <section className="tr-card tr-card-quiet" aria-labelledby="limits-title">
        <h2 id="limits-title" className="tr-subtitle">{t("learn.limitsTitle", "What the scores measure")}</h2>
        <p>{MEASUREMENT_NOTE[lang] ?? MEASUREMENT_NOTE.en}</p>
        <p className="tr-small">
          <a href={MEASUREMENT_NOTE.source.url} target="_blank" rel="noreferrer">{MEASUREMENT_NOTE.source.label}</a>
        </p>
      </section>
    </div>
  );
}

export function Article() {
  const { id } = useParams();
  const { t, lang } = useI18n();
  const article = ARTICLES.find((a) => a.id === id);
  if (!article) {
    return (
      <div className="tr-panel">
        <p>{t("learn.notFound", "This article doesn't exist.")}</p>
        <LocaleLink to="/train/learn">{t("nav.learn", "Learn")}</LocaleLink>
      </div>
    );
  }
  const text = articleText(article, lang);
  const textLang = article[lang] ? lang : "en";
  return (
    <article className="tr-page tr-article" lang={textLang} dir={textLang === "he" ? "rtl" : "ltr"}>
      <LocaleLink to="/train/learn" className="tr-back">
        <span aria-hidden="true" className="tr-back-icon">‹</span> {t("nav.learn", "Learn")}
      </LocaleLink>
      <h1 className="tr-h1">{text.title}</h1>
      <p className="tr-small tr-muted">
        {fill(t("learn.minutes", "{n} min read"), { n: article.minutes })} · {fill(t("learn.updated", "Updated {date}"), { date: new Date(`${article.updated}T12:00:00`).toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" }) })}
      </p>
      {text.body.map((p, i) => <p key={i}>{p}</p>)}
      <p className="tr-small">
        {t("learn.source", "Source:")}{" "}
        <a href={article.source.url} target="_blank" rel="noreferrer" dir="ltr">{article.source.label}</a>
      </p>
      <div className="tr-actions">
        <LocaleLink to={`/train/games/${article.game}`} className="tr-btn tr-btn-primary">
          {fill(t("learn.tryGame", "Try it in {game}"), { game: t(`game.${article.game}.name`, GAME_TEXT[article.game].name) })}
        </LocaleLink>
      </div>
    </article>
  );
}
