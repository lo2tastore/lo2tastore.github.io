// Lo2ta Store static builder (deal-store layout). Node 18+, no deps. -> ./dist
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runImport } from './tools/import_products.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// data/products.csv is the catalogue. Filling that one file is the whole import.
runImport();
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const cfg = read('site.config.json');
// ---- short product codes -------------------------------------------------
// A code is the number a person can say out loud and type on a phone («كود ٤٧»)
// instead of an ASIN. data/codes.json is the registry: ASIN -> code. A code is
// handed out once, stays with its product, and is never reused or moved. A
// product with no entry simply shows no code; it is not given one at random.
const CODES = (() => { try { return read('data/codes.json'); } catch (e) { return { map: {}, next: 1 }; } })();
const CODE_OF = Object.assign({}, CODES.map || {});
// The sheet's «كود الموقع» column, as last read by tools/codes_sync.py. The registry stays the
// permanent record: a number already in it is never renumbered, and a disagreement between the
// sheet and the registry stops the build instead of shipping two products under one number.
{
  const snap = (() => { try { return read('data/sheet-codes.json').codes || {}; } catch (e) { return {}; } })();
  const owner = new Map(Object.entries(CODE_OF).map(([a, c]) => [String(c), a]));
  for (const [a, c] of Object.entries(snap)) {
    if (CODE_OF[a] != null) {
      if (String(CODE_OF[a]) !== String(c)) throw new Error('code conflict for ' + a + ': registry ' + CODE_OF[a] + ', sheet ' + c);
      continue;
    }
    if (owner.has(String(c))) throw new Error('code ' + c + ' from the sheet is already ' + owner.get(String(c)));
    CODE_OF[a] = Number(c);
    owner.set(String(c), a);
  }
}
const cats = read('data/categories.json').sort((a, b) => a.order - b.order);
// Rows marked in the sheet as hold (no real photo yet) stay in data/products.csv and
// in the review sheet, and never reach a page, a card, the search index or the sitemap.
const allRows = read('data/products.json');
// Ratings the owner supplied from the live page, in one small file so the CSV schema and the
// sheet sync stay untouched. A rating is never shown without its review count.
const RATINGS = (() => { try { return read('data/ratings.json'); } catch (e) { return {}; } })();
// ASINs read live as out of stock sit in data/out-of-stock.txt, one per line, # for a
// comment. That file is the only source for this: a listing leaves the catalogue, the
// home rows and the sitemap while its ASIN is listed there, and comes back the moment the
// ASIN is removed again. Nothing is hidden by name or by hand.
const OOS = new Set((() => {
  try {
    return fs.readFileSync(path.join(ROOT, 'data/out-of-stock.txt'), 'utf8')
      .split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  } catch (e) { return []; }
})());
if (OOS.size) console.log('out of stock: ' + OOS.size + ' ASINs excluded from the build');
// Owner rule, 24 Dec 2026: no product priced 1000 EGP or more stays on the site, and no
// product whose price is missing or too old is put on it. tools/price_filter.py writes this
// list from the sheet's price snapshot; the site still shows no price anywhere, the list only
// decides which products exist.
const PRICE_OUT = new Set((() => {
  try {
    return fs.readFileSync(path.join(ROOT, 'data/price-excluded.txt'), 'utf8')
      .split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  } catch (e) { return []; }
})());
if (PRICE_OUT.size) console.log('price rule: ' + PRICE_OUT.size + ' ASINs excluded (1000 EGP or more, or no usable price)');
// Owner rule, 26 Dec 2026: 3.5 is the publishing floor for every product, old and new - a
// product rated below it leaves the site. A product with no rating is unaffected - most of the
// catalogue has none.
//
// Owner instruction, 31 Dec 2026: the review count is not a display gate. A product rated 3.5
// or more stays in the catalogue whether its count is 2, 40 or unread - the fewer-than-five
// rule is a SOCIAL PUBLISHING rule, not a catalogue rule, and an empty count is missing data,
// never a zero, and never a reason to hide or raise a product.
const RATING_FLOOR = 3.5;
const SOCIAL_REVIEWS_FLOOR = 5;
const BELOW_FLOOR = new Map();
const REVIEWS_NOT_SOCIAL = new Map();
const products = allRows
  .map((p) => (RATINGS[p.asin] ? { ...p, rating: RATINGS[p.asin].rating, reviewCount: RATINGS[p.asin].reviewCount } : p))
  .filter((p) => {
    if (typeof p.rating === 'number' && p.rating > 0) {
      const reviews = typeof p.reviewCount === 'number' ? p.reviewCount : null;
      if (reviews !== null && reviews < SOCIAL_REVIEWS_FLOOR) {
        REVIEWS_NOT_SOCIAL.set(p.asin, { rating: p.rating, reviews });
      }
      if (p.rating < RATING_FLOOR) {
        BELOW_FLOOR.set(p.asin, {
          rating: p.rating,
          reviews,
          reason: 'rating ' + p.rating + ' is below the ' + RATING_FLOOR + ' publishing floor',
        });
        return false;
      }
    }
    return !p.hold && !OOS.has(p.asin) && !PRICE_OUT.has(p.asin);
  });
// Owner instruction, 30 Dec 2026: a product Amazon has no buy box for leaves every shelf -
// the catalogue, the department pages, the search index, the picks and the sitemap - but keeps
// its page, plainly marked, until the ASIN comes back. Nothing is deleted, so an old link still
// lands somewhere that explains itself.
const oosProducts = allRows
  .map((p) => (RATINGS[p.asin] ? { ...p, rating: RATINGS[p.asin].rating, reviewCount: RATINGS[p.asin].reviewCount } : p))
  .filter((p) => !p.hold && OOS.has(p.asin) && !PRICE_OUT.has(p.asin) && !BELOW_FLOOR.has(p.asin));
if (oosProducts.length) console.log('out of stock: ' + oosProducts.length + ' page(s) kept, marked and unlisted');
if (BELOW_FLOOR.size) {
  console.log('rating floor: ' + BELOW_FLOOR.size + ' product(s) below the floor blocked (' + [...BELOW_FLOOR.keys()].join(', ') + ')');
  fs.writeFileSync(path.join(ROOT, 'data/rating-blocked.json'),
    JSON.stringify({ read_at: new Date().toISOString().slice(0, 10), rating_floor: RATING_FLOOR, social_reviews_floor: SOCIAL_REVIEWS_FLOOR, rows: Object.fromEntries(BELOW_FLOOR) }, null, 1) + '\n');
}
if (REVIEWS_NOT_SOCIAL.size) {
  // Stays on the site: this list only says where the social rule applies.
  fs.writeFileSync(path.join(ROOT, 'data/reviews-floor.json'),
    JSON.stringify({ read_at: new Date().toISOString().slice(0, 10), social_reviews_floor: SOCIAL_REVIEWS_FLOOR,
      note: 'A known review count below 5 keeps a product out of social publishing only. It stays in the catalogue.',
      rows: Object.fromEntries(REVIEWS_NOT_SOCIAL) }, null, 1) + '\n');
}
const PRICES = (() => { try { return read('data/prices.json'); } catch (e) { return {}; } })();
const edits = read('data/edits.json');
const articles = read('data/articles.json');
const depts = read('data/departments.json');
// only departments that actually carry products get a page, a nav column and a sitemap entry
const liveDepts = depts.filter((d) => products.some((p) => (d.maps || [d.slug]).includes(p.dept)));
const env = read('data/envelope.json');
const demoImages = (() => { try { return read('data/demo-images.json'); } catch (e) { return {}; } })();
// Which brand a product carries, when its listing states one. Only names recorded here are
// used, and a product with no entry carries no brand at all rather than the store's own name.
const BRANDS = (() => { try { return read('data/brands.json'); } catch (e) { return {}; } })();

// Owner instruction, 28 Dec 2026: a second gallery photo in a different colour must say so,
// or the visitor thinks both colours arrive. The photo is the truth, so the label names the
// colour the second photo actually shows.
const GAL_SECOND = (() => { try { return read('data/gal-second.json'); } catch (e) { return {}; } })();
const GAL_NOTE = (() => { try { return read('data/gal-notes.json'); } catch (e) { return {}; } })();
// Styled scenes are ours, not Amazon's: the 4:5 is the card and the page hero, the 1:1 is
// for the small cards. The Amazon photo stays in the gallery so nothing is misrepresented.
const scenes = (() => { try { return read('data/scenes.json'); } catch (e) { return {}; } })();
const sceneFp = (asin) => (scenes[asin] && scenes[asin].fp) || '';
const sceneSq = (asin) => (scenes[asin] && scenes[asin].sq) || '';
const sceneCard = (asin) => (scenes[asin] && scenes[asin].card) || '';
// A home tile needs a picture that exists on disk. The old fallback was a thumb path that many
// products never had, so a tile could point at a 404 (found 27 Dec 2026 by regress after the
// rail floor let two unrated products into the carousel). Local files only: never a CDN.
const localCard = (p) => {
  const c = sceneCard(p.asin);
  if (c && fs.existsSync(c)) return c;
  const d = demoImages[p.asin];
  if (d && fs.existsSync(d)) return d;
  const prod = 'assets/products/' + p.asin + '.jpg';
  if (fs.existsSync(prod)) return prod;
  const th = 'assets/thumb/' + p.asin + '.jpg';
  if (fs.existsSync(th)) return th;
  return '';
};
// Founder products are preserved pages, not regenerated ones. Their 46 pages and heroes
// came in as a verified pack and are copied through byte for byte; these catalogue
// entries only drive the cards that link to them and the sitemap entries.
const FOUNDER = (() => { try { return read('data/founder-products.json'); } catch (e) { return []; } })();
// Owner decisions on individual founder entries, 30 Dec 2026 (data/founder-status.json):
// "soon" keeps the page and the code but hides the buy button; "out-of-stock" keeps the page
// with a notice and drops the card from every listing. Both are reversible by editing the file.
const FOUNDER_STATUS = (() => { try { return read('data/founder-status.json'); } catch (e) { return {}; } })();
const fState = (id) => ((FOUNDER_STATUS[id] || {}).state || '');
// A product on the site with no code is a product a post cannot name, and a caption that
// says «كود ٤٧» for a page that shows nothing is the drift this gate exists to stop. The
// registry is the only place a number is handed out, so a new row without one stops the
// build here, with the one command that fixes it, instead of shipping a silent gap.
{
  const uncoded = [...products.map((p) => p.asin), ...FOUNDER.map((f) => f.asin)].filter((a) => CODE_OF[a] == null);
  if (uncoded.length) throw new Error(uncoded.length + ' product(s) on the site have no code in data/codes.json (e.g. ' + uncoded.slice(0, 6).join(', ') + '); run: python3 tools/codes_sync.py --assign');
}
// Owner rule (30 Dec 2026): a product that reaches the sheet with everything a page needs - a
// usable price, a rating, and a photo on disk - but has no page is a caption scheduled against
// a 404. The build stops and names them instead of letting the gap ship silently. A row still
// missing its price, rating or photo is not this gate's business: it cannot become a page yet.
{
  const catAsins = new Set([...products.map((p) => p.asin), ...FOUNDER.map((f) => f.asin), ...allRows.map((r) => r.asin)]);
  const sheetRows = (() => { try { return read('data/prices-sheet.json').rows || {}; } catch (e) { return {}; } })();
  const ratingsAll = (() => { try { const r = read('data/ratings.json'); return r.rows || r; } catch (e) { return {}; } })();
  const hasPhoto = (asin) => ['assets/scenes/' + asin + '_11.jpg', 'assets/products/' + asin + '.jpg'].some((p) => fs.existsSync(path.join(ROOT, p)));
  const orphanRows = Object.keys(sheetRows).filter((asin) => {
    if (catAsins.has(asin)) return false;
    const price = (sheetRows[asin] || {}).price;
    const rating = (ratingsAll[asin] || {}).rating;
    return typeof price === 'number' && price > 0 && price < 1000 && typeof rating === 'number' && rating > 0 && hasPhoto(asin);
  });
  // A row the sheet has already given a code to is a catalogue row: it must have a page, and a
  // missing page stops the build. A row that only has a price reading so far is printed as a
  // warning, because it cannot become a page until its name and category reach the catalogue.
  const codedRows = (() => { try { return Object.keys(read('data/sheet-codes.json').codes || {}); } catch (e) { return []; } })();
  const codedSet = new Set(codedRows);
  const blocking = orphanRows.filter((a) => codedSet.has(a));
  const waiting = orphanRows.filter((a) => !codedSet.has(a));
  if (waiting.length) console.log('sheet rows with price, rating and photo but no page yet: ' + waiting.join(', '));
  if (blocking.length) throw new Error(blocking.length + ' sheet row(s) have a code, a price, a rating and a photo but no page: ' + blocking.slice(0, 10).join(', ') + ' - add them to data/products.csv so the page is built in the same cycle');
}
// A scene only counts as ready when its three files are on disk and the row records the
// photo it was built from. Anything short of that falls back to the product photo and is
// named on the build log, so a half-wired batch can never reach a page.
for (const [asin, e] of Object.entries(scenes)) {
  const files = [e.fp, e.sq, e.card].filter(Boolean);
  const missing = files.filter((f) => { try { return !(fs.statSync(path.join(ROOT, f)).size > 1000); } catch { return true; } });
  if (missing.length) {
    console.log(`scene held (${asin}): missing ${missing.join(', ')}`);
    delete scenes[asin];
  } else if (!e.source) {
    console.log(`scene without a recorded source (${asin}): wired before the rule, left in place`);
  }
}
// A short display name for the strip label only: two lines, a clean phrase, never an ellipsis.
const railNames = (() => { try { return read('data/rail-names.json'); } catch (e) { return {}; } })();
const railName = (asin) => (railNames[asin] && railNames[asin][0]) || '';
// The Creators API envelope is the only product source. A fixture envelope is
// demo data: it renders with a visible label and this build refuses to publish.
// live = fetched from the API; snapshot = a deliberately reviewed, hand-checked
// envelope the owner approved. Anything else is synthetic and must not publish.
const PUBLISHABLE = new Set(['live', 'snapshot']);
const DEMO = !PUBLISHABLE.has(env.source);
// "last catalogue update" means the catalogue, not the build. Reading it from a stored
// date keeps every page byte-stable on a day when only the picks rotate, which is what
// lets the daily rotation stay inside its four-file allowlist. Bump the file when the
// catalogue itself changes.
// Owner instruction 30 Dec 2026: the footer carries the day the site was last built, not the
// day the sheet file was last touched. A stale date under products added yesterday is a false
// statement about the page, so it is generated at build time and never read from a file.
const CATALOGUE_UPDATED = new Date().toISOString().slice(0, 10);
// price bands: a band exists only where the sheet's price log has a real reading.
// The exact figure is never published, only the band and the day it was read.
const BLOCKED = new Set((cfg.blockedAsins || []));
// A product under the rating floor is blocked like a hand-blocked one: no catalogue entry, no
// sitemap URL, no card, and its /p/ URL serves the notice page instead of a product page.
for (const asin of BELOW_FLOOR.keys()) BLOCKED.add(asin);
// picksExcluded: stays in the catalogue and keeps its page, but is never chosen for the
// home featured row or the picks lists. B0GQTPR4VS is here pending the operator's review.
const PICKS_EXCLUDED = new Set((cfg.picksExcluded || []));
for (const p of products) if (BLOCKED.has(p.asin)) throw new Error('blocked ASIN still in catalogue: ' + p.asin);
// Owner rule, 28 Dec 2026: a fractional number is never written with the Arabic decimal separator
// (U+066B). At body size it renders as a dot that reads as a digit - "١٣٫٥" shipped and was read as
// 13.6 inches. Write the number in Latin digits with a Latin point, or in words ("١٣ ونص").
for (const p of allRows) {
  for (const field of ['titleAr', 'titleEn', 'copyAr']) {
    if (p[field] && p[field].includes('\u066B')) {
      throw new Error('Arabic decimal separator in ' + p.asin + ' ' + field + ' - write the number in Latin digits with a Latin point, or in words');
    }
  }
}
const envByAsin = new Map((env.items || []).map((it) => [it.asin, it]));
const apiImg = (asin) => (((envByAsin.get(asin) || {}).images) || {}).large || '';
const imgOf = (p) => (env.source === 'live' ? apiImg(p.asin) : (demoImages[p.asin] || ''));
const imgFor = (asin) => (env.source === 'live' ? apiImg(asin) : (demoImages[asin] || ''));

