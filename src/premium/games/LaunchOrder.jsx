import { useState } from "react";
import { fill, useI18n } from "../../i18n/I18nProvider";

/** Clue text from its parts; letters are card names in every language. */
export function clueLabel(t, c) {
  switch (c.t) {
    case "=":
      return fill(t("game.launchOrder.clue.atPosition", "{a} in position {position}"), { a: c.a, position: c.pos });
    case "<":
      return fill(t("game.launchOrder.clue.before", "{a} before {b}"), c);
    case "~":
      return fill(t("game.launchOrder.clue.adjacent", "{a} next to {b}"), c);
    default:
      return fill(t("game.launchOrder.clue.immediatelyBefore", "{a} immediately before {b}"), c);
  }
}

export const clueCode = (c) => (c.t === "=" ? `${c.a}=${c.pos}` : `${c.a}${c.t}${c.b}`);

/**
 * Place every card once. Tap a card to put it in the first free position, or
 * drag it onto a position. Tap a placed card to select it, then move it
 * earlier or later, or take it back. The clues stay visible.
 */
export default function LaunchOrder({ round, draft, setDraft, submit, busy }) {
  const { t } = useI18n();
  const { letters, clues } = round.item;
  const slots = draft?.slots ?? letters.map(() => null);
  const [selected, setSelected] = useState(null);
  const pool = letters.filter((l) => !slots.includes(l));
  const save = (next) => setDraft({ slots: next });
  // Taps on the pool go through the latest state, so quick taps all land.
  const placeFirstFreeLatest = (letter) =>
    setDraft((d) => {
      const s = d?.slots ?? letters.map(() => null);
      if (s.includes(letter)) return d;
      const free = s.indexOf(null);
      if (free < 0) return d;
      const next = [...s];
      next[free] = letter;
      return { slots: next };
    });

  const place = (letter, index) => {
    const next = slots.map((s) => (s === letter ? null : s));
    const displaced = next[index];
    const from = slots.indexOf(letter);
    next[index] = letter;
    if (displaced && from >= 0) next[from] = displaced; // swap when moving between positions
    save(next);
  };
  const move = (delta) => {
    const from = slots.indexOf(selected);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= slots.length) return;
    const next = [...slots];
    [next[from], next[to]] = [next[to], next[from]];
    save(next);
  };
  const remove = () => {
    save(slots.map((s) => (s === selected ? null : s)));
    setSelected(null);
  };

  const onDrop = (index) => (e) => {
    e.preventDefault();
    const letter = e.dataTransfer.getData("text/plain");
    if (letters.includes(letter)) place(letter, index);
  };
  const dragProps = (letter) => ({
    draggable: !busy,
    onDragStart: (e) => e.dataTransfer.setData("text/plain", letter),
  });

  const selIndex = slots.indexOf(selected);

  return (
    <div className="tr-game tr-launch">
      <section className="tr-clues" aria-labelledby="clues-title">
        <h2 id="clues-title" className="tr-subtitle">{t("game.launchOrder.clues", "Clues")}</h2>
        <ul>
          {clues.map((c) => (
            <li key={clueCode(c)}>{clueLabel(t, c)}</li>
          ))}
        </ul>
      </section>

      <div className="tr-launch-work">
        <ol className="tr-slots" aria-label={t("game.launchOrder.order", "Launch order")}>
          {slots.map((letter, i) => (
            <li key={i} onDragOver={(e) => e.preventDefault()} onDrop={onDrop(i)}>
              <span className="tr-slot-label">{fill(t("game.launchOrder.position", "Position {n}"), { n: i + 1 })}</span>
              <button
                type="button"
                className={`tr-lcard${letter ? "" : " is-empty"}${letter && letter === selected ? " is-selected" : ""}`}
                aria-pressed={letter ? letter === selected : undefined}
                aria-label={
                  letter
                    ? fill(t("game.launchOrder.placedLabel", "Position {n}: card {card}"), { n: i + 1, card: letter })
                    : fill(t("game.launchOrder.emptyLabel", "Position {n}: empty"), { n: i + 1 })
                }
                onClick={() => {
                  if (busy) return;
                  if (letter) setSelected(letter === selected ? null : letter);
                  else if (selected) place(selected, i);
                }}
                {...(letter ? dragProps(letter) : {})}
              >
                {letter ?? "·"}
              </button>
            </li>
          ))}
        </ol>

        {selected && selIndex >= 0 && (
          <div className="tr-move" role="group" aria-label={fill(t("game.launchOrder.moveCard", "Move card {card}"), { card: selected })}>
            <button type="button" className="tr-btn tr-btn-secondary" onClick={() => move(-1)} disabled={selIndex === 0 || busy}>
              {t("game.launchOrder.earlier", "Earlier")}
            </button>
            <button type="button" className="tr-btn tr-btn-secondary" onClick={() => move(1)} disabled={selIndex === slots.length - 1 || busy}>
              {t("game.launchOrder.later", "Later")}
            </button>
            <button type="button" className="tr-btn tr-btn-ghost" onClick={remove} disabled={busy}>
              {t("game.launchOrder.takeBack", "Take back")}
            </button>
          </div>
        )}

        <div className="tr-pool" aria-label={t("game.launchOrder.unplaced", "Cards to place")} role="group">
          {pool.length === 0 ? (
            <p className="tr-hint">{t("game.launchOrder.allPlaced", "All cards are placed.")}</p>
          ) : (
            pool.map((letter) => (
              <button
                key={letter}
                type="button"
                className="tr-lcard"
                onClick={() => !busy && placeFirstFreeLatest(letter)}
                aria-label={fill(t("game.launchOrder.placeLabel", "Place card {card}"), { card: letter })}
                {...dragProps(letter)}
              >
                {letter}
              </button>
            ))
          )}
        </div>
      </div>

      <div className="tr-actions">
        <button
          type="button"
          className="tr-btn tr-btn-primary"
          onClick={() => submit({ order: slots })}
          disabled={slots.includes(null) || busy}
        >
          {t("action.check", "Check answer")}
        </button>
      </div>
    </div>
  );
}
