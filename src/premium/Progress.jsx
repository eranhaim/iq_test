import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { formatDate } from "../billing/plan";
import { fill, useI18n } from "../i18n/I18nProvider";
import { GAME_ORDER, GAME_TEXT } from "./content";
import { percent } from "./lib";

const MIN_FOR_TREND = 3;
const INPUTS = { touch: ["input.touch", "Touch"], mouse: ["input.mouse", "Mouse"], keyboard: ["input.keyboard", "Keyboard"], pen: ["input.pen", "Pen"] };

/** Score over time for one comparable group (same game, level, mode, scoring version, input). */
function Chart({ rounds, lang, t, title }) {
  const [focus, setFocus] = useState(null);
  const W = 600;
  const H = 220;
  const pad = { l: 40, r: 16, t: 16, b: 28 };
  const x = (i) => pad.l + (rounds.length === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (rounds.length - 1));
  const y = (raw) => pad.t + (1 - raw) * (H - pad.t - pad.b);
  const line = rounds.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r.raw).toFixed(1)}`).join(" ");
  const shown = focus != null ? rounds[focus] : null;
  return (
    <figure className="tr-chart">
      <figcaption className="tr-subtitle">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={title} dir="ltr">
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="tr-grid-line" />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="tr-axis">{percent(v)}</text>
          </g>
        ))}
        <path d={line} className="tr-line" />
        {rounds.map((r, i) => (
          <circle
            key={r.id}
            cx={x(i)}
            cy={y(r.raw)}
            r={focus === i ? 7 : 5}
            className="tr-point"
            tabIndex={0}
            role="img"
            aria-label={`${formatDate(r.completedAt, lang)}: ${percent(r.raw)}`}
            onFocus={() => setFocus(i)}
            onMouseEnter={() => setFocus(i)}
            onClick={() => setFocus(i)}
            onBlur={() => setFocus(null)}
          />
        ))}
      </svg>
      <p className="tr-chart-readout" aria-live="polite">
        {shown ? `${formatDate(shown.completedAt, lang)} · ${percent(shown.raw)}` : t("progress.pointHint", "Tap or focus a point to see it.")}
      </p>
    </figure>
  );
}

const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;

/**
 * Personal history: pick game, level, mode (and input for the reaction game).
 * Only rounds with the same conditions are compared; a trend appears from
 * three comparable rounds; a level change is a milestone, not part of a line.
 */
export default function Progress() {
  const { t, lang } = useI18n();
  const [search, setSearch] = useSearchParams();
  const game = GAME_ORDER.includes(search.get("game")) ? search.get("game") : GAME_ORDER[0];
  const [data, setData] = useState(null);
  const [level, setLevel] = useState(null);
  const [input, setInput] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setData(null);
    setError(false);
    api(`/premium/progress/${game}`)
      .then((res) => {
        setData(res);
        const levels = [...new Set(res.rounds.map((r) => r.level))];
        setLevel(levels.includes(res.level) ? res.level : (levels[levels.length - 1] ?? res.level));
        setInput(null);
      })
      .catch(() => setError(true));
  }, [game]);

  const rounds = data?.rounds ?? [];
  const latestVersion = Math.max(1, ...rounds.map((r) => r.scoringVersion));
  const levels = [...new Set(rounds.map((r) => r.level))].sort();
  const inputs = game === "signalHold" ? [...new Set(rounds.filter((r) => r.level === level).map((r) => r.inputMethod ?? "unknown"))] : [];
  const activeInput = game === "signalHold" ? (input && inputs.includes(input) ? input : inputs[0]) : null;
  const group = useMemo(
    () =>
      rounds.filter(
        (r) =>
          r.level === level &&
          r.mode === "standard" &&
          r.scoringVersion === latestVersion &&
          (game !== "signalHold" || (r.inputMethod ?? "unknown") === activeInput),
      ),
    [rounds, level, latestVersion, game, activeInput],
  );
  const milestones = rounds.filter((r, i) => i > 0 && r.level !== rounds[i - 1].level);

  const name = t(`game.${game}.name`, GAME_TEXT[game].name);
  const chartTitle = fill(t("progress.chartTitle", "{game} accuracy, level {level}"), { game: name, level });

  return (
    <div className="tr-page">
      <h1 className="tr-h1">{t("nav.progress", "Progress")}</h1>
      <div className="tr-pickers">
        <label>
          {t("progress.game", "Game")}
          <select value={game} onChange={(e) => setSearch({ game: e.target.value })}>
            {GAME_ORDER.map((g) => (
              <option key={g} value={g}>{t(`game.${g}.name`, GAME_TEXT[g].name)}</option>
            ))}
          </select>
        </label>
        {levels.length > 0 && (
          <label>
            {t("progress.level", "Level")}
            <select value={level ?? ""} onChange={(e) => setLevel(Number(e.target.value))}>
              {levels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
        )}
        <label>
          {t("progress.mode", "Mode")}
          <select value="standard" disabled>
            <option value="standard">{t("progress.modeStandard", "Standard")}</option>
          </select>
        </label>
        {inputs.length > 0 && (
          <label>
            {t("progress.input", "Input")}
            <select value={activeInput} onChange={(e) => setInput(e.target.value)}>
              {inputs.map((i) => (
                <option key={i} value={i}>{INPUTS[i] ? t(...INPUTS[i]) : t("input.unknown", "Not recorded")}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && <p role="alert">{t("common.loadError", "Something went wrong. Please try again.")}</p>}
      {!data && !error && <p className="tr-loading" role="status">{t("common.loading", "Loading…")}</p>}

      {data && rounds.length === 0 && (
        <section className="tr-card">
          <p>{t("progress.none", "No scored rounds of this game yet. Your rounds will appear here.")}</p>
        </section>
      )}

      {data && group.length > 0 && (
        <section className="tr-card">
          <Chart rounds={group} lang={lang} t={t} title={chartTitle} />
          {group.length < MIN_FOR_TREND ? (
            <p className="tr-muted">{t("progress.insufficientComparable", "A trend will appear after three rounds at the same level and under the same conditions.")}</p>
          ) : (
            <p>
              {group.length >= 2 * MIN_FOR_TREND
                ? fill(t("progress.trendCompare", "Average of your last 3 rounds: {last}. The 3 before them: {prev}."), {
                    last: percent(mean(group.slice(-3).map((r) => r.raw))),
                    prev: percent(mean(group.slice(-6, -3).map((r) => r.raw))),
                  })
                : fill(t("progress.trendAverage", "Average of {n} comparable rounds: {avg}. First: {first}, latest: {latest}."), {
                    n: group.length,
                    avg: percent(mean(group.map((r) => r.raw))),
                    first: percent(group[0].raw),
                    latest: percent(group[group.length - 1].raw),
                  })}
            </p>
          )}
          <table className="tr-table">
            <caption className="sr-only">{chartTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{t("progress.date", "Date")}</th>
                <th scope="col">{t("progress.score", "Score")}</th>
                <th scope="col">{t("progress.units", "Points")}</th>
                {game === "signalHold" && <th scope="col">{t("progress.median", "Median reaction time")}</th>}
              </tr>
            </thead>
            <tbody>
              {group.slice().reverse().map((r) => (
                <tr key={r.id}>
                  <td>{formatDate(r.completedAt, lang)}</td>
                  <td>{percent(r.raw)}</td>
                  <td dir="ltr">{Number.isInteger(r.points) ? `${r.points} / ${r.max}` : `${r.points.toFixed(2)} / ${r.max}`}</td>
                  {game === "signalHold" && <td>{r.medianRt != null ? `${Math.round(r.medianRt)} ms` : "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {milestones.length > 0 && (
        <section className="tr-card tr-card-quiet">
          <h2 className="tr-subtitle">{t("progress.milestones", "Level changes")}</h2>
          <ul>
            {milestones.map((m) => (
              <li key={m.id}>{fill(t("progress.milestone", "Played level {level} from {date}"), { level: m.level, date: formatDate(m.completedAt, lang) })}</li>
            ))}
          </ul>
        </section>
      )}
      <p className="tr-small tr-muted">{t("progress.note", "Scores compare rounds of the same game, level and conditions only. There is no combined score across games, and no ranking against other people.")}</p>
    </div>
  );
}
