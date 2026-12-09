import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { track } from "../api";
import LocaleLink from "../components/LocaleLink";
import PostQuiz, { loadPostQuiz } from "../components/results/PostQuiz";
import { fill, prefixFor, useI18n } from "../i18n/I18nProvider";
import { DOMAINS, PRACTICE } from "./domains";
import { Board, ShapeTransitions, useCellsLabel } from "./visuals";
import "./assessment.css";

const CLIENT_KEY = "iqsona.assessment.clientSessionId";
const PRACTICED_KEY = "iqsona.assessment.practiced";
export const LANG_NAMES = { he: "עברית", en: "English", es: "Español", ru: "Русский", it: "Italiano" };

/** A language's name in the interface language, for sentences ("in English" / "באנגלית"). */
export function languageName(code, uiLang) {
  try {
    return new Intl.DisplayNames([uiLang], { type: "language" }).of(code) ?? LANG_NAMES[code] ?? code;
  } catch {
    return LANG_NAMES[code] ?? code;
  }
}

/** fetch wrapper that keeps the error body (a 409 carries the real current step). */
async function call(path, body) {
  let res;
  try {
    res = await fetch(`/api/assessment${path}`, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error("offline");
    err.code = "offline";
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.error || "server_error";
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

const session = {
  get: (k) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      sessionStorage.setItem(k, v);
    } catch {
      // Storage blocked: the flow still works, without recovery after closing the tab.
    }
  },
  remove: (k) => {
    try {
      sessionStorage.removeItem(k);
    } catch {
      // ignore
    }
  },
};

const practiced = () => new Set((session.get(PRACTICED_KEY) || "").split(",").filter(Boolean));
const markPracticed = (mode) => session.set(PRACTICED_KEY, [...practiced(), mode].join(","));

function Header({ position, total }) {
  const { t } = useI18n();
  const pct = total ? Math.round((position / total) * 100) : 0;
  return (
    <header className="as-header">
      <div className="as-header-inner">
        <LocaleLink to="/" className="brand" aria-label={t("nav.home", "Home")}>
          <img className="brand-logo" src="/assets/logo.svg" alt="" width="28" height="28" />
          <span className="brand-text">IQSona</span>
        </LocaleLink>
        {total > 0 && (
          <span className="as-counter">
            {fill(t("assessment.counter", "Question {current} of {total}"), { current: Math.min(position + 1, total), total })}
          </span>
        )}
      </div>
      {total > 0 && (
        <div
          className="as-progress"
          role="progressbar"
          aria-label={t("assessment.progress", "Assessment progress")}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={position}
        >
          <div style={{ width: `${pct}%` }} />
        </div>
      )}
    </header>
  );
}

/** Radio-style choices; Enter or the button confirms. Nothing is sent until confirmed. */
function Choices({ choices, boards, size, onSubmit, busy, feedback }) {
  const { t } = useI18n();
  const cellsLabel = useCellsLabel();
  const [picked, setPicked] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    if (picked && !busy && !feedback) onSubmit(picked);
  };
  return (
    <form className="as-choices-form" onSubmit={submit}>
      <fieldset className={`as-choices${boards ? " has-boards" : ""}`} disabled={busy || !!feedback}>
        <legend className="sr-only">{t("assessment.chooseOne", "Choose one answer")}</legend>
        {choices.map((c) => {
          const state = feedback ? (c.id === feedback.answer ? " is-answer" : c.id === picked ? " is-wrong" : "") : "";
          return (
            <label key={c.id} className={`as-choice${picked === c.id ? " is-picked" : ""}${state}`}>
              <input type="radio" name="choice" value={c.id} checked={picked === c.id} onChange={() => setPicked(c.id)} />
              {boards?.[c.id] && <Board size={size} marked={boards[c.id]} small numbers={false} label={cellsLabel(boards[c.id])} />}
              <span className="as-choice-text" dir="auto">
                <bdi>{c.text}</bdi>
              </span>
            </label>
          );
        })}
      </fieldset>
      {!feedback && (
        <button type="submit" className="as-btn as-btn-primary" disabled={!picked || busy}>
          {busy ? t("assessment.saving", "Saving…") : t("assessment.confirm", "Confirm answer")}
        </button>
      )}
    </form>
  );
}

