# How to add products

`data/products.csv` is the catalogue. Fill it, run `node build.mjs`, done: the build
imports the CSV into `data/products.json` and `data/demo-images.json` before it
renders anything. There is no other step.

## Columns

| column | required | what goes in it |
| --- | --- | --- |
| `asin` | yes | the Amazon ASIN, 10 letters/digits |
| `category` | yes | `women`, `men`, `kids` or `beauty` |
| `type` | yes | one of that category's types: women `dresses/shoes/bags/watches`, men `shirts/tees/shoes`, kids `boys/girls`, beauty `skincare/fragrance` |
| `title_ar` | yes | the Arabic title shown on the card |
| `copy_ar` | yes | one line of Arabic copy for the product page |
| `title_en` | no | English title, used only by site search |
| `image` | no | an Amazon CDN image URL, `https://m.media-amazon.com/images/I/...`. Anything else is refused |
| `link` | no | the amazon.eg product link. Empty means the build writes it from the ASIN and the tag. If you paste one, it must point at the same ASIN and carry `lo2tastore11-21` |
| `featured` | no | `1` pins the product to the homepage rail |
| `amazon_title` | no | the seller's own Amazon title, word for word, kept as the reference copy for the row. It is never shown on a page: the card, the page and search use `title_ar` and `title_en`. |

## Rules the import enforces

- A row with a bad ASIN, an unknown category, a type that does not belong to that
  category, a missing Arabic title or copy, a non-Amazon image URL, a link to another
  ASIN or a link carrying somebody else's tag stops the build with the line number.
  Nothing is written when any row fails.
- Prices and ratings are never typed here. They only ever come from the Amazon API
  feed, and the build refuses to publish while that feed is the fixture.

## Export the CSV back out of the JSON

    node tools/import_products.mjs --export

## When a code may be printed

Owner rule, 1 Jan 2027: a code goes into a video, a caption or any other content **only after the
product is live on the site and its price and rating pass the gates**. A code written before that
is a code that lands on "the product is not available now", which is worse than no code at all.
The same rule for the sheet: a row is marked ready only when its page answers 200 and its code
answers with a hop to Amazon.

## Where a size, a colour or a sleeve length may come from

Owner rule, 1 Jan 2027: a title that states a size, a colour or a sleeve type takes it from
`Product information` or from the photo - never from the seller's own title, which is often
wrong or belongs to another variant. When neither can confirm it, the title states none of it:
a title without a size is better than a title with a size nobody is sure of.
