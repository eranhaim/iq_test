import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthProvider";
import { fill, useI18n } from "../i18n/I18nProvider";
import LocaleLink from "../components/LocaleLink";
import { ARTICLES, CATEGORIES, GAME_CATEGORY, GAME_ORDER, GAME_TEXT, TIMED, articleText } from "./content";

const FILTER_KEY = "iqs.library.filter";

function useGames() {
  const [games, setGames] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api("/premium/games")
      .then((res) => setGames(Object.fromEntries(res.games.map((g) => [g.id, g]))))
      .catch((err) => setError(err.code));
  }, []);
  return { games, error, setGames };
}

/** The seven games with category filters; the filter is kept when coming back from a game. */
export function Library() {
  const { t } = useI18n();
  const { games } = useGames();
  const [filter, setFilter] = useState(() => sessionStorage.getItem(FILTER_KEY) || "all");
  const choose = (value) => {
    setFilter(value);
    sessionStorage.setItem(FILTER_KEY, value);
  };
  const shown = GAME_ORDER.filter((g) => filter === "all" || GAME_CATEGORY[g] === filter);

  return (
    <div className="tr-page">
      <h1 className="tr-h1">{t("nav.games", "Games")}</h1>
      <div className="tr-filters" role="group" aria-label={t("library.filter", "Filter by area")}>
        {[{ id: "all", en: "All" }, ...CATEGORIES].map((c) => (
          <button
            key={c.id}
            type="button"
            className={`tr-chip${filter === c.id ? " is-on" : ""}`}
            aria-pressed={filter === c.id}
            onClick={() => choose(c.id)}
          >
            {c.id !== "all" && <span className={`tr-dot cat-${c.id}`} aria-hidden="true" />}
            {t(`category.${c.id}`, c.en)}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p>
          {t("library.empty", "No games in this area.")}{" "}
          <button type="button" className="tr-link" onClick={() => choose("all")}>
            {t("library.clear", "Clear the filter")}
          </button>
        </p>
      ) : (
        <ul className="tr-grid">
          {shown.map((id) => {
            const g = games?.[id];
            const cat = CATEGORIES.find((c) => c.id === GAME_CATEGORY[id]);
            return (
              <li key={id}>
                <LocaleLink to={`/train/games/${id}`} className="tr-card tr-game-card">
                  <span className="tr-cat">
                    <span className={`tr-dot cat-${cat.id}`} aria-hidden="true" />
                    {t(`category.${cat.id}`, cat.en)}
                    {TIMED.has(id) && <span className="tr-badge">{t("game.timed", "Timed")}</span>}
                  </span>
                  <strong className="tr-game-name">{t(`game.${id}.name`, GAME_TEXT[id].name)}</strong>
                  <span className="tr-muted">{t(`game.${id}.description`, GAME_TEXT[id].description)}</span>
                  {g && g.rounds > 0 && (
                    <span className="tr-small">
                      {g.rounds === 1
                        ? fill(t("library.lastLevelOne", "Level {level} · 1 round played"), { level: g.level })
                        : fill(t("library.lastLevel", "Level {level} · {rounds} rounds played"), { level: g.level, rounds: g.rounds })}
                    </span>
                  )}
                </LocaleLink>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One game: what it asks, your level and the current suggestion; Play or See example. */
export function GameDetail() {
  const { game } = useParams();
  const { t, lang } = useI18n();
  const { isMember } = useAuth();
  const { games, setGames } = useGames();
  const text = GAME_TEXT[game];
  if (!text) {
    return (
      <div className="tr-panel">
        <p>{t("game.unknown", "This game doesn't exist.")}</p>
        <LocaleLink to="/train/games">{t("nav.games", "Games")}</LocaleLink>
      </div>
    );
  }
  const g = games?.[game];
  const article = ARTICLES.find((a) => a.id === text.article);
  const newcomer = g && g.rounds === 0 && g.tutorials === 0;

  const accept = async (level) => {
    const res = await api(`/premium/games/${game}/level`, { method: "POST", body: { level } });
    setGames((all) => ({ ...all, [game]: { ...all[game], level: res.level, offer: res.offer, suggestedLevel: res.suggestedLevel } }));
  };

  return (
    <div className="tr-page">
      <LocaleLink to="/train/games" className="tr-back">
        <span aria-hidden="true" className="tr-back-icon">‹</span> {t("nav.games", "Games")}
      </LocaleLink>
      <h1 className="tr-h1">{t(`game.${game}.name`, text.name)}</h1>
      <p className="tr-lead">{t(`game.${game}.description`, text.description)}</p>
      <section className="tr-card">
        <h2 className="tr-subtitle">{t("game.howToPlay", "How to play")}</h2>
        <p>
          {game === "sumTrail"
            ? t("game.sumTrail.instructionGeneric", "Build a path from S to E that adds up to the target, using the number of tiles shown (start and finish included).")
            : t(`game.${game}.instruction`, text.instruction)}
        </p>
        <p className="tr-muted">{t(`game.${game}.example`, text.example)}</p>
        {g && (
          <p>
            {fill(t("game.yourLevel", "Your level: {level} of 5"), { level: g.level })}
            {TIMED.has(game) ? ` · ${t("game.timed", "Timed")}` : ""}
          </p>
        )}
        {g?.offer && isMember && (
          <div className="tr-offer" role="status">
            <p>{g.offer === "up" ? t("level.offerUp", "Try a harder level?") : t("level.offerDown", "You can try an easier level.")}</p>
            <button type="button" className="tr-btn tr-btn-secondary" onClick={() => accept(g.suggestedLevel)}>
              {fill(t("level.goTo", "Switch to level {level}"), { level: g.suggestedLevel })}
            </button>
          </div>
        )}
        {isMember ? (
          <div className="tr-actions">
            {newcomer && <p className="tr-hint">{t("game.firstTimeHint", "First time? The example is unscored.")}</p>}
            <LocaleLink to={`/train/play/${game}`} className="tr-btn tr-btn-primary">
              {t("game.play", "Play")}
            </LocaleLink>
            <LocaleLink to={`/train/play/${game}?kind=tutorial`} className="tr-btn tr-btn-secondary">
              {t("game.seeExample", "See example")}
            </LocaleLink>
          </div>
        ) : (
          <p className="tr-muted">{t("paywall.short", "Playing is part of premium.")}</p>
        )}
      </section>
      <section className="tr-card tr-card-quiet">
        <p>
          <strong>{t("result.tip", "Tip:")}</strong> {t(`game.${game}.strategy`, text.strategy)}
        </p>
        {article && (
          <p>
            <LocaleLink to={`/train/learn/${article.id}`}>{articleText(article, lang).title}</LocaleLink>
            {" · "}
            <LocaleLink to={`/train/progress?game=${game}`}>{t("nav.progress", "Progress")}</LocaleLink>
          </p>
        )}
      </section>
      {lang !== "en" && lang !== "he" && (
        <p className="tr-small tr-muted">{t("i18n.premiumEnglish", "Some training texts are only available in English and Hebrew for now.")}</p>
      )}
    </div>
  );
}
