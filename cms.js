// Gestione contenuti: login admin, API pubbliche e API di amministrazione.
//
// Variabili d'ambiente (Render > Environment):
//   ADMIN_USER       nome utente per entrare in /admin
//   ADMIN_PASSWORD   password (almeno 10 caratteri)
//   SESSION_SECRET   frase lunga e casuale per firmare l'accesso (facoltativa ma consigliata)

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

let store = null;
const SESSION_HOURS = 12;
const COOKIE = "clc_admin";
const SECRET = (process.env.SESSION_SECRET || "").trim() || crypto.randomBytes(32).toString("hex");

// ---------------- utilità ----------------
function json(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error("too_large"), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
async function readJson(req, limit = 100 * 1024) {
  try { return JSON.parse((await readBody(req, limit)) || "{}"); }
  catch (e) { throw Object.assign(new Error(e.status === 413 ? "File troppo grande." : "Richiesta non valida."), { status: e.status || 400 }); }
}
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const newId = () => crypto.randomUUID();
const slugify = (s) => clean(s, 60).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "categoria";
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }); // AAAA-MM-GG

// ---------------- sessione ----------------
const sign = (payload) => crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");
function makeToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + SESSION_HOURS * 3600e3 })).toString("base64url");
  return payload + "." + sign(payload);
}
function readToken(req) {
  const m = (req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  if (!m) return null;
  const [payload, sig] = m[1].split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return data.exp > Date.now() ? data : null;
  } catch { return null; }
}
function cookie(req, value, maxAge) {
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
const sameText = (a, b) => {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60e3);
  attempts.set(ip, list);
  return list.length >= 8;
}

// ---------------- immagini ----------------
async function saveImage(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) throw bad("Immagine non valida: usa una foto JPG, PNG o WEBP.");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 6 * 1024 * 1024) throw bad("Foto troppo grande (massimo 6 MB).", 413);
  const id = newId();
  await store.putMedia(id, m[1], buf);
  return id;
}

// ---------------- dati pubblici ----------------
const photoOut = (p) => ({ id: p._id, title: p.title, description: p.description, category: p.category, isNew: !!p.isNew, price: p.price || "", image: "/media/" + p.image, createdAt: p.createdAt });

async function publicData() {
  const [categories, photos, news, prices] = await Promise.all([
    store.list("categories", {}, { order: 1, name: 1 }),
    store.list("photos", {}, { createdAt: -1 }),
    store.list("news", { published: true }, { date: 1, createdAt: -1 }),
    store.list("prices", {}, { order: 1 }),
  ]);
  const t = today();
  return {
    categories: categories.map((c) => ({ id: c._id, name: c.name })),
    photos: photos.map(photoOut),
    news: news.filter((n) => !n.until || n.until >= t).map((n) => ({ id: n._id, type: n.type, title: n.title, date: n.date, time: n.time, place: n.place, text: n.text })),
    prices: prices.map((p) => ({ id: p._id, group: p.group, item: p.item, detail: p.detail, price: p.price })),
  };
}

// ---------------- validazione ----------------
function photoFields(b, partial) {
  const f = {};
  if (!partial || b.title !== undefined) { f.title = clean(b.title, 80); if (!f.title) throw bad("Il titolo è obbligatorio."); }
  if (!partial || b.description !== undefined) f.description = clean(b.description, 300);
  if (!partial || b.category !== undefined) f.category = clean(b.category, 60);
  if (!partial || b.isNew !== undefined) f.isNew = b.isNew === true;
  if (!partial || b.price !== undefined) f.price = clean(b.price, 40);
  return f;
}
const NEWS_TYPES = ["mercatino", "evento", "avviso"];
function newsFields(b) {
  const f = {
    type: NEWS_TYPES.includes(b.type) ? b.type : "avviso",
    title: clean(b.title, 100),
    date: isDate(b.date) ? b.date : "",
    time: clean(b.time, 40),
    place: clean(b.place, 140),
    text: clean(b.text, 1200),
    published: b.published !== false,
  };
  // Le news con una data spariscono dal sito il giorno dopo (salvo "visibile fino a" diverso)
  f.until = isDate(b.until) ? b.until : f.date;
  if (!f.title) throw bad("Il titolo della news è obbligatorio.");
  return f;
}
function priceFields(b) {
  const f = { group: clean(b.group, 60), item: clean(b.item, 100), detail: clean(b.detail, 160), price: clean(b.price, 40) };
  if (!f.item || !f.price) throw bad("Inserisci almeno voce e prezzo.");
  return f;
}

