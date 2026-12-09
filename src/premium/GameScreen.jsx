import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { fill, useI18n } from "../i18n/I18nProvider";
import LocaleLink from "../components/LocaleLink";
import { GAME_TEXT, TIMED } from "./content";
import DockScan from "./games/DockScan";
import LaunchOrder from "./games/LaunchOrder";
import LightTrail from "./games/LightTrail";
import RuleMachine from "./games/RuleMachine";
import ShiftedWindow from "./games/ShiftedWindow";
import SignalHold from "./games/SignalHold";
import SumTrail from "./games/SumTrail";
import { currentRound, drafts, newClientRoundId, useInputMethod } from "./lib";
import Paywall from "./Paywall";
import RoundResult from "./RoundResult";

const COMPONENTS = {
  lightTrail: LightTrail,
  shiftedWindow: ShiftedWindow,
  launchOrder: LaunchOrder,
  ruleMachine: RuleMachine,
  sumTrail: SumTrail,
  dockScan: DockScan,
  signalHold: SignalHold,
};

/** Example content shown before a tutorial or first round (validated spec, game.{id}.example). */
function Intro({ game, kind, level, workout, onStart, onLevel, busy }) {
  const { t } = useI18n();
  const text = GAME_TEXT[game];
  return (
    <section className="tr-intro">
      <p className="tr-eyebrow">
        {kind === "tutorial"
          ? t("game.unscoredExample", "Unscored example")
          : kind === "practice"
            ? t("game.practiceLabel", "Practice (not counted)")
            : workout
            ? fill(t("workout.step", "Exercise {current} of {total}"), { current: workout.position, total: 3 })
            : fill(t("game.levelN", "Level {level}"), { level })}
      </p>
      <p className="tr-instruction">{t(`game.${game}.description`, text.description)}</p>
      {kind === "tutorial" && <p className="tr-hint">{t(`game.${game}.example`, text.example)}</p>}
      {TIMED.has(game) && kind !== "tutorial" && (
        <p className="tr-hint">{t("game.timedNote", "Timed: the round stops if you leave this screen while it runs.")}</p>
      )}
      {kind === "scored" && !workout && (
        <label className="tr-level-pick">
          {t("game.chooseLevel", "Level")}
          <select value={level} onChange={(e) => onLevel(Number(e.target.value))} disabled={busy}>
            {[1, 2, 3, 4, 5].map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="tr-actions">
        <button type="button" className="tr-btn tr-btn-primary" onClick={onStart} disabled={busy}>
          {kind === "tutorial" ? t("game.startExample", "Start the example") : t("game.start", "Start round")}
        </button>
      </div>
    </section>
  );
}

/**
 * One game round from start to feedback. The round id lives in this tab's
 * session, so a refresh resumes it: an untimed puzzle comes back with its
 * draft, a timed round that was cut off is void and a new one is offered, and
 * a finished round shows its stored result.
 */
export default function GameScreen() {
  const { game } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { t, prefix } = useI18n();
  const kind = ["tutorial", "practice"].includes(search.get("kind")) ? search.get("kind") : "scored";
  const pos = search.get("pos") ? Number(search.get("pos")) : null;
  const practiceOf = search.get("of");
  const context = `${game}:${kind}:${pos ?? practiceOf ?? ""}`;
  const Game = COMPONENTS[game];
  const text = GAME_TEXT[game];

  const [phase, setPhase] = useState("loading"); // loading intro playing saving result interrupted error paywall
  const [round, setRound] = useState(null);
  const [level, setLevel] = useState(1);
  const [draft, setDraftState] = useState(null);
  const [pending, setPending] = useState(null); // an answer waiting to be saved
  const [error, setError] = useState(null);
  const [workout, setWorkout] = useState(null);
  const sensitive = useRef(false);
  const roundRef = useRef(null);
  const phaseRef = useRef(phase);
  const inputMethod = useInputMethod();
  phaseRef.current = phase;
  roundRef.current = round;

  const fail = (err) => {
    if (err?.code === "premium_required") return setPhase("paywall");
    if (["already_done", "not_in_workout", "no_workout"].includes(err?.code)) return navigate(`${prefix}/train`);
    setError(err?.code || "network");
    setPhase("error");
  };

  // Start-up: the user's level, today's workout slot, and any round to resume.
  useEffect(() => {
    if (!Game) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const { games } = await api("/premium/games");
        if (cancelled) return;
        setLevel(games.find((g) => g.id === game)?.level ?? 1);
        if (pos) {
          const { workout: w } = await api("/premium/workout/today");
          if (cancelled) return;
          setWorkout(w);
        }
        const saved = currentRound.get(context);
        if (saved) {
          const { round: r } = await api("/premium/rounds", {
            method: "POST",
            body: { clientRoundId: saved, game, kind, workoutPosition: pos ?? undefined, practiceOf: practiceOf ?? undefined },
          });
          if (cancelled) return;
          if (r.status === "completed") {
            setRound(r);
            return setPhase("result");
          }
          if (r.status === "active" && !TIMED.has(game)) {
            setRound(r);
            setDraftState(drafts.load(r.id));
            return setPhase("playing");
          }
          if (r.status === "active") {
            // A timed round cut off by a reload: void it, offer a new item.
            await api(`/premium/rounds/${r.id}/void`, { method: "POST", body: { reason: "interrupted" } });
            currentRound.clear(context);
            return setPhase("interrupted");
          }
          currentRound.clear(context);
          if (r.status === "void" && r.voidReason === "interrupted") return setPhase("interrupted");
        }
        setPhase("intro");
      } catch (err) {
        if (!cancelled) fail(err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, context]);

  const voidRound = useCallback(
    (reason) => {
      const r = roundRef.current;
      sensitive.current = false;
      if (!r || r.status !== "active") return;
      api(`/premium/rounds/${r.id}/void`, { method: "POST", body: { reason } }).catch(() => {});
      currentRound.clear(context);
    },
    [context],
  );

  // Leaving the app during exposure or measurement voids the round.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && sensitive.current && phaseRef.current === "playing") {
        voidRound("interrupted");
        setPhase("interrupted");
      }
    };
    const onRotate = () => {
      if (sensitive.current && phaseRef.current === "playing") {
        voidRound("interrupted");
        setPhase("interrupted");
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.screen?.orientation?.addEventListener?.("change", onRotate);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.screen?.orientation?.removeEventListener?.("change", onRotate);
    };
  }, [voidRound]);

  // Leaving the screen (or switching language) mid-exposure voids the round too.
  useEffect(
    () => () => {
      if (sensitive.current && phaseRef.current === "playing") voidRound("interrupted");
      if (phaseRef.current === "result") currentRound.clear(context);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const setSensitive = useCallback((value) => {
    sensitive.current = value;
  }, []);

  const start = async (startKind = kind) => {
    setPhase("loading");
    const clientRoundId = newClientRoundId();
    const ctx = startKind === kind ? context : `${game}:${startKind}:`;
    currentRound.set(ctx, clientRoundId);
    try {
      const { round: r } = await api("/premium/rounds", {
        method: "POST",
        body: {
          clientRoundId,
          game,
          kind: startKind,
          level: startKind === "scored" && !pos ? level : undefined,
          workoutPosition: startKind === "scored" ? (pos ?? undefined) : undefined,
          practiceOf: startKind === "practice" ? practiceOf : undefined,
        },
      });
      setRound(r);
      setDraftState(null);
      setPhase("playing");
    } catch (err) {
      currentRound.clear(ctx);
      fail(err);
    }
  };

  /** Accepts a value or an updater, so quick taps never overwrite each other. */
  const setDraft = useCallback((value) => {
    setDraftState((prev) => {
      const next = typeof value === "function" ? value(prev) : value;
      if (roundRef.current) drafts.save(roundRef.current.id, next);
      return next;
    });
  }, []);

  /** Saves an answer; safe to retry (the server counts a round once). */
  const submit = async (response) => {
    const r = roundRef.current;
    setPending(response);
    setPhase("saving");
    try {
      const { round: done } = await api(`/premium/rounds/${r.id}/submit`, {
        method: "POST",
        body: { response, inputMethod: inputMethod.current ?? undefined },
      });
      drafts.clear(r.id);
      setRound(done);
      setPending(null);
      setPhase("result");
    } catch (err) {
      if (err.code === "premium_required") return setPhase("paywall");
      if (err.code === "round_void") return setPhase("interrupted");
      setError(err.code);
      setPhase("unsaved");
    }
  };

  const answer = async (index, choice) => {
    setPhase("saving");
    try {
      const res = await api(`/premium/rounds/${round.id}/answer`, {
        method: "POST",
        body: { index, choice, inputMethod: inputMethod.current ?? undefined },
      });
      setRound(res.round);
      setPhase("playing");
    } catch (err) {
      if (err.code === "premium_required") return setPhase("paywall");
      fail(err);
    }
  };

  const acceptLevel = async (newLevel) => {
    try {
      await api(`/premium/games/${game}/level`, { method: "POST", body: { level: newLevel } });
      setLevel(newLevel);
      setRound((r) => ({ ...r, result: { ...r.result, recommendation: { ...r.result.recommendation, offer: null } } }));
    } catch (err) {
      fail(err);
    }
  };

  const exit = () => {
    if (phase === "playing" || phase === "saving") voidRound("cancelled");
    navigate(`${prefix}${pos ? "/train" : `/train/games/${game}`}`);
  };

  const playAgain = () => {
    currentRound.clear(context);
    setRound(null);
    setPhase("intro");
  };

  const finishToday = async () => {
    await api("/premium/workout/today/finish", { method: "POST" }).catch(() => {});
    currentRound.clear(context);
    navigate(`${prefix}/train`);
  };

  const nextExercise = () => {
    currentRound.clear(context);
    const next = workout?.items.find((i) => i.position > pos && !i.completed);
    if (next) navigate(`${prefix}/train/play/${next.game}?pos=${next.position}`);
    else navigate(`${prefix}/train`);
  };

  if (!Game) {
    return (
      <div className="tr-panel">
        <p>{t("game.unknown", "This game doesn't exist.")}</p>
        <LocaleLink to="/train/games">{t("nav.games", "Games")}</LocaleLink>
      </div>
    );
  }
  if (phase === "paywall") return <Paywall />;

  const name = t(`game.${game}.name`, text.name);
  let actions = null;
  if (phase === "result") {
    const lastInWorkout = pos && !workout?.items.some((i) => i.position > pos && !i.completed);
    actions = pos && round.kind === "scored" ? (
      <>
        <button type="button" className="tr-btn tr-btn-primary" onClick={nextExercise}>
          {lastInWorkout ? t("workout.seeSummary", "See today's summary") : t("workout.next", "Next exercise")}
        </button>
        {!lastInWorkout && (
          <button type="button" className="tr-btn tr-btn-ghost" onClick={finishToday}>
            {t("action.finishToday", "Finish for today")}
          </button>
        )}
      </>
    ) : (
      <>
        <button type="button" className="tr-btn tr-btn-primary" onClick={playAgain}>
          {round.kind === "tutorial" ? t("game.playScored", "Play a scored round") : t("game.next", "Next challenge")}
        </button>
        {round.kind !== "tutorial" && !TIMED.has(game) && round.result.raw < 1 && (
          <button
            type="button"
            className="tr-btn tr-btn-secondary"
            onClick={() => {
              currentRound.clear(context);
              navigate(`${prefix}/train/play/${game}?kind=practice&of=${round.kind === "practice" && practiceOf ? practiceOf : round.id}`);
            }}
          >
            {t("game.practiceAgain", "Practice this puzzle again (not counted)")}
          </button>
        )}
        <LocaleLink to="/train/games" className="tr-btn tr-btn-ghost">
          {t("game.backToGames", "Back to games")}
        </LocaleLink>
      </>
    );
  }

  return (
    <div className="tr-play" data-game={game}>
      <header className="tr-play-head">
        <button type="button" className="tr-exit" onClick={exit}>
          <span aria-hidden="true" className="tr-back-icon">‹</span> {t("game.exit", "Exit")}
        </button>
        <div>
          <h1 className="tr-play-title">{name}</h1>
          {round && (
            <p className="tr-play-sub">
              {round.kind === "tutorial"
                ? t("game.unscoredExample", "Unscored example")
                : round.kind === "practice"
                  ? t("game.practiceLabel", "Practice (not counted)")
                  : fill(t("game.levelN", "Level {level}"), { level: round.level })}
              {pos && round.kind === "scored" ? ` · ${fill(t("workout.step", "Exercise {current} of {total}"), { current: pos, total: 3 })}` : ""}
            </p>
          )}
        </div>
      </header>

      {phase === "loading" && <p className="tr-loading" role="status">{t("common.loading", "Loading…")}</p>}

      {phase === "error" && (
        <div className="tr-panel" role="alert">
          <p>{t("common.loadError", "Something went wrong. Please try again.")}</p>
          <button type="button" className="tr-btn tr-btn-primary" onClick={() => window.location.reload()}>
            {t("common.retry", "Try again")}
          </button>
          {error && <small className="tr-muted"> ({error})</small>}
        </div>
      )}

      {phase === "intro" && (
        <Intro game={game} kind={kind} level={level} workout={pos ? { position: pos } : null} onStart={() => start()} onLevel={setLevel} />
      )}

      {phase === "interrupted" && (
        <div className="tr-panel" role="status">
          <p>{t("session.interrupted", "The round was interrupted. Start a new challenge at the same level.")}</p>
          <button type="button" className="tr-btn tr-btn-primary" onClick={() => start()}>
            {t("game.newChallenge", "Start a new challenge")}
          </button>
        </div>
      )}

      {(phase === "playing" || phase === "saving") && round && (
        <>
          {game !== "dockScan" && (
            // Dock Scan shows its instruction next to a sample of the target.
            <p className="tr-instruction tr-instruction-inline">
              {fill(t(`game.${game}.instruction`, text.instruction), { target: round.item.target, length: round.item.length })}
            </p>
          )}
          <Game
            key={round.id}
            round={round}
            draft={draft}
            setDraft={setDraft}
            submit={submit}
            answer={answer}
            onDone={() => setPhase("result")}
            setSensitive={setSensitive}
            busy={phase === "saving"}
          />
        </>
      )}

      {phase === "unsaved" && (
        <div className="tr-panel" role="alert">
          <p>{t("result.notSaved", "Your result hasn't been saved yet.")}</p>
          <button type="button" className="tr-btn tr-btn-primary" onClick={() => submit(pending)}>
            {t("common.retry", "Try again")}
          </button>
        </div>
      )}

      {phase === "result" && round?.result && (
        <RoundResult round={round} onAcceptLevel={acceptLevel} actions={actions} />
      )}
    </div>
  );
}
