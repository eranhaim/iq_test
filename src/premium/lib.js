import { useEffect, useRef } from "react";

/** A new id for a round, so a retried "start" never makes two rounds. */
export function newClientRoundId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The last input method used on the page: touch, mouse, pen or keyboard. */
export function useInputMethod() {
  const method = useRef(null);
  useEffect(() => {
    const onPointer = (e) => {
      method.current = ["touch", "mouse", "pen"].includes(e.pointerType) ? e.pointerType : method.current;
    };
    const onKey = (e) => {
      if (["Enter", " ", "Spacebar"].includes(e.key)) method.current = "keyboard";
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  return method;
}

/** Untimed puzzles keep their draft (in this browser) until answered. */
export const drafts = {
  key: (roundId) => `iqs.draft.${roundId}`,
  load(roundId) {
    try {
      return JSON.parse(localStorage.getItem(this.key(roundId)) ?? "null");
    } catch {
      return null;
    }
  },
  save(roundId, value) {
    try {
      localStorage.setItem(this.key(roundId), JSON.stringify(value));
    } catch {
      // storage full or blocked: the draft just isn't kept
    }
  },
  clear(roundId) {
    try {
      localStorage.removeItem(this.key(roundId));
    } catch {
      // ignore
    }
  },
};

/** The round a game screen is showing, kept for this tab so a refresh resumes it. */
export const currentRound = {
  key: (context) => `iqs.round.${context}`,
  get(context) {
    try {
      return sessionStorage.getItem(this.key(context));
    } catch {
      return null;
    }
  },
  set(context, clientRoundId) {
    try {
      sessionStorage.setItem(this.key(context), clientRoundId);
    } catch {
      // ignore
    }
  },
  clear(context) {
    try {
      sessionStorage.removeItem(this.key(context));
    } catch {
      // ignore
    }
  },
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Percent for display only; thresholds are always checked on the raw value. */
export const percent = (raw) => `${Math.round(raw * 100)}%`;

/** Board rows of cell numbers, numbered left to right from the top-left in every language. */
export const boardRows = (rows, cols) =>
  Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (__, c) => r * cols + c + 1));