const BASE = cfg.base || '/';
// absolute origin for the sitemap: sitemaps require full URLs, not root-relative paths
const ORIGIN = (() => {
  const r = ((cfg.deploy || {}).repo || '').trim();
  if (!r) return '';
  const [o, n] = r.split('/');
  return n === o + '.github.io' ? 'https://' + n : 'https://' + o + '.github.io/' + n;
})();
const TAG = cfg.tag;
const u = (p) => {
  const s = String(p);
  if (/^https?:\/\//i.test(s)) return s;
  const rel = s.replace(/^\//, '');
  // product art is re-rendered in place, so give local images a version stamp:
  // without it a browser or the CDN keeps serving the previous photo for up to 10 min
  let v = '';
  if (/^assets\//.test(rel)) {
    try { v = '?v=' + Math.floor(fs.statSync(path.join(ROOT, rel)).mtimeMs).toString(36); } catch (e) {}
  }
  return BASE + rel + v;
};
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const catOf = (s) => cats.find((c) => c.slug === s);
const typeOf = (d, t) => (catOf(d)?.types || []).find((x) => x.slug === t);
const byAsin = (a) => products.find((p) => p.asin === a);

function amazon(asin) {
  if (!/^[A-Z0-9]{10}$/.test(asin)) throw new Error('bad ASIN: ' + asin);
  const url = new URL(cfg.marketplace + '/dp/' + asin);
  url.searchParams.set('tag', TAG);
  // Owner instruction, 30 Dec 2026: pin every link to the exact ASIN. Without psc=1&th=1
  // Amazon can open the listing's default variant instead, and a visitor who clicked a 306 EGP
  // size lands on the 599 EGP one - the worst thing a shop can do to someone about to buy.
  url.searchParams.set('psc', '1');
  url.searchParams.set('th', '1');
  return url.toString();
}

const I = {
  search: '<svg class="ico" viewBox="0 0 24 24"><path d="M10 2a8 8 0 1 0 4.9 14.3l4.4 4.4 1.4-1.4-4.4-4.4A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z"/></svg>',
  user: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0 2c-4.4 0-8 2.4-8 5.4V22h16v-2.6c0-3-3.6-5.4-8-5.4z"/></svg>',
  heart: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 21s-8-4.9-8-10.2A4.8 4.8 0 0 1 12 7a4.8 4.8 0 0 1 8 3.8C20 16.1 12 21 12 21z"/></svg>',
  cart: '<svg class="ico" viewBox="0 0 24 24"><path d="M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3 2h2.2l.8 3H21l-2.6 9H8.1L6 6.7 5.4 4H3V2zm4.3 5 1.4 5h8.6l1.4-5H7.3z"/></svg>',
  arrow: '<svg class="ico" viewBox="0 0 24 24"><path d="M14 5l-1.4 1.4L17.2 11H4v2h13.2l-4.6 4.6L14 19l7-7z"/></svg>',
  globe: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 9h-3a15 15 0 0 0-1.2-5.4A8 8 0 0 1 18.9 11zM12 4.2c.8 1 1.6 3 1.9 6.8h-3.8c.3-3.8 1.1-5.8 1.9-6.8zM4.3 13h3c.2 2.1.6 3.9 1.2 5.4A8 8 0 0 1 4.3 13zm3-2h-3a8 8 0 0 1 4.2-5.4A15 15 0 0 0 7.3 11zM12 19.8c-.8-1-1.6-3-1.9-6.8h3.8c-.3 3.8-1.1 5.8-1.9 6.8zm2.7-1.4c.6-1.5 1-3.3 1.2-5.4h3a8 8 0 0 1-4.2 5.4z"/></svg>',
  facebook: '<svg class="ico" viewBox="0 0 24 24"><path d="M13.5 21v-8h2.7l.4-3.1h-3.1V7.9c0-.9.25-1.5 1.55-1.5h1.65V3.6c-.8-.1-1.7-.15-2.6-.15-2.6 0-4.4 1.6-4.4 4.5v2.5H7v3.1h2.7V21h3.8z"/></svg>',
  youtube: '<svg class="ico" viewBox="0 0 24 24"><path d="M21.6 7.2a2.5 2.5 0 0 0-1.76-1.77C18.25 5 12 5 12 5s-6.25 0-7.84.43A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.76 1.77C5.75 19 12 19 12 19s6.25 0 7.84-.43a2.5 2.5 0 0 0 1.76-1.77A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15.5v-7l6 3.5-6 3.5z"/></svg>',
  tiktok: '<svg class="ico" viewBox="0 0 24 24"><path d="M12.53 2h2.6c.13 1.3.68 2.5 1.6 3.35.9.83 2.1 1.3 3.37 1.4v2.6c-1.2-.02-2.4-.3-3.5-.83v5.9a5.9 5.9 0 1 1-5.9-5.9c.3 0 .6.02.9.07v2.7a3.2 3.2 0 1 0 2.2 3V2z"/></svg>',
  instagram: '<svg class="ico" viewBox="0 0 24 24"><defs><linearGradient id="igrad" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#FEDA75"/><stop offset=".3" stop-color="#FA7E1E"/><stop offset=".6" stop-color="#D62976"/><stop offset=".82" stop-color="#962FBF"/><stop offset="1" stop-color="#4F5BD5"/></linearGradient></defs><path style="fill:url(#igrad)" d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H7zm5 3.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM17.5 5.6a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2z"/></svg>',
  mail: '<svg class="ico" viewBox="0 0 24 24"><path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm9 7.1L4.6 7h14.8L12 12.1zM4 8.6V17h16V8.6l-8 5.5-8-5.5z"/></svg>',
  telegram: '<svg class="ico" viewBox="0 0 24 24"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>',
  linkedin: '<svg class="ico" viewBox="0 0 24 24"><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3V9zm7 0h3.8v1.7h.05c.53-.95 1.83-1.95 3.77-1.95 4.03 0 4.78 2.5 4.78 5.75V21h-4v-5.6c0-1.34-.03-3.06-1.9-3.06-1.9 0-2.2 1.45-2.2 2.96V21h-4V9z"/></svg>',
  store: '<svg class="ico" viewBox="0 0 24 24"><path d="M9 8V6a3 3 0 0 1 6 0v2h3.2l.9 12.2a1.5 1.5 0 0 1-1.5 1.6H6.4a1.5 1.5 0 0 1-1.5-1.6L5.8 8H9zm1.8 0h2.4V6a1.2 1.2 0 0 0-2.4 0v2z"/></svg>',
  wa: '<svg class="ico" viewBox="0 0 24 24"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22c5.46 0 9.9-4.45 9.9-9.91C21.95 6.45 17.5 2 12.04 2zm5.8 14.03c-.24.68-1.4 1.3-1.93 1.35-.53.05-1.03.24-3.47-.72-2.94-1.16-4.79-4.2-4.94-4.4-.14-.2-1.17-1.56-1.17-2.98 0-1.42.75-2.12 1.01-2.4.27-.29.58-.36.78-.36h.56c.18.01.42-.07.66.5.24.58.83 2 .9 2.14.07.15.12.32.02.51-.1.19-.15.31-.29.48-.15.17-.31.38-.44.51-.15.14-.3.3-.13.59.17.29.75 1.24 1.61 2 1.11.99 2.04 1.3 2.33 1.44.29.15.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.39-.24.66-.14.27.1 1.69.8 1.98.94.29.15.48.22.55.34.07.13.07.75-.17 1.43z"/></svg>',
};


const S = (d) => `<svg class="icsvg" viewBox="0 0 24 24">${d}</svg>`;
const ICONS = {
  dress: S('<path d="M14 6.2V5a2 2 0 1 0-2 2"/><path d="M14 6.2 21 12.4a1.7 1.7 0 0 1-1 3H4a1.7 1.7 0 0 1-1-3L12 5"/>'),
  shoe: S('<path d="M3 17h13c3 0 5-1.2 5-3.4L15 11l-2-2H9l-1 3-5 2z"/><path d="M3 17v2h18v-2"/>'),
  bag: S('<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'),
  watch: S('<circle cx="12" cy="12" r="5"/><path d="M9 3h6v3H9zM9 18h6v3H9z"/>'),
  tee: S('<path d="M8 3l4 2 4-2 3 3-2 2-1-1v11H8V7L7 8 5 6z"/>'),
  perfume: S('<rect x="8" y="10" width="8" height="11" rx="2"/><rect x="10" y="5" width="4" height="5"/><path d="M10 3h4"/>'),
  doc: S('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
  spark: S('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'),
  shield: S('<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/>'),
  chat: S('<path d="M4 4h16v11H9l-5 4z"/>'),
  star: S('<path d="M12 2l3 6.5 7 .9-5 4.8 1.3 7-6.3-3.4L5.7 21 7 14.2 2 9.4l7-.9z"/>'),
  ruler: S('<rect x="2" y="8" width="20" height="8" rx="2"/><path d="M7 8v4M12 8v5M17 8v4"/>'),
  grid: S('<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>'),
  smile: S('<circle cx="12" cy="12" r="8"/><path d="M9 14c.8 1 1.8 1.5 3 1.5s2.2-.5 3-1.5"/><path d="M9 10h.01M15 10h.01"/>')
};
const icon = (name) => ICONS[name] || ICONS.bag;

const out = [];

/* ---- image budget: Amazon's CDN resizes on the suffix, so ask for the pixels we show ---- */
const AZIMG = /https:\/\/m\.media-amazon\.com\/images\/I\/[^"'\s>]+\.jpg/g;
const sized = (url, n) => url.replace(/\._[^./]+\.jpg$/i, '._AC_SL' + n + '_.jpg');
const CARD_SIZES = '(max-width:600px) 45vw, (max-width:1100px) 30vw, 300px';
const HERO_SIZES = '(max-width:600px) 92vw, 560px';

function imageBudget(html) {
  // 1. every amazon image gets a small src plus a two-step srcset
  html = html.replace(/<img\b[^>]*>/g, (tag) => {
    if (!/m\.media-amazon\.com/.test(tag)) return tag;
    const m = tag.match(/src="(https:\/\/m\.media-amazon\.com[^"]+)"/);
    if (!m) return tag;
    const big = m[1];
    const isHero = /class="gimg"|class="[^"]*gmain[^"]*"/.test(tag) || /data-gmain/.test(tag);
    const w1 = isHero ? 600 : 400, w2 = isHero ? 1200 : 800;
    const sizes = isHero ? HERO_SIZES : CARD_SIZES;
    let t = tag
      .replace(/\ssrcset="[^"]*"/g, '')
      .replace(/\ssizes="[^"]*"/g, '')
      .replace(m[0], 'src="' + sized(big, w1) + '" srcset="' + sized(big, w1) + ' ' + w1 + 'w, ' + sized(big, w2) + ' ' + w2 + 'w" sizes="' + sizes + '"');
    return t;
  });
  // 2. eager for the first screenful, lazy for everything after it
  const cut = html.indexOf('<header');
  let n = 0;
  const tag = /<img\b[^>]*>/g;
  html = html.replace(tag, (t) => {
    if (cut > -1 && html.indexOf(t) < cut) return t;
    n++;
    t = t.replace(/\sloading="[^"]*"/g, '').replace(/\sfetchpriority="[^"]*"/g, '');
    if (n <= 2) return t.replace('<img', '<img loading="eager" fetchpriority="high"');
    if (n <= 6) return t.replace('<img', '<img loading="eager"');
    return t.replace('<img', '<img loading="lazy"');
  });
  // 3. the first row of product cards is the promise: eager, high priority
  let c = 0;
  html = html.replace(/<img\b[^>]*class="pimg"[^>]*>/g, (t) => {
    c++;
    if (c > 4) return t;
    return t.replace(/\sloading="[^"]*"/g, '').replace(/\sfetchpriority="[^"]*"/g, '')
      .replace('<img', '<img loading="eager" fetchpriority="high"');
  });
  return html;
}

const staged = new Map();
function write(file, html) {
  staged.set(file, imageBudget(html));
}

// Real pixel size of a hosted image, so unfurlers get og:image:width/height that
// match the file instead of guessing. PNG and JPEG headers only, no deps.
function imgDims(absUrl) {
  try {
    const rel = String(absUrl).replace(/^https?:\/\/[^/]+\//, '').split('?')[0];
    let file = path.join(ROOT, 'dist', rel);
    if (!fs.existsSync(file)) file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) return null;
    const b = fs.readFileSync(file);
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) {
      return [b.readUInt32BE(16), b.readUInt32BE(20)];
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i < b.length - 9) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        const len = b.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
        }
        i += 2 + len;
      }
    }
    return null;
  } catch (e) { return null; }
}

function head(title, desc, canonical, active, ogimg) {
  // WhatsApp and other unfurlers need absolute URLs for og:url and og:image.
  const abs = (x) => (/^https?:\/\//i.test(String(x)) ? String(x) : ORIGIN + '/' + String(x).replace(/^\/+/, ''));
  const OG_CARD = ORIGIN + '/assets/brand/og-share.jpg';
  // og:image must be a file we host. A product with no local photo would otherwise put
  // an Amazon CDN URL in the unfurl, which is both a hotlink and a link that breaks when
  // Amazon moves the file, so those pages fall back to the brand card instead.
  const AMAZON_IMG = /(?:^|\/\/)(?:[a-z0-9-]+\.)*media-amazon\.com\/|(?:^|\/\/)(?:[a-z0-9-]+\.)*images-amazon\.com\//i;
  const given = ogimg && !AMAZON_IMG.test(String(ogimg)) ? String(ogimg).replace(/\?v=[a-z0-9]+$/i, '') : '';
  const ogimage = abs(given || OG_CARD);
  const ogtype = /\.png$/i.test(ogimage) ? 'image/png' : /\.webp$/i.test(ogimage) ? 'image/webp' : 'image/jpeg';
  const ogcard = ogimage === OG_CARD;
  return `<!doctype html><html lang="ar" dir="rtl"><head>
<meta name="p:domain_verify" content="979a80eb548ee87ce01a34f977343305"/><meta name="msvalidate.01" content="1D0957F3981D41E81D85F1FF7FFEB589"/><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(abs(canonical))}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:url" content="${esc(abs(canonical))}">
<meta property="og:site_name" content="${esc(cfg.brand.nameAr)}"><meta property="og:locale" content="ar_EG">
<meta property="og:image" content="${esc(ogimage)}"><meta property="og:image:type" content="${ogtype}"><meta property="og:image:alt" content="${esc(ogcard ? cfg.brand.nameAr + ' - ' + cfg.brand.nameEn : title)}">
${(() => { const d = ogcard ? [1200, 630] : (imgDims(ogimage) || (/\/assets\/share\//.test(ogimage) ? [600, 600] : null)); return d ? '<meta property="og:image:width" content="' + d[0] + '"><meta property="og:image:height" content="' + d[1] + '">' : ''; })()}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(ogimage)}"><meta name="twitter:image:alt" content="${esc(cfg.brand.nameAr + ' - ' + cfg.brand.nameEn)}"><meta name="theme-color" content="#060B18">
<link rel="icon" href="${u('assets/favicon.ico')}" sizes="any"><link rel="icon" type="image/png" sizes="32x32" href="${u('assets/favicon-32.png')}"><link rel="icon" type="image/png" sizes="48x48" href="${u('assets/favicon-48.png')}"><link rel="icon" type="image/png" sizes="192x192" href="${u('assets/favicon-192.png')}"><link rel="icon" type="image/png" sizes="64x64" href="${u('assets/favicon.png')}"><link rel="apple-touch-icon" sizes="180x180" href="${u('assets/apple-touch-icon.png')}">
<script>if(/[?&]shot=1(&|$)/.test(location.search))document.documentElement.classList.add('shot')</script>
<script data-goatcounter="https://lo2ta.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-PVMNFFC6M1"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'});gtag('config','G-PVMNFFC6M1',{anonymize_ip:true,send_page_view:true});</script>
<script>
addEventListener("load", function () {
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    var h = a.getAttribute("href") || "";
    if (h.indexOf("amazon.eg") < 0 && h.indexOf("amazon.com") < 0 && h.indexOf("amzn.to") < 0) return;
    var card = a.closest ? a.closest("[data-card]") : null;
    var asin = (card && card.getAttribute("data-card")) || a.getAttribute("data-asin") || "";
    if (!/^[A-Z0-9]{10}$/.test(asin)) {
      asin = "";
      var parts = h.split("/dp/");
      if (parts.length < 2) parts = h.split("/gp/product/");
      if (parts.length > 1) asin = (parts[1].split(/[?&#]/)[0] || "");
      if (!/^[A-Z0-9]{10}$/.test(asin)) asin = "";
    }
    var name = (card && card.getAttribute("data-name")) || a.getAttribute("data-title") || "";
    if (!name && card) { var nm = card.querySelector("h3, .nm"); if (nm) name = nm.textContent || ""; }
    if (!name) { var h1 = document.querySelector("h1"); if (h1) name = h1.textContent || ""; }
    if (!name) name = a.getAttribute("aria-label") || a.textContent || "";
    name = name.replace(/\s+/g, " ").trim().slice(0, 90);
    var host = "";
    try { host = new URL(h, location.href).hostname; } catch (err) {}
    gtag("event", "amazon_outbound", {
      link_url: h,
      link_domain: host,
      asin: asin,
      product: name,
      item_id: asin,
      item_name: name,
      page_type: document.body.getAttribute("data-page") || ""
    });
  });
});
</script>
<script>addEventListener("load",function(){document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a||!a.hostname)return;if(a.hostname===location.hostname)return;if(window.goatcounter&&goatcounter.count){goatcounter.count({path:"/outbound/"+a.hostname+a.pathname,event:true,title:(a.textContent||"").trim().slice(0,80)})}})})</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Kufi+Arabic:wght@400;600;700&family=Noto+Naskh+Arabic:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${u('assets/style.css')}">
<script>window.LO2TA=${JSON.stringify({ base: BASE, demo: DEMO, source: env.source, rail: !!cfg.rail })}</script>
</head><body data-page="${esc(active || '')}"${active && active !== 'home' && active !== 'links' ? ' class="inner"' : ''} data-demo="${DEMO ? '1' : '0'}" data-source="${esc(env.source)}">${noticeBar()}`;
}

function topbar() {
  const links = (cfg.utility || []).map((l, i) =>
    `${i ? '<span class="sep">|</span>' : ''}<a href="${u(l.href)}">${esc(l.label)}</a>`).join('');
  return `<div class="util"><div class="wrap">
    ${links}
    <a class="lang" href="%%ENPATH%%" data-lang-toggle aria-label="English / العربية" hreflang="en"><span data-langlabel>EN</span>${I.globe}</a>
  </div></div>`;
}

function header(active) {
  const isHome = active === 'home';
  const tag = `<span class="wm-tag"><i class="rule"></i><span class="wm-tagtxt"><b class="w1">Inspiration</b> <b class="w2">Moves</b> <b class="w3">You</b></span><i class="rule"></i></span>`;
  const icons = `<div class="hicons">
      <a class="hi-account" href="${u('disclosure.html#contact')}" aria-label="حسابي">${I.user}</a>
      <a href="${u('saved.html')}" aria-label="محفوظاتي" data-savedlink>${I.heart}<span class="badge" data-savedcount hidden>0</span></a>
      <a class="hi-cart" href="${u('departments.html')}" aria-label="الأقسام">${I.cart}</a>
      <a class="tg" href="${TG_URL}" target="_blank" rel="noopener me" aria-label="قناة تلجرام">${I.telegram}</a>
    </div>`;
  const search = `<form class="search" action="${u('search.html')}" method="get" role="search">
    <input type="search" name="q" placeholder="${esc(cfg.searchPlaceholder)}" aria-label="بحث">
    <button class="go" type="submit" aria-label="ابحث">${I.search}</button>
  </form>`;
  const label = `${esc(cfg.brand.nameAr)} — ${esc(cfg.brand.nameEn)} — ${esc(cfg.brand.taglineEn)}`;
  if (isHome) {
    return `<header class="head">
  <div class="wrap hrow">
    <button class="hv2-topbtn" id="hv2menu" type="button" aria-expanded="false" aria-controls="hv2menupanel" aria-label="أقسام وروابط الموقع"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><span>الأقسام</span></button><div class="hv2-menupanel" id="hv2menupanel" hidden></div>
    ${icons}
    <a class="l2" href="${u('')}" aria-label="${label}">
      <img class="badgeimg" src="${u('assets/brand/logo.png')}" alt="لقطة ستور" width="128" height="128" decoding="async">
    </a>
  </div>
  <div class="wrap hwm">
    <a class="logo" href="${u('')}" aria-label="${label}">
      <span class="wm" dir="ltr" aria-hidden="true">${tag}</span>
    </a>
  </div>
  <div class="wrap">${search}</div>
</header>`;
  }
  // v57: every inner page opens on the same brand band as the hero - his cut-out title,
  // the round emblem, the tagline in the logo's three colours - instead of the old
  // wide wordmark banner. No 1.4 MB wordmark.png, no blurred wash behind it.
  return `<header class="head head-in">
  <div class="wrap hin">
    ${icons}
    <a class="hin-lock" href="${u('')}" aria-label="${label}">
      <img class="hin-emblem" src="${u('assets/brand/emblem-360.webp')}" alt="لقطة ستور - الشعار الدائري" width="360" height="360" decoding="async">
      <span class="hin-tx" dir="ltr">
        <img class="hin-title" src="${u('assets/brand/title-700.webp')}" alt="Lo2ta Store" width="700" height="454" decoding="async">
        ${tag}
      </span>
    </a>
  </div>
  <div class="wrap">${search}</div>
</header>`;
}

const CSSV = (() => { try { return crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'assets/style.css'))).digest('hex').slice(0, 8); } catch { return '1'; } })();

function navbar(active) {
  // Short top bar; the whole tree lives in the mega menu and on departments.html.
  // Six department pills, his order, each with its own gold line icon, plus the all-departments button.
  // Articles and the size guide stay reachable from the footer and the search chips.
  const NAV = [
    { slug: 'women', href: u('c/women.html'), title: 'نساء', icon: 'dress' },
    { slug: 'men', href: u('c/men.html'), title: 'رجال', icon: 'tee' },
    { slug: 'shoes', href: u('t/shoes.html'), title: 'أحذية', icon: 'shoe' },
    { slug: 'bags', href: u('t/bags.html'), title: 'حقائب', icon: 'bag' },
    { slug: 'watches', href: u('t/watches.html'), title: 'ساعات', icon: 'watch' },
    { slug: 'perfume', href: u('t/perfume.html'), title: 'عطور', icon: 'perfume' },
  ];
  const quick = NAV.map((n) =>
    `<a class="nitem" href="${n.href}"${active === n.slug ? ' aria-current="page"' : ''}><span class="dot">${icon(n.icon)}</span>${esc(n.title)}</a>`).join('');
  const cols = liveDepts.map((d) => `<div class="mcol">
      <a class="mhead" href="${u('d/' + d.slug + '.html')}" data-en="${esc(d.en)}">${esc(d.ar)}</a>
      ${cats.filter((c) => c.nav !== false && (d.maps || []).includes(c.slug) && products.some((p) => p.dept === c.slug)).map((c) => `<a href="${u('c/' + c.slug + '.html')}" data-en="${esc(c.titleEn || c.title)}">${esc(c.title)}</a>`).join('')}
      <a class="mall" href="${u('d/' + d.slug + '.html')}">كل ${esc(d.ar)} ←</a></div>`).join('');
  return `<nav class="navbar"><div class="wrap">
    <button class="allcat" type="button" data-mega aria-expanded="false" aria-controls="megamenu" aria-label="جميع الأقسام"><span class="dot">${icon('grid')}</span><span>جميع الأقسام</span></button>
    ${quick}
  </div>
  <div class="mega" id="megamenu" hidden><div class="wrap"><div class="mgrid">${cols}</div>
    <div class="mfoot"><a class="va" href="${u('departments.html')}">جميع الأقسام وصفحاتها ←</a></div></div></div>
  </nav>`;
}

// Owner rule (29 Dec 2026): no Amazon link may be followable by a crawler. Amazon's
// Participation Requirements forbid clicks generated by robot or software, and a storefront
// link a crawler follows once per page is exactly that. Every Amazon href this build emits
// carries nofollow sponsored, and the helper is used rather than trusting each template.
const isAmazonUrl = (url) => /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*amazon\.[a-z.]+(?:\/|$)|^(?:https?:\/\/)?amzn\.to\//i.test(String(url || ''));
const relFor = (url, base) => (isAmazonUrl(url) ? 'nofollow sponsored noopener' : (base || 'noopener me'));

function footer() {
  const fbimg = `<img class="fbrand" src="${u('assets/brand/logo-96.png')}" alt="${esc(cfg.brand.nameAr)} — ${esc(cfg.brand.nameEn)}" width="56" height="56" loading="lazy" style="width:56px;height:56px;border-radius:50%;display:block;margin:0 0 10px">`;
  const nav = cats.filter((c) => c.nav && products.some((p) => p.dept === c.slug)).map((c) => `<a class="flink" href="${u('c/' + c.slug + '.html')}">${esc(c.title)}</a>`).join('');
  const soc = (cfg.social || []).map((x) => `<a class="soc soc-${esc(x.icon)}" href="${esc(x.url)}" target="_blank" rel="${relFor(x.url)}" aria-label="${esc(x.name)}">${I[x.icon] || ''}<span>${esc(x.label)}</span></a>`).join(' ');
  // Owner instruction (30 Dec 2026): the store's public number 01044676706 belongs in the
  // footer, and it is the only phone number that may appear anywhere on the site. The build's
  // phone gate fails a publish that carries the old personal number in any form.
  const wa = (cfg.whatsapp || []).map((raw) => {
    const digits = String(raw).replace(/\D/g, '');
    if (!digits) return '';
    const local = digits.startsWith('20') ? '0' + digits.slice(2) : digits;
    return `<a class="wa" href="https://wa.me/${esc(digits)}" target="_blank" rel="noopener" aria-label="واتساب ${esc(local)}">${I.wa || ''}<span dir="ltr">${esc(local)}</span></a>`;
  }).join('');
  const mail = cfg.email ? `<a class="wa mail" href="mailto:${esc(cfg.email)}" aria-label="إيميل ${esc(cfg.email)}">${I.mail}<span dir="ltr">${esc(cfg.email)}</span></a>` : '';
  return `<footer class="foot"><div class="wrap">
    <div class="cols">
      <div>${fbimg}<h4>الأقسام</h4>${nav}</div>
      <div><h4>الموقع</h4><a class="flink" href="${u('sizes.html')}">دليل المقاسات</a><a class="flink" href="${u('articles.html')}">مقالات</a><a class="flink" href="${u('edits.html')}">تنسيقات</a><a class="flink" href="${u('saved.html')}">قائمتي</a><a class="flink" href="${u('picks.html')}">الترشيحات اليومية</a><a class="flink" href="${u('products.html')}">كل المنتجات</a><a class="flink" href="${u('pages/index.html')}">كل روابطنا</a></div>
      <div><h4>السياسات</h4><a class="flink" href="${u('disclosure.html')}">الإفصاح والسياسات</a><a class="flink" href="${u('disclosure.html')}#contact">تواصل معنا</a></div>
      <div><h4>ابق على تواصل معنا</h4>${soc ? `<div class="socrow">${soc}</div>` : ''}<div class="wacol">${wa}${mail}</div></div>
    </div>
    <div class="fresh">آخر تحديث للكتالوج: ${arDate(CATALOGUE_UPDATED)} — <a href="${u('disclosure.html')}">إزاي بنختار وبنحدّث</a></div>
    <div class="disc"><div>${esc(DISC_AR)}${DISC_AR ? ' ' : ''}${esc(cfg.priceStatementAr)}</div>
      <div class="en">${esc(cfg.disclosureEn)} ${esc(cfg.priceStatementEn)}</div>${cfg.trademarkNoticeEn ? `
      <div class="en">${esc(cfg.trademarkNoticeEn)}</div>` : ''}</div>
  </div></footer><script src="${u('assets/app.js')}" defer></script></body></html>`;
}

