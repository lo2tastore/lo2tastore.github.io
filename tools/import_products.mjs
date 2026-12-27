// Bulk product import.
// One file to fill: data/products.csv -> data/products.json + data/demo-images.json
// Columns: asin, category, type, title_ar, title_en, copy_ar, image, link, featured
//   asin       10 letters/digits, the Amazon ASIN
//   category   one of the slugs in data/categories.json (women, men, kids, beauty)
//   type       one of that category's types (see data/categories.json)
//   title_ar   the Arabic title shown on the card
//   title_en   optional, English title, used only for site search
//   copy_ar    one line of Arabic copy for the product page
//   image      optional, must be an Amazon CDN URL (https://m.media-amazon.com/images/I/...)
//   link       optional, amazon.eg product link; if empty it is built from the ASIN and his tag
//   featured   optional, 1 to pin it to the homepage rail
//   amazon_title  optional, the seller's own Amazon title for the row; kept for reference, never shown on a page
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (p) => path.join(ROOT, p);
const CSV_PATH = P('data/products.csv');
const COLUMNS = ['asin', 'category', 'type', 'title_ar', 'title_en', 'copy_ar', 'image', 'link', 'featured', 'offer', 'amazon_title', 'hold', 'status'];

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQ = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (inQ) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 1; } else inQ = false;
      } else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== '') && !String(r[0]).trim().startsWith('#'));
}

const q = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function toCsv(list, images) {
  const lines = [COLUMNS.join(',')];
  for (const p of list) {
    const link = `https://www.amazon.eg/dp/${p.asin}?tag=${p.__tag || ''}`;
    lines.push([
      p.asin, p.dept, p.type, p.titleAr || '', p.titleEn || '', p.copyAr || '',
      (images || {})[p.asin] || p.image || '', p.__link || link, p.featured ? '1' : '', p.offer ? '1' : '',
      p.amazonTitle || '', p.hold || '', p.status || '',
    ].map(q).join(','));
  }
  return lines.join('\n') + '\n';
}

