import { useEffect, useState } from "react";
import { fill, useI18n } from "../../i18n/I18nProvider";
import { boardRows } from "../lib";

/**
 * Watch: each tile lit 450 ms with 150 ms between tiles, then 500 ms before
 * the board unlocks. Taps while watching don't count. Then select the tiles
 * in order; undo is available, Check once every tile is chosen.
 */
export default function LightTrail({ round, submit, setSensitive, busy }) {
  const { t } = useI18n();
  const { rows, cols, sequence, timing } = round.item;
  const [phase, setPhase] = useState("ready"); // ready → watch → input
  const [lit, setLit] = useState(null);
  const [picks, setPicks] = useState([]);

  useEffect(() => {
    setSensitive(true);
    const timers = [];
    let at = 800; // a short "get ready" before the first tile
    timers.push(setTimeout(() => setPhase("watch"), at));
    sequence.forEach((cell) => {
      timers.push(setTimeout(() => setLit(cell), at));
      timers.push(setTimeout(() => setLit(null), at + timing.litMs));
      at += timing.litMs + timing.gapMs;
    });
    at += timing.unlockDelayMs - timing.gapMs;
    timers.push(
      setTimeout(() => {
        setPhase("input");
        setSensitive(false);
      }, at),
    );
    return () => timers.forEach(clearTimeout);
  }, [sequence, timing, setSensitive]);

  const pick = (cell) => {
    if (phase !== "input" || busy) return;
    setPicks((p) => (p.includes(cell) || p.length >= sequence.length ? p : [...p, cell]));
  };

  return (
    <div className="tr-game">
      <p className="tr-status" role="status" aria-live="polite">
        {phase === "ready" && t("game.lightTrail.getReady", "Get ready…")}
        {phase === "watch" && t("game.lightTrail.watching", "Watch the tiles.")}
        {phase === "input" &&
          fill(t("game.lightTrail.selected", "Selected {count} of {total}"), { count: picks.length, total: sequence.length })}
      </p>
      <div className="tr-board" style={{ "--cols": cols }} dir="ltr" data-phase={phase}>
        {boardRows(rows, cols).flat().map((cell) => {
          const order = picks.indexOf(cell);
          return (
            <button
              key={cell}
              type="button"
              className={`tr-cell${lit === cell ? " is-lit" : ""}${order >= 0 ? " is-picked" : ""}`}
              aria-label={fill(t("game.lightTrail.accessibility.targetLabel", "Tile {n}"), { n: cell })}
              aria-pressed={order >= 0}
              aria-disabled={phase !== "input"}
              onClick={() => pick(cell)}
            >
              {order >= 0 && <span className="tr-order">{order + 1}</span>}
            </button>
          );
        })}
      </div>
      <div className="tr-actions">
        <button
          type="button"
          className="tr-btn tr-btn-secondary"
          onClick={() => setPicks((p) => p.slice(0, -1))}
          disabled={phase !== "input" || !picks.length || busy}
        >
          {t("action.undo", "Undo last move")}
        </button>
        <button
          type="button"
          className="tr-btn tr-btn-primary"
          onClick={() => submit({ selections: picks })}
          disabled={phase !== "input" || picks.length !== sequence.length || busy}
        >
          {t("action.check", "Check answer")}
        </button>
      </div>
    </div>
  );
}
