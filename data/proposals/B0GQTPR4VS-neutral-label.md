# B0GQTPR4VS — neutral kids label (proposal, staged, not applied)

Status: staged proposal only. Nothing applied to the live source, nothing published, and the
item keeps its page. Held until the operator verifies two things: that the Amazon link opens,
and that the item identity on the sheet matches the product in the photo.

## Why
The item is a two-piece set: a short-sleeve top with a wide-leg trouser, both black with pink
bows. Its catalogue row currently carries the type "dresses", so its page reads
أطفال / فساتين, which is wrong for a set. Reclassifying it as a t-shirt would be wrong too: it
is a complete set, not a top.

## The proposed change
1. `data/categories.json` — add one type to the kids department: slug `sets`, title `أطقم`.
   The word is not invented: the same catalogue already uses أطقم as a category for five of the
   recovered founder products (their own pages carry it in their category line).
2. `data/products.csv` — one cell on the B0GQTPR4VS row: type `dresses` becomes `sets`. Same
   row, same position, no other cell touched. No title change, no link change, no removal.
3. `founder/pages/f25, f26, f34, f35` — the breadcrumb gains the type segment, because those four
   recovered kids pages already carry أطقم in their own category line and the crumb rule adds a
   type segment only when the type exists in the catalogue. Without this the site would be
   inconsistent about the same word.

Result: the page reads الرئيسية / أطفال / أطقم, the heading and photo stay exactly as they are.

## What it costs to ship
A local build of this change stages 29 files, because a new type also appears as a filter chip
and changes related-product lists: the kids category page and the fashion department page in both
languages, products.html in both languages, data/catalog.json, this item's page in both languages,
the related-product pages that list it, and the four founder crumbs above.

That is outside the daily rotation's allowlist, so the rotation would refuse it and the daily job
would abort rather than publish it. It needs its own reviewed deploy.

## Still owed before it can ship
- The operator confirms the Amazon link opens (I will not open an Amazon link).
- The operator confirms the item identity on the sheet row matches the photo and the English name.
- The operator approves the Arabic label أطقم for this item, or supplies his own word. The words
  are his.
- The sheet row stays marked as not ready until all three are done. No sheet edit is proposed here.
