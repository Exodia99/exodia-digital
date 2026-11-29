/* Shared demo-site behaviour: menu, filters, cart, gallery, calculators, demo forms. */
(function () {
  "use strict";
  var body = document.body;
  var slug = body.getAttribute("data-slug") || "demo";
  var cur = body.getAttribute("data-cur") || "$";
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function money(n) { return cur + Math.round(n).toLocaleString("en-US"); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(slug + ":" + k) || "null"); localStorage.setItem(slug + ":" + k, JSON.stringify(v)); } catch (e) { return null; } }

  var toastEl = $(".toast"), tt;
  function toast(msg) { if (!toastEl) return; toastEl.textContent = msg; toastEl.classList.add("on"); clearTimeout(tt); tt = setTimeout(function () { toastEl.classList.remove("on"); }, 3200); }

  // mobile nav
  var burger = $(".burger"), nav = $(".nav");
  if (burger && nav) burger.addEventListener("click", function () {
    var on = nav.classList.toggle("on"); burger.setAttribute("aria-expanded", on ? "true" : "false");
  });

  // year
  $$("[data-year]").forEach(function (e) { e.textContent = new Date().getFullYear(); });

  // reveal on scroll
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("seen"); io.unobserve(e.target); } }); }, { rootMargin: "0px 0px -60px 0px" });
    $$(".rv-in").forEach(function (e) { io.observe(e); });
  } else $$(".rv-in").forEach(function (e) { e.classList.add("seen"); });

  // filter tabs: <div class="tabs" data-filter="group"> buttons data-f ; items [data-group=group][data-cat]
  $$(".tabs[data-filter]").forEach(function (tabs) {
    var g = tabs.getAttribute("data-filter");
    tabs.addEventListener("click", function (ev) {
      var b = ev.target.closest(".tab"); if (!b) return;
      $$(".tab", tabs).forEach(function (t) { t.setAttribute("aria-pressed", t === b ? "true" : "false"); });
      var f = b.getAttribute("data-f");
      $$('[data-group="' + g + '"]').forEach(function (it) {
        var cats = (it.getAttribute("data-cat") || "").split(" ");
        if (f === "all" || cats.indexOf(f) > -1) it.removeAttribute("data-hide"); else it.setAttribute("data-hide", "");
      });
    });
  });

  // listings filter (selects)
  var lf = $("#listfilter");
  if (lf) {
    var apply = function () {
      var t = lf.elements.type.value, bd = +lf.elements.beds.value, mx = +lf.elements.max.value;
      var n = 0;
      $$("[data-listing]").forEach(function (c) {
        var ok = (t === "all" || c.getAttribute("data-type") === t) && +c.getAttribute("data-beds") >= bd && (!mx || +c.getAttribute("data-price") <= mx);
        if (ok) { c.removeAttribute("data-hide"); n++; } else c.setAttribute("data-hide", "");
      });
      var cnt = $("#listcount"); if (cnt) cnt.textContent = n + (n === 1 ? " property" : " properties");
    };
    lf.addEventListener("change", apply); lf.addEventListener("submit", function (e) { e.preventDefault(); apply(); }); apply();
  }

  // gallery lightbox
  var lb = $(".lb");
  if (lb) {
    var lbi = $("img", lb), lbp = $("p", lb);
    $$(".gi").forEach(function (g) {
      g.addEventListener("click", function () { var im = $("img", g); lbi.src = im.src; lbi.alt = im.alt; lbp.textContent = g.getAttribute("data-cap") || ""; lb.classList.add("on"); $(".x", lb).focus(); });
    });
    var closeLb = function () { lb.classList.remove("on"); };
    $(".x", lb).addEventListener("click", closeLb);
    lb.addEventListener("click", function (e) { if (e.target === lb) closeLb(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeLb(); });
  }

  // cart
  var drawer = $(".drawer");
  var cart = store("cart") || [];
  function saveCart() { store("cart", cart); renderCart(); }
  function renderCart() {
    var n = cart.reduce(function (a, i) { return a + i.q; }, 0);
    $$(".cart-count").forEach(function (c) { c.textContent = n; c.hidden = !n; });
    if (!drawer) return;
    var box = $(".items", drawer); box.textContent = "";
    if (!cart.length) { box.innerHTML = '<div class="empty">Your cart is empty.<br>Add something you love.</div>'; }
    cart.forEach(function (it, idx) {
      var d = document.createElement("div"); d.className = "ln";
      d.innerHTML = '<img alt="" src="' + it.img + '"><div class="t"><b></b><span>' + money(it.p) + '</span></div><div class="qty"><button type="button" data-d="-1" aria-label="Decrease">&minus;</button><span>' + it.q + '</span><button type="button" data-d="1" aria-label="Increase">+</button></div>';
      $("b", d).textContent = it.n;
      $$("button", d).forEach(function (b) { b.addEventListener("click", function () { it.q += +b.getAttribute("data-d"); if (it.q < 1) cart.splice(idx, 1); saveCart(); }); });
      box.appendChild(d);
    });
    var sub = cart.reduce(function (a, i) { return a + i.p * i.q; }, 0);
    var s = $(".sub b", drawer); if (s) s.textContent = money(sub);
  }
  $$(".add[data-id]").forEach(function (b) {
    b.addEventListener("click", function () {
      var id = b.getAttribute("data-id"), f = cart.filter(function (i) { return i.id === id; })[0];
      if (f) f.q++; else cart.push({ id: id, n: b.getAttribute("data-n"), p: +b.getAttribute("data-p"), img: b.getAttribute("data-img"), q: 1 });
      saveCart(); b.classList.add("done"); var old = b.innerHTML; b.textContent = "Added ✓";
      setTimeout(function () { b.classList.remove("done"); b.innerHTML = old; }, 1400);
      toast(b.getAttribute("data-n") + " added to your cart");
    });
  });
  function openDrawer() { if (drawer) { drawer.classList.add("on"); var x = $(".x", drawer); if (x) x.focus(); } }
  function closeDrawer() { if (drawer) drawer.classList.remove("on"); }
  $$(".cart-btn").forEach(function (b) { b.addEventListener("click", openDrawer); });
  if (drawer) {
    $(".scrim", drawer).addEventListener("click", closeDrawer); $(".x", drawer).addEventListener("click", closeDrawer);
    $$("[data-close]", drawer).forEach(function (b) { b.addEventListener("click", closeDrawer); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDrawer(); });
    var co = $(".checkout", drawer); if (co) co.addEventListener("click", function () { if (!cart.length) { toast("Add an item first"); return; } toast("Demo store: checkout is turned off on this sample site."); });
  }
  renderCart();

  // calculators: <form data-calc="name"> with outputs [data-out]
  var calcs = {
    fv: function (v) { var m = v.monthly, r = v.rate / 100 / 12, n = v.years * 12, fv = v.start * Math.pow(1 + r, n) + (r ? m * (Math.pow(1 + r, n) - 1) / r : m * n); return { main: money(fv), a: money(v.start + m * n), b: money(fv - v.start - m * n) }; },
    clean: function (v) { var base = 75 + v.bed * 22 + v.bath * 18 + (v.type === "deep" ? 70 : v.type === "move" ? 110 : 0); var disc = { once: 0, monthly: .1, biweekly: .15, weekly: .2 }[v.freq] || 0; var p = base * (1 - disc); return { main: money(p), a: Math.round(disc * 100) + "%", b: (1.5 + v.bed * .6 + v.bath * .4).toFixed(1) + " hrs" }; },
    health: function (v) { var b = { individual: 1, couple: 1.9, family: 2.7 }[v.who] || 1; var t = { bronze: 310, silver: 420, gold: 540 }[v.tier] || 420; var p = t * b * (1 + Math.max(0, v.age - 30) * .022); return { main: money(p) + "/mo", a: money(p * .82) + " – " + money(p * 1.12), b: v.tier.charAt(0).toUpperCase() + v.tier.slice(1) }; },
    life: function (v) { var rate = { 10: .8, 20: 1.15, 30: 1.65 }[v.term] || 1.15; var p = v.cover / 1000 * rate * .03 * (1 + Math.max(0, v.age - 25) * .055) * (v.smoke === "yes" ? 2.3 : 1); return { main: money(p) + "/mo", a: money(v.cover), b: v.term + " years" }; },
    pc: function (v) { var home = v.home / 1000 * 3.4, auto = v.cars * 96 * 12; var tot = (v.bundle === "yes" ? .82 : 1) * (home + auto); return { main: money(tot / 12) + "/mo", a: money(tot) + "/yr", b: v.bundle === "yes" ? "18% saved" : "Bundle to save" }; },
    catering: function (v) { var pp = { classic: 450, premium: 650, grand: 890 }[v.pkg] || 450; var t = v.guests * pp + (v.lechon === "yes" ? 9500 : 0); return { main: money(t), a: money(pp) + " / head", b: v.guests + " guests" }; },
    stay: function (v) { var d1 = new Date(v.in), d2 = new Date(v.out), n = Math.round((d2 - d1) / 864e5); if (!(n > 0)) n = 1; var rate = +v.room || 0; var sub = rate * n, fee = Math.round(sub * .08); return { main: money(sub + fee), a: n + (n > 1 ? " nights" : " night") + " × " + money(rate), b: money(fee) + " service fee" }; },
    tour: function (v) { var p = +v.pkg || 0, t = p * v.pax * (v.pax >= 6 ? .9 : 1); return { main: money(t), a: v.pax + " travellers", b: v.pax >= 6 ? "10% group discount" : "Add 6+ for 10% off" }; }
  };
  $$("form[data-calc]").forEach(function (f) {
    var fn = calcs[f.getAttribute("data-calc")]; if (!fn) return;
    var run = function () {
      var v = {};
      $$("input,select", f).forEach(function (i) { if (!i.name) return; v[i.name] = (i.type === "range" || i.type === "number") ? +i.value : i.value; var o = $('output[for="' + i.id + '"]', f); if (o) o.textContent = (i.getAttribute("data-pre") || "") + (+i.value).toLocaleString("en-US") + (i.getAttribute("data-suf") || ""); });
      var r = fn(v), box = f.parentNode;
      ["main", "a", "b"].forEach(function (k) { var e = $('[data-out="' + k + '"]', box); if (e) e.textContent = r[k]; });
    };
    f.addEventListener("input", run); f.addEventListener("change", run); f.addEventListener("submit", function (e) { e.preventDefault(); run(); }); run();
  });
  $$("[data-demo-msg]").forEach(function (b) { b.addEventListener("click", function (e) { e.preventDefault(); toast(b.getAttribute("data-demo-msg")); }); });

  // date defaults
  $$('input[type=date][data-offset]').forEach(function (i) { var d = new Date(); d.setDate(d.getDate() + (+i.getAttribute("data-offset"))); i.value = d.toISOString().slice(0, 10); i.dispatchEvent(new Event("change", { bubbles: true })); });

  // demo forms
  $$("form[data-demo]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!f.checkValidity()) { f.reportValidity(); return; }
      var ok = $(".ok", f.parentNode), nm = f.elements.name ? f.elements.name.value.split(" ")[0] : "";
      if (ok) { $("span", ok).textContent = (nm ? "Thanks, " + nm + "! " : "Thanks! ") + (f.getAttribute("data-demo") || "We received your message.") + " (This is a demo site, so nothing was actually sent.)"; ok.classList.add("on"); ok.scrollIntoView({ behavior: "smooth", block: "center" }); }
      f.reset();
    });
  });

  // age gate
  var gate = $(".gate");
  if (gate && !store("age") && !/[?&]preview/.test(location.search)) {
    gate.classList.add("on");
    $("[data-yes]", gate).addEventListener("click", function () { store("age", 1); gate.classList.remove("on"); });
    $("[data-no]", gate).addEventListener("click", function () { $("p", gate).textContent = "Sorry, you must be of legal age to view this website."; });
  }
})();
