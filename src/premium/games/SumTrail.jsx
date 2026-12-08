import { fill, useI18n } from "../../i18n/I18nProvider";
import { boardRows } from "../lib";

const neighbours = (a, b, size) => {
  const [ra, ca] = [Math.floor((a - 1) / size), (a - 1) % size];
  const [rb, cb] = [Math.floor((b - 1) / size), (b - 1) % size];
  return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
};

/**
 * Build a path from S through orthogonal neighbours to E. A tap on a
 * neighbouring unused tile extends it, a tap on the last tile (or Undo) steps
 * back, even after reaching E. Other taps change nothing.
 */
export default function SumTrail({ round, draft, setDraft, submit, busy }) {
  const { t } = useI18n();
  const { size, board, start, end, length, target } = round.item;
  const path = draft?.path ?? [start];
  const last = path[path.length - 1];
  const sum = path.reduce((s, c) => s + board[c - 1], 0);
  const atEnd = last === end;
  const complete = atEnd && path.length === length;

  const tap = (cell) => {
    if (busy) return;
    setDraft((d) => {
      const p = d?.path ?? [start];
      const end_ = p[p.length - 1];
      if (cell === end_ && p.length > 1) return { path: p.slice(0, -1) };
      if (end_ === end || p.includes(cell) || !neighbours(end_, cell, size) || p.length >= length) return d ?? { path: p };
      return { path: [...p, cell] };
    });
  };

  return (
    <div className="tr-game">
      <p className="tr-status tr-sum-status" role="status" aria-live="polite">
        <span>{fill(t("game.sumTrail.target", "Target {target}"), { target })}</span>
        <span>{fill(t("game.sumTrail.current", "Current sum {sum}"), { sum })}</span>
        <span>{fill(t("game.sumTrail.used", "{used} of {length} tiles"), { used: path.length, length })}</span>
      </p>
      <div className="tr-board tr-board-numbers" style={{ "--cols": size }} dir="ltr">
        {boardRows(size, size).flat().map((cell) => {
          const step = path.indexOf(cell);
          const value = board[cell - 1];
          const role = cell === start ? "S" : cell === end ? "E" : null;
          return (
            <button
              key={cell}
              type="button"
              className={`tr-cell tr-num${step >= 0 ? " is-picked" : ""}${role ? ` is-${role}` : ""}`}
              aria-label={
                fill(t("game.sumTrail.accessibility.targetLabel", "Tile {n}, value {value}"), { n: cell, value }) +
                (role === "S" ? `, ${t("game.sumTrail.start", "start")}` : role === "E" ? `, ${t("game.sumTrail.finish", "finish")}` : "") +
                (step >= 0 ? `, ${fill(t("game.sumTrail.step", "step {n}"), { n: step + 1 })}` : "")
              }
              aria-pressed={step >= 0}
              onClick={() => tap(cell)}
            >
              {role && <span className="tr-tag">{role === "S" ? t("game.sumTrail.S", "S") : t("game.sumTrail.E", "E")}</span>}
              <span className="tr-value">{value}</span>
              {step >= 0 && <span className="tr-step">{step + 1}</span>}
            </button>
          );
        })}
      </div>
      {atEnd && !complete && (
        <p className="tr-hint" role="note">
          {fill(t("game.sumTrail.wrongLength", "The path reaches the finish with {used} tiles; it needs {length}. Undo to change it."), {
            used: path.length,
            length,
          })}
        </p>
      )}
      {!atEnd && path.length === length && (
        <p className="tr-hint" role="note">
          {t("game.sumTrail.mustEnd", "The path has every tile it needs but doesn't end on E. Undo to change it.")}
        </p>
      )}
      <div className="tr-actions">
        <button
          type="button"
          className="tr-btn tr-btn-secondary"
          onClick={() => setDraft((d) => ({ path: (d?.path ?? [start]).slice(0, -1) }))}
          disabled={path.length <= 1 || busy}
        >
          {t("action.undo", "Undo last move")}
        </button>
        <button type="button" className="tr-btn tr-btn-primary" onClick={() => submit({ path })} disabled={!complete || busy}>
          {t("action.check", "Check answer")}
        </button>
      </div>
    </div>
  );
}