function demoBar() {
  if (!DEMO) return '';
  return `<div class="demobar" role="status"><div class="wrap"><b>نسخة تجريبية</b>
    <span>البيانات من fixture مش من Amazon، والأسعار مش معروضة. المصدر: <code>${esc(env.source)}</code> — النشر مقفول لحد ما المصدر يبقى live.</span></div></div>`;
}

const PAUSE_ICON = '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1" width="3" height="10" rx="1" fill="currentColor"/><rect x="7.5" y="1" width="3" height="10" rx="1" fill="currentColor"/></svg>';
const PLAY_ICON = '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1.4v9.2a.6.6 0 0 0 .92.5l7.1-4.6a.6.6 0 0 0 0-1L2.92.9A.6.6 0 0 0 2 1.4Z" fill="currentColor"/></svg>';
const playBtn = (id) => `<button class="dplay" type="button" data-dplay="${id}" aria-pressed="false" aria-label="إيقاف حركة الصف">${PAUSE_ICON}</button>`;


// ---- prices --------------------------------------------------------------
// A figure may appear only with the reading it came from: the operator's live scan
// writes the sheet with a Cairo timestamp, prices_sync.py keeps the newest row per
// ASIN, and a figure older than priceMaxAgeHours is never printed - the page falls
// back to the "updates daily" line instead. No reading, no number.
const PRICE_MAX_AGE_H = Number(cfg.priceMaxAgeHours || 24);
const PRICE_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PRICE_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const arDigits = (s) => String(s).replace(/[0-9]/g, (d) => PRICE_DIGITS[+d]);
const arMoney = (n) => arDigits(n.toFixed(2)).replace(/\./, '٫').replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
const cairoOffsetMin = (d) => {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute);
  return (asUtc - d.getTime()) / 60000;
};
const cairoWall = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const off = cairoOffsetMin(new Date(guess));
  const real = guess - off * 60000;
  const off2 = cairoOffsetMin(new Date(real));
  return new Date(off2 === off ? real : guess - off2 * 60000);
};
const arWhen = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) return '';
  const [, , mo, d, hh, mm] = m;
  let h = +hh; const suffix = h < 12 ? 'ص' : 'م';
  h = h % 12; if (h === 0) h = 12;
  return arDigits(+d) + ' ' + PRICE_MONTHS[+mo - 1] + ' ' + arDigits(h) + ':' + arDigits(mm) + ' ' + suffix;
};
const priceOf = (asin) => {
  const e = PRICES[asin];
  if (!e || typeof e.amount !== 'number' || !(e.amount > 0)) return null;
  const when = cairoWall(e.readAt);
  if (!when || isNaN(when.getTime())) return null;
  const ageH = (Date.now() - when.getTime()) / 3600000;
  return { amount: e.amount, readAt: String(e.readAt).replace('T', ' '), ageH, fresh: ageH <= PRICE_MAX_AGE_H };
};
// Amazon's participation terms allow a price on our pages only when Amazon serves the link
// that displays it. A figure we read ourselves may not be published, so no price and no
// availability is printed anywhere: the page points at Amazon and stops there.
const priceBlock = (p) => {
  return `<p class="priceline">السعر الحالي على أمازون 👇</p>`;
};

const page = (title, desc, canonical, active, body, ogimg) =>
  head(title, desc, canonical, active, ogimg) + demoBar() + `<div class="top">${topbar()}${header(active)}</div>` + navbar(active) + body + footer();

// ---- product card -------------------------------------------------------
let cardSeq = 0;
const ORDER = new Map(products.map((p, i) => [p.asin, i + 1]));
function card(p, opts = {}) {
  const sw = cardSeq++ % 7;
  const t = typeOf(p.dept, p.type);
  const href = u('p/' + p.asin + '.html');
  const src = sceneCard(p.asin) || imgOf(p);
  const img = src
    ? `<img class="pimg${sceneFp(p.asin) ? ' scene' : ''}" src="${esc(u(src))}" alt="${esc(p.titleAr)}" width="600" height="600" loading="lazy" decoding="async">`
    : `<span class="noimg"><span class="ncat">${esc(t ? t.title : '')}</span><span class="nmark" aria-hidden="true">◆</span><span class="nbrand">Lo2ta Store</span></span>`;
  const stars = (typeof p.rating === 'number' && p.rating > 0)
    ? `<div class="stars">${starMarkup(p.rating)}<span>${p.rating.toFixed(1)}${p.reviewCount ? ' (' + p.reviewCount + ')' : ''}</span></div>`
    : '';
  return `<article class="pc" data-card="${esc(p.asin)}" data-type="${esc(p.type)}" data-name="${esc(p.titleAr)}" data-order="${ORDER.get(p.asin) || 0}" style="--sw:${sw}">
    <a class="top" href="${href}">${img}${p.offer ? '<span class="obadge">عرض</span>' : ''}
      <button class="heart" type="button" data-save="${esc(p.asin)}" aria-label="احفظ المنتج" aria-pressed="false">${I.heart}</button></a>
    <div class="cat">${esc(t ? t.title : catOf(p.dept)?.title || '')}</div>
    <a href="${href}"><h3 class="nm">${esc(p.titleAr)}</h3></a>
    ${stars}
    <div class="cfoot"><a class="amz" href="${esc(amazon(p.asin))}" target="_blank" rel="nofollow sponsored noopener" data-amz data-asin="${esc(p.asin)}" data-title="${esc(p.titleAr)}">شوف السعر الحالي على أمازون ${I.arrow}</a>
      </div>
  </article>`;
}

// A founder card links to its own preserved page. Its Amazon button keeps the label the
// pack recorded: the 40 search-destination pages say "similar products", the 6 exact
// pages say "see the price".
function founderCard(e) {
  const st = fState(e.asin);
  if (st === 'out-of-stock') return '';
  const isSearch = /\/s\?k=/.test(e.amz || '');
  const label = isSearch ? 'شوف منتجات مشابهة على أمازون' : 'شوف السعر الحالي على أمازون';
  const cta = st === 'soon'
    ? '<span class="soon">قريبًا</span>'
    : `<a class="amz${isSearch ? ' amz--long' : ''}" href="${esc(e.amz)}" target="_blank" rel="nofollow sponsored noopener" data-amz>${label} ${I.arrow}</a>`;
  return `<article class="pc" data-card="${esc(e.asin)}" data-type="picks">
    <a class="top" href="${esc(e.url)}"><img class="pimg scene" src="${esc(u(e.img + '?v=7'))}" alt="${esc(e.t)}" width="600" height="600" loading="lazy" decoding="async"></a>
    <a href="${esc(e.url)}"><h3 class="nm">${esc(e.t)}</h3></a>
    <div class="cfoot">${cta}</div>
  </article>`;
}

const site = BASE !== '/' ? BASE.replace(/\/$/, '') : '';
// Arabic-Indic date for article meta lines
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const arNum = (n) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const arDate = (iso) => { const [y, m, d] = String(iso || '').split('-').map(Number); return m && d ? `${arNum(d)} ${AR_MONTHS[m - 1]} ${arNum(y)}` : ''; };

// ---- home ---------------------------------------------------------------
// shelf order: the categories that pay 14% lead, watches 12%, beauty 8% last.
const PAYOUT = { women: 0, men: 1, kids: 2, beauty: 3 };
const TYPE_RANK = { bags: 0, shoes: 1, dresses: 2, watches: 3, shirts: 0, tees: 1, boys: 0, girls: 1, fragrance: 0, skincare: 1 };
const shelfRank = (p) => (PAYOUT[p.dept] == null ? 9 : PAYOUT[p.dept]) * 10 + (TYPE_RANK[p.type] == null ? 9 : TYPE_RANK[p.type]);
// winter leads the front page: data/winter.json is the ordered list, and every surface at the
// top of the home page (hero ring, featured row, catalogue row) puts these first. The daily
// rotation still reshuffles everything behind them.
const WINTER_LIST = (() => { try { return (read('data/winter.json').asins) || []; } catch (e) { return []; } })();
const WINTER_SET = new Set(WINTER_LIST);
const wRank = (p) => { const i = WINTER_LIST.indexOf(p.asin); return i < 0 ? 9999 : i; };
const featured = products.filter((p) => p.featured).concat(products.filter((p) => !p.featured))
  .sort((a, b) => wRank(a) - wRank(b) || shelfRank(a) - shelfRank(b) || (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
// Owner rule, 26 Dec 2026: the featured rail is our safest shelf, never our weakest. A card
// there must carry a rating of 4.0 or more. A product with no rating is never presented as
// featured - we cannot vouch for what we have not read.
const RAIL_FLOOR = 4.0;
const railRating = (p) => (typeof p.rating === 'number' ? p.rating : -1);
const railOk = (p) => railRating(p) >= RAIL_FLOOR && titleFresh(p);
// Owner rule, 27 Dec 2026: a seller can replace the product on an ASIN after we record it.
// A live read has to confirm the listing title, and a title that has not been confirmed in
// TITLE_STALE_DAYS comes off the front page, the picks rail and the carousel - it stays in
// the catalogue with its page, because an unconfirmed title is not proof of a wrong product.
const TITLE_CHECKS = (() => { try { return read('data/photo-check.json'); } catch (e) { return {}; } })();
const TITLE_STALE_DAYS = 30;
const titleFresh = (p) => {
  const c = TITLE_CHECKS[p.asin];
  if (!c || c.verdict === 'mismatch') return false;
  const t = Date.parse(String(c.titleChecked || '') + 'T00:00:00Z');
  if (!t) return false;
  return (Date.now() - t) / 86400000 <= TITLE_STALE_DAYS;
};
const picks = featured.filter((p) => imgOf(p) && railOk(p) && !BLOCKED.has(p.asin) && !PICKS_EXCLUDED.has(p.asin))
  .sort((a, b) => railRating(b) - railRating(a)).slice(0, 8);
const rest = products.filter((p) => !picks.some((x) => x.asin === p.asin))
  .sort((a, b) => shelfRank(a) - shelfRank(b) || (imgOf(b) ? 1 : 0) - (imgOf(a) ? 1 : 0));
// hero: the moving render tiles, one per product, each opening its own page
// four tiles, not six: at six the ring packed the cards so tightly that they covered each
// other and the product inside was unreadable (his note, 23 Dec 2:22 AM)
const heroTiles = featured.filter((p) => localCard(p) && railOk(p)).slice(0, 4);
// The RAIL_FLOOR rule covers every featured surface, not only the picks rail: the hero ring
// and the carousel are the biggest pictures on the home page, so a 3.5 card there was the
// rule leaking, not a design choice (found by the hourly check, 27 Dec 2026).
// the desktop carousel: nine tiles, three on the stage at a time, all square-on at rest
const carTiles = featured.filter((p) => localCard(p) && railOk(p)).slice(0, 9);
// "أقسام المتجر": a round tile per section he named, each opening its shelf
const DEPT_TILES = [
  { label: 'عناية', type: 'skincare', prefer: 'B0BRVRJQJM' },
  { label: 'عطور', type: 'fragrance' },
  { label: 'ساعات', type: 'watches' },
  { label: 'حقائب', type: 'bags' },
  { label: 'أحذية', type: 'shoes' },
  { label: 'أزياء', type: 'dresses' },
];
const DAY_SEED = Number(new Date().toISOString().slice(0, 10).replace(/-/g, '')) || 1;
const deptTiles = DEPT_TILES.map((d, di) => {
  const items = products.filter((p) => p.type === d.type && imgOf(p));
  if (!items.length) return null;
  const pref = items.find((p) => p.asin === d.prefer);
  const lead = (di + DAY_SEED) % 4 === 0 && pref ? pref : items[(DAY_SEED + di) % items.length];
  return { label: d.label, alt: lead.titleAr, img: u(sceneSq(lead.asin) || imgOf(lead)),
    href: u('c/' + lead.dept + '.html') + '?type=' + d.type };
}).filter(Boolean);
const EXT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6"/></svg>';
// "اختياراتنا المميزة": the product cards that drift the other way
const FEATURED_ROTATION = (() => { try { return (read('data/featured.json').asins) || []; } catch (e) { return []; } })();
const asinMap = new Map(products.map((p) => [p.asin, p]));
const pickCards = (() => {
  const usable = (p) => p && imgOf(p) && railOk(p) && !BLOCKED.has(p.asin) && !PICKS_EXCLUDED.has(p.asin);
  // winter first, then whatever the daily rotation put in featured.json
  const winter = WINTER_LIST.map((a) => asinMap.get(a)).filter(usable);
  const listed = FEATURED_ROTATION.map((a) => asinMap.get(a)).filter((p) => usable(p) && !WINTER_SET.has(p.asin));
  const unknown = FEATURED_ROTATION.filter((a) => !asinMap.has(a));
  if (unknown.length) console.warn('featured.json: unknown ASINs dropped:', unknown.join(', '));
  const chosen = winter.length ? winter.concat(listed) : listed;
  // fill the rest of the rail from the best-rated catalogue products, so it is always full
  // and always 4+
  const fill = products.filter((p) => usable(p) && !chosen.some((c) => c.asin === p.asin))
    .sort((a, b) => railRating(b) - railRating(a));
  return chosen.concat(fill).slice(0, 24);
})();

// ---- daily picks: the three lists he asked for, plus the CTA that opens them.
const PICKS = read('data/picks.json');
// ---- category entry points with counts, and the all-products page -----------
// kids stays off the home row (standing rule: kids department off menus and footer);
// its 14 products still list in their own section on products.html.
const CAT_ORDER = [['d', 'fashion'], ['c', 'women'], ['c', 'men'], ['d', 'beauty'], ['d', 'jewelry']];
const catEntry = ([kind, slug]) => {
  if (kind === 'd') {
    const d = liveDepts.find((x) => x.slug === slug);
    if (!d) return null;
    const n = products.filter((p) => (d.maps || [d.slug]).includes(p.dept)).length;
    return n ? { title: d.ar, href: u('d/' + d.slug + '.html'), n } : null;
  }
  const c = catOf(slug);
  if (!c) return null;
  const n = products.filter((p) => p.dept === slug).length;
  return n ? { title: c.title, href: u('c/' + c.slug + '.html'), n, id: slug } : null;
};
const CAT_ENTRIES = CAT_ORDER.map(catEntry).filter(Boolean);
const catBand = `<section class="sect catband"><div class="wrap">
  <div class="shead"><span class="star">★</span><div><h2>تسوق من الأقسام</h2><span class="sub">${arNum(products.length)} قطعة على الموقع دلوقتي، كل واحدة بصفحتها</span></div></div>
  <div class="catrow">${CAT_ENTRIES.map((e) => `<a href="${esc(e.href)}"><span>${esc(e.title)}</span><b>${arNum(e.n)}</b></a>`).join('')}<a class="all" href="${u('products.html')}"><span>كل المنتجات</span><b>${arNum(products.length)}</b></a></div>
</div></section>`;
const TG_URL = 'https://t.me/Lo2ta_Store26';
// his own Amazon store page, link generated by him from SiteStripe on 20 Dec
const STORE_URL = cfg.amazonStoreUrl || 'https://www.amazon.eg/shop/lo2tastore11?linkCode=sl2&tag=lo2tastore11-21';
// The Arabic Associates disclosure stays recorded in site.config.json with the URL it
// came from, but the owner chose the two English notices only on 21 Dec 2026, so it is
// not rendered anywhere. Flip disclosureArRendered in the config to bring it back.
const DISC_AR = cfg.disclosureArRendered === false ? '' : cfg.disclosureAr;
const NOTICE_EN = cfg.disclosureEn;
const NOTICE_TM = cfg.trademarkNoticeEn || '';
const noticeBar = () => (NOTICE_EN || NOTICE_TM) ? `<div class="noticebar"><div class="wrap nb-in">${NOTICE_EN ? `<span class="nb-line">${esc(NOTICE_EN)}</span>` : ''}${NOTICE_TM ? `<span class="nb-line">${esc(NOTICE_TM)}</span>` : ''}</div></div>` : '';
// The channel is where the daily picks go out. It sits in the header icon row on every
// page, and as a card on the home page and the all-products page.
const tgBand = `<section class="sect tgband"><div class="wrap"><div class="tgcard">
  <span class="tgmark">${I.telegram}</span>
  <div class="tgtx"><b>الترشيحات اليومية بتطلع على قناة تلجرام</b><i>انضم للقناة ووصلتك الترشيحات أول ما تنزل</i></div>
  <a class="tgbtn" href="${TG_URL}" target="_blank" rel="noopener me">افتح قناة تلجرام ${I.arrow}</a>
</div></div></section>`;
const picksBand = `<section class="sect picksband"><div class="wrap">
  <div class="tx"><h2>الترشيحات اليومية</h2><p>ثلاث قوائم مختارة من القطع المتاحة على الموقع: الأفضل قيمة مقابل السعر، الأفضل للاستخدام اليومي المكثف، وخيار اقتصادي بشروط واضحة.</p></div>
  <a class="go" href="${u('picks.html')}">شوف الترشيحات ${I.arrow}</a>
</div></section>`;
const giftsBand = `<section class="sect giftsband"><div class="wrap">
  <div class="tx"><h2>دليل هدايا الكريسماس</h2><p>١٣ هدية شتا وأطفال، كل واحدة اتفحصت على أمازون مصر ومجمّعة بالسعر.</p></div>
  <a class="go" href="${u('gifts/')}">افتح الدليل ${I.arrow}</a>
</div></section>`;
const home = `
<section class="hero-v2">
  <span class="hv2-amb a1" aria-hidden="true"></span><span class="hv2-amb a2" aria-hidden="true"></span>
  <div class="wrap hv2-in">
    <div class="hv2-copy">
      <img class="hv2-title" src="${u('assets/brand/lo2ta-title.webp')}" alt="Lo2ta Store — لقطة ستور" width="1200" height="778" loading="eager" decoding="async">
      <p class="hv2-tag"><i class="rule" aria-hidden="true"></i><span><b class="w1">Inspiration</b> <b class="w2">Moves</b> <b class="w3">You</b></span><i class="rule" aria-hidden="true"></i></p>
      <h1 class="hv2-h1">لقطة ستور — ملابس وشنط وأحذية وساعات وعطور مختارة بعناية</h1>
      <div class="hv2-bar" dir="ltr">
        <a class="hv2-ic lang" href="%%ENPATH%%" data-lang-toggle aria-label="English / العربية" hreflang="en">${I.globe}<span data-langlabel>E-Ar</span></a>
        <button class="hv2-ic like" id="hv2like" type="button" aria-pressed="false" aria-label="أعجبني">${I.heart}</button>
        ${['facebook', 'telegram', 'tiktok', 'youtube'].map((ic) => {
          const soc = (cfg.social || []).find((x) => x.icon === ic);
          if (soc) return `<a class="hv2-ic ${ic}" href="${esc(soc.url)}" target="_blank" rel="${relFor(soc.url, 'noopener noreferrer me')}" aria-label="${esc(soc.name)}">${I[ic] || ''}</a>`;
          // TODO: Instagram is the only brand channel with no verified, usable URL right now
          // (the lo2tastore_eg account is disabled). The slot stays visible but inert until
          // Mahmoud confirms a live Instagram URL; never point it at a dead profile.
          return `<span class="hv2-ic ${ic} off" role="img" aria-disabled="true" aria-label="إنستجرام — مش متاح حاليًا" title="إنستجرام — مش متاح حاليًا">${I[ic] || '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="5" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="17.2" cy="6.9" r="1.25" fill="#fff"/></svg>'}</span>`;
        }).join('')}
      </div>
    </div>
    <div class="hv2-emblem">
      <img src="${u('assets/brand/lo2ta-emblem.webp')}" alt="لقطة ستور — الشعار الدائري" width="820" height="820" loading="eager" decoding="async">
    </div>
  </div>
  <div class="wrap hv2-search">
    <p class="search-hint">اكتب كود المنتج هنا</p>
    <form class="search" action="${u('search.html')}" method="get" role="search">
      <input type="search" name="q" placeholder="${esc(cfg.searchPlaceholder)}" aria-label="بحث">
      <button class="go" type="submit" aria-label="ابحث">${I.search}</button>
    </form>
  </div>
  <script>(function(){var b=document.getElementById('hv2like');if(!b)return;var k='lo2ta_hero_like';
  function paint(){var on=false;try{on=localStorage.getItem(k)==='1'}catch(e){}b.setAttribute('aria-pressed',on?'true':'false');}
  try{paint()}catch(e){}
  b.addEventListener('click',function(){try{localStorage.setItem(k,localStorage.getItem(k)==='1'?'0':'1')}catch(e){}paint();});})();
  (function(){var btn=document.getElementById('hv2menu'),panel=document.getElementById('hv2menupanel');if(!btn||!panel)return;
  var seen={};var links=[].slice.call(document.querySelectorAll('.navbar a, .top .wrap a')).filter(function(a){
    var h=a.getAttribute('href');var t=(a.textContent||'').trim();
    if(!h||!t||h.indexOf('/en/')>-1||!/[\u0600-\u06FF]/.test(t)||seen[h+t])return false;seen[h+t]=1;return true;});
  panel.innerHTML='<div class="hv2-mp-in">'+links.map(function(a){
    return '<a href="'+a.getAttribute('href')+'">'+a.textContent.trim()+'</a>';}).join('')+'</div>';
  function close(){btn.setAttribute('aria-expanded','false');panel.hidden=true;btn.focus();}
  document.body.appendChild(panel);
  document.addEventListener('click',function(e){if(!panel.hidden&&!panel.contains(e.target)&&!btn.contains(e.target)){panel.hidden=true;btn.setAttribute('aria-expanded','false');}});
  function place(){var r=btn.getBoundingClientRect();panel.style.top=(r.bottom+6)+'px';
    panel.style.right=Math.max(8,window.innerWidth-r.right)+'px';}
  btn.addEventListener('click',function(){var open=btn.getAttribute('aria-expanded')==='true';
    btn.setAttribute('aria-expanded',open?'false':'true');panel.hidden=open;
    if(!open){place();var f=panel.querySelector('a');if(f)f.focus();}});
  window.addEventListener('resize',function(){if(btn.getAttribute('aria-expanded')==='true')place();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&btn.getAttribute('aria-expanded')==='true')close();});
  document.addEventListener('click',function(e){if(btn.getAttribute('aria-expanded')!=='true')return;
    if(panel.contains(e.target)||btn.contains(e.target))return;close();});})();
  (function(){var a=document.querySelector('.hv2-bar .lang');if(!a)return;
  a.addEventListener('click',function(){try{localStorage.setItem('lo2ta_lang',(a.getAttribute('href')||'').indexOf('/en/')>-1?'en':'ar')}catch(e){}});})();</script>
  <div class="wrap hv2-carousel" data-carousel>
    <div class="hcar-view">
      <div class="hcar-track" data-track>${carTiles.map((p) => `<a class="panel hcard" href="${esc(u('p/' + p.asin + '.html'))}" aria-label="${esc(p.titleAr)}"><img src="${esc(u(localCard(p)))}" alt="${esc(p.titleAr)}" width="480" height="600" loading="eager" decoding="async"><b>${esc(railName(p.asin) || p.titleAr)}</b></a>`).join('')}</div>
    </div>
  </div>
  <div class="wrap hv2-ringwrap">
    <div class="montage" data-montage>
      <span class="haze"></span><span class="vol"></span>
      <span class="sheen"></span>
      <span class="parts">${'<i></i>'.repeat(14)}</span>
      <span class="disc"></span><span class="beam"></span>
      <div class="ring" data-ring style="--n:${heroTiles.length * 2}">${heroTiles.concat(heroTiles).map((p, i) => `<a class="panel" style="--i:${i}" href="${esc(u('p/' + p.asin + '.html'))}" aria-label="${esc(p.titleAr)}"${i >= heroTiles.length ? ' aria-hidden="true" tabindex="-1"' : ''}><img src="${esc(u(localCard(p)))}" alt="${esc(p.titleAr)}" width="480" height="600" loading="eager" decoding="async"><b>${esc(railName(p.asin) || p.titleAr)}</b></a>`).join('')}</div>
    </div>
  </div>
</section>
<script>(function(){var nav=document.querySelector('.navbar'),hero=document.querySelector('.hero-v2'),search=hero&&hero.querySelector('.hv2-search'),top=document.querySelector('.top');
if(!nav||!hero||!search||!top)return;var mq=window.matchMedia('(max-width:900px)');
function place(){if(mq.matches){if(nav.parentNode!==hero){search.insertAdjacentElement('afterend',nav);var w=nav.querySelector('.wrap');if(w)w.scrollLeft=0;}}else if(nav.previousElementSibling!==top){top.insertAdjacentElement('afterend',nav);}}
place();if(mq.addEventListener)mq.addEventListener('change',place);else if(mq.addListener)mq.addListener(place);})();</script>
${picksBand}
${giftsBand}
${tgBand}
${catBand}
<section class="driftsec picks"><div class="wrap"><div class="dhead"><span class="dash"></span><h2>اختياراتنا المميزة</h2>${playBtn('picks')}</div></div>
  <div class="drift rev" data-drift="picks">
    <div class="dtrack">${pickCards.concat(pickCards).map((p, i) => `<a class="dpick" style="--sw:${i % 7}" href="${esc(u('p/' + p.asin + '.html'))}"${i >= pickCards.length ? ' aria-hidden="true" tabindex="-1"' : ''}><span class="dpheart" aria-hidden="true">${I.heart}</span><span class="dpimg"><img src="${esc(u(localCard(p)))}" alt="${esc(p.titleAr)}" width="480" height="600" loading="lazy" decoding="async"></span><b>${esc(railName(p.asin) || p.titleAr)}</b><span class="dpbtn">${EXT}<span>عرض المنتج</span></span></a>`).join('')}</div>
  </div>
</section>
${(() => {
  // one catalogue row instead of one per shelf: six women + six men, still both reachable
  const half = Math.ceil(12 / 2);
  // Owner decision, 30 Dec 2026: this row is a featured surface like the rest - anything the
  // home page presents as «مختارة» follows the same rule, so railOk (4.0 or more, and a title
  // confirmed in the last 30 days) belongs on both halves of the row.
  const pick = (r, n) => ((r && r.asins) || []).map((a) => asinMap.get(a)).filter((p) => p && imgOf(p) && railOk(p) && !BLOCKED.has(p.asin) && !PICKS_EXCLUDED.has(p.asin)).slice(0, n);
  const rows = PICKS.rows || [];
  // winter leads this row too (his note, 23 Dec 2:22 AM): the four women and four men
  // winter pieces come first, then the rotated rows fill the rest of the twelve.
  const WINTERTYPE = new Set(['jackets', 'hoodies', 'trousers', 'knitwear', 'pyjamas', 'scarves', 'gloves', 'hats', 'earmuffs']);
  const winterLead = ['women', 'men'].flatMap((d) => products
    .filter((p) => p.dept === d && WINTERTYPE.has(p.type) && imgOf(p) && railOk(p) && !BLOCKED.has(p.asin) && !PICKS_EXCLUDED.has(p.asin) && !WINTER_SET.has(p.asin))
    .sort((a, b) => shelfRank(a) - shelfRank(b)).slice(0, 4));
  const cards = [...winterLead, ...pick(rows[0], half), ...pick(rows[1], half)]
    .filter((p, i, arr) => arr.findIndex((x) => x.asin === p.asin) === i)
    .slice(0, 12);
  if (!cards.length) return '';
  return `<section class="driftsec"><div class="wrap"><div class="dhead"><span class="dash"></span><h2>مختارات من الكتالوج</h2><a class="va" href="${u('products.html')}">كل المنتجات ←</a>${playBtn('catalogue')}</div></div>
  <div class="drift" data-drift="catalogue">
    <div class="dtrack">${cards.concat(cards).map((p, i) => `<a class="dpick" style="--sw:${i % 7}" href="${esc(u('p/' + p.asin + '.html'))}"${i >= cards.length ? ' aria-hidden="true" tabindex="-1"' : ''}><span class="dpheart" aria-hidden="true">${I.heart}</span><span class="dpimg"><img src="${esc(u(localCard(p)))}" alt="${esc(p.titleAr)}" width="480" height="600" loading="lazy" decoding="async"></span><b>${esc(railName(p.asin) || p.titleAr)}</b><span class="dpbtn">${EXT}<span>عرض المنتج</span></span></a>`).join('')}</div>
  </div></section>`;
})()}
<section class="trust"><div class="wrap"><div class="tbar">
  <div class="titem"><span class="tic">${icon('shield')}</span><b>تسوق بأمان وموثوقية</b><i>الدفع والتوصيل عبر أمازون</i></div>
  <div class="titem"><span class="tic">${icon('chat')}</span><b>دعم ومساندة عبر الإنترنت</b><i>نساعدك تختار الصح</i></div>
  <div class="titem"><span class="tic">${icon('spark')}</span><b>منتجات مختارة بعناية</b><i>كل قطعة بمراجعة قبل النشر</i></div>
  <div class="titem"><span class="tic">${icon('star')}</span><b>تجربة تسوق أفضل</b><i>بحث سريع وروابط مباشرة</i></div>
</div></div></section>
<section class="sect white"><div class="wrap">
  <div class="shead"><span class="star">★</span><div><h2>قبل أن تشتري</h2><span class="sub">${arNum(articles.length)} مقال قصير، دقيقتان لكل مقال</span></div>
    <a class="va" href="${u('articles.html')}">كل المقالات ←</a></div>
  <div class="acards">${articles.slice(0, 3).map((a) => `<a class="acard nothumb" href="${u('a/' + a.slug + '.html')}"><span class="abody"><b>${esc(a.title)}</b><span class="adek">${esc(a.dek)}</span><span class="ameta"><i>${arNum(a.read)} دقايق قراءة</i></span></span></a>`).join('')}</div>
</div></section>
`;
// Every build starts from an empty dist. A page for a product that was removed
// from the catalogue must not survive in the output and ship on the next deploy.
fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });
fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });


