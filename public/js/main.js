(function () {
  "use strict";
  document.documentElement.classList.add("js");
  var S = window.SITO || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // ---------- Dati dell'attività da config.js ----------
  var handle = (S.instagram || "").replace(/^@/, "");
  var telDigits = (S.telefono || "").replace(/[^\d+]/g, "");
  var waDigits = telDigits.replace(/^\+/, "");
  var values = { nome: S.nome, slogan: S.slogan, telefono: S.telefono, email: S.email, zona: S.zona, piva: S.piva, "instagram-handle": handle ? "@" + handle : "" };
  $$("[data-sito]").forEach(function (el) { var v = values[el.getAttribute("data-sito")]; if (v) el.textContent = v; });
  var hrefs = {
    tel: telDigits ? "tel:" + telDigits : null,
    whatsapp: waDigits && S.whatsapp ? "https://wa.me/" + waDigits : null,
    instagram: handle ? "https://www.instagram.com/" + handle + "/" : null,
    mailto: S.email ? "mailto:" + S.email : null
  };
  $$("[data-sito-href]").forEach(function (el) {
    var h = hrefs[el.getAttribute("data-sito-href")];
    if (h) el.href = h; else (el.closest("li") || el).hidden = true;
  });
  $$("[data-sito-show]").forEach(function (el) { if (!S[el.getAttribute("data-sito-show")]) el.hidden = true; });
  if (S.nome && S.nome !== "Creative Laser Cut") document.title = document.title.replace("Creative Laser Cut", S.nome);
  $("#year").textContent = new Date().getFullYear();

  // ---------- Header: trasparente sull'hero, chiaro dopo lo scroll ----------
  var top = $(".top");
  function onScroll() { top.classList.toggle("is-scrolled", window.scrollY > 40); }
  onScroll(); window.addEventListener("scroll", onScroll, { passive: true });

  // ---------- Menu mobile ----------
  var btn = $(".menu-btn"), nav = $("#nav");
  function setMenu(open) { nav.classList.toggle("is-open", open); top.classList.toggle("menu-open", open); btn.setAttribute("aria-expanded", open); btn.setAttribute("aria-label", open ? "Chiudi menu" : "Apri menu"); }
  btn.addEventListener("click", function () { setMenu(!nav.classList.contains("is-open")); });
  nav.addEventListener("click", function (e) { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("is-open")) { setMenu(false); btn.focus(); } });

  // ---------- Comparsa allo scroll ----------
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    $$(".reveal").forEach(function (el, i) { el.style.transitionDelay = (i % 4) * 70 + "ms"; io.observe(el); });
  } else {
    $$(".reveal").forEach(function (el) { el.classList.add("is-in"); });
  }

  // ---------- Contenuti dal pannello admin (/api/public) ----------
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  // Copia di riserva: se l'archivio non risponde, la galleria mostra comunque le foto di base
  var FALLBACK = {
    categories: [{ id: "regali", name: "Regali" }, { id: "natale", name: "Natale" }, { id: "casa", name: "Casa e tavola" }, { id: "modellini", name: "Orologi e modellini" }],
    photos: [
      ["portabottiglie-50-anni", "Portabottiglie personalizzato «50»", "regali"], ["calendario-giorni-a-natale", "Calendario «Giorni a Natale»", "natale"],
      ["torre-eiffel", "Torre Eiffel da montare", "modellini"], ["sottobicchieri-sughero-incisi", "Sottobicchieri in sughero incisi", "regali"],
      ["lanterna-natalizia", "Lanterna natalizia intagliata", "natale"], ["portabottiglie-bicicletta", "Portabottiglie a bicicletta", "casa"],
      ["portafedi-parigi", "Portafedi «Parigi»", "regali"], ["palline-iniziali-personalizzate", "Palline con iniziale personalizzata", "natale"],
      ["orologio-vinile-moto", "Orologio su vinile – moto", "modellini"], ["tagliere-ardesia-inciso", "Tagliere in ardesia inciso", "casa"],
      ["cuore-portapenna", "Cuore portapenna", "regali"], ["gnomi-natalizi", "Gnomi natalizi", "natale"],
      ["cabina-telefonica-londra", "Cabina telefonica londinese", "modellini"], ["omino-pan-di-zenzero", "Omino di pan di zenzero", "natale"],
      ["portatovaglioli-radio-vintage", "Portatovaglioli radio vintage", "casa"], ["portapenna-piuma", "Portapenna a piuma", "regali"],
      ["orologio-vinile-musica", "Orologio su vinile – musica", "modellini"], ["ruota-panoramica-portagioie", "Ruota panoramica portagioie", "casa"]
    ].map(function (p) { return { id: p[0], title: p[1], category: p[2], description: "", isNew: false, image: "img/" + p[0] + ".jpg" }; }),
    news: [], prices: []
  };

  var PAGE = 12, shown = PAGE, current = "tutti", PHOTOS = [];
  var gallery = $("#gallery"), more = $("#more"), filtersBox = $("#filters");
  function filtered() { return PHOTOS.filter(function (it) { return current === "tutti" || it.category === current; }); }
  function render() {
    var list = filtered();
    gallery.innerHTML = list.slice(0, shown).map(function (it) {
      return '<button class="tile" type="button" data-id="' + esc(it.id) + '">' +
        '<img src="' + esc(it.image) + '" alt="' + esc(it.title) + '" loading="lazy">' +
        (it.isNew ? '<span class="tile__new">Nuovo</span>' : "") +
        '<span class="tile__cap">' + esc(it.title) + "</span></button>";
    }).join("");
    more.hidden = shown >= list.length;
  }
  function applyFilter(cat) {
    if (cat !== "tutti" && !$$(".filter").some(function (f) { return f.dataset.filter === cat; })) cat = "tutti";
    current = cat; shown = PAGE;
    $$(".filter").forEach(function (f) { var on = f.dataset.filter === cat; f.classList.toggle("is-active", on); f.setAttribute("aria-pressed", on); });
    render();
  }
  filtersBox.addEventListener("click", function (e) { var f = e.target.closest(".filter"); if (f) applyFilter(f.dataset.filter); });
  $$("[data-goto]").forEach(function (a) { a.addEventListener("click", function () { applyFilter(a.dataset.goto); }); });
  more.addEventListener("click", function () { shown += PAGE; render(); });

  function fmtDate(d) {
    if (!d) return null;
    var p = d.split("-"), dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return { day: dt.getDate(), month: dt.toLocaleDateString("it-IT", { month: "short" }).replace(".", ""), full: dt.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) };
  }
  var TYPE = { mercatino: "Mercatino", evento: "Evento", avviso: "Avviso" };

  function renderContent(d) {
    PHOTOS = d.photos || [];
    // filtri dalle categorie che contengono almeno una foto
    var used = {}; PHOTOS.forEach(function (p) { used[p.category] = 1; });
    filtersBox.innerHTML = '<button class="filter is-active" data-filter="tutti" aria-pressed="true">Tutti</button>' +
      (d.categories || []).filter(function (c) { return used[c.id]; }).map(function (c) {
        return '<button class="filter" data-filter="' + esc(c.id) + '" aria-pressed="false">' + esc(c.name) + "</button>";
      }).join("");
    current = "tutti"; shown = PAGE; render();

    // ----- Novità: comunicazioni + nuovi prodotti -----
    var news = d.news || [], fresh = PHOTOS.filter(function (p) { return p.isNew; }).slice(0, 4);
    $("#novita").hidden = !news.length && !fresh.length;
    $$('[data-nav="novita"]').forEach(function (a) { a.hidden = $("#novita").hidden; });
    $("#news-list").innerHTML = news.map(function (n) {
      var dt = fmtDate(n.date);
      return '<article class="news-card reveal is-in">' +
        (dt ? '<div class="news-card__date"><b>' + dt.day + "</b><span>" + esc(dt.month) + "</span></div>" : '<div class="news-card__date news-card__date--icon" aria-hidden="true"></div>') +
        '<div class="news-card__body"><span class="news-card__type">' + esc(TYPE[n.type] || "Avviso") + "</span>" +
        "<h3>" + esc(n.title) + "</h3>" +
        (dt || n.time ? '<p class="news-card__when">' + esc(dt ? dt.full : "") + (n.time ? (dt ? " · " : "") + esc(n.time) : "") + "</p>" : "") +
        (n.place ? '<p class="news-card__place">' + esc(n.place) + "</p>" : "") +
        (n.text ? '<p class="news-card__text">' + esc(n.text) + "</p>" : "") + "</div></article>";
    }).join("");
    $("#news-list").hidden = !news.length;
    $("#new-products").innerHTML = fresh.length ? '<h3 class="new-products__title">Nuovi prodotti</h3><div class="new-products__grid">' + fresh.map(function (p) {
      return '<button class="new-card" type="button" data-id="' + esc(p.id) + '"><span class="new-card__img"><img src="' + esc(p.image) + '" alt="' + esc(p.title) + '" loading="lazy"><span class="tile__new">Nuovo</span></span>' +
        '<b>' + esc(p.title) + "</b>" + (p.description ? "<small>" + esc(p.description) + "</small>" : "") + "</button>";
    }).join("") + "</div>" : "";
    $("#new-products").hidden = !fresh.length;
    $(".news-grid").classList.toggle("news-grid--single", !news.length || !fresh.length);

    // ----- Listino: prodotti con prezzo (per categoria) + voci extra -----
    var groups = [], byName = {};
    function add(g, row) { if (!byName[g]) { byName[g] = []; groups.push(g); } byName[g].push(row); }
    (d.categories || []).forEach(function (c) {
      PHOTOS.forEach(function (p) { if (p.category === c.id && p.price) add(c.name, { item: p.title, detail: p.description, price: p.price, pid: p.id }); });
    });
    PHOTOS.forEach(function (p) {
      if (p.price && !(d.categories || []).some(function (c) { return c.id === p.category; })) add("Altri prodotti", { item: p.title, detail: p.description, price: p.price, pid: p.id });
    });
    (d.prices || []).forEach(function (p) { add(p.group || "Altre voci", p); });
    $("#listino").hidden = !groups.length;
    $$('[data-nav="listino"]').forEach(function (a) { a.hidden = !groups.length; });
    $("#price-groups").innerHTML = groups.map(function (g) {
      return '<div class="price-group"><h3>' + esc(g) + "</h3><ul>" + byName[g].map(function (p) {
        var name = p.pid ? '<button type="button" class="price-link" data-id="' + esc(p.pid) + '">' + esc(p.item) + "</button>" : "<b>" + esc(p.item) + "</b>";
        return '<li><span class="price-item">' + name + (p.detail ? "<small>" + esc(p.detail) + "</small>" : "") + '</span><span class="price-dots" aria-hidden="true"></span><span class="price-val">' + esc(p.price) + "</span></li>";
      }).join("") + "</ul></div>";
    }).join("");
  }
  fetch("/api/public").then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
    .then(function (d) {
      // archivio raggiungibile ma ancora senza foto: mostra comunque quelle di base
      if (!d.photos || !d.photos.length) { d.photos = FALLBACK.photos; d.categories = FALLBACK.categories; }
      renderContent(d);
    })
    .catch(function () { renderContent(FALLBACK); });

  // ---------- Lightbox ----------
  var lb = $("#lightbox"), lbImg = $("img", lb), lbCap = $("figcaption", lb), cur = 0, lastFocus = null, lbList = [];
  function show(i) {
    cur = (i + lbList.length) % lbList.length;
    var p = lbList[cur];
    lbImg.src = p.image; lbImg.alt = p.title;
    lbCap.textContent = p.title + (p.description ? " – " + p.description : "") + (p.price ? "  ·  " + p.price : "");
  }
  function openLb(list, id, from) {
    lbList = list; lastFocus = from;
    show(Math.max(0, list.findIndex(function (it) { return it.id === id; })));
    lb.hidden = false; document.body.style.overflow = "hidden"; $(".lightbox__close").focus();
  }
  gallery.addEventListener("click", function (e) { var t = e.target.closest(".tile"); if (t) openLb(filtered(), t.dataset.id, t); });
  $("#new-products").addEventListener("click", function (e) {
    var t = e.target.closest(".new-card"); if (t) openLb(PHOTOS.filter(function (p) { return p.isNew; }), t.dataset.id, t);
  });
  $("#price-groups").addEventListener("click", function (e) {
    var t = e.target.closest(".price-link"); if (t) openLb(PHOTOS.filter(function (p) { return p.price; }), t.dataset.id, t);
  });
  function close() { lb.hidden = true; document.body.style.overflow = ""; if (lastFocus) lastFocus.focus(); }
  $(".lightbox__close").addEventListener("click", close);
  $(".lightbox__prev").addEventListener("click", function () { show(cur - 1); });
  $(".lightbox__next").addEventListener("click", function () { show(cur + 1); });
  lb.addEventListener("click", function (e) { if (e.target === lb) close(); });
  document.addEventListener("keydown", function (e) {
    if (lb.hidden) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") show(cur - 1);
    if (e.key === "ArrowRight") show(cur + 1);
  });

  // ---------- Form contatti -> /api/contatto -> Brevo ----------
  var form = $("#contact-form"), status = $(".form__status", form);
  var dateInput = form.querySelector("[name=data]");
  if (dateInput) dateInput.min = new Date().toISOString().slice(0, 10);
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    status.className = "form__status";
    if (!form.checkValidity()) {
      status.textContent = "Controlla i campi obbligatori (*).";
      status.classList.add("is-error"); form.reportValidity(); return;
    }
    var fd = new FormData(form), submit = form.querySelector("[type=submit]");
    var payload = {};
    ["nome", "email", "telefono", "occasione", "data", "messaggio", "sito"].forEach(function (k) { payload[k] = fd.get(k) || ""; });
    payload.privacy = form.privacy.checked;
    submit.disabled = true; submit.textContent = "Invio in corso…";
    fetch("/api/contatto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (res) {
        if (res.ok) {
          form.reset();
          status.textContent = "Grazie! Abbiamo ricevuto la tua richiesta e ti risponderemo presto.";
          status.classList.add("is-ok");
        } else {
          status.textContent = res.error || "Invio non riuscito, riprova.";
          status.classList.add("is-error");
        }
      })
      .catch(function () {
        status.textContent = "Connessione non riuscita. Riprova o scrivici su WhatsApp.";
        status.classList.add("is-error");
      })
      .finally(function () { submit.disabled = false; submit.textContent = "Invia la richiesta"; });
  });
})();