// ---------------- primo avvio: categorie e foto già presenti nel sito ----------------
const SEED_CATEGORIES = [["regali", "Regali"], ["natale", "Natale"], ["casa", "Casa e tavola"], ["modellini", "Orologi e modellini"]];
const SEED_PHOTOS = [
  ["portabottiglie-50-anni", "Portabottiglie personalizzato «50»", "regali"], ["calendario-giorni-a-natale", "Calendario «Giorni a Natale»", "natale"],
  ["torre-eiffel", "Torre Eiffel da montare", "modellini"], ["sottobicchieri-sughero-incisi", "Sottobicchieri in sughero incisi", "regali"],
  ["lanterna-natalizia", "Lanterna natalizia intagliata", "natale"], ["portabottiglie-bicicletta", "Portabottiglie a bicicletta", "casa"],
  ["portafedi-parigi", "Portafedi «Parigi»", "regali"], ["palline-iniziali-personalizzate", "Palline con iniziale personalizzata", "natale"],
  ["orologio-vinile-moto", "Orologio su vinile – moto", "modellini"], ["tagliere-ardesia-inciso", "Tagliere in ardesia inciso", "casa"],
  ["cuore-portapenna", "Cuore portapenna", "regali"], ["gnomi-natalizi", "Gnomi natalizi", "natale"],
  ["cabina-telefonica-londra", "Cabina telefonica londinese", "modellini"], ["omino-pan-di-zenzero", "Omino di pan di zenzero", "natale"],
  ["portatovaglioli-radio-vintage", "Portatovaglioli radio vintage", "casa"], ["portapenna-piuma", "Portapenna a piuma", "regali"],
  ["palline-3d-natale", "Palline 3D", "natale"], ["orologio-vinile-musica", "Orologio su vinile – musica", "modellini"],
  ["ruota-panoramica-portagioie", "Ruota panoramica portagioie", "casa"], ["gnomi-portacandele", "Gnomi portacandele", "natale"],
  ["scritta-love", "Scritta «Love»", "regali"], ["modellino-auto-epoca", "Modellino auto d'epoca", "modellini"],
  ["sfere-spirale", "Sfere a spirale", "natale"], ["tris-in-legno", "Tris in legno", "casa"],
  ["palline-iniziali-glitter", "Palline con iniziale glitter", "natale"], ["corona-decorativa", "Corona decorativa", "modellini"],
  ["muffola-happy-new-year", "Muffola «Happy New Year»", "natale"], ["pecora-porta-sottobicchieri", "Pecorella porta sottobicchieri", "casa"],
  ["alberelli-pendenti", "Alberelli da appendere", "natale"], ["sfera-spirale-albero", "Sfera a spirale con fiocco di neve", "natale"],
  ["albero-decorativo-bianco", "Albero decorativo", "natale"],
];
async function seed() {
  // Riprende anche un primo caricamento interrotto: aggiunge le categorie mancanti e,
  // se l'archivio non ha ancora nessuna foto, carica quelle iniziali.
  for (const [i, [id, name]] of SEED_CATEGORIES.entries()) {
    if (!(await store.get("categories", id)) && !(await store.count("photos"))) await store.insert("categories", { _id: id, name, order: i });
  }
  if (await store.count("photos")) return;
  console.log("Archivio senza foto: carico le foto iniziali…");
  const base = Date.now();
  let n = 0;
  for (const [i, [file, title, category]] of SEED_PHOTOS.entries()) {
    const p = path.join(__dirname, "public", "img", file + ".jpg");
    if (!fs.existsSync(p)) continue;
    const image = newId();
    await store.putMedia(image, "image/jpeg", fs.readFileSync(p));
    // createdAt decrescente: mantiene l'ordine originale della galleria
    await store.insert("photos", { _id: newId(), title, description: "", category, isNew: false, image, createdAt: new Date(base - i * 1000).toISOString() });
    n++;
  }
  console.log(`Foto iniziali caricate: ${n}.`);
}

