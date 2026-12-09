import { useEffect, useState } from "react";
import { fill, useI18n } from "../../i18n/I18nProvider";
import { boardRows } from "../lib";
import { Glyph, WINDOW_SHAPES } from "../Symbols";

const SHAPE_NAMES = {
  circle: ["game.symbol.circle", "circle"],
  triangle: ["game.symbol.triangle", "triangle"],
  square: ["game.symbol.square", "square"],
  diamond: ["game.symbol.diamond", "diamond"],
};

/**
 * First board for the level's exposure time, 400 ms blank, then the second
 * board in the same frame and position. Mark up to K tiles; fewer is allowed.
 */
export default function ShiftedWindow({ round, submit, setSensitive, busy }) {
  const { t } = useI18n();
  const { rows, cols, before, after, k, exposureMs, timing } = round.item;
  const [phase, setPhase] = useState("study"); // study → blank → mark
  const [marks, setMarks] = useState([]);

  useEffect(() => {
    setSensitive(true);
    const a = setTimeout(() => setPhase("blank"), exposureMs);
    const b = setTimeout(() => {
      setPhase("mark");
      setSensitive(false);
    }, exposureMs + timing.blankMs);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [exposureMs, timing, setSensitive]);

  const board = phase === "study" ? before : after;
  const toggle = (cell) => {
    if (phase !== "mark" || busy) return;
    setMarks((m) => (m.includes(cell) ? m.filter((x) => x !== cell) : m.length < k ? [...m, cell] : m));
  };

  return (
    <div className="tr-game">
      <p className="tr-status" role="status" aria-live="polite">
        {phase === "study" && t("game.shiftedWindow.study", "Study the board.")}
        {phase === "blank" && " "}
        {phase === "mark" &&
          fill(t("game.shiftedWindow.marked", "Marked {count} of {k} changes"), { count: marks.length, k })}
      </p>
      <div className="tr-board tr-board-symbols" style={{ "--cols": cols }} dir="ltr" data-phase={phase}>
        {boardRows(rows, cols).flat().map((cell) => {
          const shape = WINDOW_SHAPES[board[cell - 1]];
          const marked = marks.includes(cell);
          return (
            <button
              key={cell}
              type="button"
              className={`tr-cell${marked ? " is-marked" : ""}`}
              aria-label={fill(t("game.shiftedWindow.accessibility.targetLabel", "Tile {n}: {symbol}"), {
                n: cell,
                symbol: phase === "blank" ? "" : t(...SHAPE_NAMES[shape]),
              })}
              aria-pressed={marked}
              aria-disabled={phase !== "mark"}
              onClick={() => toggle(cell)}
            >
              {phase !== "blank" && <Glyph shape={shape} fill="solid" />}
            </button>
          );
        })}
      </div>
      <div className="tr-actions">
        <button
          type="button"
          className="tr-btn tr-btn-primary"
          onClick={() => submit({ marks })}
          disabled={phase !== "mark" || busy}
        >
          {t("action.check", "Check answer")}
        </button>
      </div>
    </div>
  );
}
