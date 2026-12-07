// Archivio dati del sito.
// - Su Render: MongoDB Atlas (variabile MONGODB_URI). I dati restano anche dopo riavvii e nuovi deploy.
// - In locale, senza MONGODB_URI: file JSON nella cartella ./data (solo per prove: su Render si cancellerebbe).
//
// Collezioni: categories, photos, news, prices, media (le immagini, salvate come dati binari).

const fs = require("fs");
const path = require("path");

const COLLECTIONS = ["categories", "photos", "news", "prices"];

function sortDocs(docs, sort) {
  if (!sort) return docs;
  const keys = Object.entries(sort);
  return docs.sort((a, b) => {
    for (const [k, dir] of keys) {
      const av = a[k] ?? "", bv = b[k] ?? "";
      if (av < bv) return -dir;
      if (av > bv) return dir;
    }
    return 0;
  });
}

// ---------------- MongoDB ----------------
async function mongoStore(uri) {
  const { MongoClient } = require("mongodb");
  const client = await MongoClient.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const db = client.db(process.env.MONGODB_DB || "creativelasercut");
  const c = (name) => db.collection(name);
  return {
    kind: "mongodb",
    list: (coll, filter = {}, sort) => c(coll).find(filter, { sort }).toArray(),
    get: (coll, id) => c(coll).findOne({ _id: id }),
    insert: async (coll, doc) => { await c(coll).insertOne(doc); return doc; },
    update: async (coll, id, fields) => (await c(coll).updateOne({ _id: id }, { $set: fields })).matchedCount > 0,
    remove: async (coll, id) => (await c(coll).deleteOne({ _id: id })).deletedCount > 0,
    count: (coll, filter = {}) => c(coll).countDocuments(filter),
    putMedia: (id, mime, buf) => c("media").updateOne({ _id: id }, { $set: { mime, data: buf, size: buf.length } }, { upsert: true }),
    getMedia: async (id) => {
      const d = await c("media").findOne({ _id: id });
      if (!d) return null;
      const raw = d.data && d.data.buffer !== undefined ? d.data.buffer : d.data; // BSON Binary -> bytes
      return { mime: d.mime, data: Buffer.from(raw) };
    },
    delMedia: (id) => c("media").deleteOne({ _id: id }),
  };
}

// ---------------- File locale (solo sviluppo) ----------------
function fileStore(dir) {
  fs.mkdirSync(path.join(dir, "media"), { recursive: true });
  const file = path.join(dir, "data.json");
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* nuovo archivio */ }
  for (const k of COLLECTIONS) data[k] = data[k] || [];
  const save = () => fs.writeFileSync(file, JSON.stringify(data, null, 1));
  const match = (doc, filter) => Object.entries(filter).every(([k, v]) => doc[k] === v);
  const safeId = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, "");
  return {
    kind: "file",
    list: async (coll, filter = {}, sort) => sortDocs(data[coll].filter((d) => match(d, filter)).map((d) => ({ ...d })), sort),
    get: async (coll, id) => { const d = data[coll].find((x) => x._id === id); return d ? { ...d } : null; },
    insert: async (coll, doc) => { data[coll].push({ ...doc }); save(); return doc; },
    update: async (coll, id, fields) => {
      const d = data[coll].find((x) => x._id === id);
      if (!d) return false;
      Object.assign(d, fields); save(); return true;
    },
    remove: async (coll, id) => {
      const n = data[coll].length;
      data[coll] = data[coll].filter((x) => x._id !== id); save();
      return data[coll].length < n;
    },
    count: async (coll, filter = {}) => data[coll].filter((d) => match(d, filter)).length,
    putMedia: async (id, mime, buf) => {
      fs.writeFileSync(path.join(dir, "media", safeId(id)), buf);
      fs.writeFileSync(path.join(dir, "media", safeId(id) + ".type"), mime);
    },
    getMedia: async (id) => {
      try {
        const p = path.join(dir, "media", safeId(id));
        return { mime: fs.readFileSync(p + ".type", "utf8"), data: fs.readFileSync(p) };
      } catch { return null; }
    },
    delMedia: async (id) => {
      for (const ext of ["", ".type"]) { try { fs.unlinkSync(path.join(dir, "media", safeId(id) + ext)); } catch { /* già assente */ } }
    },
  };
}

async function openStore() {
  if (process.env.MONGODB_URI) {
    const store = await mongoStore(process.env.MONGODB_URI.trim());
    console.log("Archivio: MongoDB");
    return store;
  }
  console.warn("ATTENZIONE: MONGODB_URI non impostata. Uso un archivio su file locale (su Render si cancella a ogni riavvio).");
  return fileStore(process.env.DATA_DIR || path.join(__dirname, "data"));
}

module.exports = { openStore };