// ---------------- router ----------------
async function adminRoutes(req, res, url, method) {
  const p = url.pathname;

  if (p === "/api/admin/login" && method === "POST") {
    const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
    const { ADMIN_USER, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_USER || !ADMIN_PASSWORD) return json(res, 503, { ok: false, error: "Accesso admin non configurato: imposta ADMIN_USER e ADMIN_PASSWORD su Render." });
    if (tooManyAttempts(ip)) return json(res, 429, { ok: false, error: "Troppi tentativi. Riprova tra 15 minuti." });
    const b = await readJson(req, 4096);
    const ok = sameText(String(b.user || "").trim(), ADMIN_USER.trim()) & sameText(String(b.password || ""), ADMIN_PASSWORD.trim());
    if (!ok) { attempts.get(ip).push(Date.now()); return json(res, 401, { ok: false, error: "Nome utente o password errati." }); }
    attempts.delete(ip);
    return json(res, 200, { ok: true }, { "Set-Cookie": cookie(req, makeToken(ADMIN_USER.trim()), SESSION_HOURS * 3600) });
  }
  if (p === "/api/admin/logout" && method === "POST") return json(res, 200, { ok: true }, { "Set-Cookie": cookie(req, "", 0) });

  const session = readToken(req);
  if (p === "/api/admin/me") return json(res, session ? 200 : 401, { ok: !!session, user: session ? session.u : null, store: store.kind });
  if (!session) return json(res, 401, { ok: false, error: "Sessione scaduta: accedi di nuovo." });
  // protezione da richieste inviate da altri siti: il pannello manda sempre questa intestazione
  if (method !== "GET" && req.headers["x-admin"] !== "1") return json(res, 403, { ok: false, error: "Richiesta non consentita." });

  // tutti i dati, comprese le news non pubblicate
  if (p === "/api/admin/data" && method === "GET") {
    const [categories, photos, news, prices] = await Promise.all([
      store.list("categories", {}, { order: 1, name: 1 }), store.list("photos", {}, { createdAt: -1 }),
      store.list("news", {}, { createdAt: -1 }), store.list("prices", {}, { order: 1 }),
    ]);
    return json(res, 200, {
      ok: true, store: store.kind,
      categories: categories.map((c) => ({ id: c._id, name: c.name, order: c.order, count: photos.filter((x) => x.category === c._id).length })),
      photos: photos.map(photoOut),
      news: news.map((n) => ({ id: n._id, type: n.type, title: n.title, date: n.date, time: n.time, place: n.place, text: n.text, published: n.published, until: n.until })),
      prices: prices.map((x) => ({ id: x._id, group: x.group, item: x.item, detail: x.detail, price: x.price, order: x.order })),
    });
  }

  const m = p.match(/^\/api\/admin\/(categories|photos|news|prices)(?:\/([A-Za-z0-9_-]+))?$/);
  if (!m) return json(res, 404, { ok: false, error: "Non trovato." });
  const [, coll, id] = m;

  // ----- categorie -----
  if (coll === "categories") {
    if (method === "POST" && !id) {
      const b = await readJson(req);
      const name = clean(b.name, 60); if (!name) throw bad("Scrivi il nome della categoria.");
      let slug = slugify(name), n = 2;
      while (await store.get("categories", slug)) slug = slugify(name) + "-" + n++;
      const order = await store.count("categories");
      await store.insert("categories", { _id: slug, name, order });
      return json(res, 200, { ok: true, id: slug });
    }
    if (method === "PUT" && id) {
      const b = await readJson(req); const f = {};
      if (b.name !== undefined) { f.name = clean(b.name, 60); if (!f.name) throw bad("Il nome non può essere vuoto."); }
      if (Number.isInteger(b.order)) f.order = b.order;
      if (!(await store.update("categories", id, f))) throw bad("Categoria non trovata.", 404);
      return json(res, 200, { ok: true });
    }
    if (method === "DELETE" && id) {
      const used = await store.count("photos", { category: id });
      if (used) throw bad(`Questa categoria contiene ${used} foto: spostale in un'altra categoria prima di eliminarla.`, 409);
      await store.remove("categories", id);
      return json(res, 200, { ok: true });
    }
  }

  // ----- foto -----
  if (coll === "photos") {
    if (method === "POST" && !id) {
      const b = await readJson(req, 9 * 1024 * 1024);
      const f = photoFields(b, false);
      if (f.category && !(await store.get("categories", f.category))) throw bad("Categoria inesistente.");
      const image = await saveImage(b.image);
      const doc = { _id: newId(), ...f, image, createdAt: new Date().toISOString() };
      await store.insert("photos", doc);
      return json(res, 200, { ok: true, photo: photoOut(doc) });
    }
    if (method === "PUT" && id) {
      const b = await readJson(req, 9 * 1024 * 1024);
      const old = await store.get("photos", id); if (!old) throw bad("Foto non trovata.", 404);
      const f = photoFields(b, true);
      if (f.category && !(await store.get("categories", f.category))) throw bad("Categoria inesistente.");
      if (b.image) { f.image = await saveImage(b.image); await store.delMedia(old.image); }
      await store.update("photos", id, f);
      return json(res, 200, { ok: true });
    }
    if (method === "DELETE" && id) {
      const old = await store.get("photos", id); if (!old) throw bad("Foto non trovata.", 404);
      await store.remove("photos", id); await store.delMedia(old.image);
      return json(res, 200, { ok: true });
    }
  }

  // ----- news -----
  if (coll === "news") {
    if (method === "POST" && !id) {
      const f = newsFields(await readJson(req));
      await store.insert("news", { _id: newId(), ...f, createdAt: new Date().toISOString() });
      return json(res, 200, { ok: true });
    }
    if (method === "PUT" && id) {
      if (!(await store.update("news", id, newsFields(await readJson(req))))) throw bad("News non trovata.", 404);
      return json(res, 200, { ok: true });
    }
    if (method === "DELETE" && id) { await store.remove("news", id); return json(res, 200, { ok: true }); }
  }

  // ----- listino -----
  if (coll === "prices") {
    if (method === "POST" && !id) {
      const f = priceFields(await readJson(req));
      await store.insert("prices", { _id: newId(), ...f, order: await store.count("prices") });
      return json(res, 200, { ok: true });
    }
    if (method === "PUT" && id) {
      const b = await readJson(req);
      const f = b.item !== undefined ? priceFields(b) : {};
      if (Number.isInteger(b.order)) f.order = b.order;
      if (!(await store.update("prices", id, f))) throw bad("Voce non trovata.", 404);
      return json(res, 200, { ok: true });
    }
    if (method === "DELETE" && id) { await store.remove("prices", id); return json(res, 200, { ok: true }); }
  }
  return json(res, 405, { ok: false, error: "Operazione non consentita." });
}

