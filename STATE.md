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
