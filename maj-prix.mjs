// Une fois par jour : télécharge le fichier public des prix Cardmarket et met à jour prix.json du site.
// Usage : node maj-prix.mjs <dossier du site> [fichier déjà téléchargé.json]
import fs from 'node:fs'; import path from 'node:path'; import { gunzipSync } from 'node:zlib';
const URL_PRIX = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json';
const CHAMPS = ['trend', 'avg30', 'trend-holo', 'avg30-holo', 'low', 'avg7', 'low-holo', 'avg7-holo'];
const site = process.argv[2], sortie = path.join(site, 'prix.json'), avant = JSON.parse(fs.readFileSync(sortie));

let brut;
if (process.argv[3]) brut = JSON.parse(fs.readFileSync(process.argv[3]));
else for (let essai = 0; ; essai++) try {
  const r = await fetch(URL_PRIX, { signal: AbortSignal.timeout(120000) }); if (!r.ok) throw new Error(`Téléchargement refusé : ${r.status}`);
  brut = await r.json(); break;
} catch (e) { if (essai >= 3) throw e; await new Promise((ok) => setTimeout(ok, 20000 * (essai + 1))); }

// Fichier bizarre : on s'arrête AVANT d'écraser les anciens prix.
if (!Array.isArray(brut.priceGuides) || brut.priceGuides.length < 50000) throw new Error('Fichier de prix incomplet.');
if (Number.isNaN(Date.parse(brut.createdAt))) throw new Error('Date des prix absente.');
for (const c of ['idProduct', ...CHAMPS]) if (!(c in brut.priceGuides[0])) throw new Error(`Champ disparu : ${c}`);
if (Date.parse(brut.createdAt) <= Date.parse(avant.date)) { console.log(`Rien de neuf : prix du ${avant.date} déjà en place.`); process.exit(0); }

// Produits utiles : ceux de la base du site, et ceux qui avaient déjà un prix.
const utiles = new Set(Object.keys(avant.produits).map(Number));
for (const c of JSON.parse(gunzipSync(fs.readFileSync(path.join(site, 'cartes.json.bin'))))) {
  for (const x of [...c.versions, ...(c.autres ?? [])]) if (x.id) utiles.add(x.id);
  for (const x of c.champ ?? []) if (x[2]) utiles.add(x[2]);
}
// Produits scellés : Cardmarket n'y donne qu'une moyenne générale (avg), rangée à la place de la moyenne 30 jours.
const fichierScelles = path.join(site, 'scelles.json.bin'), scelles = new Set(fs.existsSync(fichierScelles) ? JSON.parse(gunzipSync(fs.readFileSync(fichierScelles))).map((x) => x.m).filter(Boolean) : []); for (const id of scelles) utiles.add(id);
const produits = {}; let positifs = 0;
for (const p of brut.priceGuides) if (utiles.has(p.idProduct)) { produits[p.idProduct] = scelles.has(p.idProduct) ? [p.trend || 0, p.avg || 0, 0, 0, p.low || 0] : CHAMPS.map((c) => p[c] || 0); if (p.trend > 0) positifs++; }
const n = Object.keys(produits).length, m = Object.keys(avant.produits).length, positifsAvant = Object.values(avant.produits).filter((x) => x[0] > 0).length;
if (n < m * 0.95 || positifs < positifsAvant * 0.9) throw new Error(`Trop de prix disparus (${n} produits au lieu de ${m}, ${positifs} tendances au lieu de ${positifsAvant}). Les anciens prix sont gardés.`);
fs.writeFileSync(sortie + '.tmp', JSON.stringify({ date: brut.createdAt, produits })); fs.renameSync(sortie + '.tmp', sortie);
console.log(`Prix du ${brut.createdAt} : ${n} produits (avant : ${m}, du ${avant.date}).`);
