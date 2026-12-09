import { api } from "../api";
import { normalizeTag } from "./negotiate";

/**
 * The visitor's explicit language choice in this browser. Only the language
 * id is stored; no entry means "use the browser language".
 */
const KEY = "iqsona.lang";

export function getLocalLanguage() {
  try {
    return normalizeTag(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function setLocalLanguage(lang) {
  try {
    if (lang) localStorage.setItem(KEY, lang);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the choice still applies through the URL.
  }
}

/** Saves (or clears, with null) the signed-in user's account preference. */
export function saveAccountLanguage(lang) {
  return api("/me/language", { method: "PUT", body: { lang } }).catch(() => {});
}
