// Free website check: sends the address to /api/check and shows the scores.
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

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function color(s) {
    return s >= 80 ? "#22c55e" : s >= 50 ? "#f5b800" : "#f05252";
  }

  function verdict(s) {
    return s >= 80 ? "Looking good. A few small wins left." : s >= 50 ? "Decent, but customers may be slipping away." : "This site is likely losing you customers.";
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

  function render(r) {
    out.textContent = "";
    var top = el("div", "chk-top");
    var ring = el("div", "chk-ring");
    ring.style.setProperty("--p", r.score);
    ring.style.setProperty("--c", color(r.score));
    var num = el("b", null, String(r.score));
    num.appendChild(el("small", null, "out of 100"));
    ring.appendChild(num);
    var sum = el("div", "chk-sum");
    sum.appendChild(el("h3", null, r.host));
    sum.appendChild(el("p", null, verdict(r.score)));
    var cta = el("a", "btn", "Get help fixing these");
    cta.href = "#contact";
    sum.appendChild(cta);
    var again = el("button", "chk-again", "Check another site");
    again.type = "button";
    again.addEventListener("click", function () {
      out.hidden = true;
      input.value = "";
      input.focus();
    });
    sum.appendChild(again);
    top.appendChild(ring);
    top.appendChild(sum);
    out.appendChild(top);

    var grid = el("div", "chk-grid");
    r.categories.forEach(function (cat) {
      var card = el("div", "chk-card");
      var h = el("h4", null, cat.name);
      var badge = el("span", "chk-badge", String(cat.score));
      badge.style.setProperty("--c", color(cat.score));
      h.appendChild(badge);
      card.appendChild(h);
      var ul = el("ul");
      cat.checks.forEach(function (x) {
        var li = el("li", x.status);
        li.appendChild(el("i", null, x.status === "pass" ? "✓" : x.status === "warn" ? "!" : "✕"));
        var d = el("div");
        d.appendChild(el("b", null, x.label));
        d.appendChild(document.createTextNode(x.detail));
        li.appendChild(d);
        ul.appendChild(li);
      });
      card.appendChild(ul);
      grid.appendChild(card);
    });
    out.appendChild(grid);
    out.appendChild(el("p", "chk-note", "Checked " + r.url + " from our server. Speed can differ for your visitors depending on where they are."));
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
        if (data && data.status === "ok" && data.report) {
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
