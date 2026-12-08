import { useCallback, useEffect, useRef, useState } from "react";
import { api, track } from "../../api";
import { useI18n } from "../../i18n/I18nProvider";
import LocaleLink from "../LocaleLink";
import Calculating from "./Calculating";
import EmailCapture from "./EmailCapture";
import Checkout from "./Checkout";
import "./results.css";

const STORAGE_KEY = "yourIQ.postQuiz";
const RESUME_WINDOW_MS = 60 * 60 * 1000;

/**
 * Only these fields are ever kept in the browser. No score: the server scores
 * the quiz and returns the result only to members. The answers are dropped
 * once the server has saved the attempt.
 */
function storable({ stage, answers, seconds, attemptId, email }) {
  return attemptId
    ? { stage, attemptId, email }
    : { stage, answers, seconds, email };
}

/** The post-quiz state saved for this tab, if it's recent enough to resume. */
export function loadPostQuiz() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    if (!saved || !(Date.now() - saved.savedAt < RESUME_WINDOW_MS)) return null;
    if (!saved.attemptId && !saved.answers) return null;
    return storable(saved);
  } catch {
    return null;
  }
}

function persist(state) {
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...storable(state), savedAt: Date.now() }),
    );
  } catch {
    // Private mode etc.: the flow still works, it just won't survive a refresh.
  }
}

/**
 * After the last question: "calculating" -> email -> checkout ("offer").
 * `initial` holds the answers ({ answers, seconds }) or, when resumed, the
 * stage, attemptId and email.
 */
export default function PostQuiz({ initial }) {
  const { lang } = useI18n();
  const [state, setState] = useState(() => {
    const next = { stage: "calculating", ...initial };
    // "proof" was a social-proof screen that no longer exists.
    if (next.stage === "proof") next.stage = "calculating";
    return next;
  });
  const attemptPromise = useRef(null);

  const update = useCallback((patch) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      persist(next);
      return next;
    });
  }, []);

  // Save the attempt once; later steps wait on this promise for its id.
  const saveAttempt = useCallback(() => {
    if (!attemptPromise.current) {
      attemptPromise.current = state.attemptId
        ? Promise.resolve(state.attemptId)
        : api("/me/quiz-attempts", {
            method: "POST",
            body: {
              answers: state.answers,
              durationSeconds: state.seconds,
              lang,
            },
          }).then((res) => {
            update({ attemptId: res.id });
            return res.id;
          });
      // If saving failed, the next caller retries.
      attemptPromise.current.catch(() => {
        attemptPromise.current = null;
      });
    }
    return attemptPromise.current;
  }, [state, lang, update]);

  useEffect(() => {
    persist(state);
    saveAttempt().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    track("funnel_step", { stage: state.stage });
    window.scrollTo(0, 0);
  }, [state.stage]);

  let screen;
  if (state.stage === "calculating") {
    screen = <Calculating onDone={() => update({ stage: "email" })} />;
  } else if (state.stage === "email") {
    screen = (
      <EmailCapture
        initialEmail={state.email}
        getAttemptId={saveAttempt}
        onDone={(email) => update({ stage: "offer", email })}
      />
    );
  } else {
    screen = <Checkout getAttemptId={saveAttempt} />;
  }

  return (
    <div className="pq">
      <header className="pq-header">
        <div className="pq-wrap">
          <LocaleLink to="/" className="brand" aria-label="Home">
            <img className="brand-logo" src="/assets/logo.svg" alt="" width="28" height="28" />
            <span className="brand-text">yourIQ</span>
          </LocaleLink>
        </div>
      </header>
      <main className="pq-main">{screen}</main>
    </div>
  );
}
