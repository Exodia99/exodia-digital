// Free website check: sends the address to /api/check and shows the report.
(function () {
  "use strict";
  var form = document.getElementById("chk-form");
  if (!form || !window.fetch) return;
  var input = document.getElementById("chk-url");
  var btn = form.querySelector(".chk-go");
  var label = btn.querySelector("span");
  var msg = document.getElementById("chk-msg");
  var out = document.getElementById("chk-out");
  var chips = Array.prototype.slice.call(document.querySelectorAll("#chk-chips li"));
  var timer = null;
  var SVGNS = "http://www.w3.org/2000/svg";

  // Simple line icons (24x24, stroked).
  var ICONS = {
    https: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    mobile: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    contact: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    speed: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    title: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    desc: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    h1: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
    index: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    share: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    alt: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    fail: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
    warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4m0 3v.01"/>',
    pass: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    check: '<path d="m5 12 4 4 10-10"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  };

  var GROUPS = [
    { key: "fail", title: "Needs fixing" },
    { key: "warn", title: "Could improve" },
    { key: "pass", title: "Looking good" },
  ];

  var BANDS = {
    good: {
      tag: "Good",
      verdict: "Your website covers the basics well.",
      cta: "Nice work. Keep it that way.",
      text: "A good website still needs updates, fixes and care. We can keep it fast, secure and up to date so you can focus on your business.",
    },
    fair: {
      tag: "Needs work",
      verdict: "A solid base, but a few things are holding it back.",
      cta: "A few fixes will make a real difference.",
      text: "We can fix these for you, from speed and Google basics to contact buttons, without rebuilding your whole site.",
    },
    poor: {
      tag: "Poor",
      verdict: "Important basics are missing.",
      cta: "Your website may be costing you customers.",
      text: "We can fix what's here, or build you a new site that gets the basics right from day one.",
    },
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function icon(name) {
    var s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    s.innerHTML = ICONS[name] || ICONS.check; // static strings from ICONS only
    return s;
  }

  function busy(on) {
    btn.disabled = on;
    input.readOnly = on;
    label.textContent = on ? "Checking..." : "Check my website";
    clearInterval(timer);
    chips.forEach(function (c) { c.classList.remove("on"); });
    if (on) {
      var i = 0;
      timer = setInterval(function () {
        chips.forEach(function (c, j) { c.classList.toggle("on", j === i % chips.length); });
        i++;
      }, 450);
    }
  }

  function summary(r, band) {
    var box = el("div", "cr-sum");
    var ring = el("div", "cr-ring " + band);
    ring.style.setProperty("--p", r.score);
    var num = el("b", null, String(r.score));
    num.appendChild(el("small", null, "of 100"));
    ring.appendChild(num);
    box.appendChild(ring);

    var head = el("div", "cr-head");
    var host = el("div", "cr-host", r.host + " ");
    host.appendChild(el("span", "cr-tag " + band, BANDS[band].tag));
    head.appendChild(host);
    head.appendChild(el("h3", null, BANDS[band].verdict));
    var counts = el("div", "cr-counts");
    GROUPS.forEach(function (g) {
      var n = el("div", "cr-n " + g.key);
      n.appendChild(el("b", null, String(r.counts[g.key] || 0)));
      n.appendChild(el("span", null, g.title));
      counts.appendChild(n);
    });
    head.appendChild(counts);
    box.appendChild(head);
    return box;
  }

  function group(g, items, open) {
    var d = el("details", "cr-grp " + g.key);
    d.open = open;
    var s = el("summary");
    s.appendChild(icon(g.key));
    s.appendChild(el("span", "cr-gt", g.title));
    s.appendChild(el("span", "cr-cnt", String(items.length)));
    var chev = icon("chev");
    chev.setAttribute("class", "cr-chev");
    s.appendChild(chev);
    d.appendChild(s);
    var ul = el("ul");
    items.forEach(function (x) {
      var li = el("li", "cr-row");
      var ic = el("span", "cr-ico");
      ic.appendChild(icon(x.id));
      li.appendChild(ic);
      var t = el("div", "cr-txt");
      t.appendChild(el("b", null, x.label));
      t.appendChild(el("span", null, x.tip));
      li.appendChild(t);
      li.appendChild(el("p", "cr-found", x.found));
      ul.appendChild(li);
    });
    d.appendChild(ul);
    return d;
  }

  function cta(band) {
    var box = el("div", "cr-cta");
    var left = el("div", "cr-cta-text");
    left.appendChild(el("span", "cr-kick", "What now?"));
    left.appendChild(el("h3", null, BANDS[band].cta));
    left.appendChild(el("p", null, BANDS[band].text));
    var ul = el("ul", "cr-list");
    ["Redesign, speed and fixes", "Email and message automation", "Ongoing care and support"].forEach(function (t) {
      var li = el("li");
      li.appendChild(icon("check"));
      li.appendChild(document.createTextNode(t));
      ul.appendChild(li);
    });
    left.appendChild(ul);
    box.appendChild(left);

    var act = el("div", "cr-act");
    var plan = el("a", "btn cr-plan", "See the Growth plan ");
    plan.href = "#pricing";
    plan.appendChild(icon("arrow"));
    act.appendChild(plan);
    var fb = el("a", "cr-fb", "Message us on Facebook");
    fb.href = "https://www.facebook.com/ExodiaDigital99/";
    fb.target = "_blank";
    fb.rel = "noopener";
    act.appendChild(fb);
    act.appendChild(el("small", null, "Quote after a free call."));
    box.appendChild(act);
    return box;
  }

  function render(r) {
    var band = BANDS[r.band] ? r.band : "fair";
    out.textContent = "";
    out.appendChild(summary(r, band));
    GROUPS.forEach(function (g) {
      var items = r.checks.filter(function (x) { return x.status === g.key; });
      if (items.length) out.appendChild(group(g, items, g.key !== "pass" || r.counts.fail + r.counts.warn === 0));
    });
    var foot = el("div", "cr-foot");
    foot.appendChild(el("p", null, "We check your homepage the way Google and phones see it. Speed is measured from our server, so your visitors may see slightly different times."));
    var again = el("button", "cr-again", "Check another site");
    again.type = "button";
    again.addEventListener("click", function () {
      out.hidden = true;
      input.value = "";
      input.focus();
    });
    foot.appendChild(again);
    out.appendChild(foot);
    out.appendChild(cta(band));
    out.hidden = false;
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var url = input.value.trim();
    if (!url) {
      msg.textContent = "Type your website address first, like yourbusiness.com.";
      input.focus();
      return;
    }
    msg.textContent = "";
    out.hidden = true;
    busy(true);
    fetch("/api/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: url }) })
      .then(function (res) {
        return res.json().catch(function () { return { status: "failed" }; });
      })
      .then(function (data) {
        busy(false);
        if (data && data.status === "ok" && data.report && Array.isArray(data.report.checks)) {
          render(data.report);
          out.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
          msg.textContent = (data && data.message) || "Something went wrong. Please try again.";
        }
      })
      .catch(function () {
        busy(false);
        msg.textContent = "We couldn't run the check. Please check your connection and try again.";
      });
  });
})();
