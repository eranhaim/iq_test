import { useEffect, useState } from "react";
import { api } from "../api";
import { fill, useI18n } from "../i18n/I18nProvider";
import LocaleLink from "../components/LocaleLink";
import { ARTICLES, GAME_ORDER, GAME_TEXT, TIMED, WORKOUT_TEXT, articleText } from "./content";
import { percent } from "./lib";
import Paywall from "./Paywall";

function SwapControl({ item, workout, onSwap }) {
  const { t } = useI18n();
  const taken = workout.items.map((i) => i.game);
  const options = [
    ...item.alternatives.filter((g) => !taken.includes(g)),
    ...GAME_ORDER.filter((g) => !taken.includes(g) && !item.alternatives.includes(g)),
  ];
  return (
    <label className="tr-swap">
      <span className="sr-only">
        {fill(t("workout.swapLabel", "Swap exercise {n}"), { n: item.position })}
      </span>
      <select value="" onChange={(e) => e.target.value && onSwap(item.position, e.target.value)}>
        <option value="">{t("workout.replace", "Swap game")}</option>
        {options.map((g) => (
          <option key={g} value={g}>
            {t(`game.${g}.name`, GAME_TEXT[g].name)}
            {item.alternatives.includes(g) ? ` (${t("workout.suggested", "suggested")})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Today: one workout card with a single main action (start, resume or view
 * the summary), the three exercises with game, level and status, and a
 * related article. No push to start again once today's is done.
 */
export default function Today() {
  const { t, lang } = useI18n();
  const [workout, setWorkout] = useState(null);
  const [games, setGames] = useState(null);
  const [error, setError] = useState(null);

  const load = async () => {
    try {
      const [w, g] = await Promise.all([api("/premium/workout/today"), api("/premium/games")]);
      setWorkout(w.workout);
      setGames(g.games);
    } catch (err) {
      setError(err.code);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const swap = async (position, game) => {
    try {
      const res = await api("/premium/workout/today/swap", { method: "POST", body: { position, game } });
      setWorkout(res.workout);
    } catch (err) {
      setError(err.code);
    }
  };

  if (error === "premium_required") return <Paywall />;
  if (error) {
    return (
      <div className="tr-panel" role="alert">
        <p>{t("common.loadError", "Something went wrong. Please try again.")}</p>
        <button type="button" className="tr-btn tr-btn-primary" onClick={() => { setError(null); load(); }}>
          {t("common.retry", "Try again")}
        </button>
      </div>
    );
  }
  if (!workout || !games) return <p className="tr-loading" role="status">{t("common.loading", "Loading…")}</p>;

  const day = WORKOUT_TEXT[workout.dayNumber];
  const done = workout.items.filter((i) => i.completed).length;
  const next = workout.items.find((i) => !i.completed);
  const finished = !!workout.completedAt || !!workout.finishedEarlyAt;
  const firstEver = games.every((g) => g.rounds === 0);
  const article = ARTICLES.find((a) => a.game === workout.items[0].game) ?? ARTICLES[0];

  let action;
  if (!finished && next) {
    const label = done > 0 || workout.startedAt
      ? t("workout.resume", "Resume workout")
      : firstEver
        ? t("workout.startFirst", "Start your first workout")
        : t("workout.start", "Start workout");
    action = (
      <LocaleLink to={`/train/play/${next.game}?pos=${next.position}`} className="tr-btn tr-btn-primary tr-btn-wide">
        {label}
      </LocaleLink>
    );
  }

  return (
    <div className="tr-page">
      <h1 className="tr-h1">{t("nav.today", "Today")}</h1>
      <section className="tr-card tr-workout" aria-labelledby="workout-title">
        <p className="tr-eyebrow">
          {fill(t("workout.day", "Day {n} of 7"), { n: workout.dayNumber })} · {t(`workout.day${workout.dayNumber}.focus`, day.focus)}
        </p>
        <h2 id="workout-title">{t("workout.title", "Today's workout")}</h2>
        <p className="tr-muted">
          {finished
            ? fill(t("workout.doneCount", "{done} of 3 exercises completed"), { done })
            : t("workout.estimate", "About 5–7 minutes, three exercises at your own level.")}
        </p>
        <ol className="tr-workout-list">
          {workout.items.map((item) => (
            <li key={item.position} className={item.completed ? "is-done" : ""}>
              <span className="tr-step-num" aria-hidden="true">{item.completed ? "✓" : item.position}</span>
              <div className="tr-workout-game">
                <strong>{t(`game.${item.game}.name`, GAME_TEXT[item.game].name)}</strong>
                <small>
                  {fill(t("game.levelN", "Level {level}"), { level: item.result?.level ?? item.level })}
                  {TIMED.has(item.game) ? ` · ${t("game.timed", "Timed")}` : ""}
                  {item.result ? ` · ${percent(item.result.raw)}` : ""}
                  <span className="sr-only">
                    {" · "}
                    {item.completed ? t("workout.statusDone", "completed") : t("workout.statusOpen", "not done yet")}
                  </span>
                </small>
              </div>
              {!workout.startedAt && !item.completed && <SwapControl item={item} workout={workout} onSwap={swap} />}
            </li>
          ))}
        </ol>
        {action}
      </section>

      {finished && (
        <section className="tr-card" aria-labelledby="summary-title">
          <h2 id="summary-title">{t("workout.summary", "Today's summary")}</h2>
          {done === 0 ? (
            <p>{t("workout.noneDone", "No exercises were completed today.")}</p>
          ) : (
            <ul className="tr-summary">
              {workout.items.filter((i) => i.result).map((i) => (
                <li key={i.position}>
                  <span>{t(`game.${i.game}.name`, GAME_TEXT[i.game].name)}</span>
                  <span>
                    {fill(t("game.levelN", "Level {level}"), { level: i.result.level })} · <strong>{percent(i.result.raw)}</strong>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="tr-prompt">{t(`workout.day${workout.dayNumber}.prompt`, day.prompt)}</p>
          <p className="tr-muted">{t("workout.comeBack", "A new workout is ready tomorrow. You can keep practising any game in the meantime.")}</p>
          <LocaleLink to="/train/games" className="tr-btn tr-btn-secondary">
            {t("workout.freePractice", "Free practice")}
          </LocaleLink>
        </section>
      )}

      <section className="tr-card tr-card-quiet" aria-labelledby="related-title">
        <h2 id="related-title" className="tr-subtitle">{t("learn.related", "Strategy to try")}</h2>
        <LocaleLink to={`/train/learn/${article.id}`}>{articleText(article, lang).title}</LocaleLink>
      </section>
    </div>
  );
}
