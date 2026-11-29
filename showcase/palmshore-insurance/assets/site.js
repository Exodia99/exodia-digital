/* Demo site behaviour: menu, sticky header, reveal on scroll, demo forms, countdown. */
(function () {
  "use strict";
  var doc = document.documentElement;
  doc.classList.remove("no-js");
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  var burger = document.querySelector(".burger");
  var nav = document.getElementById("nav");
  if (burger && nav) {
    burger.addEventListener("click", function () {
      var on = nav.classList.toggle("on");
      burger.setAttribute("aria-expanded", on ? "true" : "false");
    });
  }

  var hdr = document.querySelector(".hdr");
  function onScroll() { if (hdr) hdr.classList.toggle("scrolled", window.scrollY > 10); }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  $$("[data-year]").forEach(function (e) { e.textContent = new Date().getFullYear(); });

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("seen"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -40px 0px" });
    $$(".rv").forEach(function (e) { io.observe(e); });
  } else {
    $$(".rv").forEach(function (e) { e.classList.add("seen"); });
  }

  // Demo forms: nothing is sent anywhere.
  $$("form[data-demo]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!f.checkValidity()) { f.reportValidity(); return; }
      f.classList.add("sent");
      var btn = f.querySelector("button[type=submit]");
      if (btn) { btn.disabled = true; btn.textContent = "Request received"; }
    });
  });

  // Countdown: <div data-countdown="2027-01-15T23:59:00-07:00"> with [data-d] [data-h] [data-m]
  $$("[data-countdown]").forEach(function (box) {
    var end = Date.parse(box.getAttribute("data-countdown"));
    if (isNaN(end)) return;
    function tick() {
      var s = Math.max(0, Math.floor((end - Date.now()) / 1000));
      var set = function (k, v) { var n = box.querySelector("[data-" + k + "]"); if (n) n.textContent = String(v).padStart(2, "0"); };
      set("d", Math.floor(s / 86400));
      set("h", Math.floor((s % 86400) / 3600));
      set("m", Math.floor((s % 3600) / 60));
    }
    tick();
    setInterval(tick, 30000);
  });
})();
