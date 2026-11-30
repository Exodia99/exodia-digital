// Free consultation: Calendly inline embed (official widget.js + Calendly.initInlineWidget).
// widget.js is loaded once, only when the section is near the screen or a booking link is clicked.
(function () {
  "use strict";
  var box = document.getElementById("bk-cal");
  if (!box) return;
  var url = box.getAttribute("data-url");
  var SRC = "https://assets.calendly.com/assets/external/widget.js";
  var started = false;

  function init() {
    if (!window.Calendly || box.querySelector("iframe")) return;
    box.textContent = "";
    window.Calendly.initInlineWidget({ url: url, parentElement: box });
    box.classList.add("bk-ready");
  }

  function load() {
    if (started) return;
    started = true;
    if (window.Calendly) { init(); return; }
    var s = document.querySelector('script[src="' + SRC + '"]');
    if (!s) {
      s = document.createElement("script");
      s.src = SRC;
      s.async = true;
      document.head.appendChild(s);
    }
    s.addEventListener("load", init);
    s.addEventListener("error", function () { box.classList.add("bk-failed"); });
  }

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); load(); }
    }, { rootMargin: "900px 0px" });
    io.observe(box);
  } else {
    load();
  }

  // Booking links elsewhere on the page start loading right away.
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#book"]'), function (a) {
    a.addEventListener("click", load);
  });
})();
