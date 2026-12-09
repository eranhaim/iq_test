import { fill, useI18n } from "../../i18n/I18nProvider";
import { boardRows } from "../lib";
import { DOCK_SYMBOLS, Glyph } from "../Symbols";

export function dockSymbolName(t, s) {
  const { shape, fill: f } = DOCK_SYMBOLS[s];
  const key = `game.dockScan.symbol.${f}${shape === "circle" ? "Circle" : "Triangle"}`;
  const en = `${f} ${shape}`;
  return t(key, en);
}

/** Mark every striped triangle. The number of targets is not shown; an empty answer is allowed. */
export default function DockScan({ round, draft, setDraft, submit, busy }) {
  const { t } = useI18n();
  const { rows, cols, board } = round.item;
  const marks = draft?.marks ?? [];
  const toggle = (cell) => {
    if (busy) return;
    setDraft((d) => {
      const m = d?.marks ?? [];
      return { marks: m.includes(cell) ? m.filter((x) => x !== cell) : [...m, cell] };
    });
  };

  return (
    <div className="tr-game">
      <p className="tr-instruction tr-target-sample">
        <span className="tr-sample" aria-hidden="true">
          <Glyph shape="triangle" fill="striped" />
        </span>
        {t("game.dockScan.instruction", "Mark every striped triangle.")}
      </p>
      <div className="tr-board tr-board-symbols tr-dock" style={{ "--cols": cols }} dir="ltr">
        {boardRows(rows, cols).flat().map((cell) => {
          const s = board[cell - 1];
          const marked = marks.includes(cell);
          return (
            <button
              key={cell}
              type="button"
              className={`tr-cell${marked ? " is-marked" : ""}`}
              aria-label={fill(t("game.dockScan.accessibility.targetLabel", "Tile {n}: {symbol}"), { n: cell, symbol: dockSymbolName(t, s) })}
              aria-pressed={marked}
              onClick={() => toggle(cell)}
            >
              <Glyph {...DOCK_SYMBOLS[s]} />
            </button>
          );
        })}
      </div>
      <div className="tr-actions">
        <button type="button" className="tr-btn tr-btn-primary" onClick={() => submit({ marks })} disabled={busy}>
          {t("action.check", "Check answer")}
        </button>
      </div>
    </div>
  );
}
