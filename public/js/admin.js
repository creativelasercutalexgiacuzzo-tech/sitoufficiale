(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var DATA = { categories: [], photos: [], news: [], prices: [] };

  // ---------- utilità ----------
  // crea elementi senza mai inserire HTML grezzo: i testi restano testi
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "checked") el.checked = !!v;
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      (Array.isArray(c) ? c : [c]).forEach(function (x) { el.appendChild(typeof x === "string" ? document.createTextNode(x) : x); });
    }
    return el;
  }
  var toastTimer;
  function toast(msg, err) {
    var t = $("#toast"); t.textContent = msg; t.className = "toast is-on" + (err ? " is-err" : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = "toast"; }, err ? 5000 : 2600);
  }
  function api(method, path, body) {
    return fetch(path, {
      method: method, credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Admin": "1" },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "Risposta non valida dal server." }; }).then(function (d) {
        if (r.status === 401 && path !== "/api/admin/login") { showLogin(); }
        if (!d.ok) throw new Error(d.error || "Operazione non riuscita.");
        return d;
      });
    });
  }
  function fail(e) { toast(e.message || "Errore", true); }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || "Attendi…"; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }
  function catOptions(selected, withEmpty) {
    var opts = withEmpty ? [h("option", { value: "", text: "Senza categoria" })] : [];
    DATA.categories.forEach(function (c) { opts.push(h("option", { value: c.id, text: c.name, selected: c.id === selected ? "selected" : null })); });
    return opts;
  }
  function fmtDate(d) {
    if (!d) return "";
    var p = d.split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
  }

  // ridimensiona la foto nel browser (max 1600 px, JPEG) prima dell'invio
  function prepareImage(file) {
    var MAX = 1600;
    function draw(src, w, hgt) {
      var s = Math.min(1, MAX / Math.max(w, hgt));
      var c = document.createElement("canvas");
      c.width = Math.round(w * s); c.height = Math.round(hgt * s);
      var ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.85);
    }
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" })
        .then(function (b) { return draw(b, b.width, b.height); })
        .catch(function () { return viaImage(); });
    }
    return viaImage();
    function viaImage() {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { resolve(draw(img, img.naturalWidth, img.naturalHeight)); URL.revokeObjectURL(url); };
        img.onerror = function () { reject(new Error("Impossibile leggere " + file.name)); };
        img.src = url;
      });
    }
  }

  // ---------- login ----------
  function showLogin() { $("#app").hidden = true; $("#login").hidden = false; $("[name=user]", $("#login")).focus(); }
  function showApp() { $("#login").hidden = true; $("#app").hidden = false; load(); }
  $("#login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, btn = f.querySelector("button"), err = f.querySelector(".form-error");
    err.textContent = ""; busy(btn, true, "Accesso…");
    api("POST", "/api/admin/login", { user: f.user.value, password: f.password.value })
      .then(function () { f.password.value = ""; showApp(); })
      .catch(function (x) { err.textContent = x.message; })
      .finally(function () { busy(btn, false); });
  });
  $("#logout").addEventListener("click", function () { api("POST", "/api/admin/logout").finally(showLogin); });

  // ---------- schede ----------
  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () {
      document.querySelectorAll(".tab").forEach(function (x) { var on = x === t; x.classList.toggle("is-active", on); x.setAttribute("aria-selected", on); });
      document.querySelectorAll(".panel").forEach(function (p) { p.hidden = p.id !== "tab-" + t.dataset.tab; });
    });
  });

  function load() {
    return api("GET", "/api/admin/data").then(function (d) {
      DATA = d;
      $("#store-warn").hidden = d.store !== "file";
      renderPhotos(); renderCats(); renderNews(); renderProductPrices(); renderPrices();
    }).catch(fail);
  }

  // ======================= FOTO =======================
  var input = $("#file-input"), drop = $("#drop");
  input.addEventListener("change", function () { addDrafts(input.files); input.value = ""; });
  ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("is-over"); }); });
  ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.remove("is-over"); }); });
  drop.addEventListener("drop", function (e) { e.preventDefault(); addDrafts(e.dataTransfer.files); });

  function nameFromFile(n) { return n.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80); }
  function addDrafts(files) {
    Array.prototype.forEach.call(files, function (file) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast(file.name + ": formato non supportato", true); return; }
      var preview = h("img", { alt: "" });
      var title = h("input", { maxlength: 80, value: /^(IMG|WhatsApp|DSC|PXL)/i.test(file.name) ? "" : nameFromFile(file.name), placeholder: "es. Lanterna natalizia" });
      var desc = h("textarea", { rows: 2, maxlength: 300, placeholder: "Breve descrizione (facoltativa)" });
      var cat = h("select", null, catOptions(DATA.categories[0] && DATA.categories[0].id, true));
      var isNew = h("input", { type: "checkbox" });
      var price = h("input", { maxlength: 40, placeholder: "es. € 25 o da € 15" });
      var card;
      var up = h("button", { class: "btn btn--laser", type: "button", text: "Carica", onclick: function () { upload(); } });
      var cancel = h("button", { class: "btn btn--ghost-dark", type: "button", text: "Annulla", onclick: function () { card.remove(); syncAll(); } });
      card = h("div", { class: "draft" }, preview,
        h("div", { class: "draft__fields" },
          h("label", null, "Titolo *", title), h("label", null, "Categoria", cat),
          h("label", { class: "span-2" }, "Descrizione", desc),
          h("label", null, "Prezzo (facoltativo, va nel listino)", price),
          h("label", { class: "check" }, isNew, "Nuovo prodotto (compare nelle Novità con l'etichetta “Nuovo”)"),
          h("div", { class: "actions span-2" }, up, cancel)));
      var dataUrl = prepareImage(file).then(function (d) { preview.src = d; return d; }).catch(function (e) { toast(e.message, true); card.remove(); syncAll(); });
      function upload() {
        if (!title.value.trim()) { title.focus(); toast("Scrivi un titolo per la foto.", true); return Promise.resolve(); }
        busy(up, true, "Carico…"); cancel.disabled = true;
        return dataUrl.then(function (img) {
          return api("POST", "/api/admin/photos", { title: title.value, description: desc.value, category: cat.value, isNew: isNew.checked, price: price.value, image: img });
        }).then(function () { card.remove(); syncAll(); toast("Foto caricata"); return load(); })
          .catch(function (e) { fail(e); busy(up, false); cancel.disabled = false; });
      }
      card._upload = upload;
      $("#drafts").appendChild(card);
    });
    syncAll();
  }
  function syncAll() { $("#drafts-all").hidden = $("#drafts").children.length < 2; }
  $("#upload-all").addEventListener("click", function () {
    var cards = Array.prototype.slice.call($("#drafts").children);
    cards.reduce(function (p, c) { return p.then(function () { return c._upload(); }); }, Promise.resolve());
  });

  $("#photo-filter").addEventListener("change", renderPhotoList);
  $("#photo-search").addEventListener("input", renderPhotoList);
  function renderPhotos() {
    var f = $("#photo-filter"), cur = f.value;
    f.replaceChildren(h("option", { value: "", text: "Tutte" }), h("option", { value: "__new", text: "Solo nuovi prodotti" }));
    DATA.categories.forEach(function (c) { f.appendChild(h("option", { value: c.id, text: c.name })); });
    f.value = cur;
    renderPhotoList();
  }
  function renderPhotoList() {
    var cat = $("#photo-filter").value, q = $("#photo-search").value.trim().toLowerCase();
    var list = DATA.photos.filter(function (p) {
      return (!cat || (cat === "__new" ? p.isNew : p.category === cat)) && (!q || p.title.toLowerCase().indexOf(q) > -1);
    });
    $("#photo-count").textContent = list.length + " foto";
    var box = $("#photo-list");
    if (!list.length) { box.replaceChildren(h("div", { class: "empty", text: "Nessuna foto qui." })); return; }
    box.replaceChildren.apply(box, list.map(photoCard));
  }
  function photoCard(p) {
    var img = h("img", { src: p.image, alt: p.title, loading: "lazy" });
    var badge = h("span", { class: "badge", text: "Nuovo", hidden: !p.isNew });
    var title = h("input", { maxlength: 80, value: p.title, "aria-label": "Titolo" });
    var desc = h("textarea", { rows: 2, maxlength: 300, value: p.description, placeholder: "Breve descrizione", "aria-label": "Descrizione" });
    var cat = h("select", { "aria-label": "Categoria" }, catOptions(p.category, true));
    var isNew = h("input", { type: "checkbox", checked: p.isNew });
    var price = h("input", { maxlength: 40, value: p.price, placeholder: "Prezzo (es. € 25)", "aria-label": "Prezzo" });
    var tag = h("span", { class: "price-tag", text: p.price, hidden: !p.price });
    var newImage = null, card;
    var save = h("button", { class: "btn btn--dark btn--sm", type: "button", text: "Salva", disabled: true, onclick: function () {
      if (!title.value.trim()) { toast("Il titolo è obbligatorio.", true); return; }
      busy(save, true, "Salvo…");
      var body = { title: title.value, description: desc.value, category: cat.value, isNew: isNew.checked, price: price.value };
      if (newImage) body.image = newImage;
      api("PUT", "/api/admin/photos/" + p.id, body).then(function () { toast("Modifiche salvate"); return load(); }).catch(function (e) { fail(e); busy(save, false); });
    } });
    var file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", "aria-label": "Sostituisci foto", onchange: function () {
      var f = this.files[0]; if (!f) return;
      prepareImage(f).then(function (d) { newImage = d; img.src = d; dirty(); }).catch(fail);
    } });
    var del = h("button", { class: "btn btn--danger btn--sm", type: "button", text: "Elimina", onclick: function () {
      if (!confirm("Eliminare definitivamente la foto “" + p.title + "”?")) return;
      busy(del, true, "…");
      api("DELETE", "/api/admin/photos/" + p.id).then(function () { toast("Foto eliminata"); return load(); }).catch(function (e) { fail(e); busy(del, false); });
    } });
    function dirty() { card.classList.add("is-dirty"); save.disabled = false; badge.hidden = !isNew.checked; tag.textContent = price.value; tag.hidden = !price.value.trim(); }
    [title, desc, price].forEach(function (el) { el.addEventListener("input", dirty); });
    [cat, isNew].forEach(function (el) { el.addEventListener("change", dirty); });
    card = h("article", { class: "pcard" },
      h("div", { class: "pcard__img" }, img, badge, tag),
      h("div", { class: "pcard__body" }, title, desc, cat, price,
        h("label", { class: "check" }, isNew, "Nuovo prodotto"),
        h("div", { class: "pcard__actions" }, save, h("span", { class: "btn btn--ghost-dark btn--sm replace" }, "Cambia foto", file), h("span", { class: "spacer" }), del)));
    return card;
  }

  // ======================= CATEGORIE =======================
  $("#cat-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, btn = f.querySelector("button");
    busy(btn, true, "Aggiungo…");
    api("POST", "/api/admin/categories", { name: f.name.value })
      .then(function () { f.reset(); toast("Categoria aggiunta"); return load(); })
      .catch(fail).finally(function () { busy(btn, false); });
  });
  function move(list, i, dir, coll) {
    var j = i + dir; if (j < 0 || j >= list.length) return;
    var a = list[i], b = list[j];
    // riscrive l'ordine di tutte le voci, così resta coerente anche dopo eliminazioni
    var ordered = list.slice(); ordered[i] = b; ordered[j] = a;
    Promise.all(ordered.map(function (x, k) { return x.order === k ? null : api("PUT", "/api/admin/" + coll + "/" + x.id, { order: k }); }))
      .then(load).catch(fail);
  }
  function renderCats() {
    var box = $("#cat-list"), list = DATA.categories;
    if (!list.length) { box.replaceChildren(h("div", { class: "empty", text: "Nessuna categoria: aggiungine una." })); return; }
    box.replaceChildren.apply(box, list.map(function (c, i) {
      var name = h("input", { value: c.name, maxlength: 60, "aria-label": "Nome categoria" }), row;
      var save = h("button", { class: "btn btn--dark btn--sm", type: "button", text: "Salva", disabled: true, onclick: function () {
        busy(save, true, "Salvo…");
        api("PUT", "/api/admin/categories/" + c.id, { name: name.value }).then(function () { toast("Categoria rinominata"); return load(); }).catch(function (e) { fail(e); busy(save, false); });
      } });
      name.addEventListener("input", function () { row.classList.add("is-dirty"); save.disabled = false; });
      var del = h("button", { class: "btn btn--danger btn--sm", type: "button", text: "Elimina", disabled: c.count > 0,
        title: c.count > 0 ? "Sposta prima le foto in un'altra categoria" : null, onclick: function () {
          if (!confirm("Eliminare la categoria “" + c.name + "”?")) return;
          api("DELETE", "/api/admin/categories/" + c.id).then(function () { toast("Categoria eliminata"); return load(); }).catch(fail);
        } });
      row = h("div", { class: "row" },
        h("div", { class: "order" },
          h("button", { class: "btn btn--ghost-dark btn--icon btn--sm", type: "button", "aria-label": "Sposta su", text: "↑", disabled: i === 0, onclick: function () { move(list, i, -1, "categories"); } }),
          h("button", { class: "btn btn--ghost-dark btn--icon btn--sm", type: "button", "aria-label": "Sposta giù", text: "↓", disabled: i === list.length - 1, onclick: function () { move(list, i, 1, "categories"); } })),
        name, h("span", { class: "count", text: c.count + (c.count === 1 ? " foto" : " foto") }), save, del);
      return row;
    }));
  }

  // ======================= NEWS =======================
  var nf = $("#news-form");
  function resetNews() {
    nf.reset(); nf.id.value = ""; nf.published.checked = true;
    $("#news-form-title").textContent = "Nuova news"; $("#news-cancel").hidden = true;
  }
  $("#news-cancel").addEventListener("click", resetNews);
  nf.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = nf.querySelector("[type=submit]"), id = nf.id.value;
    var body = { type: nf.type.value, title: nf.title.value, date: nf.date.value, time: nf.time.value, place: nf.place.value, text: nf.text.value, until: nf.until.value, published: nf.published.checked };
    busy(btn, true, "Salvo…");
    api(id ? "PUT" : "POST", "/api/admin/news" + (id ? "/" + id : ""), body)
      .then(function () { toast(id ? "News aggiornata" : "News pubblicata"); resetNews(); return load(); })
      .catch(fail).finally(function () { busy(btn, false); });
  });
  var TYPE = { mercatino: "Mercatino", evento: "Evento", avviso: "Avviso" };
  function renderNews() {
    var box = $("#news-list"), t = new Date().toLocaleDateString("sv-SE");
    if (!DATA.news.length) { box.replaceChildren(h("div", { class: "empty", text: "Nessuna news. Scrivi la prima qui sopra, ad esempio il prossimo mercatino." })); return; }
    box.replaceChildren.apply(box, DATA.news.map(function (n) {
      var expired = n.until && n.until < t;
      var state = !n.published ? h("span", { class: "chip chip--off", text: "Bozza" }) : expired ? h("span", { class: "chip", text: "Scaduta" }) : h("span", { class: "chip chip--on", text: "Sul sito" });
      return h("article", { class: "news" },
        h("div", { class: "meta" }, h("span", { class: "chip chip--type", text: TYPE[n.type] || "Avviso" }), state,
          n.date ? h("span", { text: fmtDate(n.date) + (n.time ? " · " + n.time : "") }) : null),
        h("div", { class: "btns" },
          h("button", { class: "btn btn--ghost-dark btn--sm", type: "button", text: "Modifica", onclick: function () {
            ["id", "type", "title", "date", "time", "place", "text", "until"].forEach(function (k) { nf[k].value = n[k] || ""; });
            nf.published.checked = n.published !== false;
            $("#news-form-title").textContent = "Modifica news"; $("#news-cancel").hidden = false;
            nf.scrollIntoView({ behavior: "smooth", block: "start" }); nf.title.focus();
          } }),
          h("button", { class: "btn btn--danger btn--sm", type: "button", text: "Elimina", onclick: function () {
            if (!confirm("Eliminare la news “" + n.title + "”?")) return;
            api("DELETE", "/api/admin/news/" + n.id).then(function () { toast("News eliminata"); return load(); }).catch(fail);
          } })),
        h("h3", { text: n.title }),
        n.place ? h("p", { text: n.place }) : null,
        n.text ? h("p", { text: n.text }) : null);
    }));
  }

  // ======================= LISTINO: prezzi dei prodotti =======================
  $("#pp-filter").addEventListener("change", renderProductPriceList);
  $("#pp-missing").addEventListener("change", renderProductPriceList);
  function renderProductPrices() {
    var f = $("#pp-filter"), cur = f.value;
    f.replaceChildren(h("option", { value: "", text: "Tutte" }));
    DATA.categories.forEach(function (c) { f.appendChild(h("option", { value: c.id, text: c.name })); });
    f.value = cur;
    renderProductPriceList();
  }
  function renderProductPriceList() {
    var cat = $("#pp-filter").value, onlyMissing = $("#pp-missing").checked;
    var names = {}; DATA.categories.forEach(function (c) { names[c.id] = c.name; });
    var list = DATA.photos.filter(function (p) { return (!cat || p.category === cat) && (!onlyMissing || !p.price); });
    var withPrice = DATA.photos.filter(function (p) { return p.price; }).length;
    $("#pp-count").textContent = withPrice + " di " + DATA.photos.length + " prodotti con prezzo";
    var box = $("#product-prices");
    if (!list.length) { box.replaceChildren(h("div", { class: "empty", text: onlyMissing ? "Tutti i prodotti hanno un prezzo." : "Nessun prodotto in questa categoria." })); return; }
    box.replaceChildren.apply(box, list.map(function (p) {
      var row, input = h("input", { maxlength: 40, value: p.price, placeholder: "es. € 25 o da € 15", "aria-label": "Prezzo di " + p.title });
      var save = h("button", { class: "btn btn--dark btn--sm", type: "button", text: "Salva", disabled: true, onclick: function () { saveOne(); } });
      function saveOne() {
        busy(save, true, "…");
        api("PUT", "/api/admin/photos/" + p.id, { price: input.value }).then(function () {
          p.price = input.value.trim(); row.classList.remove("is-dirty"); busy(save, false); save.disabled = true;
          toast(p.price ? "Prezzo salvato" : "Prezzo tolto: il prodotto non è più nel listino");
          var withP = DATA.photos.filter(function (x) { return x.price; }).length;
          $("#pp-count").textContent = withP + " di " + DATA.photos.length + " prodotti con prezzo";
          renderPhotoList();
        }).catch(function (e) { fail(e); busy(save, false); });
      }
      input.addEventListener("input", function () { row.classList.add("is-dirty"); save.disabled = false; });
      input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !save.disabled) { e.preventDefault(); saveOne(); } });
      row = h("div", { class: "pprow" },
        h("img", { src: p.image, alt: "", loading: "lazy" }),
        h("div", null, h("b", { text: p.title }), h("small", { text: names[p.category] || "Senza categoria" })),
        input, save);
      return row;
    }));
  }

  // ======================= LISTINO: altre voci =======================
  $("#price-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, btn = f.querySelector("button");
    busy(btn, true, "…");
    api("POST", "/api/admin/prices", { group: f.group.value, item: f.item.value, detail: f.detail.value, price: f.price.value })
      .then(function () { var g = f.group.value; f.reset(); f.group.value = g; f.item.focus(); toast("Voce aggiunta"); return load(); })
      .catch(fail).finally(function () { busy(btn, false); });
  });
  function renderPrices() {
    var box = $("#price-list"), list = DATA.prices;
    if (!list.length) { box.replaceChildren(h("div", { class: "empty", text: "Nessuna voce extra. Non è obbligatorio: il listino si forma già con i prezzi dei prodotti." })); return; }
    box.replaceChildren.apply(box, list.map(function (x, i) {
      var row;
      var f = {
        group: h("input", { value: x.group, maxlength: 60, placeholder: "Gruppo", "aria-label": "Gruppo" }),
        item: h("input", { value: x.item, maxlength: 100, placeholder: "Voce", "aria-label": "Voce" }),
        detail: h("input", { value: x.detail, maxlength: 160, placeholder: "Dettaglio", "aria-label": "Dettaglio" }),
        price: h("input", { value: x.price, maxlength: 40, placeholder: "Prezzo", "aria-label": "Prezzo" })
      };
      var save = h("button", { class: "btn btn--dark btn--sm", type: "button", text: "Salva", disabled: true, onclick: function () {
        busy(save, true, "…");
        api("PUT", "/api/admin/prices/" + x.id, { group: f.group.value, item: f.item.value, detail: f.detail.value, price: f.price.value })
          .then(function () { toast("Voce salvata"); return load(); }).catch(function (e) { fail(e); busy(save, false); });
      } });
      Object.keys(f).forEach(function (k) { f[k].addEventListener("input", function () { row.classList.add("is-dirty"); save.disabled = false; }); });
      row = h("div", { class: "prow" },
        h("div", { class: "order" },
          h("button", { class: "btn btn--ghost-dark btn--icon btn--sm", type: "button", "aria-label": "Sposta su", text: "↑", disabled: i === 0, onclick: function () { move(list, i, -1, "prices"); } }),
          h("button", { class: "btn btn--ghost-dark btn--icon btn--sm", type: "button", "aria-label": "Sposta giù", text: "↓", disabled: i === list.length - 1, onclick: function () { move(list, i, 1, "prices"); } })),
        f.group, f.item, f.detail, f.price, save,
        h("button", { class: "btn btn--danger btn--sm", type: "button", text: "Elimina", onclick: function () {
          if (!confirm("Eliminare “" + x.item + "” dal listino?")) return;
          api("DELETE", "/api/admin/prices/" + x.id).then(function () { toast("Voce eliminata"); return load(); }).catch(fail);
        } }));
      return row;
    }));
  }

  // ---------- avvio ----------
  fetch("/api/admin/me", { credentials: "same-origin" }).then(function (r) { return r.json(); })
    .then(function (d) { if (d.ok) showApp(); else showLogin(); })
    .catch(showLogin);
})();
