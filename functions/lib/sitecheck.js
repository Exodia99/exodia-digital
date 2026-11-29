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

// ---- Scoring -------------------------------------------------------------------------------

const PASS = "pass";
const WARN = "warn";
const FAIL = "fail";

function c(label, status, detail) {
  return { label, status, detail };
}

function score(checks) {
  const pts = checks.reduce((s, x) => s + (x.status === PASS ? 1 : x.status === WARN ? 0.5 : 0), 0);
  return Math.round((100 * pts) / checks.length);
}

function kb(n) {
  return n >= 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

function secs(ms) {
  return ms < 100 ? "under 0.1 s" : `${(ms / 1000).toFixed(1)} s`;
}

export async function analyze(input) {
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

  const { url, res, html, size, cut, ttfb, hops } = page;
  const h = (n) => res.headers.get(n) || "";
  const origin = url.origin;
  const head = (/<head\b[\s\S]*?<\/head>/i.exec(html) || [html.slice(0, 20000)])[0];
  const isHttps = url.protocol === "https:";

  const [robots, sitemapDefault, plainHttp] = await Promise.all([
    probe(`${origin}/robots.txt`),
    probe(`${origin}/sitemap.xml`),
    isHttps ? probe(`http://${url.host}/`) : Promise.resolve(null),
  ]);

  // Speed
  const blocking = tags(head, "script").filter((a) => attr(a, "src") && !has(a, "defer") && !has(a, "async") && !/module/i.test(attr(a, "type") || "")).length;
  const imgs = tags(html, "img");
  const lazy = imgs.filter((a) => /lazy/i.test(attr(a, "loading") || "")).length;
  const speed = [
    ttfb <= 800
      ? c("Server response", PASS, `Your server answered in ${secs(ttfb)}. That is quick.`)
      : ttfb <= 1800
        ? c("Server response", WARN, `Your server took ${secs(ttfb)} to answer. Better hosting or page caching would make it faster.`)
        : c("Server response", FAIL, `Your server took ${secs(ttfb)} to answer. Visitors may leave before the page shows. Look at faster hosting and caching.`),
    cut
      ? c("Page weight", FAIL, size >= MAX_HTML_BYTES
          ? `The homepage HTML is over ${kb(MAX_HTML_BYTES)}, which is very heavy. We checked the first ${kb(MAX_HTML_BYTES)}. Page builders often add a lot of extra code here.`
          : `The homepage took too long to download, so we checked the first ${kb(size)}. Slow, heavy pages lose visitors.`)
      : size <= 200 * 1024
      ? c("Page weight", PASS, `The homepage HTML is ${kb(size)}, which is light.`)
      : size <= 600 * 1024
        ? c("Page weight", WARN, `The homepage HTML is ${kb(size)}. Removing unused code and inline data would make it load faster.`)
        : c("Page weight", FAIL, `The homepage HTML is ${kb(size)}, which is heavy. Page builders often add a lot of extra code here.`),
    blocking <= 2
      ? c("Blocking scripts", PASS, blocking ? `Only ${blocking} script${blocking > 1 ? "s" : ""} hold up the first paint.` : "No scripts hold up the first paint.")
      : blocking <= 6
        ? c("Blocking scripts", WARN, `${blocking} scripts in the page head load before anything shows. Mark them defer or async.`)
        : c("Blocking scripts", FAIL, `${blocking} scripts in the page head load before anything shows, which slows the first view a lot.`),
    imgs.length <= 4 || lazy > 0
      ? c("Image loading", PASS, imgs.length ? `${imgs.length} images found${lazy ? `, ${lazy} load only when needed` : ""}.` : "No large image lists on the homepage.")
      : c("Image loading", WARN, `${imgs.length} images load all at once. Lazy loading the ones further down would speed things up.`),
    hops.length <= 1
      ? c("Redirects", PASS, hops.length ? "One redirect before the page, which is normal." : "No redirects before the page.")
      : c("Redirects", WARN, `${hops.length} redirects happen before the page loads. Each one adds waiting time.`),
  ];

  // Mobile fit
  const vp = (meta(html, "viewport") || "").toLowerCase();
  const mobile = [
    /width\s*=\s*device-width|initial-scale\s*=\s*1(\.0)?(?![\d.])/.test(vp)
      ? c("Fits phone screens", PASS, "The page tells phones to use their own screen width.")
      : c("Fits phone screens", FAIL, "There is no mobile viewport tag, so phones show a tiny zoomed-out desktop page."),
    /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?(?![\d.])/.test(vp)
      ? c("Pinch to zoom", WARN, "Zooming is turned off. Some visitors need to zoom to read, so allow it.")
      : c("Pinch to zoom", PASS, "Visitors can zoom in to read."),
    linkRel(html, "apple-touch-icon")
      ? c("Home screen icon", PASS, "There is an icon for when someone saves the site to their phone.")
      : c("Home screen icon", WARN, "No home screen icon. Saving the site to a phone shows a blank or blurry icon."),
    /<[^>]+style\s*=\s*"[^"]*\b(min-)?width\s*:\s*(1[0-9]{3}|[7-9][0-9]{2})px/i.test(html)
      ? c("Flexible layout", WARN, "Some parts have a fixed desktop width and may run off the side on phones.")
      : c("Flexible layout", PASS, "No fixed desktop-width blocks found."),
  ];

  // Contact buttons
  const hrefs = tags(html, "a").map((a) => (attr(a, "href") || "").toLowerCase());
  const tel = hrefs.some((x) => x.startsWith("tel:"));
  const mail = hrefs.some((x) => x.startsWith("mailto:"));
  const chat = hrefs.some((x) => /wa\.me|whatsapp\.com|m\.me\/|messenger\.com|viber:|t\.me\/|line\.me/.test(x));
  const form = /<form\b[\s\S]*?(type\s*=\s*["']?email|<textarea)/i.test(html);
  const contact = [
    tel ? c("Tap to call", PASS, "Phone visitors can call you with one tap.") : c("Tap to call", FAIL, "No tap-to-call link. On phones, people have to copy your number by hand."),
    mail || form
      ? c("Email or form", PASS, form ? "There is a contact form on the homepage." : "There is a tap-to-email link.")
      : c("Email or form", WARN, "No email link or contact form on the homepage. Make it easy to send a message."),
    chat ? c("Chat apps", PASS, "Visitors can message you on a chat app.") : c("Chat apps", WARN, "No WhatsApp, Messenger or Viber link. Many customers prefer to chat."),
    form ? c("Contact form", PASS, "Visitors can send an inquiry without leaving the page.") : c("Contact form", WARN, "No contact form on the homepage. A short form catches visitors who will not call."),
  ];

  // Google basics
  const title = textOf(head, "title") || "";
  const desc = meta(html, "description");
  const h1s = (html.match(/<h1\b/gi) || []).length;
  const robotsMeta = (meta(html, "robots") || "") + " " + h("X-Robots-Tag");
  const sitemapInRobots = robots && robots.status === 200 && /^\s*sitemap\s*:/im.test(robots.text);
  const sitemapOk = sitemapInRobots || (sitemapDefault && sitemapDefault.status === 200 && /xml/i.test(sitemapDefault.type + sitemapDefault.text.slice(0, 200)));
  const alts = imgs.length ? imgs.filter((a) => attr(a, "alt") !== null).length / imgs.length : 1;
  const google = [
    /noindex/i.test(robotsMeta)
      ? c("Can appear on Google", FAIL, "The page asks Google not to list it (noindex). It will not show in search results.")
      : c("Can appear on Google", PASS, "Nothing blocks Google from listing the page."),
    title.length >= 10 && title.length <= 65
      ? c("Page title", PASS, `Title: "${title.slice(0, 80)}".`)
      : title
        ? c("Page title", WARN, `The title is ${title.length} characters. Aim for 10 to 65 with your business name and what you do.`)
        : c("Page title", FAIL, "The page has no title. Google shows this as the blue link in results."),
    desc && desc.length >= 50 && desc.length <= 170
      ? c("Search description", PASS, "There is a good-length description for search results.")
      : desc
        ? c("Search description", WARN, `The description is ${desc.length} characters. Aim for 50 to 160.`)
        : c("Search description", FAIL, "No meta description, so Google picks random text from the page for search results."),
    h1s === 1
      ? c("Main heading", PASS, "The page has one main heading (H1).")
      : h1s === 0
        ? c("Main heading", FAIL, "No main heading (H1). Google uses it to understand what the page is about.")
        : c("Main heading", WARN, `${h1s} main headings (H1). Use one that says what you do.`),
    sitemapOk ? c("Sitemap", PASS, "Google can find a sitemap of your pages.") : c("Sitemap", WARN, "No sitemap found. A sitemap helps Google find all your pages."),
    alts >= 0.9
      ? c("Image descriptions", PASS, imgs.length ? "Images have alt text for Google and screen readers." : "No images to describe.")
      : c("Image descriptions", alts >= 0.6 ? WARN : FAIL, `${Math.round((1 - alts) * 100)}% of images have no alt text.`),
    /application\/ld\+json/i.test(html)
      ? c("Business details for Google", PASS, "The page includes structured business data.")
      : c("Business details for Google", WARN, "No structured data. Adding it helps Google show your hours, location and reviews."),
  ];

  // Security
  const mixed = isHttps && /<(script|img|iframe|link|source|video|audio)\b[^>]*\s(src|href)\s*=\s*["']?http:\/\//i.test(html);
  const leak = /\d/.test(h("Server")) || h("X-Powered-By");
  const security = [
    isHttps ? c("Secure connection", PASS, "The site uses HTTPS (the padlock).") : c("Secure connection", FAIL, "The site is not on HTTPS. Browsers mark it as Not Secure."),
    !isHttps
      ? c("Forces HTTPS", FAIL, "Visitors are not moved to a secure connection.")
      : plainHttp && plainHttp.status >= 300 && plainHttp.status < 400 && /^https:/i.test(plainHttp.location)
        ? c("Forces HTTPS", PASS, "Plain http:// visits are moved to HTTPS.")
        : plainHttp
          ? c("Forces HTTPS", WARN, "The http:// version of your site does not move visitors to HTTPS.")
          : c("Forces HTTPS", PASS, "Plain http:// is not served."),
    h("Strict-Transport-Security") ? c("HTTPS lock-in (HSTS)", PASS, "Browsers are told to always use HTTPS.") : c("HTTPS lock-in (HSTS)", WARN, "No HSTS header. Browsers are not told to always use HTTPS."),
    h("Content-Security-Policy") || h("X-Frame-Options")
      ? c("Protection headers", PASS, "The site sends headers that block common attacks like being framed by other sites.")
      : c("Protection headers", WARN, "No Content-Security-Policy or X-Frame-Options header. These block common attacks."),
    mixed ? c("Mixed content", FAIL, "Some images or scripts load over insecure http://, which can break the padlock.") : c("Mixed content", PASS, "Everything loads over a secure connection."),
    leak ? c("Software versions hidden", WARN, "The server reveals its software or version. Hiding it gives attackers less to go on.") : c("Software versions hidden", PASS, "The server does not reveal software versions."),
  ];

  // Sharing
  const ogImage = meta(html, "og:image");
  const sharing = [
    meta(html, "og:title") ? c("Share title", PASS, "Links shared on Facebook or Messenger show a proper title.") : c("Share title", WARN, "No og:title. Shared links may show a messy title."),
    meta(html, "og:description") ? c("Share description", PASS, "Shared links show a short description.") : c("Share description", WARN, "No og:description, so shared links have no summary."),
    ogImage ? c("Share image", PASS, "Shared links show a preview image.") : c("Share image", FAIL, "No og:image. Links shared on Facebook, Messenger or Viber show no picture."),
    meta(html, "twitter:card") ? c("X / Twitter card", PASS, "Links shared on X show a preview card.") : c("X / Twitter card", WARN, "No twitter:card tag for previews on X."),
    linkRel(html, "icon") || linkRel(html, "shortcut")
      ? c("Browser tab icon", PASS, "The site has a favicon for browser tabs and bookmarks.")
      : c("Browser tab icon", WARN, "No favicon declared. Browser tabs show a blank icon."),
  ];

  const categories = [
    { id: "speed", name: "Speed", checks: speed },
    { id: "mobile", name: "Mobile fit", checks: mobile },
    { id: "contact", name: "Contact buttons", checks: contact },
    { id: "google", name: "Google basics", checks: google },
    { id: "security", name: "Security", checks: security },
    { id: "sharing", name: "Sharing", checks: sharing },
  ].map((cat) => ({ ...cat, score: score(cat.checks) }));

  return {
    url: url.href,
    host: url.hostname,
    score: Math.round(categories.reduce((s, x) => s + x.score, 0) / categories.length),
    categories,
    checkedAt: new Date().toISOString(),
  };
}