/** Plays a memory stimulus once with the given timing, then the mask; calls onDone. */
function Exposure({ size, presentation, timing, stimulus, onDone }) {
  const { t } = useI18n();
  const [lit, setLit] = useState([]);
  const [phase, setPhase] = useState("show");
  useEffect(() => {
    const timers = [];
    let at = 0;
    const at_ = (ms, fn) => timers.push(setTimeout(fn, ms));
    if (presentation === "order") {
      stimulus.forEach((cell, i) => {
        at_(at, () => setLit([cell]));
        at += timing.tileMs;
        if (i < stimulus.length - 1) {
          at_(at, () => setLit([]));
          at += timing.gapMs;
        }
      });
    } else {
      at_(0, () => setLit(stimulus));
      at += timing.exposureMs;
    }
    at_(at, () => {
      setLit([]);
      setPhase("mask");
    });
    at_(at + timing.maskMs, onDone);
    return () => timers.forEach(clearTimeout);
    // Runs once per exposure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="as-exposure">
      <p className="as-hint" aria-live="polite">
        {phase === "show" ? t("assessment.memory.watch", "Watch the board…") : t("assessment.memory.wait", "Get ready to answer…")}
      </p>
      <Board size={size} lit={lit} numbers={false} />
    </div>
  );
}

/**
 * Leaves the exposure if the page is hidden or the screen rotates; the
 * stimulus is never shown again and the item doesn't count.
 */
function useInterruption(active, onInterrupt) {
  const cb = useRef(onInterrupt);
  cb.current = onInterrupt;
  useEffect(() => {
    if (!active) return undefined;
    const hidden = () => document.visibilityState === "hidden" && cb.current("hidden");
    const rotate = () => cb.current("orientation");
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("orientationchange", rotate);
    screen.orientation?.addEventListener?.("change", rotate);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("orientationchange", rotate);
      screen.orientation?.removeEventListener?.("change", rotate);
    };
  }, [active]);
}

