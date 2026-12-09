import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// The site's translations: every key in every language, matching placeholders,
// no leftover keys (scripts/check-i18n.mjs). No silent English fallback.
test("every site language has every key with matching placeholders", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const out = execFileSync(process.execPath, ["scripts/check-i18n.mjs", "--strict"], { cwd: root, encoding: "utf8" });
  assert.match(out, /^OK:/m);
});