// ---- type shelves: the department pills that cut across categories --------
// One real page per pill so every nav link opens something with products in it.
const TYPE_SHELF = [
  { slug: 'shoes', title: 'أحذية', blurb: 'أحذية من الكتالوج، كل قطعة بصفحتها ورابطها على أمازون.', pick: (p) => p.type === 'shoes' },
  { slug: 'bags', title: 'حقائب', blurb: 'شنط وحقائب من الكتالوج، كل قطعة بصفحتها ورابطها على أمازون.', pick: (p) => p.type === 'bags' },
  { slug: 'watches', title: 'ساعات', blurb: 'ساعات من قسمي النساء والرجال، كل قطعة بصفحتها ورابطها على أمازون.', pick: (p) => p.type === 'watches' },
  { slug: 'perfume', title: 'عطور', blurb: 'عطور مختارة، كل قطعة بصفحتها ورابطها على أمازون.', pick: (p) => p.type === 'fragrance' },
];
for (const sh of TYPE_SHELF) {
  const items = products.filter(sh.pick).sort((a, b) => (b.image ? 1 : 0) - (a.image ? 1 : 0));
  const grid = items.length
    ? `<div class="grid${items.length <= 3 ? ' few' : ''}" data-catgrid>${items.map((p) => card(p)).join('')}</div>`
    : '<div class="empty"><b>هذا القسم فارغ حالياً</b><p>نضيف القطع فور التأكد من توافرها.</p></div>';
  write('t/' + sh.slug + '.html', page(`${sh.title} — ${cfg.brand.nameAr}`, sh.blurb, site + '/t/' + sh.slug + '.html', sh.slug,
    `<div class="page"><div class="wrap">
      <div class="crumbs"><a href="${u('')}">الرئيسية</a> / <a href="${u('departments.html')}">جميع الأقسام</a> / ${esc(sh.title)}</div>
      <h1 class="ptitle">${esc(sh.title)}</h1><p class="psub">${esc(sh.blurb)}</p>
      ${grid}
      <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
      <button class="totop" type="button" data-totop aria-label="لأعلى">↑</button>
    </div></div>`));
}

// ---- picks.html : the three comparison lists ---------------------------------
{
  const grids = PICKS.lists.map((l) => {
    // Owner rule (26 Dec, restated 28 Dec): every featured surface carries a rating of 4.0
    // or more, and the three comparison lists are featured surfaces. A product with no
    // rating is not a pick either: we cannot vouch for what we have not read. Same test as
    // the home rail, so the two surfaces can never disagree.
    const items = l.asins.map((a) => byAsin(a))
      .filter((p) => p && imgOf(p) && railOk(p) && !BLOCKED.has(p.asin) && !PICKS_EXCLUDED.has(p.asin));
    if (!items.length) return '';
    return `<section class="sect picklist" id="${esc(l.slug)}">
      <div class="shead"><span class="star">★</span><div><h2>${esc(l.title)}</h2><span class="sub">${esc(l.line)}</span></div></div>
      <div class="grid${items.length <= 3 ? ' few' : ''}" data-catgrid>${items.map((p) => card(p)).join('')}</div>
    </section>`;
  }).join('');
  write('picks.html', page(`الترشيحات اليومية — ${cfg.brand.nameAr}`,
    'ثلاث قوائم مختارة من الكتالوج: الأفضل قيمة مقابل السعر، الأفضل للاستخدام اليومي المكثف، وخيار اقتصادي بشروط واضحة.',
    site + '/picks.html', 'picks',
    `<div class="page"><div class="wrap">
      <div class="crumbs"><a href="${u('')}">الرئيسية</a> / الترشيحات اليومية</div>
      <h1 class="ptitle">الترشيحات اليومية</h1><p class="psub">${esc(PICKS.intro)}</p>
      ${grids}
      <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
      <button class="totop" type="button" data-totop aria-label="لأعلى">↑</button>
    </div></div>`));
}

const DEPT_SLUGS = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/categories.json'), 'utf8')).map((c) => c.slug); } catch (e) { return ['women', 'men', 'kids', 'beauty', 'jewelry']; } })();
// ---- products.html : every piece on the site, one click from home ----------
{
  // Every department that has a piece with a photo, read from the catalogue's own department list.
  // A hardcoded five left kitchen, bags, lighting, wallets and mobile-accessories out of the
  // shelf: their pages were live and linked from nowhere (7 orphan pages, found 30 Dec 2026).
  const groups = DEPT_SLUGS
    .map((slug) => {
      const c = catOf(slug);
      const items = products.filter((p) => p.dept === slug && imgOf(p));
      if (!c || !items.length) return '';
      return `<section class="sect picklist" id="${esc(slug)}">
        <div class="shead"><span class="star">★</span><div><h2>${esc(c.title)}</h2><span class="sub">${arNum(items.length)} قطعة</span></div></div>
        <div class="grid${items.length <= 3 ? ' few' : ''}" data-catgrid>${items.map((p) => card(p)).join('')}</div>
      </section>`;
    }).join('');
  write('products.html', page(`كل المنتجات — ${cfg.brand.nameAr}`,
    'كل القطع اللي على الموقع في صفحة واحدة: صورة واسم وقسم لكل قطعة، وكل واحدة بصفحتها ورابطها على أمازون.',
    site + '/products.html', 'products',
    `<div class="page"><div class="wrap">
      <div class="crumbs"><a href="${u('')}">الرئيسية</a> / كل المنتجات</div>
      <h1 class="ptitle">كل المنتجات</h1>
      <p class="psub">${arNum(products.length)} قطعة على الموقع دلوقتي. صورة واسم وقسم لكل قطعة، وبصفحة واحدة توصل لأي حاجة.</p>
      ${tgBand}
      <div class="catrow catjump">${DEPT_SLUGS.map((slug) => {
        const c = catOf(slug); const n = products.filter((p) => p.dept === slug && imgOf(p)).length;
        return c && n ? `<a href="#${esc(slug)}"><span>${esc(c.title)}</span><b>${arNum(n)}</b></a>` : '';
      }).join('')}</div>
      ${groups}
      ${FOUNDER.length ? `<div class="grid" data-catgrid>${FOUNDER.map(founderCard).join('')}</div>` : ''}
      <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
      <button class="totop" type="button" data-totop aria-label="لأعلى">↑</button>
    </div></div>`));
}

write('index.html', page(`${cfg.brand.nameAr} - ${cfg.brand.nameEn}`, 'مختارات من اللبس والأحذية والشنط والساعات والعطور، كل قطعة بصفحتها ورابطها.', site + '/', 'home', home + siteLd()));

// ---- categories ----------------------------------------------------------
// One grid per category, not one grid per type: with 20 products a grid per type
// leaves half-empty rows. The types become a filter row above the single grid.
for (const c of cats) {
  const items = products.filter((p) => p.dept === c.slug).sort((a, b) => (b.image ? 1 : 0) - (a.image ? 1 : 0));
  // a category with no live product gets no page at all: an empty "this section is empty"
  // page in the sitemap is worse than a section that simply appears when its first row lands
  if (!items.length) continue;
  const types = c.types.map((t) => ({ ...t, n: items.filter((p) => p.type === t.slug).length })).filter((t) => t.n);
  const chips = [`<button class="chip on" type="button" data-f="all" aria-pressed="true">الكل</button>`]
    .concat(types.map((t) => `<button class="chip" type="button" data-f="${t.slug}" aria-pressed="false">${esc(t.title)}</button>`)).join('');
  const small = items.length <= 3;
  const grid = items.length
    ? `<div class="grid${small ? ' few' : ''}" data-catgrid>${items.map((p) => card(p)).join('')}</div>`
    : '<div class="empty"><b>هذا القسم فارغ حالياً</b><p>نضيف القطع فور التأكد من توافرها.</p></div>';
  const note = '';
  write('c/' + c.slug + '.html', page(`${c.title} — ${cfg.brand.nameAr}`, c.blurb, site + '/c/' + c.slug + '.html', c.slug,
    `<div class="page"><div class="wrap">
      <div class="crumbs"><a href="${u('')}">الرئيسية</a> / ${esc(c.title)}</div>
      <h1 class="ptitle">${esc(c.title)}</h1><p class="psub">${esc(c.blurb)}</p>
      <div class="chips" data-chips>${chips}</div>
      <div class="chips sortbar" data-sortbar><span class="sortlbl">ترتيب:</span><button class="chip on" type="button" data-sort="new" aria-pressed="true">الأحدث</button><button class="chip" type="button" data-sort="az" aria-pressed="false">أبجدي</button></div>
      ${note}
      ${grid}
      <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
      <button class="totop" type="button" data-totop aria-label="لأعلى">↑</button>
    </div></div>`));
}

// ---- full department tree (real amazon.eg browse nodes) ------------------
for (const d of liveDepts) {
  const mapped = products.filter((p) => (d.maps || []).includes(p.dept));
  const deptCats = cats.filter((c) => c.nav !== false && (d.maps || []).includes(c.slug) && products.some((p) => p.dept === c.slug));
  const subs = deptCats.map((c) => `<a class="dsub" id="${c.slug}" href="${u('c/' + c.slug + '.html')}" data-en="${esc(c.titleEn || c.title)}">${esc(c.title)}</a>`).join('');
  write('d/' + d.slug + '.html', page(`${d.ar} — ${cfg.brand.nameAr}`, `قسم ${d.ar} على أمازون مصر، وصفحات الأقسام الفرعية.`, site + '/d/' + d.slug + '.html', d.slug,
    `<div class="page"><div class="wrap">
      <div class="crumbs"><a href="${u('')}">الرئيسية</a> / <a href="${u('departments.html')}">جميع الأقسام</a> / ${esc(d.ar)}</div>
      <h1 class="ptitle">${esc(d.ar)}</h1>
      <p class="psub">${deptCats.length} أقسام فيها قطع على الموقع دلوقتي.</p>
      <div class="dsubs">${subs}</div>
      ${mapped.length
        ? `<div class="shead"><h2 style="font-size:16px">قطع في الموقع من القسم ده</h2></div><div class="grid">${mapped.map((p) => card(p)).join('')}</div>`
        : `<div class="empty"><b>لا توجد قطع من هذا القسم على الموقع بعد</b><p>القسم متسجل بالكامل وكل أقسامه الفرعية موجودة فوق، لكن القطع بتتحمّل من بيانات أمازون الرسمية. لما الحساب يتأهل، القسم ده بيتعبي لوحده من نتيجة البحث على أمازون بنفس رقم القسم.</p><a class="cta" href="${esc('https://www.amazon.eg/s?node=' + (d.node || '') + '&tag=' + TAG)}" target="_blank" rel="nofollow sponsored noopener">افتح القسم على أمازون ${I.arrow}</a></div>`}
      <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
    </div></div>`));
}

write('departments.html', page(`جميع الأقسام — ${cfg.brand.nameAr}`, 'شجرة أقسام أمازون مصر كاملة، كل قسم وكل قسم فرعي بيوصل لصفحة.', site + '/departments.html', 'departments',
  `<div class="page"><div class="wrap">
    <div class="crumbs"><a href="${u('')}">الرئيسية</a> / جميع الأقسام</div>
    <h1 class="ptitle">جميع الأقسام</h1>
    <p class="psub">شجرة أقسام أمازون مصر كاملة: كل قسم وكل قسم فرعي بيوصل لصفحة داخل الموقع.</p>
    <div class="dgrid">${liveDepts.map((d) => `<div class="dcol"><a class="dhead" href="${u('d/' + d.slug + '.html')}" data-en="${esc(d.en)}">${esc(d.ar)}</a>
      ${cats.filter((c) => c.nav !== false && (d.maps || []).includes(c.slug) && products.some((p) => p.dept === c.slug)).map((c) => `<a href="${u('c/' + c.slug + '.html')}" data-en="${esc(c.titleEn || c.title)}">${esc(c.title)}</a>`).join('')}</div>`).join('')}</div>
    <p class="note">${esc(DISC_AR)}</p>
  </div></div>`));

// The code chip on a product page: the number, and where to type it. It sits above the
// Amazon button on purpose - the code is the handle a post can say out loud, and the
// Amazon link stays the destination underneath it.
const codeChip = (asin) => {
  const c = CODE_OF[asin];
  if (!c) return '';
  return `<div class="pcode" data-code="${c}"><span class="pcode-l">كود المنتج</span> <b class="pcode-n">${c}</b> اكتبه في <a class="pcode-h" href="${u('')}" dir="ltr">${ORIGIN.replace(/^https?:\/\//, '')}</a></div>`;
};

// sticky buy bar for phones: rendered at body level so no ancestor can capture it
const buyBar = (p) => `<div class="buybar"><a class="buybar-a" href="${esc(amazon(p.asin))}" target="_blank" rel="nofollow sponsored noopener" data-asin="${esc(p.asin)}">شوف السعر الحالي على أمازون ${I.arrow}</a></div>`;

