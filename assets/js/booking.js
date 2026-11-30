// Contact section tabs: "Book a free call" (Calendly's official inline embed: widget.js +
// Calendly.initInlineWidget) and "Send a message" (the form).
// widget.js is loaded once, only when the calendar is near the screen or the call tab / a booking link is used.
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

  // Contact tabs: "Book a free call" (calendar) and "Send a message" (form).
  var tabs = Array.prototype.slice.call(document.querySelectorAll(".ct-tab"));
  function show(name, focus) {
    tabs.forEach(function (tab) {
      var on = tab.id === "ct-tab-" + name;
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.tabIndex = on ? 0 : -1;
      var panel = document.getElementById(tab.getAttribute("aria-controls"));
      if (panel) panel.hidden = !on;
      if (on && focus) tab.focus();
    });
    if (name === "call") load();
  }
  tabs.forEach(function (tab, i) {
    tab.addEventListener("click", function () { show(tab.id.replace("ct-tab-", "")); });
    tab.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      var next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      show(next.id.replace("ct-tab-", ""), true);
    });
  });

  // "Free consultation" links open the calendar; "#contact" links (Get a quote, Ask us directly) open the form.
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#book"]'), function (a) {
    a.addEventListener("click", function () { show("call"); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#contact"]'), function (a) {
    a.addEventListener("click", function () { show("msg"); });
  });
  if (location.hash === "#contact") show("msg");
})();
