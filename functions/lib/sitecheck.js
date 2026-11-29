// Free website check: fetches one public homepage and scores speed, mobile fit, contact buttons,
// Google basics, security and sharing. Nothing about the checked site is stored.

const UA = "ExodiaWebsiteCheck/1.0 (+https://exodiadigitals.com)";
const PAGE_TIMEOUT_MS = 9000;
const SIDE_TIMEOUT_MS = 4000;
const MAX_HTML_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const BLOCKED_SUFFIXES = [".local", ".localhost", ".internal", ".lan", ".home", ".corp", ".intranet", ".test", ".invalid", ".example", ".onion", ".arpa"];

export class CheckError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// Turn what the visitor typed into a safe public http(s) URL, or throw CheckError("invalid-url").
export function normalizeUrl(input) {
  if (typeof input !== "string") throw new CheckError("invalid-url");
  let text = input.trim();
  if (!text || text.length > 300 || /\s/.test(text)) throw new CheckError("invalid-url");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = "https://" + text;
  return safeUrl(text);
}

function safeUrl(text, base) {
  let u;
  try {
    u = new URL(text, base);
  } catch {
    throw new CheckError("invalid-url");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new CheckError("invalid-url");
  if (u.username || u.password) throw new CheckError("invalid-url");
  if (u.port && u.port !== "80" && u.port !== "443") throw new CheckError("invalid-url");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host.length > 253) throw new CheckError("invalid-url");
  if (host.includes(":") || host.startsWith("[") || /^[\d.]+$/.test(host) || /^0x/i.test(host)) throw new CheckError("invalid-url");
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) throw new CheckError("invalid-url");
  const labels = host.split(".");
  if (labels.length < 2 || !/^(xn--[a-z0-9-]+|[a-z]{2,63})$/.test(labels[labels.length - 1])) throw new CheckError("invalid-url");
  if (!labels.every((l) => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(l))) throw new CheckError("invalid-url");
  u.hash = "";
  return u;
}

async function timedFetch(url, ms, extra = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, {
      redirect: "manual",
      signal: ctrl.signal,
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "en" },
      ...extra,
    });
  } finally {
    clearTimeout(timer);
  }
}

// Read at most `limit` bytes within `ms` milliseconds. A bigger or slower page is not an error:
// we keep what arrived and mark it `cut`, so large page-builder sites can still be checked.
async function readLimited(res, limit, ms) {
  if (!res.body) return { text: "", size: 0, cut: false };
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  let cut = false;
  const deadline = Date.now() + ms;
  for (;;) {
    const left = deadline - Date.now();
    let timer;
    const step = await Promise.race([
      reader.read(),
      new Promise((r) => (timer = setTimeout(() => r(null), Math.max(left, 0)))),
    ]).finally(() => clearTimeout(timer));
    if (step === null) {
      cut = true;
      break;
    }
    if (step.done) break;
    let value = step.value;
    if (size + value.length > limit) {
      value = value.subarray(0, limit - size);
      cut = true;
    }
    size += value.length;
    chunks.push(value);
    if (cut) break;
  }
  if (cut) await reader.cancel().catch(() => {});
  if (!size && cut) throw new CheckError("unreachable");
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(all), size, cut };
}

// Follow redirects by hand so every hop is checked again.
async function fetchPage(start) {
  let url = start;
  const hops = [];
  const t0 = Date.now();
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    let res;
    try {
      res = await timedFetch(url.href, PAGE_TIMEOUT_MS - (Date.now() - t0));
    } catch {
      throw new CheckError("unreachable");
    }
    const ttfb = Date.now() - t0;
    if (res.status >= 300 && res.status < 400 && res.headers.get("Location")) {
      await res.body?.cancel().catch(() => {});
      hops.push(url.href);
      url = safeUrl(res.headers.get("Location"), url);
      continue;
    }
    if (res.status >= 400) {
      await res.body?.cancel().catch(() => {});
      throw new CheckError(res.status === 403 || res.status === 429 || res.status === 503 ? "blocked" : "http-error");
    }
    const type = (res.headers.get("Content-Type") || "").toLowerCase();
    if (type && !type.includes("html")) {
      await res.body?.cancel().catch(() => {});
      throw new CheckError("not-html");
    }
    let body;
    try {
      body = await readLimited(res, MAX_HTML_BYTES, Math.max(PAGE_TIMEOUT_MS - (Date.now() - t0), 1500));
    } catch (e) {
      if (e instanceof CheckError) throw e;
      throw new CheckError("unreachable");
    }
    return { url, res, html: body.text, size: body.size, cut: body.cut, ttfb, total: Date.now() - t0, hops };
  }
  throw new CheckError("too-many-redirects");
}