// Page title: the product name alone, never the brand (owner rule, 30 Dec 2026). Google cuts
// a title at about 65 characters, so a long name keeps whole segments split on ، , – — |
// while the running total stays inside 65; the brand stays in the footer, the logo and the
// structured data. These ten are the owner's own cuts and win over the rule.
const SEO_TITLES = {
  'B0HKDK8WXK': 'بلوفر تريكو هايكول بياقة نصف عالية للرجال والنساء',
  'B0HKMNX4YM': 'بلوزة غير رسمية بيسيك للنساء بأكمام طويلة وقصة ضيقة من القطن المضلع',
  'B0HNDCMTVW': 'بلوزة حريمي بأكمام طويلة وتصميم درابيه بكسرات جانبية',
  'B0GVBVCFXH': 'ميزا فستان ماكسي طويل بحمالات رفيعة، خامة Cy مستوردة',
  'B0BH1B4KTV': 'بنطلون رياضي بارجل واسعة وبخصر مرتفع',
  'B09RS48G6X': 'بنطلون شروال رياضي بخصر مرتفع وارجل واسعة',
  'B08DY3TNJG': 'ميزان مطبخ رقمي Boston Tech، دقة عالية، ستانلس ستيل',
  'B09814D8HB': 'شنطة مدرسية Mintra مطبوعة، ٣ جيوب، كبيرة، نقشة أمواج زرقاء',
  'B0CQRDRVND': 'جراب آيفون ١٢ برو من VNT CASE، متوافق مع ماج سيف',
  'B0HBNLP293': 'ساعة Oraimo OSW-825N Watch 6RN ذكية — شاشة 1.39 بوصة'
};
function seoTitle(name, max) {
  max = max || 65;
  const s = String(name || '').trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const parts = s.split(/([،,–—|])/);
  const join = (sep) => (sep === '،' ? '، ' : sep === ',' ? ', ' : ' ' + sep + ' ');
  let out = (parts[0] || '').trim();
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const sep = parts[i];
    const seg = (parts[i + 1] || '').trim();
    if (!seg) continue;
    const next = out + join(sep) + seg;
    if (next.length <= max) out = next;
  }
  if (out === (parts[0] || '').trim() && out.length > max) {
    const cut = out.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    out = sp > max * 0.5 ? cut.slice(0, sp) : cut;
  }
  return out.replace(/[\s—،,\-–|]+$/g, '');
}
function shortTitle(p) {
  return SEO_TITLES[p.asin] || seoTitle(p.titleAr);
}
function shortTitleEn(name) {
  return seoTitle(name);
}

// ---- product ------------------------------------------------------------
const renderProductPage = (p, oos) => {
  const c = catOf(p.dept), t = typeOf(p.dept, p.type);
  // A category page only exists while the category has a product on a shelf. An out-of-stock
  // page whose category just emptied must not link to a page the build no longer writes.
  const catHref = products.some((x) => x.dept === c.slug) ? u('c/' + c.slug + '.html') : u('');
  const relPool = (pred) => products.filter((x) => x.asin !== p.asin && imgOf(x) && !BLOCKED.has(x.asin) && pred(x));
  const related = [
    ...relPool((x) => x.dept === p.dept && x.type === p.type),
    ...relPool((x) => x.dept === p.dept && x.type !== p.type),
    ...relPool((x) => x.dept !== p.dept)
  ].slice(0, 8);
  // GAL_SECOND takes one path or a list: a listing can carry several extra shots (other angles,
  // another colourway), and every one of them belongs in the strip behind the main photo.
  const galExtra = [].concat(GAL_SECOND[p.asin] || []).filter(Boolean);
  const gal = [...new Set([sceneFp(p.asin), imgOf(p), ...galExtra].filter(Boolean))].map((x) => u(x));
  const img = gal.length
    ? `<div class="gal" data-gal>
        <div class="gmain" data-gmain style="--sw:1"><img class="gimg" src="${esc(gal[0])}" alt="${esc(p.titleAr)}" decoding="async"><button class="zbtn" type="button" data-zoomb aria-pressed="false">تكبير</button><span class="ztip">مرّر على الصورة أو اضغط تكبير</span></div>
        ${gal.length > 1 ? `<div class="gthumbs">${gal.map((s, i) => `<button class="gth${i ? '' : ' on'}" style="--sw:${(i + 2) % 7}" type="button" data-gth="${i}"><img src="${esc(s)}" alt=""></button>`).join('')}</div>` + (GAL_NOTE[p.asin] ? `<span class="gmore">${esc(GAL_NOTE[p.asin])}</span>` : '') : `<div class="gthumbs g1"><button class="gth on" type="button" data-gth="0"><img src="${esc(gal[0])}" alt=""></button><span class="gmore">صور أكتر على أمازون</span></div>`}
      </div>`
    : `<div class="gal noimg-gal"><div class="gmain noimg"><span class="ncat">${esc(t ? t.title : '')}</span><span class="nmark" aria-hidden="true">◆</span><span class="nbrand">Lo2ta Store</span></div></div>`;
  // Owner rule (30 Dec 2026): a rating is a reading, not a permanent fact - it carries the day it
  // was read, in plain ISO form so it reads the same in both languages.
  const ratedOn = (RATINGS[p.asin] || {}).readAt || '';
  const stars = (typeof p.rating === 'number' && p.rating > 0)
    ? `<div class="stars">${starMarkup(p.rating)}<span>${p.rating.toFixed(1)}${p.reviewCount ? ' (' + p.reviewCount + ')' : ''}</span>${ratedOn ? `<span class="rdate">آخر قراءة ${esc(String(ratedOn).slice(0, 10))}</span>` : ''}</div>` : '';
  let html = page(shortTitle(p), oos ? ('مش متاح حاليًا على أمازون. ' + productDesc(p)) : productDesc(p), site + '/p/' + p.asin + '.html', p.dept,
    `<div class="page"><div class="wrap">
      <div class="crumbs"><a href="${u('')}">الرئيسية</a> / <a class="flink" href="${catHref}">${esc(c.title)}</a> / ${esc(t ? t.title : '')}</div>
      <div class="pdp">
        <div class="shot">${img}</div>
        <div class="box">
          <div class="cat" style="font-family:'Noto Kufi Arabic';font-size:10px;color:#66748C">${esc(c.title)} · ${esc(t ? t.title : '')}</div>
          <h1>${esc(p.titleAr)}</h1>
          ${codeChip(p.asin)}
          ${stars}
          <p class="body" style="margin-top:10px">${esc(p.copyAr)}</p>
          ${oos ? '' : priceBlock(p)}
          ${oos
            ? `<div class="oosbox"><b>مش متاح حاليًا على أمازون</b><span>أمازون مش بيعرض المنتج ده للبيع دلوقتي، فشلناه من الأقسام والبحث والمختارات لحد ما يرجع. صفحته باقية هنا عشان أي لينك قديم يوصل لحاجة مفهومة.</span></div>`
            : `<a class="cta" href="${esc(amazon(p.asin))}" target="_blank" rel="nofollow sponsored noopener" data-asin="${esc(p.asin)}" data-title="${esc(p.titleAr)}">شوف السعر الحالي على أمازون ${I.arrow}</a>
          <div class="pdpbar"><span>الدفع على أمازون</span><span>الشحن من أمازون</span><span>الإرجاع حسب سياستهم</span></div>`}
          <div class="share" data-share><button class="sbtn" type="button" data-sharebtn data-share-url="${esc(site + '/p/' + p.asin + '.html')}" data-share-title="${esc(p.titleAr)}">شارك المنتج</button><button class="sbtn ghost" type="button" data-copybtn data-share-url="${esc(site + '/p/' + p.asin + '.html')}">انسخ الرابط</button></div>
          <p class="hint">${oos ? 'المنتج مش معروض للبيع على أمازون دلوقتي. نحن لسنا البائع.' : 'المقاسات والألوان والتوافر على صفحة أمازون. نحن لسنا البائع.'}</p>
          ${oos ? '' : `<div class="prebuy"><h3>قبل الشراء</h3><ul>
            <li>السعر اللي بتدفعه هو سعر أمازون وقت الشراء، وإحنا بناخد عمولة من أمازون مش منك.</li>
            <li>الدفع والشحن والاسترجاع كلهم على أمازون ووفق شروطها.</li>
            <li>لو الرابط فتح صفحة تانية، غالبًا المقاس ده خلص؛ جرّب مقاس أو لون تاني.</li></ul></div>`}
          <p class="en">${esc(p.titleEn)}</p>
          <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
        </div>
      </div>
      ${related.length ? `<section style="margin-top:26px"><div class="shead"><h2 style="font-size:16px">من نفس القسم</h2><a class="va" href="${catHref}">القسم كله</a></div><div class="grid">${related.map((x) => card(x)).join('')}</div></section>` : ''}
    </div></div>${productLd(p)}${oos ? '' : buyBar(p)}`, imgOf(p) ? BASE + 'assets/share/' + p.asin + '.jpg' : '');
  // An unlisted page is kept for old links and people, not for search results: noindex while
  // the ASIN is out of stock, and it lifts by itself when the ASIN leaves out-of-stock.txt.
  if (oos) html = html.replace('</head>', '<meta name="robots" content="noindex,follow"></head>');
  write('p/' + p.asin + '.html', html);
};

for (const p of products) renderProductPage(p, false);
for (const p of oosProducts) renderProductPage(p, true);

// ---- edits / articles / policy / search / saved -------------------------
write('edits.html', page(`تعديلات — ${cfg.brand.nameAr}`, 'لوكات جاهزة من قطع أمازون.', site + '/edits.html', 'edits',
  `<div class="page"><div class="wrap"><h1 class="ptitle">تنسيقات جاهزة</h1><p class="psub">مجموعات قطع بتنفع مع بعضها.</p>
   ${edits.map((e) => `<section style="margin-bottom:26px"><div class="shead"><h2 style="font-size:16px">${esc(e.title)}</h2><span class="sub">${esc(e.note)}</span><a class="va" href="${u('e/' + e.slug + '.html')}">شوف التنسيق</a></div>
   <div class="rail">${e.asins.map(byAsin).filter(Boolean).map((p) => card(p)).join('')}</div></section>`).join('')}
  </div></div>`));

for (const e of edits) {
  const items = e.asins.map(byAsin).filter(Boolean);
  write('e/' + e.slug + '.html', page(`${e.title} — ${cfg.brand.nameAr}`, e.note, site + '/e/' + e.slug + '.html', 'edits',
    `<div class="page"><div class="wrap"><h1 class="ptitle">${esc(e.title)}</h1><p class="psub">${esc(e.note)}</p>
     <div class="grid">${items.map((p) => card(p)).join('')}</div>
     <p class="note">${esc(DISC_AR)}</p>
   <button class="totop" type="button" data-totop aria-label="لأعلى">↑</button></div></div>`));
}

// The index is deliberately typographic: product thumbs at 84px read as blank
// swatches on some items and made the grid uneven, so no card carries one.
const artThumb = () => '';
const artCard = (a) => {
  const th = artThumb(a);
  const cat = a.cat ? catOf(a.cat) : null;
  return `<a class="acard${th ? '' : ' nothumb'}" href="${u('a/' + a.slug + '.html')}">
    ${th ? `<span class="athumb"><img src="${esc(th)}" alt="" loading="lazy"></span>` : ''}
    <span class="abody"><b>${esc(a.title)}</b><span class="adek">${esc(a.dek)}</span>
    <span class="ameta">${cat ? `<i>${esc(cat.title)}</i>` : ''}<i>${arNum(a.read)} دقايق قراءة</i></span></span></a>`;
};

write('articles.html', page(`مقالات — ${cfg.brand.nameAr}`, 'مقالات قصيرة تساعدك تختار قبل ما تشتري.', site + '/articles.html', 'articles',
  `<div class="page"><div class="wrap"><h1 class="ptitle">اقرأ قبل ما تشتري</h1>
   <p class="psub">${articles.length} مقال قصير، كل واحد يُقرأ في دقيقتين ويقترح عليك قطعاً من الموضوع نفسه.</p>
   <div class="acards">${articles.map(artCard).join('')}</div>
   <p class="note">${esc(DISC_AR)}</p></div></div>`));

for (const a of articles) {
  const picks2 = (a.asins || []).map(byAsin).filter(Boolean);
  const cat = a.cat ? catOf(a.cat) : null;
  const rel = articles.filter((x) => x.slug !== a.slug && a.cat && x.cat === a.cat).slice(0, 3);
  const ld = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Article', headline: a.title, inLanguage: 'ar',
    datePublished: a.updated, dateModified: a.updated,
    author: { '@type': 'Organization', name: cfg.brand.nameAr },
    publisher: { '@type': 'Organization', name: cfg.brand.nameAr },
    mainEntityOfPage: site + '/a/' + a.slug + '.html',
  });
  write('a/' + a.slug + '.html', page(`${a.title} — ${cfg.brand.nameAr}`, a.dek, site + '/a/' + a.slug + '.html', 'articles',
    `<div class="page"><div class="wrap"><article class="art">
      <div class="acrumbs"><a href="${u('articles.html')}">مقالات</a>${cat ? ` / <a href="${u('c/' + cat.slug + '.html')}">${esc(cat.title)}</a>` : ''}</div>
      <h1>${esc(a.title)}</h1><p class="dek">${esc(a.dek)}</p>
      <div class="ameta artmeta"><i>آخر تحديث ${esc(arDate(a.updated))}</i><i>${arNum(a.read)} دقايق قراءة</i></div>
      <div class="share" data-share><button class="sbtn" type="button" data-sharebtn data-share-url="${esc(site + '/a/' + a.slug + '.html')}" data-share-title="${esc(a.title)}">شارك المقال</button><button class="sbtn ghost" type="button" data-copybtn data-share-url="${esc(site + '/a/' + a.slug + '.html')}">انسخ الرابط</button></div>
      ${a.body.map((x) => typeof x === 'string' ? `<p>${esc(x)}</p>` : x.h ? `<h3>${esc(x.h)}</h3>` : x.ul ? `<ul>${x.ul.map((li) => `<li>${esc(li)}</li>`).join('')}</ul>` : '').join('')}
      ${picks2.length ? `<div style="margin-top:18px"><div class="shead"><h2 style="font-size:15px">قطع من المقال</h2>${cat ? `<a class="va" href="${u('c/' + cat.slug + '.html')}">القسم كله</a>` : ''}</div><div class="rail">${picks2.map((p) => card(p)).join('')}</div></div>` : ''}
      ${rel.length ? `<div class="arel"><h3>اقرأ أيضاً</h3>${rel.map((x) => `<a href="${u('a/' + x.slug + '.html')}">${esc(x.title)}</a>`).join('')}</div>` : ''}
      <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
      <script type="application/ld+json">${ld}</script>
    </article></div></div>`, picks2.length && imgOf(picks2[0]) ? imgOf(picks2[0]) : ''));
}

write('disclosure.html', page(`الإفصاح والسياسات — ${cfg.brand.nameAr}`, 'كيف نكسب وإزاي بنتعامل مع الأسعار.', site + '/disclosure.html', 'policy',
  `<div class="page"><div class="wrap"><article class="art">
    <h1>الإفصاح والسياسات</h1>
    ${DISC_AR ? `<p>${esc(DISC_AR)}</p>` : ''}<p class="en" style="direction:ltr;text-align:right">${esc(cfg.disclosureEn)}</p>${cfg.trademarkNoticeEn ? `<p class="en" style="direction:ltr;text-align:right">${esc(cfg.trademarkNoticeEn)}</p>` : ''}
    <h3 class="k" style="font-size:16px;margin:18px 0 6px">الأسعار والخصومات</h3>
    <p>${esc(cfg.priceStatementAr)}</p>
    <p class="en" style="direction:ltr;text-align:right">${esc(cfg.priceStatementEn)}</p>
    <p>الموقع مش بيعرض أسعار. السعر والخصم والتوافر كلهم على صفحة أمازون نفسها وقت الشراء، وإحنا بناخد عمولة من أمازون مش منك.</p>
    <h3 class="k" style="font-size:16px;margin:18px 0 6px">قائمتي</h3>
    <p>مفيش دفع على الموقع. زر الحفظ بيضيف القطعة لقائمة محفوظة في المتصفح بتاعك، والشراء نفسه بيتم على أمازون.</p>
    <h3 class="k" style="font-size:16px;margin:18px 0 6px" id="analytics">الزيارات والإحصاءات</h3>
    <p>الموقع بيستخدم عدّاد زيارات مجاني اسمه GoatCounter، ومن غير كوكيز. بيسجّل عدد الزيارات، والصفحات اللي اتفتحت، ومصدر الزيارة (بحث أو لينك)، والضغطات على اللينكات اللي بتخرج من الموقع زي زر أمازون، ومعلومات عامة زي الدولة ونوع الجهاز. العدّاد مش بيحط كوكيز على جهازك، ومش بيبني ملف تعريف ليك، ومش بيتابعك في مواقع تانية. وعشان الزيارة تتحسب مرة واحدة ويتحدد البلد، بيستقبل GoatCounter عنوان الـIP ووصف المتصفح ويحتفظ بيهم في الذاكرة لفترة قصيرة، واللي بيتخزن بعد كده أرقام مجمّعة بس.</p>
    <p class="en" style="direction:ltr;text-align:right">The site uses GoatCounter, a free visit counter that sets no cookies. It records the number of visits, which pages were opened, where a visit came from (a search or a link), clicks on links that leave the site such as the Amazon button, and general information such as country and device type. It sets no cookies on your device, builds no visitor profile, and does not follow you to other sites. To count a visit once and to work out the country, GoatCounter receives the IP address and the browser user agent and holds them in memory for a short period; what it stores afterwards is aggregate counts only.</p>
    <h3 class="k" style="font-size:16px;margin:18px 0 6px" id="contact">تواصل معنا</h3>
    <p>${cfg.email ? `<a class="chip" href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a>` : ''}</p>
    <p>كل روابطنا الرسمية في مكان واحد: <a href="/pages/">صفحة الروابط</a>.</p>
  </article></div></div>`));

write('saved.html', page(`قائمتي — ${cfg.brand.nameAr}`, 'القطع اللي حفظتها، والشراء على أمازون.', site + '/saved.html', 'saved',
  `<div class="page"><div class="wrap"><h1 class="ptitle">قائمتي</h1>
   <p class="psub">القطع التي حفظتها على هذا الجهاز. لا يوجد دفع هنا، وكل قطعة تُفتح على أمازون.</p>
   <div class="grid" data-savedlist></div>
   <p class="psub" data-savedempty>لا توجد قطع محفوظة بعد. اضغط القلب على أي قطعة.</p>
   <p class="note">${esc(DISC_AR)}</p></div></div>`));

const searchChips = cats.filter((c) => c.nav || products.some((q) => q.dept === c.slug))
  .filter((c) => products.some((p) => p.dept === c.slug)).map((c) => `<a class="chip" href="${u('c/' + c.slug + '.html')}">${esc(c.title)}</a>`).join('')
  + `<a class="chip" href="${u('articles.html')}">مقالات</a>`;
write('search.html', page(`بحث — ${cfg.brand.nameAr}`, 'ابحث في مختارات لقطة ستور.', site + '/search.html', 'search',
  `<div class="page spage"><div class="wrap"><h1 class="ptitle">نتائج البحث</h1>
   <p class="psub" data-qtext></p>
   <div class="empty" data-noresults hidden><span class="eico">${I.search}</span>
     <b>لا توجد نتائج مطابقة</b>
     <p>جرّب كلمة أعم أو اسم ماركة، أو ابدأ من قسم من هذه الأقسام:</p>
     <div class="esug">${searchChips}</div></div>
   <div class="grid" data-results></div></div></div>`));

// GitHub Pages serves 404.html for any unknown path, so it must exist and be branded.
write('404.html', page(`الصفحة مش موجودة — ${cfg.brand.nameAr}`, 'الصفحة اللي بتدور عليها مش موجودة.', site + '/404.html', 'search',
  `<div class="page"><div class="wrap"><h1 class="ptitle">الصفحة مش موجودة</h1>
   <p class="psub">يمكن اللينك قديم أو مكتوب غلط. دوّر على اللي بتدوره، أو ابدأ من الأقسام.</p>
   <form class="search" action="${u('search.html')}" method="get" role="search">
     <input type="search" name="q" placeholder="${esc(cfg.searchPlaceholder)}" aria-label="بحث">
     <button type="submit" aria-label="بحث">ابحث</button>
   </form>
   <p style="margin-top:18px">${cats.filter((c) => c.nav && products.some((p) => p.dept === c.slug)).map((c) => `<a class="chip" href="${u('c/' + c.slug + '.html')}">${esc(c.title)}</a>`).join(' ')} <a class="chip" href="${u('articles.html')}">مقالات</a> <a class="chip" href="${u('')}">الرئيسية</a></p>
   <p class="note">${esc(DISC_AR)}</p></div></div>`));


// ---- /sizes : size guide, assembled from the size articles' own text ----
{
  const pick = (slug) => articles.find((a) => a.slug === slug);
  const section = (slug, label) => {
    const a = pick(slug);
    if (!a) return '';
    const bullets = a.body.filter((b) => b && typeof b === 'object' && Array.isArray(b.ul)).flatMap((b) => b.ul);
    const lead = a.body.find((b) => typeof b === 'string') || '';
    const head = (a.body.find((b) => b && typeof b === 'object' && b.h) || {}).h || '';
    return `<section class="sz">
      <h2>${esc(label)}</h2>
      <p>${esc(lead)}</p>
      ${head ? `<h3>${esc(head)}</h3>` : ''}
      <ul>${bullets.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <a class="va" href="${u('a/' + a.slug + '.html')}">المقال كامل ←</a>
    </section>`;
  };
  const body = `<div class="page"><div class="wrap">
    <div class="crumbs"><a href="${u('')}">الرئيسية</a> / دليل المقاسات</div>
    <h1 class="ptitle">دليل المقاسات</h1>
    <p class="psub">قِس مرة واحدة، وسجّل الأرقام. القواعد من مقالاتنا، وكل قسم يليه مقاله الكامل.</p>
    <div class="szgrid">
      ${section('size-chart', 'مقاسات الكبار')}
      ${section('kids-sizes', 'مقاسات الأطفال')}
      ${section('bag-sizes', 'مقاسات الشنط')}
    </div>
    <p class="note">${esc(DISC_AR)}</p>
  </div></div>`;
  write('sizes.html', page(`دليل المقاسات — ${cfg.brand.nameAr}`, 'إزاي تقيس وتقرأ جدول المقاسات قبل ما تشتري: الكبار، الأطفال، والشنط.', site + '/sizes.html', 'sizes', body));
}

