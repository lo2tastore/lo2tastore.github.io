// Catalogue intake: one line per piece -> product page in both locales + card + department filter.
//   node tools/intake.mjs list.txt [--no-publish]
// Line: ASIN <sep> Arabic name <sep> image URL [<sep> English name] [<sep> dept/type]
// Separators: tab, " | ", or comma. Photos stay hotlinked from m.media-amazon.com, never copied.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const noPublish = args.includes('--no-publish');
if (!file) { console.error('usage: node tools/intake.mjs list.txt [--no-publish]'); process.exit(1); }

const split = (l) => l.split(/\t|\s\|\s|\|/).map((s) => s.trim()).filter((s) => s !== '');
const CSV = path.join(ROOT, 'data/products.csv');
const raw = fs.readFileSync(CSV, 'utf8').trim().split('\n');
const head = raw[0];
const rows = raw.slice(1).map((l) => {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < l.length; i++) { const c = l[i];
    if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === ',' && !q) { out.push(cur); cur = ''; } else cur += c; }
  out.push(cur); return out;
});
const have = new Set(rows.map((r) => r[0]));
const esc = (s) => /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
const imgId = (u) => { const m = String(u).match(/m\.media-amazon\.com\/images\/I\/([A-Za-z0-9+%_-]+?)(?:\._[^./]*)?\.jpg/); return m ? m[1] : ''; };
const DEPT = { // keyword -> department/type, first match wins
  'فستان': 'women/dresses', 'بنطلون': 'women/trousers', 'تيشيرت': 'women/blouses', 'بلوزة': 'women/blouses',
  'تونيك': 'women/blouses', 'قميص': 'women/blouses', 'سويشيرت': 'women/blouses', 'توب': 'women/blouses',
  'جاكيت': 'women/blouses', 'شنطة': 'women/bags', 'حذاء': 'women/shoes', 'سنيكرز': 'women/shoes', 'ساعة': 'women/watches',
};
const infer = (name) => { for (const k of Object.keys(DEPT)) if (name.includes(k)) return DEPT[k]; return 'women/blouses'; };

const added = [], skipped = [], needEnglish = [];
const BLOCKED = new Set((JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8')).blockedAsins) || []);
const cats = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/categories.json'), 'utf8'));
const i18nPath = path.join(ROOT, 'data/i18n.json');
const i18n = JSON.parse(fs.readFileSync(i18nPath, 'utf8'));
for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  const f = split(line);
  const asin = (f[0] || '').toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(asin)) { skipped.push(asin + ' (bad ASIN)'); continue; }
  if (have.has(asin)) { skipped.push(asin + ' (already in the catalogue)'); continue; }
  if (BLOCKED.has(asin)) { skipped.push(asin + ' (blocked ASIN)'); continue; }
  const nameAr = f[1] || '';
  const id = imgId(f[2] || '');
  if (!nameAr) { skipped.push(asin + ' (no name)'); continue; }
  if (!id) { skipped.push(asin + ' (image must be an m.media-amazon.com link)'); continue; }
  const dt = (f[4] && /^[a-z]+\/[a-z]+$/.test(f[4])) ? f[4] : infer(nameAr);
  const [dept, type] = dt.split('/');
  const nameEn = f[3] || '';
  if (!nameEn) needEnglish.push(asin + ' ' + nameAr);
  const copyAr = 'المقاسات والألوان والخامة معروضة على أمازون.';
  const copyEn = 'Sizes, colours and material are shown on Amazon.';
  rows.push([asin, dept, type, nameAr, nameEn || nameAr, copyAr, 'https://m.media-amazon.com/images/I/' + id + '._AC_SL600_.jpg',
    'https://www.amazon.eg/dp/' + asin + '?tag=' + JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8')).tag, '0']);
  have.add(asin);
  i18n[nameAr] = nameEn || nameAr;
  i18n[copyAr] = copyEn;
  added.push({ asin, dept, type, nameAr, nameEn });
  // a department type the site does not have yet gets its own filter, with both labels
  const c = cats.find((x) => x.slug === dept);
  if (c && !c.types.some((t) => t.slug === type)) {
    const label = { trousers: ['بنطلونات', 'Trousers'], blouses: ['بلوزات', 'Blouses'], dresses: ['فساتين', 'Dresses'],
      bags: ['شنط', 'Bags'], shoes: ['أحذية', 'Shoes'], watches: ['ساعات', 'Watches'], hats: ['قبعات', 'Hats'],
      gloves: ['قفازات وأوشحة', 'Gloves and scarves'], hoodies: ['هوديز', 'Hoodies'], pyjamas: ['بيجامات', 'Pyjamas'],
      knitwear: ['تريكو', 'Knitwear'], tees: ['تيشيرتات', 'T-Shirts'], shirts: ['قمصان', 'Shirts'] }[type] || [type, type];
    c.types.push({ slug: type, title: label[0], titleEn: label[1] });
    i18n[label[0]] = label[1];
  }
}
if (!added.length) { console.log('nothing added'); if (skipped.length) console.log(skipped.join('\n')); process.exit(0); }
fs.writeFileSync(CSV, [head, ...rows.map((r) => r.map(esc).join(','))].join('\n') + '\n');
fs.writeFileSync(path.join(ROOT, 'data/categories.json'), JSON.stringify(cats, null, 1));
fs.writeFileSync(i18nPath, JSON.stringify(i18n, null, 0));
console.log('added ' + added.length + ':');
for (const a of added) console.log('  ' + a.asin + '  ' + a.dept + '/' + a.type + '  ' + a.nameAr);
if (skipped.length) console.log('skipped:\n  ' + skipped.join('\n  '));
if (needEnglish.length) console.log('no English name yet (the English page will show the Arabic until one is added):\n  ' + needEnglish.join('\n  '));
if (!noPublish) {
  execFileSync('node', ['build.mjs'], { cwd: ROOT, stdio: 'inherit' });
  execFileSync('bash', ['tools/publish.sh'], { cwd: ROOT, stdio: 'inherit' });
}