async function probe(url) {
  try {
    const res = await timedFetch(url, SIDE_TIMEOUT_MS);
    const out = { status: res.status, location: res.headers.get("Location") || "", type: res.headers.get("Content-Type") || "" };
    out.text = res.status === 200 ? (await readLimited(res, 256 * 1024, SIDE_TIMEOUT_MS).catch(() => ({ text: "" }))).text : "";
    if (res.status !== 200) await res.body?.cancel().catch(() => {});
    return out;
  } catch {
    return null;
  }
}

// ---- Tiny HTML helpers (regex based, good enough for a homepage scan) ----------------------

function tags(html, name) {
  const re = new RegExp(`<${name}\\b([^>]*)>`, "gi");
  const out = [];
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
  return m ? decode((m[1] ?? m[2] ?? m[3] ?? "").trim()) : null;
}

function has(attrs, name) {
  return new RegExp(`(?:^|\\s)${name}(?:\\s|=|$)`, "i").test(attrs);
}

function decode(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
}

function textOf(html, name) {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(html);
  return m ? decode(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : null;
}

function meta(html, key) {
  for (const a of tags(html, "meta")) {
    const n = (attr(a, "name") || attr(a, "property") || "").toLowerCase();
    if (n === key) return attr(a, "content") || "";
  }
  return null;
}

function linkRel(html, rel) {
  for (const a of tags(html, "link")) {
    const r = (attr(a, "rel") || "").toLowerCase().split(/\s+/);
    if (r.includes(rel)) return a;
  }
  return null;
}


// ---- Grading -------------------------------------------------------------------------------
// 11 checks with weights that add up to 100. Pass = full weight, could improve = half, needs fixing = 0.

const PASS = "pass";
const WARN = "warn";
const FAIL = "fail";
const OK = "No action is needed.";

const WEIGHTS = { https: 15, mobile: 12, contact: 12, speed: 12, title: 8, desc: 8, h1: 8, index: 8, share: 7, alt: 6, icon: 4 };

function kb(n) {
  return n >= 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

function secs(ms) {
  return ms < 100 ? "under 0.1 seconds" : `${(ms / 1000).toFixed(1)} seconds`;
}

function quote(s, max = 90) {
  const t = s.replace(/\s+/g, " ").trim();
  return `"${t.length > max ? t.slice(0, max - 1) + "…" : t}"`;
}

function listJoin(items) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// robots.txt: does the "User-agent: *" (or Googlebot) group say "Disallow: /"?
function isSelf(host, selfHost) {
  const a = host.replace(/^www\./, "");
  const b = (selfHost || "").toLowerCase().replace(/^www\./, "");
  return Boolean(b) && a === b;
}

function robotsBlocksAll(text) {
  let applies = false;
  let inAgents = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!inAgents) applies = false;
      inAgents = true;
      if (val === "*" || /googlebot/i.test(val)) applies = true;
    } else {
      inAgents = false;
      if (applies && key === "disallow" && val === "/") return true;
    }
  }
  return false;
}