/** Unscored memory practice for one mode, with the real timing. */
function MemoryPractice({ mode, timing, onDone }) {
  const { t } = useI18n();
  const item = PRACTICE[mode];
  const [phase, setPhase] = useState("intro");
  const [feedback, setFeedback] = useState(null);
  return (
    <section className="as-card">
      <p className="as-eyebrow">{t("assessment.practice.label", "Practice · not scored")}</p>
      {phase === "intro" && (
        <>
          <h2>{mode === "order" ? t("assessment.memory.orderTitle", "Remember the order") : t("assessment.memory.setTitle", "Remember the tiles")}</h2>
          <p>
            {mode === "order"
              ? t("assessment.memory.orderIntro", "Tiles light up one at a time. Remember which tiles lit up and in what order. Then the board goes blank and the question appears.")
              : t("assessment.memory.setIntro", "Several tiles light up together for about two seconds. Remember which ones. Then the board goes blank and the question appears.")}
          </p>
          <p className="as-hint">{t("assessment.memory.once", "Each board is shown once. Keep this page open and in view while it plays.")}</p>
          <button type="button" className="as-btn as-btn-primary" onClick={() => setPhase("show")}>
            {t("assessment.practice.try", "Try a practice board")}
          </button>
        </>
      )}
      {phase === "show" && (
        <Exposure size={item.size} presentation={mode} timing={timing} stimulus={item.stimulus} onDone={() => setPhase("question")} />
      )}
      {phase === "question" && (
        <>
          <p className="as-prompt">{t(...item.prompt)}</p>
          <Choices
            choices={item.choices}
            boards={mode === "set" ? Object.fromEntries(item.choices.map((c) => [c.id, c.cells])) : null}
            size={item.size}
            feedback={feedback}
            onSubmit={(id) => setFeedback({ picked: id, answer: item.answer })}
          />
          {feedback && (
            <div className="as-feedback" role="status">
              <p>
                {feedback.picked === item.answer
                  ? t("assessment.practice.right", "That's right.")
                  : t("assessment.practice.notQuite", "Not quite: the highlighted answer was the one shown.")}{" "}
                {t("assessment.practice.realNote", "In the assessment you won't see whether an answer was right.")}
              </p>
              <button
                type="button"
                className="as-btn as-btn-primary"
                onClick={() => {
                  markPracticed(mode);
                  onDone();
                }}
              >
                {t("assessment.practice.continue", "Continue to the assessment")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Prompt({ step }) {
  const cellsLabel = useCellsLabel();
  const v = step.visual;
  return (
    <>
      <p className="as-prompt" dir="auto">
        {step.prompt}
      </p>
      {v?.type === "grid_transform" && (
        <div className="as-figure">
          <Board size={v.size} marked={v.marked} label={cellsLabel(v.marked)} />
        </div>
      )}
      {v?.type === "shape_transitions" && (
        <div className="as-figure">
          <ShapeTransitions pairs={v.pairs} />
        </div>
      )}
    </>
  );
}

const DOMAIN_NAME = Object.fromEntries(DOMAINS.map((d) => [d.id, d.name]));

/** One item: question, or memory ready → exposure → question. */
function Runner({ sessionId, initialStep, initialInvalidated, onComplete, onStep }) {
  const { t } = useI18n();
  const [step, setStep] = useState(initialStep);
  const [busy, setBusy] = useState(false);
  const [stimulus, setStimulus] = useState(null);
  const [notice, setNotice] = useState(() =>
    initialInvalidated ? t("assessment.memory.voided", "That memory board was interrupted, so it won't count. On to the next question.") : null,
  );
  const [failure, setFailure] = useState(null); // { retry }
  const [practiceMode, setPracticeMode] = useState(null);
  const exposing = !!stimulus;
  const headingRef = useRef(null);

  useEffect(() => {
    headingRef.current?.focus();
    onStep?.(step);
  }, [step, onStep]);

  const apply = useCallback(
    (data) => {
      if (data.stimulus) return setStimulus(data.stimulus);
      setStimulus(null);
      if (data.invalidated) {
        setNotice(t("assessment.memory.voided", "That memory board was interrupted, so it won't count. On to the next question."));
      }
      if (data.completed) return onComplete(data.attemptId);
      if (data.step) setStep(data.step);
    },
    [onComplete, t],
  );

  /** Runs a request; a lost connection offers a retry of the same request. */
  const run = useCallback(
    async (fn) => {
      setBusy(true);
      setFailure(null);
      try {
        apply(await fn());
      } catch (err) {
        if (err.status === 409 && err.data?.step) {
          // The server's step is the truth (another tab, a retry that already went through).
          apply(err.data);
        } else if (err.code === "content_changed" || err.code === "session_closed") {
          setFailure({ fatal: err.code });
        } else {
          setFailure({ retry: () => run(fn) });
        }
      } finally {
        setBusy(false);
      }
    },
    [apply],
  );

  const interrupt = useCallback(
    (reason) => {
      if (!stimulus) return;
      setStimulus(null);
      run(() => call(`/sessions/${sessionId}/invalidate`, { itemId: step.itemId, reason }));
    },
    [stimulus, run, sessionId, step],
  );
  useInterruption(exposing, interrupt);

  if (failure?.fatal) {
    return (
      <section className="as-card" role="alert">
        <h2>{t("assessment.closed.title", "This assessment can't continue")}</h2>
        <p>
          {failure.fatal === "content_changed"
            ? t("assessment.closed.changed", "The questions were updated after you started, so this attempt can't be scored. Please start a new one.")
            : t("assessment.closed.done", "This attempt has already ended.")}
        </p>
        <LocaleLink to="/quiz" reloadDocument className="as-btn as-btn-primary">
          {t("assessment.startNew", "Start a new assessment")}
        </LocaleLink>
      </section>
    );
  }

  const memoryReady = step.kind === "memory" && step.phase === "ready";
  if (memoryReady && step.firstOfMode && !practiced().has(step.visual.presentation) && practiceMode === null) {
    return <MemoryPractice mode={step.visual.presentation} timing={step.visual.timing} onDone={() => setPracticeMode(step.visual.presentation)} />;
  }

  return (
    <section className="as-card" aria-busy={busy}>
      <p className="as-eyebrow">{t(`assessment.domain.${step.domain}.name`, DOMAIN_NAME[step.domain])}</p>
      <h1 className="sr-only" tabIndex={-1} ref={headingRef}>
        {fill(t("assessment.counter", "Question {current} of {total}"), { current: step.position + 1, total: step.total })}
      </h1>
      {notice && (
        <p className="as-notice" role="status">
          {notice}
        </p>
      )}

      {memoryReady && !stimulus && (
        <div className="as-ready">
          <h2>
            {step.visual.presentation === "order"
              ? t("assessment.memory.orderTitle", "Remember the order")
              : t("assessment.memory.setTitle", "Remember the tiles")}
          </h2>
          <p>{t("assessment.memory.ready", "The board is shown once, then the question appears. Keep this page in view until then.")}</p>
          <Board size={step.visual.size} numbers={false} />
          <button
            type="button"
            className="as-btn as-btn-primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                setNotice(null);
                return call(`/sessions/${sessionId}/exposure`, { itemId: step.itemId });
              })
            }
          >
            {t("assessment.memory.show", "Show the board")}
          </button>
        </div>
      )}

      {memoryReady && stimulus && (
        <Exposure
          key={step.itemId}
          size={step.visual.size}
          presentation={step.visual.presentation}
          timing={step.visual.timing}
          stimulus={stimulus}
          onDone={() => {
            setStimulus(null);
            run(() => call(`/sessions/${sessionId}/exposure/complete`, { itemId: step.itemId }));
          }}
        />
      )}

      {!memoryReady && (
        <>
          <Prompt step={step} />
          <Choices
            key={step.itemId}
            choices={step.choices}
            boards={
              step.visual?.type === "grid_transform" || (step.visual?.type === "memory_grid" && step.visual.presentation === "set")
                ? step.visual.options
                : null
            }
            size={step.visual?.size}
            busy={busy}
            onSubmit={(choiceId) => {
              setNotice(null);
              run(() => call(`/sessions/${sessionId}/answers`, { itemId: step.itemId, choiceId }));
            }}
          />
        </>
      )}

      {failure?.retry && (
        <div className="as-notice is-error" role="alert">
          <p>{t("assessment.offline", "We couldn't reach the server. Your answers so far are saved.")}</p>
          <button type="button" className="as-btn as-btn-secondary" onClick={failure.retry}>
            {t("assessment.retry", "Try again")}
          </button>
        </div>
      )}
    </section>
  );
}

function ChoicePractice({ onDone }) {
  const { t } = useI18n();
  const item = PRACTICE.choice;
  const [feedback, setFeedback] = useState(null);
  return (
    <section className="as-card">
      <p className="as-eyebrow">{t("assessment.practice.label", "Practice · not scored")}</p>
      <p className="as-prompt">{t(...item.prompt)}</p>
      <Choices choices={item.choices} feedback={feedback} onSubmit={(id) => setFeedback({ picked: id, answer: item.answer })} />
      {feedback && (
        <div className="as-feedback" role="status">
          <p>{t(...item.explain)}</p>
          <p className="as-hint">{t("assessment.practice.realNote", "In the assessment you won't see whether an answer was right.")}</p>
          <button type="button" className="as-btn as-btn-primary" onClick={onDone}>
            {t("assessment.begin", "Begin the assessment")}
          </button>
        </div>
      )}
    </section>
  );
}

function Intro({ status, onStart, busy }) {
  const { t, lang } = useI18n();
  const minutes = Math.round(status.itemCount * 0.5);
  return (
    <section className="as-card as-intro">
      <p className="as-eyebrow">{t("assessment.intro.eyebrow", "Reasoning assessment")}</p>
      <h1>{t("assessment.intro.title", "Before you start")}</h1>
      <ul className="as-facts">
        <li>{fill(t("assessment.intro.items", "{count} questions in six areas"), { count: status.itemCount })}</li>
        <li>{fill(t("assessment.intro.time", "About {minutes}–{max} minutes. There is no time limit per question."), { minutes, max: minutes + 10 })}</li>
        <li>{t("assessment.intro.memory", "Memory questions show a board briefly, once. Keep the page in view while it plays.")}</li>
        <li>{t("assessment.intro.resume", "Your progress is saved. If you lose the connection or reload, you continue where you left off.")}</li>
        <li>{fill(t("assessment.intro.lang", "The questions will be in {language}. The language can't change once you start."), { language: languageName(lang, lang) })}</li>
      </ul>
      <div className="as-domains">
        {DOMAINS.map((d) => (
          <span key={d.id} className="as-chip">
            {t(`assessment.domain.${d.id}.name`, d.name)}
          </span>
        ))}
      </div>
      <p className="as-hint">
        {t(
          "assessment.intro.limits",
          "This is a reasoning assessment in pilot form. It is not an IQ test, has not been psychometrically validated and is not a diagnosis.",
        )}
      </p>
      <button type="button" className="as-btn as-btn-primary" onClick={onStart} disabled={busy}>
        {t("assessment.intro.practice", "Start with a practice question")}
      </button>
    </section>
  );
}

/**
 * /quiz: the reasoning assessment. All state lives on the server; this page
 * only shows the step the server releases and sends answers back.
 */
export default function AssessmentPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [post, setPost] = useState(() => loadPostQuiz());
  const [status, setStatus] = useState(null);
  const [view, setView] = useState("loading");
  const [active, setActive] = useState(null); // { session, step }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    document.title = t("assessment.pageTitle", "Reasoning assessment · IQSona");
    document.body.classList.add("as-body");
    return () => document.body.classList.remove("as-body");
  }, [t]);

  const loadSession = useCallback(async (summary) => {
    const data = await call(`/sessions/${summary.id}`);
    if (data.completed) {
      setPost({ stage: "email", attemptId: data.attemptId });
      return;
    }
    setActive({ session: data.session, step: data.step, invalidated: data.invalidated });
    setView("running");
  }, []);

  useEffect(() => {
    if (post) return;
    let cancelled = false;
    call("/status")
      .then((s) => {
        if (cancelled) return;
        setStatus(s);
        if (!s.available) setView("unavailable");
        else if (s.active?.current) setView(s.active.lang === lang ? "resume" : "otherLang");
        else if (!s.locales.includes(lang)) setView("langUnavailable");
        else setView("intro");
      })
      .catch(() => !cancelled && setView("error"));
    return () => {
      cancelled = true;
    };
  }, [lang, post]);

  const begin = async (restart = false) => {
    setBusy(true);
    setError(null);
    try {
      if (restart || !session.get(CLIENT_KEY)) session.set(CLIENT_KEY, crypto.randomUUID());
      const data = await call("/sessions", { lang, clientSessionId: session.get(CLIENT_KEY), restart });
      if (!data.resumed) track("quiz_start", { kind: "reasoning" });
      await loadSession(data.session);
    } catch (err) {
      setError(err.code === "rate_limited" ? "rate" : "start");
    } finally {
      setBusy(false);
    }
  };

  const onStep = useCallback((step) => setActive((a) => (a && a.step !== step ? { ...a, step } : a)), []);

  const complete = useCallback((attemptId) => {
    session.remove(CLIENT_KEY);
    setPost({ stage: "email", attemptId });
  }, []);

  if (post) return <PostQuiz initial={post} />;

  const position = active?.step?.position ?? 0;
  const total = view === "running" ? active.step.total : 0;
  let body;
  if (view === "loading") {
    body = <p className="as-loading">{t("assessment.loading", "Loading…")}</p>;
  } else if (view === "unavailable" || view === "error") {
    body = (
      <section className="as-card" role="alert">
        <h1>{t("assessment.unavailable.title", "The assessment is not available right now")}</h1>
        <p>
          {view === "unavailable"
            ? t("assessment.unavailable.text", "We can't load the questions at the moment. Nothing has been charged. Please try again later.")
            : t("assessment.offline", "We couldn't reach the server. Your answers so far are saved.")}
        </p>
        <LocaleLink to="/" className="as-btn as-btn-secondary">
          {t("assessment.home", "Back to the home page")}
        </LocaleLink>
      </section>
    );
  } else if (view === "langUnavailable") {
    body = (
      <section className="as-card">
        <h1>{t("assessment.langMissing.title", "The questions aren't available in this language yet")}</h1>
        <p>{t("assessment.langMissing.text", "Choose one of these languages to take the assessment:")}</p>
        <div className="as-actions">
          {status.locales.map((l) => (
            <button key={l} type="button" className="as-btn as-btn-secondary" lang={l} onClick={() => navigate(`${prefixFor(l)}/quiz`)}>
              {LANG_NAMES[l]}
            </button>
          ))}
        </div>
      </section>
    );
  } else if (view === "resume" || view === "otherLang") {
    const a = status.active;
    body = (
      <section className="as-card">
        <h1>{t("assessment.resume.title", "Continue your assessment")}</h1>
        <p>
          {fill(t("assessment.resume.text", "You've answered {done} of {total} questions. The questions are in {language}."), {
            done: a.position,
            total: a.total,
            language: languageName(a.lang, lang),
          })}
        </p>
        <div className="as-actions">
          {view === "resume" ? (
            <button type="button" className="as-btn as-btn-primary" disabled={busy} onClick={() => loadSession(a).catch(() => setView("error"))}>
              {t("assessment.resume.continue", "Continue")}
            </button>
          ) : (
            <button type="button" className="as-btn as-btn-primary" lang={a.lang} onClick={() => navigate(`${prefixFor(a.lang)}/quiz`)}>
              {fill(t("assessment.resume.continueIn", "Continue in {language}"), { language: languageName(a.lang, lang) })}
            </button>
          )}
          <button
            type="button"
            className="as-btn as-btn-secondary"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t("assessment.resume.confirmRestart", "Start over? Your answers in the current attempt will be discarded."))) {
                if (status.locales.includes(lang)) setView("practice");
                else setView("langUnavailable");
                setStatus({ ...status, restart: true });
              }
            }}
          >
            {fill(t("assessment.resume.restartIn", "Start over in {language}"), { language: languageName(lang, lang) })}
          </button>
        </div>
      </section>
    );
  } else if (view === "intro") {
    body = <Intro status={status} busy={busy} onStart={() => setView("practice")} />;
  } else if (view === "practice") {
    body = <ChoicePractice onDone={() => begin(!!status.restart)} />;
  } else if (view === "running") {
    body = <Runner sessionId={active.session.id} initialStep={active.step} initialInvalidated={active.invalidated} onComplete={complete} onStep={onStep} />;
  }

  return (
    <div className="as" lang={active?.session?.lang ?? lang} dir={(active?.session?.lang ?? lang) === "he" ? "rtl" : "ltr"}>
      <Header position={position} total={total} />
      <main className="as-main">
        {error && (
          <p className="as-notice is-error" role="alert">
            {error === "rate"
              ? t("assessment.rateLimited", "You've started the assessment many times today. Please try again tomorrow.")
              : t("assessment.offline", "We couldn't reach the server. Your answers so far are saved.")}
          </p>
        )}
        {body}
      </main>
    </div>
  );
}