export function runImport({ quiet = false } = {}) {
  const cfg = JSON.parse(fs.readFileSync(P('site.config.json'), 'utf8'));
  const cats = JSON.parse(fs.readFileSync(P('data/categories.json'), 'utf8'));
  if (!fs.existsSync(CSV_PATH)) {
    if (!quiet) console.log('products: no data/products.csv, keeping data/products.json as is');
    return { skipped: true, count: 0 };
  }
  const rows = parseCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  if (rows.length < 2) throw new Error('data/products.csv has no product rows');
  { const seen = new Map();
    rows.forEach((r, i) => { const a = (r.asin || '').trim().toUpperCase();
      if (!a) return;
      if (seen.has(a)) throw new Error('duplicate ASIN in data/products.csv: ' + a + ' (lines ' + (seen.get(a) + 2) + ' and ' + (i + 2) + ')');
      seen.set(a, i); }); }
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const missing = ['asin', 'category', 'type', 'title_ar', 'copy_ar'].filter((k) => !header.includes(k));
  if (missing.length) throw new Error('data/products.csv header is missing: ' + missing.join(', '));
  const at = (r, k) => { const i = header.indexOf(k); return i < 0 ? '' : String(r[i] == null ? '' : r[i]).trim(); };
  const catBySlug = new Map(cats.map((c) => [c.slug, c]));
  const seen = new Set();
  const errors = [];
  const list = [];
  const images = {};
  // photos he sends himself are saved into the repo and named here, so a later
  // sheet import never drops them
  let localImages = {};
  try { localImages = JSON.parse(fs.readFileSync(P('data/local-images.json'), 'utf8')); } catch (e) {}
  rows.slice(1).forEach((r, n) => {
    const line = n + 2;
    const asin = at(r, 'asin').toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(asin)) { errors.push(`line ${line}: ASIN "${asin}" is not 10 letters/digits`); return; }
    if (seen.has(asin)) { errors.push(`line ${line}: ASIN ${asin} appears twice`); return; }
    const cat = catBySlug.get(at(r, 'category'));
    if (!cat) { errors.push(`line ${line}: unknown category "${at(r, 'category')}" (use ${cats.map((c) => c.slug).join(', ')})`); return; }
    const type = at(r, 'type');
    if (!cat.types.some((t) => t.slug === type)) { errors.push(`line ${line}: ${cat.slug} has no type "${type}" (use ${cat.types.map((t) => t.slug).join(', ')})`); return; }
    const titleAr = at(r, 'title_ar');
    const copyAr = at(r, 'copy_ar');
    if (!titleAr) { errors.push(`line ${line}: title_ar is empty`); return; }
    if (!copyAr) { errors.push(`line ${line}: copy_ar is empty`); return; }
    const image = at(r, 'image') || localImages[asin] || '';
    const isCdn = /^https:\/\/m\.media-amazon\.com\/images\/I\//.test(image);
    const isLocal = /^assets\/[A-Za-z0-9._\/-]+\.(jpg|jpeg|png|webp)$/i.test(image) && fs.existsSync(P(image));
    if (image && !isCdn && !isLocal) {
      errors.push(`line ${line}: image must be an Amazon CDN URL (https://m.media-amazon.com/images/I/...) or a photo saved under assets/, got "${image}"`);
      return;
    }
    let link = at(r, 'link');
    if (link) {
      const m = link.match(/^https:\/\/www\.amazon\.eg\/(?:dp|gp\/product)\/([A-Z0-9]{10})/);
      if (!m) { errors.push(`line ${line}: link is not an amazon.eg product link`); return; }
      if (m[1] !== asin) { errors.push(`line ${line}: link points at ${m[1]} but the row is ${asin}`); return; }
      const tag = (link.match(/[?&]tag=([^&]+)/) || [])[1];
      if (tag && tag !== cfg.tag) { errors.push(`line ${line}: link carries tag "${tag}", not his tag "${cfg.tag}"`); return; }
      if (!tag) link += (link.includes('?') ? '&' : '?') + 'tag=' + cfg.tag;
    } else link = `https://www.amazon.eg/dp/${asin}?tag=${cfg.tag}`;
    seen.add(asin);
    const p = { asin, dept: cat.slug, type, titleAr, titleEn: at(r, 'title_en'), copyAr, image };
    const amzTitle = at(r, 'amazon_title');
    if (amzTitle) p.amazonTitle = amzTitle;
    const hold = at(r, 'hold');
    if (hold) p.hold = hold;
    // status mirrors column O of the catalogue sheet, the source of truth for a product's
    // production state, so the repo row and the sheet can be compared.
    const status = at(r, 'status');
    if (status) p.status = status;
    const feat = at(r, 'featured');
    if (feat && !/^(0|false|no)$/i.test(feat)) p.featured = true;
    const off = at(r, 'offer');
    if (off && !/^(0|false|no)$/i.test(off)) p.offer = true;
    list.push(p);
    if (image) images[asin] = image;
    p.__link = link;
  });
  if (errors.length) {
    throw new Error('data/products.csv has ' + errors.length + ' problem(s):\n  ' + errors.join('\n  '));
  }
  for (const p of list) delete p.__link;
  fs.writeFileSync(P('data/products.json'), JSON.stringify(list, null, 1) + '\n');
  fs.writeFileSync(P('data/demo-images.json'), JSON.stringify(images, null, 1) + '\n');
  if (!quiet) {
    const byCat = {};
    for (const p of list) byCat[p.dept] = (byCat[p.dept] || 0) + 1;
    console.log(`products: ${list.length} imported from data/products.csv (${Object.entries(byCat).map(([k, v]) => k + ' ' + v).join(', ')})`);
  }
  return { skipped: false, count: list.length };
}

export function exportCsv() {
  const cfg = JSON.parse(fs.readFileSync(P('site.config.json'), 'utf8'));
  const list = JSON.parse(fs.readFileSync(P('data/products.json'), 'utf8'));
  const images = JSON.parse(fs.readFileSync(P('data/demo-images.json'), 'utf8'));
  for (const p of list) p.__tag = cfg.tag;
  fs.writeFileSync(CSV_PATH, toCsv(list, images));
  console.log(`data/products.csv written from ${list.length} products`);
}

if (process.argv[1] && process.argv[1].endsWith('import_products.mjs')) {
  if (process.argv.includes('--export')) exportCsv();
  else runImport();
}
