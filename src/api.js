/** Calls the IQSona API. Throws an Error whose .code is the API's error code. */
export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.error || "server_error";
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Fire-and-forget analytics event. Never throws. */
export function track(name, props) {
  const payload = {
    name,
    path: window.location.pathname,
    referrer: name === "page_view" ? document.referrer : undefined,
    props,
  };
  fetch("/api/events", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}