// Ritorna true se la richiesta è stata gestita qui
async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const method = req.method;
  try {
    if (!store && (url.pathname === "/api/public" || url.pathname.startsWith("/api/admin/") || url.pathname.startsWith("/media/"))) await retryOpen();
    if (url.pathname === "/api/public" && method === "GET") {
      if (!store) { json(res, 503, { ok: false, error: "Archivio non disponibile." }); return true; }
      json(res, 200, { ok: true, ...(await publicData()) }, { "Cache-Control": "no-cache" });
      return true;
    }
    const media = url.pathname.match(/^\/media\/([A-Za-z0-9-]{10,})$/);
    if (media && method === "GET") {
      const m = store && (await store.getMedia(media[1]));
      if (!m) { res.writeHead(404); res.end(); return true; }
      // l'id cambia a ogni nuova foto, quindi l'immagine si può tenere in cache a lungo
      res.writeHead(200, { "Content-Type": m.mime, "Content-Length": m.data.length, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" });
      res.end(m.data); return true;
    }
    if (url.pathname.startsWith("/api/admin/")) {
      if (!store) { json(res, 503, { ok: false, error: "Archivio non disponibile: controlla MONGODB_URI e l'accesso di rete su MongoDB Atlas." }); return true; }
      await adminRoutes(req, res, url, method); return true;
    }
  } catch (e) {
    if (!e.status) console.error("Errore CMS:", e);
    json(res, e.status || 500, { ok: false, error: e.status ? e.message : "Errore del server. Riprova." });
    return true;
  }
  return false;
}

let opener = null, lastTry = 0, lastError = "";
// messaggio leggibile, senza utente/password né indirizzo del database
function explain(e) {
  const m = String((e && e.message) || e).replace(/mongodb(\+srv)?:\/\/[^\s]+/gi, "[indirizzo nascosto]");
  if (/Cannot find module 'mongodb'/.test(m)) return "Manca il driver MongoDB: carica su GitHub il package.json nuovo (con \"mongodb\" tra le dipendenze) e rifai il deploy.";
  if (/bad auth|authentication failed/i.test(m)) return "Utente o password del database errati nella MONGODB_URI (ricorda di togliere < > intorno alla password). Dettaglio: " + m;
  if (/whitelist|not allowed to access|IP/i.test(m) && /server/i.test(m)) return "MongoDB rifiuta la connessione: in Atlas > Network Access aggiungi 0.0.0.0/0. Dettaglio: " + m;
  if (/ENOTFOUND|querySrv|ESERVFAIL/i.test(m)) return "Indirizzo del cluster non trovato: ricopia la MONGODB_URI da Atlas (Connect > Drivers). Dettaglio: " + m;
  if (/Invalid scheme|Invalid connection string|URI/i.test(m)) return "MONGODB_URI scritta male: deve iniziare con mongodb+srv:// Dettaglio: " + m;
  if (/timed out|Server selection/i.test(m)) return "MongoDB non risponde: controlla Network Access (0.0.0.0/0) e che il cluster non sia in pausa. Dettaglio: " + m;
  return m.slice(0, 400);
}
async function init(openStore) {
  opener = openStore; lastTry = Date.now();
  try {
    store = await openStore();
    lastError = "";
    await seed();
  } catch (e) {
    lastError = explain(e);
    console.error("Archivio non disponibile:", lastError);
    if (!store) store = null;
  }
}
// se MongoDB non era raggiungibile all'avvio, riprova al massimo ogni 30 secondi
async function retryOpen() {
  if (!opener || Date.now() - lastTry < 30000) return;
  await init(opener);
}

async function status() {
  if (!store) await retryOpen();
  if (!store) return lastError || "non collegato";
  if (lastError) return "collegato, ma il primo caricamento ha dato errore: " + lastError;
  try { return store.kind === "mongodb" ? `collegato (${await store.count("photos")} foto, ${await store.count("categories")} categorie)` : "archivio temporaneo su file (MONGODB_URI mancante)"; }
  catch (e) { return explain(e); }
}

module.exports = { init, handle, status };
