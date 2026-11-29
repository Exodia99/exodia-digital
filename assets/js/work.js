(function () {
  "use strict";
  var modal = document.getElementById("wkmodal");
  if (!modal || typeof modal.showModal !== "function") return;
  var view = modal.querySelector(".wk-view");
  var addr = modal.querySelector(".wk-addr");
  var link = modal.querySelector(".wk-new");
  var secs = modal.querySelector(".wk-secs");
  var lastFocus = null;
  var marks = [];
  var pinned = -1;

  function parseSections(s) {
    return (s || "").split(",").map(function (p) {
      var i = p.lastIndexOf(":");
      return { name: p.slice(0, i).trim(), y: parseFloat(p.slice(i + 1)) };
    }).filter(function (m) { return m.name && !isNaN(m.y); });
  }

  function scale() {
    var pic = view.querySelector("img");
    return pic && pic.naturalWidth ? pic.clientWidth / pic.naturalWidth : 1;
  }

  function highlight() {
    if (!marks.length) return;
    var at = pinned;
    if (at < 0) {
      var y = (view.scrollTop + 40) / scale();
      at = 0;
      marks.forEach(function (m, i) { if (y >= m.y) at = i; });
      if (view.scrollTop > 0 && view.scrollTop + view.clientHeight >= view.scrollHeight - 4) at = marks.length - 1;
    }
    Array.prototype.forEach.call(secs.children, function (b, i) {
      var on = i === at;
      if (on && b.getAttribute("aria-current") !== "true") {
        secs.scrollLeft += b.getBoundingClientRect().left - secs.getBoundingClientRect().left - (secs.clientWidth - b.offsetWidth) / 2;
      }
      b.setAttribute("aria-current", on ? "true" : "false");
    });
  }

  function buildSections(list) {
    secs.textContent = "";
    marks = list;
    secs.hidden = !list.length;
    pinned = -1;
    list.forEach(function (m, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = m.name;
      b.addEventListener("click", function () {
        pinned = i;
        view.scrollTop = Math.round(m.y * scale());
        highlight();
      });
      secs.appendChild(b);
    });
    highlight();
  }

  function open(card) {
    var title = card.getAttribute("data-title") || "";
    var img = card.getAttribute("data-img") || "";
    var url = card.getAttribute("data-url") || "";
    var page = card.getAttribute("data-page") || "";
    view.textContent = "";
    view.classList.toggle("is-page", !url && !!page);
    if (url) {
      var frame = document.createElement("iframe");
      frame.src = url;
      frame.title = title + " website preview";
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation");
      frame.setAttribute("referrerpolicy", "no-referrer");
      view.appendChild(frame);
      buildSections([]);
    } else {
      var pic = document.createElement("img");
      pic.src = page || img;
      pic.alt = title + (page ? " website, full page" : " website homepage");
      var size = (card.getAttribute("data-page-size") || "").split("x");
      if (page && size.length === 2) { pic.width = +size[0]; pic.height = +size[1]; }
      view.appendChild(pic);
      buildSections(page ? parseSections(card.getAttribute("data-sections")) : []);
    }
    addr.textContent = title + (url ? "" : page ? " \u00b7 full page preview" : " \u00b7 website preview");
    link.href = url || page || img;
    view.scrollTop = 0;
    lastFocus = document.activeElement;
    document.body.classList.add("wk-lock");
    modal.showModal();
    highlight();
    modal.querySelector(".wk-x").focus();
  }

  function close() { modal.close(); }

  view.addEventListener("scroll", highlight, { passive: true });
  ["wheel", "touchstart", "pointerdown", "keydown"].forEach(function (ev) {
    view.addEventListener(ev, function () { pinned = -1; }, { passive: true });
  });
  modal.addEventListener("close", function () {
    if (modal.open) return;
    document.body.classList.remove("wk-lock");
    view.textContent = "";
    view.classList.remove("is-page");
    buildSections([]);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  });
  modal.querySelector(".wk-x").addEventListener("click", close);
  modal.addEventListener("click", function (e) { if (e.target === modal) close(); });

  Array.prototype.forEach.call(document.querySelectorAll("#work .wk"), function (card) {
    card.addEventListener("click", function () { open(card); });
  });
})();

// Sample works: industry filter and "view all"
(function () {
  "use strict";
  var box = document.getElementById("samples");
  if (!box) return;
  var cards = Array.prototype.slice.call(box.querySelectorAll(".wk-s"));
  var btns = Array.prototype.slice.call(box.querySelectorAll(".wk-filter button"));
  var moreRow = box.querySelector(".wk-more-row");
  var expanded = false, current = "all";
  function render() {
    cards.forEach(function (c) {
      var show = current === "all" ? (expanded || !c.hasAttribute("data-more")) : c.getAttribute("data-cat") === current;
      c.hidden = !show;
    });
    if (moreRow) moreRow.hidden = expanded || current !== "all";
  }
  btns.forEach(function (b) {
    b.addEventListener("click", function () {
      current = b.getAttribute("data-f");
      btns.forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      render();
    });
  });
  var more = box.querySelector(".wk-more");
  if (more) more.addEventListener("click", function () { expanded = true; render(); });
  render();
})();