// ---- /gifts : the Christmas gift guide -----------------------------------
// The copy comes from data/gift-guide.json exactly as it was written and checked by the
// posting side; the build supplies only the site shell, the code badge and the Amazon link.
// A price band groups the gifts, and the page's own closing lines say that the price and
// availability on the product page at the time of purchase are the ones that count.
{
  const G = read('data/gift-guide.json');
  const giftBand = (b) => `<section class="gift-sec">
    <h2 class="gift-h2">${esc(b.title)}<span class="gift-count">${esc(b.count)}</span></h2>
    <ul class="gift-list">${b.items.map((it) => {
      // no code in the registry means no badge at all: never an empty disc
      const c = CODE_OF[it.asin];
      const badge = c ? ` <span class="pcode pcode--sm" data-code="${c}"><span class="pcode-l">كود</span> <b class="pcode-n">${c}</b></span>` : '';
      return `<li class="gift-item">
      <div class="gift-main"><span class="gift-name">${esc(it.name)}</span>${badge}</div>
      <p class="gift-why">${esc(it.why)}</p>
      <a class="gift-lnk" href="https://www.amazon.eg/dp/${esc(it.asin)}?tag=${esc(cfg.tag)}&amp;psc=1&amp;th=1" target="_blank" rel="nofollow sponsored noopener">صفحة المنتج على أمازون ${I.arrow}</a>
    </li>`;
    }).join('')}</ul>
  </section>`;
  write('gifts/index.html', page(G.title + ' — ' + cfg.brand.nameAr, G.intro, site + '/gifts/', 'gifts',
    `<div class="page"><div class="wrap gift">
      <div class="crumbs"><a href="${u('')}">الرئيسية</a> / دليل هدايا الكريسماس</div>
      <header class="gift-head">
        <p class="gift-brand">${esc(G.brand)}</p>
        <h1 class="ptitle">${esc(G.title)}</h1>
        <p class="psub">${esc(G.intro)}</p>
      </header>
      ${G.bands.map(giftBand).join('')}
      <section class="gift-foot">${G.closing.map((t, i) => `<p${i === 0 ? ' class="gift-strong"' : ''}>${esc(t)}</p>`).join('')}</section>
      <p class="note">${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</p>
      <button class="totop" type="button" data-totop aria-label="لأعلى">↑</button>
    </div></div>`));
}

// ---- /links : link-in-bio page. No nav, no products, no demo banner. -----
{
  const rows = [
    [STORE_URL, 'store', 'متجرنا على أمازون', 'صفحتنا على أمازون', 'amzstore', ' target="_blank" rel="nofollow sponsored noopener"'],
    ['https://t.me/Lo2ta_Store26', 'telegram', 'Telegram', '@Lo2ta_Store26', '', ' target="_blank" rel="noopener me"'],
    ['https://www.tiktok.com/@lo2tastore_eg', 'tiktok', 'TikTok', '@lo2tastore_eg', '', ' target="_blank" rel="noopener me"'],
    // Instagram stays out until there is a live account: a link to a disabled profile costs
    // more than it earns (owner decision, 30 Dec 2026).
    ['https://www.facebook.com/Lo2taStore26/', 'facebook', 'Facebook', 'صفحة لقطة ستور', '', ' target="_blank" rel="noopener me"'],
    ['https://www.facebook.com/profile.php?id=61587705186262', 'facebook', 'Facebook', 'مؤسس لقطة ستور', '', ' target="_blank" rel="noopener me"'],
    ['https://www.youtube.com/@lo2tastore_eg', 'youtube', 'YouTube', '@lo2tastore_eg', '', ' target="_blank" rel="noopener me"'],
    ['mailto:' + cfg.email, 'mail', 'Official Email Contact', cfg.email, '', ''],
  ];
  // LinkedIn goes live only with a URL confirmed by the owner; until then the row is not rendered.
  if (cfg.linkedinProfileUrl) {
    const at = rows.findIndex((r) => r[3] === 'مؤسس لقطة ستور');
    rows.splice(at + 1, 0, [cfg.linkedinProfileUrl, 'linkedin', 'LinkedIn', 'مؤسس لقطة ستور', '', ' target="_blank" rel="noopener me"']);
  }
  const seen = new Set();
  const socRows = rows.filter((r) => {
    if (!['telegram', 'tiktok', 'instagram', 'youtube', 'facebook', 'wa', 'mail'].includes(r[1])) return false;
    if (seen.has(r[1])) return false;
    seen.add(r[1]); return true;
  });
  const socBtns = socRows.map(([href, icon, label, , , attrs]) =>
    `<a class="lb-soc-a ${icon}" href="${esc(href)}"${attrs} aria-label="${esc(label)}" title="${esc(label)}"><span class="ico-wrap">${I[icon] || ''}</span></a>`).join('');
  const btns = rows.map(([href, icon, label, sub, cls, attrs]) =>
    `<a class="lb-btn ${icon} ${cls}" href="${esc(href)}"${attrs}><span class="lb-ic">${I[icon] || ''}</span><span class="lb-tx"><b>${esc(label)}</b>${sub ? `<i>${esc(sub)}</i>` : ''}</span></a>`).join('\n    ');
  // Only an ASIN with a real page on the site is navigable. A code the registry knows but the
  // catalogue does not show (out of stock, over the price cap, below the rating floor) goes in
  // its own map, so the box can answer «مش متوفر حاليًا» instead of opening a dead page.
  const onSite = new Set([...products.map((p) => p.asin), ...FOUNDER.map((f) => f.asin)]);
  const liveByCode = {}, offsiteByCode = {};
  for (const [a, c] of Object.entries(CODE_OF)) (onSite.has(a) ? liveByCode : offsiteByCode)[c] = a;
  const linksHtml = head(`روابط لقطة ستور - ${cfg.brand.nameEn}`,
    'كل روابط لقطة ستور في مكان واحد: الموقع، متجرنا على أمازون، فيسبوك، تليجرام، تيك توك، يوتيوب، واتساب، والإيميل.',
    site + '/links/', 'links') + `
<main class="lb"><div class="lb-in">
  <div class="lb-top">
    <span class="lb-logo"><img src="${u('assets/brand/logo-160.png')}" alt="${esc(cfg.brand.nameAr)}" width="96" height="96"><i class="lb-logo-hl" aria-hidden="true"></i></span>
    <h1>${esc(cfg.brand.nameAr)}</h1>
    <p>${esc(cfg.brand.nameEn)}</p>
  </div>
  <form class="lb-code" id="lb-code" autocomplete="off" novalidate>
    <label class="lb-code-l" for="lb-code-in">اكتب كود المنتج</label>
    <div class="lb-code-row">
      <input class="lb-code-in" id="lb-code-in" name="code" type="text" inputmode="numeric" enterkeyhint="go" placeholder="مثال: 47" maxlength="12" aria-describedby="lb-code-err">
      <button class="lb-code-go" type="submit">افتح المنتج</button>
    </div>
    <p class="lb-code-err" id="lb-code-err" hidden>مفيش منتج بالكود ده. جرّب رقم تاني.</p>
  </form>
  <a class="lb-enter" href="${u('')}">
    <span class="lb-enter-in">
      <span class="lb-enter-bag" aria-hidden="true"><img src="${u('assets/bag.png')}" alt="" width="302" height="192"><i class="lb-enter-bag-hl"></i></span>
      <span class="lb-enter-tx"><b><span>المتجر الرئيسي</span><span>إلى لقطة ستور</span></b><i>جميع أقسام المنتجات</i></span>
      <span class="lb-enter-arrows" aria-hidden="true"><span class="lb-enter-arrow">↵</span><span class="lb-enter-go">${I.arrow}</span></span>
    </span>
  </a>
  <a class="lb-picks" href="${u('picks.html')}">
    <span class="lb-picks-tx"><b>الترشيحات اليومية</b><i>الأفضل قيمة · الاستخدام اليومي · خيار اقتصادي</i></span>
    <span class="lb-picks-go">شوف الترشيحات ${I.arrow}</span>
  </a>
  <a class="lb-picks lb-gifts" href="${u('gifts/')}">
    <span class="lb-picks-tx"><b>دليل هدايا الكريسماس</b><i>١٣ هدية شتا وأطفال · فحص لايف · من غير أي كوبون</i></span>
    <span class="lb-picks-go">شوف الدليل ${I.arrow}</span>
  </a>
  <div class="lb-list">
    <span class="lb-wm" aria-hidden="true"></span>
    ${btns}
  </div>
  <p class="lb-note">${esc(DISC_AR)} <a href="${u('disclosure.html')}">الإفصاح والسياسات</a></p>${cfg.trademarkNoticeEn ? `
  <p class="lb-note lb-tm" dir="ltr">${esc(cfg.trademarkNoticeEn)}</p>` : ''}
  <div class="lb-soc">${socBtns}</div>
  <script>window.LB_CODES=${JSON.stringify(liveByCode)};window.LB_OFFSITE=${JSON.stringify(offsiteByCode)};</script>
  <script>
  (function () {
    var M = window.LB_CODES || {}, OFF = window.LB_OFFSITE || {};
    var f = document.getElementById('lb-code'), i = document.getElementById('lb-code-in'), e = document.getElementById('lb-code-err');
    var ERR_UNKNOWN = e ? e.textContent : '';
    var ERR_OFFSITE = 'المنتج ده مش متوفر على الموقع حاليًا.';
    function norm(s) {
      s = String(s == null ? '' : s);
      // Arabic-Indic (٠-٩) and Persian (۰-۹) digits become ASCII, so a code typed on an
      // Arabic keyboard finds the same product as one typed on an English keyboard
      s = s.replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
           .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); });
      // anything that is not a digit or a latin letter is noise: spaces, «كود», dashes
      return s.replace(/[^0-9A-Za-z]/g, '');
    }
    function open(raw) {
      var k = norm(raw);
      if (!k) return false;
      var asin = M[String(parseInt(k, 10))];
      if (!asin && /^[A-Za-z0-9]{10}$/.test(k)) asin = k.toUpperCase(); // a pasted ASIN still works
      if (asin) { location.href = '../p/' + asin + '.html'; return true; }
      // A code the registry knows but the site has no page for is not a wrong code: say the
      // product is not available instead of sending the shopper to a page that does not exist.
      if (e) {
        e.textContent = OFF[String(parseInt(k, 10))] ? ERR_OFFSITE : ERR_UNKNOWN;
        e.hidden = false;
      }
      return false;
    }
    if (f) f.addEventListener('submit', function (ev) { ev.preventDefault(); open(i && i.value); });
    if (i) i.addEventListener('input', function () { if (e) e.hidden = true; });
    var q = new URLSearchParams(location.search).get('code');
    if (q) { if (i) i.value = q; open(q); }
  })();
  </script>
</div></main></body></html>`;
  const toPages = (h) => h.replace(/(<link rel="canonical" href="[^"]*)\/links\/"/, '$1/pages/"')
    .replace(/(<meta property="og:url" content="[^"]*)\/links\/"/, '$1/pages/"');
  write('links/index.html', linksHtml);
  // Owner decision 29 Dec 2026: the address customers are given is /pages, so the word «links»
  // is not what they see. /links stays published, because links to it are already out there.
  // The alias is the same page with its own canonical and share url; everything inside it is
  // root-absolute, so the /pages copy needs no other change.
  write('pages/index.html', toPages(linksHtml));
}

// ---- data + assets -------------------------------------------------------
// The search index points at the styled 4:5 scene for every product we have a scene for.
const SCENE_CATALOG = new Set(Object.keys(scenes));
// ---- pulled listings keep a live URL -------------------------------------
// A product we pull (wrong photo, wrong name) must not leave a dead link behind:
// an old post can still be clicked. Each pulled ASIN keeps its old address with a
// plain notice - no product photo, no price, no link to the ASIN - and noindex so
// search engines drop it while people still land in the shop.
const UX_STYLE = '<style>.ux{max-width:640px;margin:56px auto 72px;padding:0 18px;text-align:center}'
  + '.ux h1{font-size:clamp(22px,4vw,30px);margin:0 0 14px}.ux p{opacity:.82;line-height:1.9;margin:0 0 26px}'
  + '.ux-row{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}'
  + '.ux-btn{display:inline-block;padding:13px 22px;border-radius:12px;background:#f0b429;color:#0b1020;font-weight:700;text-decoration:none}'
  + '.ux-btn.ghost{background:transparent;border:1px solid rgba(255,255,255,.35);color:inherit}</style>';
const uxAr = UX_STYLE + `<main class="wrap ux"><h1>المنتج ده مش متاح حاليًا</h1>
<p>شلنا المنتج ده من المتجر. تقدر تشوف اختيارات اليوم أو تتصفّح الأقسام.</p>
<p lang="en" dir="ltr">This product is no longer available. Browse today's picks or the departments instead.</p>
<div class="ux-row"><a class="ux-btn" href="${u('picks.html')}">اختيارات اليوم</a><a class="ux-btn ghost" href="${u('')}">الرئيسية</a></div></main>`;
const NOINDEX = '<meta name="robots" content="noindex,follow"></head>';
// Owner instruction, 28 Dec 2026: a pulled or held product never gets a page that says it is
// unavailable - the visitor lands on the right shelf instead. The redirect stubs are written
// further down (see REDIRECTS), so this loop is gone on purpose.

const catalog = products.map((p) => ({ asin: p.asin, t: p.titleAr, te: p.titleEn || '', img: (SCENE_CATALOG.has(p.asin) ? sceneFp(p.asin) : imgOf(p)), dept: p.dept, type: p.type, tags: (p.titleEn || '') + ' ' + ((typeOf(p.dept, p.type) || {}).titleEn || ''), url: u('p/' + p.asin + '.html'), amz: amazon(p.asin), rating: (typeof p.rating === 'number' ? p.rating : null), reviews: (typeof p.reviewCount === 'number' ? p.reviewCount : null) }));
fs.mkdirSync(path.join(ROOT, 'dist/data'), { recursive: true });
// the 46 recovered founder products are real catalogue entries too, not only pages:
// they go into the same JSON so anything reading it sees the full 149
const founderCatalog = FOUNDER.filter((e) => fState(e.asin) !== 'out-of-stock').map((e) => {
  const soon = fState(e.asin) === 'soon';
  return { asin: e.asin, t: e.t, img: e.img, dept: e.dept || 'founder', type: e.type || 'picks', tags: e.tags || e.t, url: e.url, amz: soon ? null : e.amz, ...(soon ? { soon: true } : {}), rating: null, reviews: null };
});
fs.writeFileSync(path.join(ROOT, 'dist/data/catalog.json'), JSON.stringify(catalog.concat(founderCatalog)));
// the code map, published next to the catalogue: code -> ASIN, so a post, a caption or
// another tool can resolve «كود ٤٧» without scraping the links page.
// Only a code that has a /go/ page is published: a code the shop cannot honour is a 404 for a
// customer, and a number in this file is an invitation to hand it out (owner rule, 31 Dec 2026).
const HOPPED = new Set(products.map((p) => p.asin));
const PUB_CODES = Object.fromEntries(Object.entries(CODE_OF).filter(([a]) => HOPPED.has(a)));
fs.writeFileSync(path.join(ROOT, 'dist/data/codes.json'), JSON.stringify({ updated: CODES.updated || '', next: CODES.next || null, byCode: Object.fromEntries(Object.entries(PUB_CODES).map(([a, c]) => [c, a])), byAsin: PUB_CODES }));

// No price file is published: the SEO job reads data/prices.json to build JSON-LD offers,
// and offers are exactly what the participation terms forbid us to publish. Leaving the file
// out of dist is what keeps the offers off the pages.
try { fs.copyFileSync(path.join(ROOT, 'favicon.ico'), path.join(ROOT, 'dist/favicon.ico')); out.push('favicon.ico'); } catch (e) {}

// IndexNow ownership key: a <32 hex>.txt file at the site root that the search engines fetch to
// prove we own the host. It has to reach dist, or the deploy (rsync dist/) never serves it and
// the key check fails. Matched by shape so a rotated key only needs the new file committed.
for (const f of fs.readdirSync(ROOT)) {
  if (/^[0-9a-f]{32}\.txt$/.test(f)) {
    fs.copyFileSync(path.join(ROOT, f), path.join(ROOT, 'dist', f));
    out.push(f);
  }
}
fs.mkdirSync(path.join(ROOT, 'dist/assets'), { recursive: true });
fs.cpSync(path.join(ROOT, 'assets'), path.join(ROOT, 'dist/assets'), {
  recursive: true,
  filter: (src) => !src.endsWith('.bak'),
});
// share cards: each product photo with the emblem composited as a small signature
try {
  const r = spawnSync('python3', [path.join(ROOT, 'tools/sharecards.py')], { encoding: 'utf8' });
  const line = (r.stdout || '').trim().split('\n').pop();
  console.log('sharecards: ' + (line || r.stderr || 'no output'));
  if (r.status !== 0) console.log('sharecards FAILED (status ' + r.status + ')');
  const t2 = spawnSync('python3', [path.join(ROOT, 'tools/thumbs.py')], { encoding: 'utf8' });
  console.log('thumbs: ' + ((t2.stdout || '').trim().split('\n').pop() || t2.stderr || 'no output'));
} catch (e) { console.log('sharecards skipped: ' + e.message); }

// ---- forbidden phone number gate ------------------------------------------
// Owner instruction (18 Dec 2026, re-confirmed 30 Dec): 01038744723 must never appear on the
// site. This gate stops a publish that carries it, in either digit form or inside a wa.me/tel
// link, so a stale footer restored from an old pack cannot put it back on the live site.
{
  const FORBIDDEN = [/01038744723/, /\u0660\u0661\u0660\u0663\u0668\u0667\u0664\u0664\u0667\u0662\u0663/, /201038744723/];
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(html|json|xml|txt|css|js)$/i.test(e.name)) continue;
      const body = fs.readFileSync(p, 'utf8');
      if (FORBIDDEN.some((r) => r.test(body))) hits.push(path.relative(path.join(ROOT, 'dist'), p));
    }
  };
  walk(path.join(ROOT, 'dist'));
  if (hits.length) {
    console.error('BLOCKING: the removed phone number 01038744723 appears in ' + hits.length + ' built file(s): ' + hits.slice(0, 8).join(', '));
    process.exit(1);
  }
  console.log('phone gate: PASS - the removed number 01038744723 appears in no built file');
}

