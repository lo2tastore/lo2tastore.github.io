# State notes for whoever works on this site next

## Reading Amazon prices without a browser (verified 30 Dec 2026)

`web_fetch` on an Amazon.eg `/dp/` URL returns the listing text, including the live price,
with no block and no sign-in. The cloud browser was refused by amazon.eg the same day, so
this is the route that works.

- Use the product's own link, tag and pinning intact:
  `https://www.amazon.eg/dp/<ASIN>?tag=lo2tastore11-21&psc=1&th=1`
- The price is the first `EGP <number>` in the text. The smaller `EGP` figures further down
  are delivery fees, not the price. A missing number means the page did not render a price.
- Five URLs per call is the limit, so a 30-product sweep is six calls.
- Checked this way on 30 Dec: the 14 products that carry a variant all read back the price we
  have on record.

## Availability sweep

30 products a day, in catalogue order, wrapping round; about nine days per full cycle. Any
change (price moved, product unavailable, default variant changed) goes to main the same day.
An unavailable product moves to `data/out-of-stock.txt` and comes back for a recheck a week
later.

## Where a product name comes from (owner decision, 30 Dec 2026)

The single source of truth for a product name is **the product page title on the site**
(`https://lo2tastore.github.io/p/<ASIN>.html`). Any agent that needs a name reads it there.

- `data/codes.json` holds no names at all: it is only `ASIN -> code` (491 codes, no duplicates,
  `next` is the next number to hand out). A wrong name cannot come from it.
- The build takes names from `data/products.csv` (`title_ar`, `title_en`, `copy_ar`); the sheet's
  C/D/E columns mirror those and are what people read.
- English one-liners live in `data/desc-en.json` and must be corrected whenever a name changes.
- Names are checked against the live Amazon page, never copied from memory or from an older file:
  on 30 Dec a sweep of all 305 pages with a product page found eight wrong names (sizes, piece
  counts, cable length, a colour), all corrected. Amazon's own title is not always usable either:
  B09236KC7N's title is literally "GAMES" while the page shows 150 wooden pieces.
- When the Amazon title and the photo disagree on colour, the photo wins (owner rule, 30 Dec).

## Studio scene images (30 Dec 2026)

Twenty 1600x1600 studio shots live in `assets/scenes/studio_<ASIN>.jpg`, with
`assets/scenes/studio-index.json` listing ASIN, name, category, file and absolute URL for each.
They are for posts and reels only: the product card keeps the Amazon photo (or the `<ASIN>_11.jpg`
scene), and no card, price or page is wired to a studio file. The publishing agent and the
telegram agent read the index at `https://lo2tastore.github.io/assets/scenes/studio-index.json`.
