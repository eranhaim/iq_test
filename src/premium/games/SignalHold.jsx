import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fill, useI18n } from "../../i18n/I18nProvider";
import { Glyph, SIGNAL_SYMBOLS } from "../Symbols";

export function signalName(t, symbol) {
  const names = {
    arrowUp: ["game.signalHold.symbol.arrowUp", "the up arrow"],
    arrowDown: ["game.signalHold.symbol.arrowDown", "the down arrow"],
    circle: ["game.signalHold.symbol.circle", "the circle"],
    stripedUp: ["game.signalHold.symbol.stripedUp", "the striped up arrow"],
    hollowUp: ["game.signalHold.symbol.hollowUp", "the hollow up arrow"],
    stripedDown: ["game.signalHold.symbol.stripedDown", "the striped down arrow"],
  };
  return t(...names[symbol]);
}

/**
 * Ten trials. Each waits, shows a symbol and opens a response window from the
 * symbol's onset (measured when it is put on the page). A press before
 * the symbol ends the trial as early; the first press in the window counts;
 * input between trials, repeats from a held key and later presses are
 * ignored. The server classifies every trial from the press times.
 */
export default function SignalHold({ round, submit, setSensitive, busy }) {
  const { t } = useI18n();
  const { trials, windowMs, timing } = round.item;
  const [index, setIndex] = useState(-1); // -1: get ready
  const [showing, setShowing] = useState(false);
  const state = useRef({ phase: "ready", index: -1, presses: trials.map(() => []), onset: 0, scheduled: 0, timers: [] });

  const clearTimers = () => {
    state.current.timers.forEach(clearTimeout);
    state.current.timers = [];
  };
  const later = (fn, ms) => state.current.timers.push(setTimeout(fn, ms));

  const finish = useCallback(() => {
    state.current.phase = "done";
    setSensitive(false);
    submit({ trials: state.current.presses.map((p) => ({ presses: p })) });
  }, [setSensitive, submit]);

  const startTrial = useCallback(
    (i) => {
      const s = state.current;
      if (i >= trials.length) return finish();
      s.index = i;
      setIndex(i);
      setShowing(false);
      s.phase = "wait";
      s.scheduled = performance.now() + trials[i].waitMs;
      later(() => {
        s.phase = "show-pending";
        setShowing(true); // the onset is stamped when the symbol is in the page (below)
      }, trials[i].waitMs);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trials, windowMs, finish],
  );

  const endTrial = (i) => {
    const s = state.current;
    clearTimers();
    s.phase = "gap";
    setShowing(false);
    later(() => startTrial(i + 1), timing.interTrialMs);
  };

  const press = useCallback(() => {
    const s = state.current;
    const now = performance.now();
    const i = s.index;
    if (i < 0) return;
    if (s.phase === "wait" || s.phase === "show-pending") {
      // Before the symbol is on screen: early. Ends the trial.
      s.presses[i].push(Math.min(-1, Math.round(now - s.scheduled)));
      endTrial(i);
    } else if (s.phase === "show") {
      s.presses[i].push(Math.round(now - s.onset));
      endTrial(i);
    }
    // ready, gap, done: ignored
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The symbol is now in the DOM; it is painted with the next frame (at most
  // one frame, about 16 ms, later). The window opens here.
  useLayoutEffect(() => {
    const s = state.current;
    if (!showing || s.phase !== "show-pending") return;
    s.onset = performance.now();
    s.phase = "show";
    const i = s.index;
    later(() => endTrial(i), windowMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing]);

  useEffect(() => {
    setSensitive(true);
    const s = state.current;
    s.timers.push(setTimeout(() => startTrial(0), 1500));
    return () => {
      s.phase = "done";
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== " " && e.key !== "Enter" && e.key !== "Spacebar") return;
      e.preventDefault();
      if (!e.repeat) press();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  const trial = index >= 0 ? trials[index] : null;
  return (
    <div className="tr-game tr-signal">
      <p className="tr-status" aria-live="off">
        {index < 0
          ? t("game.signalHold.getReady", "Get ready…")
          : fill(t("game.signalHold.trialOf", "Trial {current} of {total}"), { current: index + 1, total: trials.length })}
      </p>
      <div className="tr-stage" aria-hidden="true">
        {showing && trial && <Glyph {...SIGNAL_SYMBOLS[trial.symbol]} />}
        {!showing && <span className="tr-fixation">+</span>}
      </div>
      <button
        type="button"
        className="tr-respond"
        onPointerDown={(e) => {
          e.preventDefault();
          press();
        }}
        onClick={(e) => {
          // Assistive technology activates with a click that has no pointer.
          if (e.detail === 0) press();
        }}
        disabled={busy}
      >
        {t("game.signalHold.respond", "Respond")}
      </button>
      <p className="tr-hint">{t("game.signalHold.keyHint", "Or press Space.")}</p>
    </div>
  );
}