// `selfHost`: the hostname this checker runs on. Cloudflare sends a site's requests to its own domain
// straight to the site, skipping the http-to-https redirect visitors get, so that one test is skipped there.
export async function analyze(input, selfHost = "") {
  const typed = typeof input === "string" ? input.trim() : "";
  let start = normalizeUrl(typed);
  let page;
  try {
    page = await fetchPage(start);
  } catch (e) {
    // If the visitor did not type a scheme and HTTPS does not answer at all, try plain HTTP.
    if (e instanceof CheckError && e.code === "unreachable" && !/^https?:\/\//i.test(typed)) {
      start = safeUrl(start.href.replace(/^https:/, "http:"));
      page = await fetchPage(start);
    } else {
      throw e;
    }
  }

  const { url, res, html, size, cut, total } = page;
  const h = (n) => res.headers.get(n) || "";
  const origin = url.origin;
  const head = (/<head\b[\s\S]*?<\/head>/i.exec(html) || [html.slice(0, 20000)])[0];
  const isHttps = url.protocol === "https:";
  const hasIconTag = linkRel(html, "icon") || linkRel(html, "shortcut");

  const [robots, plainHttp, favicon] = await Promise.all([
    probe(`${origin}/robots.txt`),
    isHttps && !isSelf(url.hostname, selfHost) ? probe(`http://${url.host}/`) : Promise.resolve(null),
    hasIconTag ? Promise.resolve(null) : probe(`${origin}/favicon.ico`),
  ]);

  const checks = [];
  const add = (id, label, status, tip, found) => checks.push({ id, label, status, tip, found, weight: WEIGHTS[id] });

  // 1. Secure connection
  if (!isHttps) {
    add("https", "Secure connection (HTTPS)", FAIL, "Browsers mark the site as Not Secure. Add an SSL certificate.", "Your website does not use HTTPS.");
  } else if (plainHttp && !(plainHttp.status >= 300 && plainHttp.status < 400 && /^https:/i.test(plainHttp.location))) {
    add("https", "Secure connection (HTTPS)", WARN, "Make plain http:// visits move to the secure version.", "HTTPS works, but http:// does not redirect to it.");
  } else {
    add("https", "Secure connection (HTTPS)", PASS, "Visitors see the padlock.", "Your website uses HTTPS.");
  }

  // 2. Mobile-friendly
  const vp = (meta(html, "viewport") || "").toLowerCase();
  if (!/width\s*=\s*device-width|initial-scale\s*=\s*1(\.0)?(?![\d.])/.test(vp)) {
    add("mobile", "Mobile-friendly", FAIL, "Phones show a tiny, zoomed-out page. Set the site up for phone screens.", "The page is not set up for phone screens.");
  } else if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?(?![\d.])/.test(vp)) {
    add("mobile", "Mobile-friendly", WARN, "Let visitors pinch to zoom so everyone can read it.", "Set up for phones, but zooming is turned off.");
  } else {
    add("mobile", "Mobile-friendly", PASS, "Most of your visitors use phones.", "The page is set up for phone screens.");
  }

  // 3. Easy to contact
  const hrefs = tags(html, "a").map((a) => (attr(a, "href") || "").toLowerCase());
  const ways = [];
  const tel = hrefs.some((x) => x.startsWith("tel:"));
  if (tel) ways.push("call button");
  if (hrefs.some((x) => x.startsWith("mailto:"))) ways.push("email link");
  if (/<form\b[\s\S]*?(type\s*=\s*["']?email|<textarea)/i.test(html)) ways.push("contact form");
  if (hrefs.some((x) => /wa\.me|whatsapp\.com|m\.me\/|messenger\.com|viber:|t\.me\/|line\.me/.test(x))) ways.push("chat link");
  if ((tel && ways.length >= 2) || ways.length >= 3) {
    add("contact", "Easy to contact", PASS, "Customers can reach you in one tap.", `Found: ${listJoin(ways)}.`);
  } else if (ways.length) {
    add("contact", "Easy to contact", WARN, "Add more ways to reach you, like a tap-to-call button and Messenger.", `Found only: ${listJoin(ways)}.`);
  } else {
    add("contact", "Easy to contact", FAIL, "Add a call button, email link or contact form so visitors can reach you.", "No call button, email link, contact form or chat link found.");
  }

  // 4. Page speed (download time of the homepage HTML from our server, plus its size)
  const heavy = size > 3 * 1024 * 1024 || (cut && size >= MAX_HTML_BYTES);
  const speedFound = cut && size < MAX_HTML_BYTES
    ? `The page took more than ${secs(total)} to load.`
    : `The page loaded in ${secs(total)} (${cut ? "over " : ""}${kb(size)}).`;
  if ((cut && size < MAX_HTML_BYTES) || total > 3500) {
    add("speed", "Page speed", FAIL, "Slow pages lose visitors. Faster hosting, caching and lighter pages help.", speedFound);
  } else if (total > 1500 || heavy) {
    add("speed", "Page speed", WARN, heavy ? "The page is very heavy. Page builders often add a lot of extra code." : "It could be faster. Caching and lighter pages help.", speedFound);
  } else {
    add("speed", "Page speed", PASS, "This is a good speed.", speedFound);
  }

  // 5. Page title
  const title = textOf(head, "title") || "";
  if (!title) {
    add("title", "Page title for Google", FAIL, "Google shows the title as the blue link in search results.", "There is no page title.");
  } else if (title.length < 10 || title.length > 65) {
    add("title", "Page title for Google", WARN, "Keep it 10 to 65 characters, with your business name and what you do.", `Title (${title.length} characters): ${quote(title)}`);
  } else {
    add("title", "Page title for Google", PASS, "The title is clear.", `Title: ${quote(title)}`);
  }

  // 6. Description
  const desc = (meta(html, "description") || "").trim();
  if (!desc) {
    add("desc", "Description for Google", FAIL, "Write one or two sentences about your business. Google often uses them under your link.", "There is no description.");
  } else if (desc.length < 50 || desc.length > 170) {
    add("desc", "Description for Google", WARN, "Aim for 50 to 160 characters.", `The description is ${desc.length} characters.`);
  } else {
    add("desc", "Description for Google", PASS, OK, "The page has a good description.");
  }

  // 7. Main heading
  const h1s = [];
  const h1re = /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi;
  let hm;
  while ((hm = h1re.exec(html))) h1s.push(decode(hm[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());
  const h1Count = (html.match(/<h1\b/gi) || []).length;
  if (!h1Count) {
    add("h1", "Main heading", FAIL, "Add one clear main heading that says what your business does.", "There is no main heading.");
  } else if (h1Count > 1) {
    add("h1", "Main heading", WARN, "Use one main heading that says what you do.", `There are ${h1Count} main headings.`);
  } else {
    add("h1", "Main heading", PASS, OK, h1s[0] ? `Heading: ${quote(h1s[0])}` : "The page has one main heading.");
  }

  // 8. Allowed on Google
  const robotsMeta = `${meta(html, "robots") || ""} ${meta(html, "googlebot") || ""} ${h("X-Robots-Tag")}`;
  if (/noindex/i.test(robotsMeta)) {
    add("index", "Allowed on Google", FAIL, "Remove the noindex setting so the page can show in search results.", "The page asks Google not to list it.");
  } else if (robots && robots.status === 200 && robotsBlocksAll(robots.text)) {
    add("index", "Allowed on Google", FAIL, "Your robots.txt file blocks search engines from the whole site.", "robots.txt blocks Google from your website.");
  } else {
    add("index", "Allowed on Google", PASS, OK, "Google is allowed to list this page.");
  }

  // 9. Preview when shared
  const ogTitle = meta(html, "og:title");
  const ogImage = meta(html, "og:image");
  if (ogTitle && ogImage) {
    add("share", "Preview when shared", PASS, OK, "Shared links show a title and picture.");
  } else if (ogTitle || ogImage) {
    add("share", "Preview when shared", WARN, "Add a share title and picture so links look good on Facebook and Messenger.", ogTitle ? "Shared links show a title but no picture." : "Shared links show a picture but no title.");
  } else {
    add("share", "Preview when shared", FAIL, "Add a share title and picture so links look good on Facebook and Messenger.", "Shared links show no title or picture.");
  }

  // 10. Image descriptions
  const imgs = tags(html, "img");
  const described = imgs.filter((a) => attr(a, "alt") !== null).length;
  const ratio = imgs.length ? described / imgs.length : 1;
  const altFound = !imgs.length
    ? "There are no images to describe."
    : described === imgs.length
      ? `All ${imgs.length} image${imgs.length > 1 ? "s have" : " has"} a description.`
      : `${described} of ${imgs.length} images have a description.`;
  if (ratio >= 0.9) {
    add("alt", "Image descriptions", PASS, "This helps Google Images and screen readers.", altFound);
  } else {
    add("alt", "Image descriptions", ratio >= 0.6 ? WARN : FAIL, "Describe your images so Google and screen readers understand them.", altFound);
  }

  // 11. Browser tab icon
  if (hasIconTag || (favicon && favicon.status === 200 && /image|icon/i.test(favicon.type))) {
    add("icon", "Icon in the browser tab", PASS, OK, "Your website has a tab icon.");
  } else {
    add("icon", "Icon in the browser tab", WARN, "Add a small icon so your site is easy to spot in tabs and bookmarks.", "No tab icon found.");
  }

  const score = Math.round(checks.reduce((s, x) => s + (x.status === PASS ? x.weight : x.status === WARN ? x.weight / 2 : 0), 0));
  const counts = { fail: 0, warn: 0, pass: 0 };
  checks.forEach((x) => counts[x.status]++);
  const band = score >= 90 ? "good" : score >= 60 ? "fair" : "poor";

  return {
    url: url.href,
    host: url.hostname,
    score,
    band,
    counts,
    checks,
    checkedAt: new Date().toISOString(),
  };
}
