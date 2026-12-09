import { useCallback, useEffect, useState } from "react";
import { track } from "../../api";
import { useI18n } from "../../i18n/I18nProvider";
import LocaleLink from "../LocaleLink";
import EmailCapture from "./EmailCapture";
import Checkout from "./Checkout";
import "./results.css";

const STORAGE_KEY = "yourIQ.postQuiz";
const RESUME_WINDOW_MS = 60 * 60 * 1000;

/**
 * Only these fields are ever kept in the browser: no answers and no score.
 * The server scored the attempt and created it before this screen opens.
 */
const storable = ({ stage, attemptId, email }) => ({ stage: stage === "offer" ? "offer" : "email", attemptId, email });

/** The post-assessment state saved for this tab, if it's recent enough to resume. */
export function loadPostQuiz() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    if (!saved?.attemptId || !(Date.now() - saved.savedAt < RESUME_WINDOW_MS)) return null;
    return storable(saved);
  } catch {
    return null;
  }
}

function persist(state) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...storable(state), savedAt: Date.now() }));
  } catch {
    // Private mode etc.: the flow still works, it just won't survive a refresh.
  }
}

/** After the last question: email -> checkout ("offer"), for a finished attempt. */
export default function PostQuiz({ initial }) {
  const { t } = useI18n();
  const [state, setState] = useState(() => storable(initial));

  const update = useCallback((patch) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      persist(next);
      return next;
    });
  }, []);

  const getAttemptId = useCallback(() => Promise.resolve(state.attemptId), [state.attemptId]);

  useEffect(() => {
    persist(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    track("funnel_step", { stage: state.stage });
    window.scrollTo(0, 0);
  }, [state.stage]);

  const screen =
    state.stage === "email" ? (
      <EmailCapture initialEmail={state.email} getAttemptId={getAttemptId} onDone={(email) => update({ stage: "offer", email })} />
    ) : (
      <Checkout getAttemptId={getAttemptId} />
    );

  return (
    <div className="pq">
      <header className="pq-header">
        <div className="pq-wrap">
          <LocaleLink to="/" className="brand" aria-label={t("nav.home", "Home")}>
            <img className="brand-logo" src="/assets/logo.svg" alt="" width="28" height="28" />
            <span className="brand-text">IQSona</span>
          </LocaleLink>
        </div>
      </header>
      <main className="pq-main">{screen}</main>
    </div>
  );
}