// ---- guards --------------------------------------------------------------
let bad = [];
for (const f of out) {
  const html = fs.readFileSync(path.join(ROOT, 'dist', f), 'utf8');
  for (const m of html.matchAll(/https:\/\/www\.amazon\.eg[^"'\s)]*/g)) {
    if (!m[0].includes('tag=' + TAG)) bad.push('no tag: ' + f + ' -> ' + m[0]);
    // Owner instruction, 30 Dec 2026: every /dp/ link carries psc=1 and th=1 so Amazon opens
    // the exact ASIN instead of the listing's default variant.
    const plain = m[0].replace(/&amp;/g, '&');
    if (/\/dp\//.test(plain) && !(/[?&]psc=1(&|$)/.test(plain) && /[?&]th=1(&|$)/.test(plain))) bad.push('no psc/th: ' + f + ' -> ' + m[0]);
  }
}
if (bad.length) { console.error('TAG GUARD FAILED:\n' + bad.join('\n')); process.exit(1); }
if (new Set(products.map((p) => p.asin)).size !== products.length) throw new Error('duplicate ASIN');
for (const p of products) { if (!catOf(p.dept)) throw new Error('unknown dept ' + p.dept); if (!typeOf(p.dept, p.type)) throw new Error('unknown type ' + p.dept + '/' + p.type); }

// ---- English locale -------------------------------------------------------
// Every page is rendered once, then a translated copy is written under /en/.
// The language switch is a link between the two copies, so the choice survives
// every click on the site: from /en/ a reader stays in /en/.
{
  const ENP = BASE + 'en/';
  const dict = read('data/i18n.json');
  const keys = Object.keys(dict).filter((k) => k.trim()).sort((a, b) => b.length - a.length);
  const rx = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // a key only matches as a whole Arabic word, never inside a longer Arabic word
  const ARX = /[\u0621-\u06FF]/;
  const RE = new RegExp(keys.map(rx).join('|'), 'g');
  // a text node that is exactly one of our Arabic strings is translated whole, before
  // product names are swapped in, so a sentence carrying a product name still matches
  const wholeNodes = (html) => html.replace(/>([^<>]{1,400})</g, (m, t) => {
    const k = t.trim();
    const v = dict[k];
    return v != null ? '>' + v + '<' : m;
  });
  const tr = (s) => s.replace(RE, (m, off, whole) => {
    if (ARX.test(m[0]) && ARX.test(whole[off - 1] || '')) return m;
    if (ARX.test(m[m.length - 1]) && ARX.test(whole[off + m.length] || '')) return m;
    return dict[m] != null ? dict[m] : m;
  });
  const ENFONT = '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
    '<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Jost:wght@300;400;500;600&display=swap" rel="stylesheet">';
  const SITE = site;
  const home = (s) => (s === SITE + '/' ? SITE + '/en/' : s);
  for (const [file, raw] of staged) {
    const arPath = SITE + '/' + file;
    const enPath = SITE + '/en/' + file;
    const ar = raw.replace(/%%ENPATH%%/g, enPath);
    fs.mkdirSync(path.dirname(path.join(ROOT, 'dist', file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'dist', file), ar);
    out.push(file);
    if (!file.endsWith('.html')) continue;
    let en = raw.replace(/%%ENPATH%%/g, '@@ARPATH@@');
    en = en.replace('<html lang="ar" dir="rtl">', '<html lang="en" dir="ltr">');
    en = en.replace('</head>', ENFONT + '</head>');
    if (/^p\/[A-Z0-9]{10}\.html$/.test(file)) {
      const pr = products.find((x) => x.asin === file.slice(2, 12));
      const enTitle = pr && (pr.titleEn || '').trim();
      if (enTitle) {
        en = en.replace(/<h1>[\s\S]*?<\/h1>/, '<h1>' + esc(enTitle) + '</h1>');
      }
    }
  // v56: on the English copy the small labels (nav pills, department names, the type
  // label on a card, breadcrumbs, page titles, the search placeholder) are translated
  // whole, so no page ever shows a half-English nav. Only a label that is the entire
  // text of an element is touched, never the same word inside a name or a sentence.
  const LABELS = {
    'جمال وعطور': 'Beauty and fragrance', 'الجمال والعطور': 'Beauty and fragrance',
    'جميع أقسام المنتجات': 'All product departments', 'قفازات وأوشحة': 'Gloves and scarves',
    'عناية بالبشرة': 'Skincare', 'الموضة': 'Fashion', 'بنطلونات': 'Trousers', 'تيشيرتات': 'T-shirts',
    'فساتين': 'Dresses', 'بلوزات': 'Blouses', 'هوديز': 'Hoodies', 'قمصان': 'Shirts',
    'أحذية': 'Shoes', 'حقائب': 'Bags', 'شنط': 'Bags', 'ساعات': 'Watches', 'عطور': 'Fragrance',
    'قبعات': 'Hats', 'ولادي': 'Boys', 'عناية': 'Care', 'أزياء': 'Fashion',
    'نساء': 'Women', 'رجال': 'Men', 'أطفال': 'Kids', 'كل': 'All',
    'بيجامات': 'Pyjamas',
  };
  const LK = Object.keys(LABELS).sort((x, y) => y.length - x.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const ALT = '(' + LK.join('|') + ')';
  const enLabels = (html) => {
    // Arabic-Indic digits read as Latin ones on the English tree
    let out = html.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    out = out.replace(/>([0-9]+) قطعة على الموقع دلوقتي، كل واحدة بصفحتها</g,
      '>$1 pieces on the site right now, each with its own page<');
    out = out.replace(/>([0-9]+) قطعة على الموقع دلوقتي\. صورة واسم وقسم لكل قطعة، وبصفحة واحدة توصل لأي حاجة\.</g,
      '>$1 pieces on the site right now. Photo, name and department for each, and one page that takes you to any of them.<');
    out = out.replace(/>([0-9]+) قطعة</g, '>$1 pieces<');
    out = out.replace(new RegExp('>' + ALT + '<', 'g'), (m, k) => '>' + LABELS[k] + '<');
    // "Women · Dresses" on a card: both halves are labels
    out = out.replace(new RegExp('>([^<>]{2,30}) · ([^<>]{2,30})<', 'g'), (m, a, b2) => {
      const one = LABELS[a.trim()], two = LABELS[b2.trim()] || (/[\u0600-\u06FF]/.test(b2) ? '' : b2.trim());
      return one && two ? '>' + one + ' · ' + two + '<' : m;
    });
    out = out.replace(new RegExp('(<title>)' + ALT + '( — )', 'g'), (m, a, k, b2) => a + LABELS[k] + b2);
    out = out.replace(new RegExp('(content=")' + ALT + '( — )', 'g'), (m, a, k, b2) => a + LABELS[k] + b2);
    out = out.replace(new RegExp('( / )' + ALT + '(<\\/div>)', 'g'), (m, a, k, b2) => a + LABELS[k] + b2);
    out = out.replace(new RegExp('(· )' + ALT + '(<\\/div>)', 'g'), (m, a, k, b2) => a + LABELS[k] + b2);
    out = out.replace(new RegExp('(<p class="psub">)' + ALT + '( من الكتالوج، كل قطعة بصفحتها ورابطها على أمازون\\.)', 'g'),
      (m, a, k) => a + LABELS[k] + ' from the catalogue, each one linked to Amazon.');
    out = out.replace(new RegExp('(content=")' + ALT + '( من الكتالوج، كل قطعة بصفحتها ورابطها على أمازون\\.)', 'g'),
      (m, a, k) => a + LABELS[k] + ' from the catalogue, each one linked to Amazon.');
    // the catalogue date line and the department count line
    const MON = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const [cy, cm, cd] = CATALOGUE_UPDATED.split('-').map(Number);
    const enDate = `${cd} ${MON[(cm || 1) - 1]} ${cy}`;
    out = out.replace(/>آخر تحديث للكتالوج:[^<]*</g, '>Catalogue last updated ' + enDate + '<');
    out = out.replace(/aria-label="English \/ العربية"/g, 'aria-label="Switch language"');
    out = out.replace(new RegExp('>([^<>]{1,3}) أقسام فيها قطع على الموقع دلوقتي\\.<', 'g'),
      (m, n) => '>' + n + (n === '1' ? ' department' : ' departments') + ' with pieces on the site right now.<');
    return out;
  };
    en = wholeNodes(en);
    // every product, founder piece, rail name, type and category gets its English name
    {
      const FEN = (() => { try { return read('data/founder-en.json'); } catch (e) { return {}; } })();
      const NAMES = Object.create(null);
      const add = (a, b) => { if (a && b && a !== b) NAMES[esc(a)] = esc(b); };
      for (const p of products) add(p.titleAr, p.titleEn);
      for (const f of FOUNDER) add(f.t, FEN[f.asin]);
      for (const k in railNames) { const v = railNames[k]; if (v) add(v[0], v[1]); }
      for (const c of cats) { add(c.title, c.titleEn); for (const t of (c.types || [])) add(t.title, t.titleEn); }
      const nk = Object.keys(NAMES).sort((a, b) => b.length - a.length);
      const NRE = new RegExp(nk.map(rx).join('|'), 'g');
      const ARX2 = /[\u0621-\u06FF]/;
      en = en.replace(NRE, (m, off, whole) => {
        if (ARX2.test(m[0]) && ARX2.test(whole[off - 1] || '')) return m;
        if (ARX2.test(m[m.length - 1]) && ARX2.test(whole[off + m.length] || '')) return m;
        return NAMES[m];
      });
    }
    en = enLabels(en);
    en = tr(en);
    const absU = (q) => ORIGIN + '/' + String(q).replace(/^\/+/, '');
    en = en.replace(/<link rel="canonical" href="[^"]*">/, '<link rel="canonical" href="' + absU(enPath) + '">');
    en = en.replace(/<meta property="og:url" content="[^"]*">/, '<meta property="og:url" content="' + absU(enPath) + '">');
    en = en.replace(/<meta property="og:site_name" content="[^"]*">/, '<meta property="og:site_name" content="' + esc(cfg.brand.nameEn) + '">');
    en = en.replace(/<meta property="og:locale" content="[^"]*">/g, '');
    en = en.replace('</head>', '<meta property="og:locale" content="en_US"><link rel="alternate" hreflang="ar" href="' + absU(arPath) + '"><link rel="alternate" hreflang="en" href="' + absU(enPath) + '"></head>');
    // internal links stay inside the English tree; assets and data are shared
    // the founder pages have no English copy: their links stay in the Arabic tree
    en = en.replace(/(href|action|data-share-url)="(\/(?!(?:assets|data|en)\u002f|p\/f\d+\.html)[^"]*)"/g, (m, a, p) => a + '="' + ENP + p.replace(/^\//, '') + '"');
    // the switch on an English page goes back to the Arabic copy of the same page
    en = en.replace(/@@ARPATH@@/g, home(arPath));
    en = en.replace(/<a class="lang"([^>]*)hreflang="en"([^>]*)><span data-langlabel>EN<\/span>/,
      '<a class="lang"$1$2 hreflang="ar" aria-label="Arabic"><span data-langlabel>AR</span>');
    // a handful of names the catalogue truncates mid-word: finish them in English
    en = en.split("Trendyol women's sweater (pack of 1) (عبوة من قطعة و").join("Trendyol women's sweater (pack of 1)");
    en = en.split("Eijour men's black gabardine trousers GBCRM011-502 من ايجوير -502").join("Eijour men's black gabardine trousers GBCRM011-502");
    en = en.split("فستان نسائية قصة النسيسة (M, Red) (M, Red) (M, Red)").join("Women's dress with a fitted cut (M, Red)");
    en = en.split("إلى Lo2ta Store").join("Go to Lo2ta Store");
    // The product's own English title and description are written LAST, after every label and
    // name translation has run: written earlier, the translation pass rewrites the Arabic name
    // inside the title and leaves both names in it.
    if (/^p\/[A-Z0-9]{10}\.html$/.test(file)) {
      const pr = products.find((x) => x.asin === file.slice(2, 12));
      if (pr) {
        const enTitle = (pr.titleEn || '').trim();
        if (enTitle) {
          en = en.replace(/<title>[\s\S]*?<\/title>/, '<title>' + esc(shortTitleEn(enTitle, cfg.brand.nameEn)) + '</title>');
          en = en.replace(/<h1>[\s\S]*?<\/h1>/, '<h1>' + esc(enTitle) + '</h1>');
          en = en.replace(/(<meta property="og:title" content=")[^"]*(")/, '$1' + esc(shortTitleEn(enTitle, cfg.brand.nameEn)) + '$2');
          en = en.replace(/(<meta name="twitter:title" content=")[^"]*(")/, '$1' + esc(shortTitleEn(enTitle, cfg.brand.nameEn)) + '$2');
        }
        en = en.replace(/(<meta name="description" content=")[^"]*(")/, '$1' + esc(productDescEn(pr)) + '$2');
        en = en.replace(/(<meta property="og:description" content=")[^"]*(")/, '$1' + esc(productDescEn(pr)) + '$2');
      }
    }
    // the code chip reads in English on the English copy: same number, latin digits
    en = en.replace(/<div class="pcode" data-code="(\d+)">[\s\S]*?<\/div>/, (m, n) =>
      '<div class="pcode" data-code="' + n + '"><span class="pcode-l">Product code</span> <b class="pcode-n">' + n + '</b> <a class="pcode-h" href="' + ENP + '" dir="ltr">Type it at ' + ORIGIN.replace(/^https?:\/\//, '') + '</a></div>');
    fs.mkdirSync(path.dirname(path.join(ROOT, 'dist/en', file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'dist/en', file), en);
    out.push('en/' + file);
  }
}

// ---- English product pages: their own title and description, written last ----
// The English copy is produced by translating the Arabic page, and the translation pass
// rewrites the Arabic name inside the title. Writing the product's English title and
// description after every transform is what keeps one name, one description, and a title
// that fits a search result.
// An English page must not carry an Arabic name. Where the sheet has no English title, the
// page is named from its own type and department («T-Shirts · Women») instead of shipping the
// Arabic string into an English title and heading.
// English product copy lives in data/desc-en.json, one entry per ASIN. It is the mirror of the
// sheet's descEn column; the Arabic copy (copyAr) stays exactly as it is and keeps rendering on
// the Arabic pages, so a reader's language decides which description shows.
const arRe = /[\u0600-\u06FF]/;
const DESC_EN = (() => {
  const f = path.join(ROOT, 'data/desc-en.json');
  if (!fs.existsSync(f)) return {};
  try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (e) { return {}; }
})();
const enNameOf = (p) => {
  const t = typeOf(p.dept, p.type), c = catOf(p.dept);
  const bits = [t && t.titleEn, c && c.titleEn].filter(Boolean);
  return bits.length ? bits.join(' · ') : 'Selected product';
};
// Arabic names that survive in attributes (a related card's data-name, an image alt, an
// og:image:alt) are invisible to a reader but still read out by a screen reader and picked up by
// tools, so they are swapped for the same product's English name.
const EN_NAME = new Map();
for (const p of products) {
  const ar = String(p.titleAr || '').trim();
  if (ar) EN_NAME.set(ar, (p.titleEn || '').trim() || enNameOf(p));
}
const swapAttrNames = (h) => h
  .replace(/(data-name=")([^"]*)(")/g, (m, a, v, b) => (EN_NAME.has(v.trim()) ? a + esc(EN_NAME.get(v.trim())) + b : m))
  .replace(/(alt=")([^"]*)(")/g, (m, a, v, b) => (EN_NAME.has(v.trim()) ? a + esc(EN_NAME.get(v.trim())) + b : m))
  .replace(/(og:image:alt" content=")([^"]*)(")/g, (m, a, v, b) => (EN_NAME.has(v.trim()) ? a + esc(EN_NAME.get(v.trim())) + b : m));
for (const p of products) {
  const f = path.join(ROOT, 'dist/en/p', p.asin + '.html');
  if (!fs.existsSync(f)) continue;
  let h = fs.readFileSync(f, 'utf8');
  const given = (p.titleEn || '').trim();
  const name = given || enNameOf(p);
  const t = '<title>' + esc(shortTitleEn(name, cfg.brand.nameEn)) + '</title>';
  h = h.replace(/<title>[\s\S]*?<\/title>/, t);
  h = h.replace(/(<meta property="og:title" content=")[^"]*(")/, '$1' + esc(shortTitleEn(name, cfg.brand.nameEn)) + '$2');
  h = h.replace(/(<meta name="twitter:title" content=")[^"]*(")/, '$1' + esc(shortTitleEn(name, cfg.brand.nameEn)) + '$2');
  h = h.replace(/<h1>[\s\S]*?<\/h1>/, '<h1>' + esc(name) + '</h1>');
  const enCopy = (DESC_EN[p.asin] || '').trim();
  if (enCopy) h = h.replace(/(<p class="body" style="margin-top:10px">)[\s\S]*?(<\/p>)/, '$1' + esc(enCopy) + '$2');
  // The meta description is the English copy too: built from the Arabic name it kept Arabic
  // glue in the snippet ("— Tees من Women").
  let metaDesc = enCopy || productDescEn(p, name);
  if (enCopy && metaDesc.length < 70) metaDesc = metaDesc + ' Photos and details on the Amazon listing.';
  if (metaDesc.length > 160) metaDesc = metaDesc.slice(0, 157).replace(/[\s,]+$/, '') + '…';
  h = h.replace(/(<meta name="description" content=")[^"]*(")/, '$1' + esc(metaDesc) + '$2');
  h = h.replace(/(<meta property="og:description" content=")[^"]*(")/, '$1' + esc(metaDesc) + '$2');
  h = h.replace(/(<meta name="twitter:description" content=")[^"]*(")/, '$1' + esc(metaDesc) + '$2');
  h = h.replace(/"description":"[^"]*"/g, '"description":' + JSON.stringify(metaDesc));
  h = h.replace(/(<span class="gmore">)[^<]*(<\/span>)/, (m, a, b) => (arRe.test(m) ? a + 'More photos on Amazon' + b : m));
  h = h.replace(/(<span class="rdate">)آخر قراءة ([^<]*)(<\/span>)/, '$1read $2$3');
  h = h.replace(/alt="[^"]*الشعار الدائري[^"]*"/, 'alt="Lo2ta Store logo"');
  h = swapAttrNames(h);
  fs.writeFileSync(f, h);
}

const DEPT_AR = { 'حريمي': 'women', 'رجالي': 'men', 'أطفال': 'kids', 'جمال وعطور': 'beauty', 'مجوهرات': 'jewelry' };
// Which department and type a founder page belongs to, read from its own category line. The
// replacement cards below come from the same type first, then the same department, so the row
// still looks like the page it sits on instead of being filled at random.
function pageScope(html) {
  const m = html.match(/<div class="cat"[^>]*>([\s\S]*?)<\/div>/);
  if (!m) return { dept: null, type: null };
  const txt = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const parts = txt.split('/').map((x) => (x || '').trim());
  const dept = DEPT_AR[parts[0]] || null;
  const t = dept && parts[1] ? (catOf(dept)?.types || []).find((x) => x.title === parts[1]) : null;
  return { dept, type: t ? t.slug : null };
}
// ---- founder pages: copied through exactly as verified -------------------
// They are not regenerated from a template: their bodies, titles, categories and the
// exact-vs-search button split were checked signed out on 13 Dec and must not drift.
{
  let n = 0, cards = 0, pagesTouched = 0, fillers = 0, shortPages = 0;
  const TARGET = 8;
  const gone = new Set([...OOS, ...BLOCKED, ...PRICE_OUT, ...BELOW_FLOOR]);
  const CARD = /<article class="pc" data-card="([A-Z0-9]{10})"[^>]*>.*?<\/article>/gs;
  for (const e of FOUNDER) {
    const src = path.join(ROOT, 'founder/pages', e.asin + '.html');
    if (!fs.existsSync(src)) throw new Error('founder page missing: ' + src);
    fs.mkdirSync(path.join(ROOT, 'dist/p'), { recursive: true });
    // One exception to the copy, and it is not a rewrite: a card inside the page that points
    // at a product which has left the catalogue (out of stock or blocked) is removed, exactly
    // as the catalogue drops that product. The rest of the page is untouched, and the card
    // comes back by itself the moment the ASIN leaves data/out-of-stock.txt again.
    let body = fs.readFileSync(src, 'utf8');
    // An out-of-stock founder entry keeps its page and says why, exactly like a catalogue page.
    if (fState(e.asin) === 'out-of-stock') {
      const banner = `<div class="wrap"><div class="oosbox" data-oos="${esc(e.asin)}"><b>مش متاح حاليًا على أمازون</b><span>أمازون مش بيعرض المنتج ده للبيع دلوقتي، فشلناه من الأقسام والبحث لحد ما يرجع. صفحته باقية هنا عشان أي لينك قديم يوصل لحاجة مفهومة.</span></div></div>`;
      body = body.replace(/(<body[^>]*>)/, '$1' + banner);
    }
    // A "soon" founder entry keeps its page too, but the page's own buy button comes off:
    // the listing is not one the shop can send a visitor to right now (owner decision, 30 Dec).
    if (fState(e.asin) === 'soon') {
      const soonBox = `<div class="wrap"><div class="oosbox" data-soon="${esc(e.asin)}"><b>قريبًا</b><span>سعر المنتج على أمازون اتغيّر عن اللي بنشتغل بيه، فشلنا زرار الشراء لحد ما يرجع. صفحته باقية هنا عشان أي لينك قديم يوصل لحاجة مفهومة.</span></div></div>`;
      body = body.replace(/(<body[^>]*>)/, '$1' + soonBox);
      body = body.replace(/<a class="cta" href="https:\/\/www\.amazon[^"]*"[^>]*>[\s\S]*?<\/a>/,
        `<span class="soon" data-soon-cta="${esc(e.asin)}">قريبًا</span>`);
    }
    let dropped = 0;
    body = body.replace(CARD, (m, asin) => {
      if (!gone.has(asin)) return m;
      dropped++;
      return '';
    });
    if (dropped) { cards += dropped; pagesTouched++; }
    // The page keeps its design of eight cards: whatever was removed is replaced from the
    // catalogue under the same rules (nothing out of stock, nothing at 1000 EGP or more).
    let cardCount = (body.match(/<article class="pc"/g) || []).length;
    if (cardCount < TARGET) {
      const present = new Set([...body.matchAll(/data-card="([A-Z0-9]{10})"/g)].map((x) => x[1]));
      present.add(e.asin);
      const scope = pageScope(body);
      const pool = products.filter((p) => !present.has(p.asin));
      const sameType = scope.type ? pool.filter((p) => p.type === scope.type) : [];
      const sameDept = scope.dept ? pool.filter((p) => p.dept === scope.dept && p.type !== scope.type) : [];
      const fill = [...sameType, ...sameDept].slice(0, TARGET - cardCount);
      if (fill.length) {
        const add = fill.map((p) => card(p)).join('');
        const cut = body.lastIndexOf('</article>') + '</article>'.length;
        body = body.slice(0, cut) + add + body.slice(cut);
        cardCount += fill.length;
        fillers += fill.length;
      }
      if (cardCount < TARGET) shortPages++;
    }
    // Same Product markup the generated product pages carry (no offers, no price, no
    // availability), so every catalogue entry answers a search engine the same way. The
    // founder body itself is untouched: this is one script tag before </head>.
    if (!body.includes('application/ld+json') && body.includes('</head>')) {
      // Same rules as the generated pages: absolute url, no aggregateRating, and a brand only
      // when the product's own listing states one.
      const ld = { '@context': 'https://schema.org', '@type': 'Product', name: e.t, sku: e.asin,
        url: ORIGIN + '/p/' + e.asin + '.html' };
      if (BRANDS[e.asin]) ld.brand = { '@type': 'Brand', name: BRANDS[e.asin] };
      if (e.img) ld.image = [ORIGIN + '/' + String(e.img).replace(/^\/+/, '')];
      body = body.replace('</head>', '<script type="application/ld+json">' + JSON.stringify(ld) + '</script></head>');
    }
    fs.writeFileSync(path.join(ROOT, 'dist/p', e.asin + '.html'), body);
    out.push('p/' + e.asin + '.html');
    n++;
  }
  if (n) console.log(`founder: ${n} pages copied verbatim`);
  if (cards) console.log(`founder: ${cards} card(s) removed on ${pagesTouched} page(s) because the product left the catalogue`);
  if (fillers) console.log(`founder: ${fillers} card(s) filled back from the catalogue to keep ${TARGET} per page`);
  if (shortPages) console.log(`founder: WARNING ${shortPages} page(s) short of ${TARGET} cards — the catalogue has nothing left to fill from`);
}

console.log(`built ${out.length} pages, ${products.length} products, ${liveDepts.length}/${depts.length} departments, tag=${TAG}, source=${env.source}, guard=ok`);


// ---- page titles, descriptions and brands ---------------------------------
// A search result cuts the title at about 60 characters, so the title is written to fit: the
// store suffix plus a product name that still says what the piece is. The full name stays in
// the H1 and on the page.
// A name cut for a title must never end mid-word, inside a bracket, or on a dangling
// connector: «…للنساء (عبوة من» reads as a mistake, not a short name. Cut at a natural
// boundary first (a bracket, a dash, a comma), then clean whatever is left hanging.
function fitName(name, room) {
  let t = String(name || '').trim().replace(/\s+/g, ' ');
  if (t.length <= room) return t;
  const cuts = [];
  for (const mark of [' (', ' — ', ' - ', '، ', ' | ']) {
    const i = t.lastIndexOf(mark, room);
    if (i > 12) cuts.push(i);
  }
  let cut = cuts.length ? Math.max(...cuts) : -1;
  if (cut < 0) {
    const sp = t.lastIndexOf(' ', room);
    cut = sp > 12 ? sp : room;
  }
  t = t.slice(0, cut);
  const open = t.lastIndexOf('(');
  if (open > 0 && t.indexOf(')', open) === -1) t = t.slice(0, open);
  t = t.replace(/[\s—،,\-–|]+$/g, '');
  t = t.replace(/\s+(?:من|في|على|مع|إلى|الى|عن|أو|او|و|ب|ل|ال)$/u, '');
  return t.replace(/[\s—،,\-–|]+$/g, '');
}
// Owner decision (30 Dec 2026): the title tag carries the product's whole name, exactly like the
// h1. Cutting the name to fit 60 characters left 161 pages with a half name in the tab and in
// search results; the name wins over the length.
// Owner rule (30 Dec 2026): a name under 60 characters goes into the title whole; a longer one
// is cut at the last whole word before 60 and the brand follows, so Google never cuts a word in
// half in a result. The h1 always carries the whole name.
function titleName(name, max) {
  const s = String(name || '').trim().replace(/\s+/g, ' ');
  if (s.length < max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  const kept = sp > max * 0.5 ? cut.slice(0, sp) : cut;
  return kept.replace(/[\s—،,\-–|]+$/g, '');
}
// The description is written from the row's own facts - its name, its type and its department -
// so every product has its own, 70 to 160 characters, and none of them is a stock line. It
// never states a price and never claims availability.
// The stars are computed from the rating, and the empty ones are drawn in a muted colour:
// a gold ★ and a gold ☆ side by side read as five stars, which is a claim the product has
// not made (owner report, 30 Dec 2026).
function starMarkup(rating) {
  // floor, never round: 4.5 filled five stars would claim a 5 the product does not have;
  // the exact number sits next to the stars anyway.
  const full = Math.max(0, Math.min(5, Math.floor(rating)));
  return `<span class="st">${'★'.repeat(full)}</span>` + (full < 5 ? `<span class="st off">${'☆'.repeat(5 - full)}</span>` : '');
}
function productDesc(p) {
  const t = typeOf(p.dept, p.type);
  const c = catOf(p.dept);
  const tail = ' صور المنتج وتفاصيله على لقطة ستور.';
  const name = String(p.titleAr || '').trim().replace(/\s+/g, ' ');
  let mid = '';
  if (t && c) mid = ' — ' + t.title + ' من ' + c.title + '.';
  else if (t) mid = ' — ' + t.title + '.';
  let s = name + mid;
  if ((s + tail).length < 70) s += ' قطعة مختارة من الكتالوج.';
  s += tail;
  if (s.length > 160) {
    const keep = 160 - (mid + tail).length;
    if (keep > 30) s = name.slice(0, keep).replace(/[\s،,\-]+$/, '') + mid + tail;
  }
  if (s.length > 160) s = s.slice(0, 157).replace(/[\s،,\-]+$/, '') + '…';
  if (s.length < 70) s = s + ' قطعة مختارة من الكتالوج على لقطة ستور.';
  return s;
}
function productDescEn(p, given) {
  const name = String(given || p.titleEn || p.titleAr || '').trim().replace(/\s+/g, ' ');
  let s = name + ' — photos, sizes and the full details on Lo2ta Store.';
  if (s.length < 70) s = name + ' — a pick from the Lo2ta Store catalogue, with photos, sizes and the full details.';
  if (s.length > 160) s = s.slice(0, 157).replace(/[\s,\-]+$/, '') + '…';
  return s;
}

// ---- structured data + sitemap dates -------------------------------------
// Product markup carries the facts a search engine needs to understand the page.
// It deliberately has no offers, no price and no availability: the site never states a
// price, and availability changes on Amazon's side minute by minute.
function productLd(p) {
  const img = imgOf(p);
  const obj = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.titleAr,
    description: productDesc(p),
    sku: p.asin,
    url: ORIGIN + '/p/' + p.asin + '.html',
  };
  // Owner rule (28 Dec 2026): a rating is only ever marked up when it is a rating of THIS
  // page, given by visitors here and shown on the page. The number we read on the listing is
  // Amazon's; republishing it as ours is a false claim about the page. Until the site collects
  // its own ratings there is no aggregateRating at all - not a smaller one, none.
  // Brand: only the brand the product actually carries. A product whose listing does not
  // establish one carries no brand rather than the store's own name.
  const brand = BRANDS[p.asin];
  if (brand) obj.brand = { '@type': 'Brand', name: brand };
  if (img) obj.image = [img.startsWith('http') ? img : ORIGIN + '/' + img.replace(/^\/+/, '')];
  return '<script type="application/ld+json">' + JSON.stringify(obj) + '</script>';
}
function siteLd() {
  const logo = ORIGIN + '/assets/' + (fs.existsSync(path.join(ROOT, 'assets/logo.png')) ? 'logo.png' : 'icon.png');
  return '<script type="application/ld+json">' + JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: cfg.brand.nameAr, alternateName: cfg.brand.nameEn, url: site + '/', inLanguage: 'ar' },
      { '@type': 'Organization', name: cfg.brand.nameAr, url: site + '/', logo, sameAs: (cfg.socials || []).filter(Boolean) },
    ],
  }) + '</script>';
}
// A page's lastmod is the last commit that touched the source it is generated from, so the
// date means something. Falls back to the build day only when git history is unavailable.
const GIT_DAY = (() => { try { return execSync('git log -1 --format=%cs', { cwd: ROOT }).toString().trim(); } catch (e) { return new Date().toISOString().slice(0, 10); } })();
const _lm = new Map();
function lastmod(srcPath) {
  if (_lm.has(srcPath)) return _lm.get(srcPath);
  let d = '';
  try { d = execSync('git log -1 --format=%cs -- ' + JSON.stringify(srcPath), { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { d = ''; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) d = GIT_DAY;
  _lm.set(srcPath, d);
  return d;
}
function pageSource(f) {
  if (/^p\/f\d+\.html$/.test(f)) return 'founder/pages/' + f.slice(2);
  if (/^p\/.+\.html$/.test(f)) return 'data/products.csv';
  if (/^a\//.test(f)) return 'data/articles.json';
  if (/^e\//.test(f)) return 'data/edits.json';
  return 'build.mjs';
}

// ---- redirects for pages that used to exist ---------------------------------
// Owner instruction, 26 Dec 2026: a product page that has left the site but still gets
// visits gets a redirect to the right shelf instead of a 404. The stub carries no product
// content, no rating, no price and no JSON-LD, it is noindex and it is never listed in the
// sitemap: it only sends the visitor and the crawler to a real page.
const REDIRECTS = Object.assign({}, cfg.redirects || {});
// Every blocked ASIN (held for a wrong photo or name, below the rating floor, or pulled by hand)
// joins the redirect map. Its shelf is its own department when that department page exists,
// otherwise the home page. A product that comes back live is in `products`, and a live page is
// written before this point, so it is skipped here and keeps its real page.
const deptByAsin = new Map(allRows.map((p) => [p.asin, p.dept]));
const liveAsins = new Set(products.map((p) => p.asin));
for (const asin of BLOCKED) {
  if (liveAsins.has(asin) || REDIRECTS[asin]) continue;
  const d = deptByAsin.get(asin);
  REDIRECTS[asin] = (d && fs.existsSync(path.join(ROOT, 'dist/c', d + '.html'))) ? 'c/' + d + '.html' : 'index.html';
}
let redirects = 0;
// A product that was published on a channel keeps a way in even after it leaves the site:
// every ASIN in the channel log with no live page redirects to its shelf, so no post lands on
// a 404 (owner instruction, 30 Dec 2026). CHANNEL_ONLY holds an ASIN that a post links to but
// that never entered the catalogue, so it has no shelf and goes to the home page.
const CHANNEL_PUBLISHED = (() => { try { return read('data/channel-published.json') || {}; } catch (e) { return {}; } })();
const CHANNEL_ONLY = ['B0HKN28CC2'];
for (const asin of [...Object.keys(CHANNEL_PUBLISHED), ...CHANNEL_ONLY]) {
  if (liveAsins.has(asin) || REDIRECTS[asin]) continue;
  const d = deptByAsin.get(asin);
  REDIRECTS[asin] = (d && fs.existsSync(path.join(ROOT, 'dist/c', d + '.html'))) ? 'c/' + d + '.html' : 'index.html';
}
for (const [asin, target] of Object.entries(REDIRECTS)) {
  const dest = String(target).replace(/^\/+/, '');
  if (!fs.existsSync(path.join(ROOT, 'dist', dest))) {
    console.warn('redirect: ' + asin + ' -> ' + dest + ' does not exist, skipped');
    continue;
  }
  const stub = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, follow">
<title>الصفحة اتنقلت — لقطة ستور</title>
<script data-goatcounter="https://lo2ta.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
<link rel="canonical" href="${ORIGIN}/${dest}">
<meta http-equiv="refresh" content="0; url=/${dest}">
<script>location.replace('/${dest}');</script>
</head><body style="font-family:system-ui,-apple-system,Segoe UI,Arial;padding:48px 20px;text-align:center;color:#2b2b2b">
<p>المنتج ده مش على الموقع دلوقتي.</p>
<p><a href="/${dest}" style="color:#8a6d3b">شوف القسم</a></p>
</body></html>\n`;
  fs.mkdirSync(path.join(ROOT, 'dist/p'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'dist/p/' + asin + '.html'), stub);
  redirects += 1;
}
if (redirects) console.log('redirects: ' + redirects + ' page(s) that left the site now point at a shelf');

// ---- /go/<code>: one counted hop to Amazon -------------------------------
// Owner instruction (31 Dec 2026): every code gets /go/<code>, which redirects to that
// product's tagged Amazon page. GitHub Pages is static, so the hop is a zero-second refresh
// plus location.replace; the GoatCounter path is pinned to /go/<code> so the dashboard counts
// clicks per code, which is what the publishing decisions need. These pages are noindex and
// never enter the sitemap: they are a door, not a page.
let goPages = 0;
for (const p of products) {
  const asin = p.asin;
  const code = CODE_OF[asin];
  if (!code) continue;
  const url = amazon(asin);
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>لقطة ستور</title>
<script>window.goatcounter={no_onload:true,path:'/go/${code}'}</script>
<script data-goatcounter="https://lo2ta.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
<script>
(function(){
  var url = ${JSON.stringify(url)};
  var went = false;
  function go(){ if (went) return; went = true; location.replace(url); }
  function hop(){
    try { window.goatcounter.count({path:'/go/${code}', event:true, callback:go}); } catch (e) {}
    setTimeout(go, 700);
  }
  if (document.readyState === 'complete') hop(); else window.addEventListener('load', hop);
})();
</script>
</head><body style="font-family:system-ui,Arial;padding:40px;text-align:center">
<p>بنوديك على أمازون…</p><p><a href="${esc(url)}" rel="nofollow sponsored noopener">اضغط هنا لو ماوصلتش</a></p>
</body></html>\n`;
  const dir = path.join(ROOT, 'dist/go/' + code);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  goPages += 1;
}
if (goPages) console.log('go links: ' + goPages + ' counted hops to Amazon');
// Owner rule, 31 Dec 2026 and 1 Jan 2027: a code printed in an old post must never land on
// "page not found", and it must not be a dead end either. A retired code gets a rescue page:
// what happened, then eight live products from the same shelf with their own codes, a search box
// and the way back to the department. One page serves every retired code; it is noindex.
{
  const deptOf = new Map(allRows.map((r) => [r.asin, r.dept]));
  const byDept = new Map();
  for (const p of products) {
    if (!CODE_OF[p.asin]) continue;
    if (!byDept.has(p.dept)) byDept.set(p.dept, []);
    byDept.get(p.dept).push(p);
  }
  const ALL_LIVE = products.filter((p) => CODE_OF[p.asin]);
  const esc2 = (x) => String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cardFor = (p) => {
    const img = (SCENE_CATALOG.has(p.asin) ? sceneFp(p.asin) : imgOf(p));
    return `<a class="rc" href="${u('p/' + p.asin + '.html')}"><span class="rcimg"><img src="${esc2(img)}" alt="${esc2(p.titleAr)}" loading="lazy" width="200" height="250"></span><span class="rct">${esc2(p.titleAr)}</span><span class="rcc">كود ${esc2(CODE_OF[p.asin])}</span></a>`;
  };
  let retiredPages = 0;
  for (const [asin, code] of Object.entries(CODES.retired || {})) {
    const dept = deptOf.get(asin);
    const deptEntry = dept && liveDepts.find((d) => (d.maps || [d.slug]).includes(dept));
    const deptPage = deptEntry && fs.existsSync(path.join(ROOT, 'dist/c/' + deptEntry.slug + '.html')) ? u('c/' + deptEntry.slug + '.html') : '';
    const shelf = deptPage || u('index.html');
    // eight live products from the same shelf, then the rest of the catalogue if that shelf is thin
    const same = (dept && byDept.get(dept)) || [];
    const picks = [];
    for (const p of same) { if (picks.length >= 8) break; if (p.asin !== asin) picks.push(p); }
    for (const p of ALL_LIVE) { if (picks.length >= 8) break; if (p.asin !== asin && !picks.includes(p)) picks.push(p); }
    const cards = picks.map(cardFor).join('');
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>المنتج مش متاح حاليًا — لقطة ستور</title>
<style>
body{font-family:system-ui,Arial;background:#0b1020;color:#f2f5ff;margin:0;padding:36px 18px 60px}
.wrap{max-width:960px;margin:0 auto;text-align:center}
h1{font-size:22px;margin:0 0 12px}p{color:#b9c2d8;line-height:1.9;margin:0 0 18px}
a.btn{display:inline-block;margin:6px;padding:12px 20px;border-radius:12px;background:#f0b429;color:#0b1020;text-decoration:none;font-weight:700}
a.alt{background:transparent;color:#f0b429;border:1px solid #f0b429}
form.s{display:flex;gap:8px;max-width:420px;margin:14px auto 26px}
form.s input{flex:1;padding:12px 14px;border-radius:12px;border:1px solid #2a3350;background:#121a2f;color:#f2f5ff}
form.s button{padding:12px 18px;border-radius:12px;border:0;background:#f0b429;color:#0b1020;font-weight:700}
h2{font-size:16px;color:#f0b429;margin:26px 0 12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.rc{display:block;background:#121a2f;border:1px solid #222c47;border-radius:14px;padding:8px;text-decoration:none;color:#f2f5ff}
.rcimg{display:block;background:#fff;border-radius:10px;overflow:hidden;aspect-ratio:4/5}
.rcimg img{width:100%;height:100%;object-fit:contain}
.rct{display:block;font-size:12px;line-height:1.6;margin:8px 0 6px;min-height:38px}
.rcc{display:inline-block;font-size:11px;background:#f0b429;color:#0b1020;border-radius:999px;padding:3px 9px;font-weight:700}
</style>
</head><body><div class="wrap">
<h1>المنتج ده مش متاح حاليًا</h1>
<p>الكود ده كان لمنتج مش معروض في المتجر دلوقتي.<br>بس عندنا حاجات تانية زيها متاحة — اختار من تحت أو ابحث.</p>
<a class="btn" href="${shelf}">شوف القسم كله</a>
<a class="btn alt" href="${u('index.html')}">الرئيسية</a>
<form class="s" action="${u('search.html')}" method="get" role="search"><input type="search" name="q" placeholder="ابحث عن منتج…" aria-label="بحث"><button type="submit">ابحث</button></form>
<h2>منتجات متاحة من نفس القسم</h2>
<div class="grid">${cards}</div>
</div></body></html>
`;
    const dir = path.join(ROOT, 'dist/go/' + code);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    retiredPages += 1;
  }
  if (retiredPages) console.log('go links: ' + retiredPages + ' retired code(s) land on the rescue page');
}


// An unknown /go/<code> lands on 404.html: it says what actually happened rather than
// "page not found", so a printed code from an old post still reads as a shop answer.
{
  const f404 = path.join(ROOT, 'dist/404.html');
  if (fs.existsSync(f404)) {
    const js = `<script>(function(){var m=location.pathname.match(/^\\/go\\/([^\\/]+)/);if(!m)return;var h=document.querySelector('h1.ptitle');var s=document.querySelector('p.psub');if(h)h.textContent='المنتج ده مش متاح حاليًا';if(s)s.textContent='الكود ده كان لمنتج مش معروض في المتجر دلوقتي. تقدر تكمّل من الأقسام تحت أو تبحث.';})();</script>`;
    let h = fs.readFileSync(f404, 'utf8');
    if (!h.includes('المنتج ده مش متاح حاليًا')) {
      h = h.replace('</body>', js + '</body>');
      fs.writeFileSync(f404, h);
      console.log('404: an unknown /go/ code says the product is not available');
    }
  }
}

// ---- sitemap + robots (written after staging so every page is listed) ----
const blockedPage = new RegExp('^(en/)?p/(' + [...BLOCKED].join('|') + ')\\.html$');
// saved.html and search.html are tools, not pages: both are noindex and neither belongs in a
// sitemap. The founder product pages are real pages and belong in it even though the build
// copies them from their pack instead of writing them from the catalogue.
// A founder page whose product left the shelves is kept for old links but is not a page the
// shop offers, so it does not belong in the sitemap (owner rule, 31 Dec 2026).
const offShelfFounder = new RegExp('^(en/)?p/(' + FOUNDER.filter((e) => fState(e.asin) === 'out-of-stock').map((e) => e.asin).join('|') + ')\\.html$');
const UTILITY = new Set(['saved.html', 'search.html', 'en/saved.html', 'en/search.html']);
const founderPages = FOUNDER.filter((e) => fState(e.asin) !== 'out-of-stock')
  .map((e) => 'p/' + e.asin + '.html').filter((f) => fs.existsSync(path.join(ROOT, 'dist', f)));
const allFiles = [...new Set([...out, ...founderPages])];
// Owner rule, 31 Dec 2026: a page the catalogue does not carry must not be in the sitemap.
// Every unlisted page - an out-of-stock product, a leftover, a notice - carries noindex, so the
// sitemap is built from the pages that are actually indexable and nothing else.
const isIndexable = (f) => { try { const h = fs.readFileSync(path.join(ROOT, 'dist', f), 'utf8'); return !/<meta name="robots"[^>]*noindex/i.test(h); } catch (e) { return false; } };
const urls = allFiles.filter((f) => f.endsWith('.html') && !/^en\/?404\.html$/.test(f) && f !== '404.html' && !UTILITY.has(f) && !blockedPage.test(f) && !offShelfFounder.test(f) && isIndexable(f)).sort().map((f) => `  <url><loc>${esc(ORIGIN + '/' + f)}</loc><lastmod>${lastmod(pageSource(f))}</lastmod></url>`).join('\n');
fs.writeFileSync(path.join(ROOT, 'dist/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`);
// A one-line sitemap index over the sitemap itself. Search Console has refused the urlset with
// "Couldn't fetch" since 28 Dec while the file answers 200 to Googlebot, so there is a second,
// much smaller file to submit: an index is what Google is most used to reading here.
fs.writeFileSync(path.join(ROOT, 'dist/sitemap-index.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <sitemap><loc>${ORIGIN}/sitemap.xml</loc></sitemap>\n</sitemapindex>`);

// ---- SEO audit, printed with every build ---------------------------------
// Owner decision (28 Dec 2026): the same checks the external audit tool makes, run inside the
// build so every publish prints them. Warnings only: this never fails a build.
{
  const problems = { title: [], desc: [], h1: [], canon: [], rating: [], alt: [] };
  const locs = urls.match(/<loc>[^<]+<\/loc>/g) || [];
  for (const loc of locs) {
    const u = loc.replace(/<\/?loc>/g, '');
    const rel = u.replace(ORIGIN + '/', '');
    const f = path.join(ROOT, 'dist', rel);
    if (!fs.existsSync(f) || !f.endsWith('.html')) continue;
    const h = fs.readFileSync(f, 'utf8');
    const t = (h.match(/<title>([\s\S]*?)<\/title>/) || [, ''])[1];
    const d = (h.match(/<meta name="description" content="([^"]*)"/) || [, ''])[1];
    if (t.length < 10 || t.length > 60) problems.title.push(rel + ' (' + t.length + ')');
    if (d.length < 70 || d.length > 160) problems.desc.push(rel + ' (' + d.length + ')');
    const h1 = (h.match(/<h1[\s\S]*?<\/h1>/g) || []).length;
    if (h1 !== 1) problems.h1.push(rel + ' (' + h1 + ')');
    const c = (h.match(/<link rel="canonical" href="([^"]*)"/) || [, ''])[1];
    if (!c.startsWith('http')) problems.canon.push(rel);
    if (h.includes('aggregateRating')) problems.rating.push(rel);
    // an empty alt="" is a deliberate decorative image; a missing alt attribute is not
    const imgs = h.match(/<img[^>]*>/g) || [];
    const noalt = imgs.filter((i) => !/\salt=/.test(i)).length;
    if (noalt) problems.alt.push(rel + ' (' + noalt + ')');
  }
  const total = Object.values(problems).reduce((n, a) => n + a.length, 0);
  console.log('seo audit: ' + locs.length + ' urls in the sitemap, ' + total + ' warning(s)');
  for (const [k, list] of Object.entries(problems)) {
    if (!list.length) continue;
    console.log('  ' + k + ': ' + list.length + ' -> ' + list.slice(0, 5).join(', ') + (list.length > 5 ? ' …' : ''));
  }
}

fs.writeFileSync(path.join(ROOT, 'dist/robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
console.log(`sitemap: ${urls ? urls.split('\n').length : 0} urls`);

// ---- publish guard -------------------------------------------------------
// Fixture data must never reach a public URL. deploy.yml checks this file too.
const blockPath = path.join(ROOT, 'dist', 'PUBLISH_BLOCKED.txt');
if (!PUBLISHABLE.has(env.source)) {
  fs.writeFileSync(blockPath, `BLOCKED: envelope source=${env.source}.\nSynthetic or generated catalogue data must never be published.\nOnly source=live (API fetch) or a reviewed source=snapshot may ship.\n`);
  if (process.env.LO2TA_ALLOW_FIXTURE_PUBLISH) {
    console.error('REFUSED: LO2TA_ALLOW_FIXTURE_PUBLISH cannot override the fixture publish guard.');
    process.exit(1);
  }
  console.log(`publish guard: source=${env.source} is synthetic -> dist/PUBLISH_BLOCKED.txt written, deploy will refuse`);
} else {
  if (fs.existsSync(blockPath)) fs.unlinkSync(blockPath);
  console.log(`publish guard: source=${env.source} -> publish allowed`);
}
