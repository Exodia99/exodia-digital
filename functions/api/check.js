// POST /api/check: free website check. Body: { "url": "yourbusiness.com" }.
// Fetches that one public homepage and returns scores with advice. The checked site is not stored;
// only the usual salted-hash rate-limit counters are written to D1.

import { json, sameOrigin, readJson, visitorKey, allow } from "../lib/guard.js";
import { analyze, CheckError } from "../lib/sitecheck.js";

const MESSAGES = {
  "invalid-url": "Please enter a public website address, like yourbusiness.com.",
  unreachable: "We couldn't reach that website. Check the address and try again.",
  blocked: "That website blocked our check. Some security services stop automated visits.",
  "http-error": "That address returned an error page. Check the address and try again.",
  "not-html": "That address isn't a web page. Enter your homepage address.",
  "too-large": "That page is too large for the quick check.",
  "too-many-redirects": "That website redirects too many times to check.",
};

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ status: "error" }, 405);
  if (!sameOrigin(request)) return json({ status: "error", message: "Request not allowed." }, 403);

  const body = await readJson(request);
  if (!body || typeof body.url !== "string") return json({ status: "invalid", message: MESSAGES["invalid-url"] }, 400);

  if (!env.DB) return json({ status: "offline", message: "The checker is offline right now. Please try again later." }, 503);
  try {
    const visitor = await visitorKey(request, env);
    const okShort = await allow(env.DB, `chk10m:${visitor}`, 600, 8);
    const okDay = okShort && (await allow(env.DB, `chkday:${visitor}`, 86400, 40));
    const okAll = okDay && (await allow(env.DB, "chkall", 86400, 2000));
    if (!okShort || !okDay || !okAll) {
      return json({ status: "limited", message: "You've run several checks already. Please try again a little later." }, 429);
    }
  } catch {
    return json({ status: "offline", message: "The checker is offline right now. Please try again later." }, 503);
  }

  try {
    return json({ status: "ok", report: await analyze(body.url, new URL(request.url).hostname) });
  } catch (e) {
    const code = e instanceof CheckError ? e.code : "unreachable";
    const status = code === "invalid-url" ? 400 : 422;
    return json({ status: code === "invalid-url" ? "invalid" : "failed", code, message: MESSAGES[code] || MESSAGES.unreachable }, status);
  }
}
