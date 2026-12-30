# قواعد النشر — لقطة ستور

مرجع قواعد البناء والنشر. أي قاعدة هنا لازم تكون منفّذة في `build.mjs` أو في سكربت، مش كلام بس.

## السعر
- **ممنوع أي سعر** على أي صفحة: لا رقم، ولا عملة، ولا سطر توافر، ولا `offers`/`price`/`availability` في JSON-LD.
- **ممنوع أي منتج بـ ١٠٠٠ جنيه أو أكتر على الموقع** (٢٤ ديسمبر ٢٠٢٦).
- من ٢٥ ديسمبر: المنتج اللي سعره الحالي **مش مقروء** يفضل على الموقع، **إلا** لو آخر سعر معروف له ≥ ١٠٠٠.
  القائمة في `data/price-excluded.txt`، وآخر سعر معروف لكل ASIN في `data/price-history.json`.

## التقييم
- **٣٫٥ = أرضية نشر.** أي منتج تقييمه أقل من ٣٫٥ يتشال من الموقع تلقائيًا (`RATING_FLOOR` في `build.mjs`)، قديم أو جديد.
- **٣ تقييمات = أرضية نشر كمان.** أي منتج عدد تقييماته أقل من ٣ بيتشال (`REVIEWS_FLOOR`)، حتى لو تقييمه عالي.
- المنتج اللي تحت الأرضية بيتعامل زي المحجوب: مفيش مدخل في الكتالوج، مفيش لينك في الـsitemap، مفيش كارد،
  ولينك `/p/` بيعرض صفحة التنبيه. السبب بيتسجل في `data/rating-blocked.json` في كل بناء.
- `catalog.json` بيحمل `rating` و`reviews` لكل منتج، و`null` لو مش معروفين — ممنوع رقم مخترع.

### محجوبون بأسمائهم — قرار المالك 26 ديسمبر ٢٠٢٦
دول منتجات اتقرر إنها تفضل بره، مش عشان صورة أو سعر، عشان التقييم. **محدش يرجعهم للكتالوج ولا ينشر لهم فيلم من غير قرار جديد من المالك.**
- **B0HNH7T7NX** (بنطلون شتوي مبطن للنساء) — تقييم ٢٫٨ من ٨. وكان أنجح فيلم على يوتيوب (٥٩٧ مشاهدة) — والمشاهدات مش مبيعات.
- **B0H2HQFHV6** (فستان بيزيك) — تقييم ٤٫٥ بس من ٢ تقييم، تحت أرضية الـ٣ تقييمات.
- الصور `_11` و`_45` بتاعتهم موجودة على الديسك بالحجم الكامل، لكن وجود الصورة مش سبب للنشر.
- **١٠ تقييمات = شرط اختيار منتج جديد.** في مسار الاختيار عند وكيل التصدير والإنتاج، **مش** في البناء —
  تطبيقه على الكتالوج الموجود هيقلبه. الفرق مقصود: الأرضية جودة، والحد الأدنى للعدد عيّنة.
- التقييم بيتقرا من **ويدجت الصفحة الحية**، مش من خلية شيت، وبيتسجل في `data/ratings.json`.
- **كل منتج لازم يتقرا**: التغطية بتتقاس في `data/rating-unknown.json` (بيولّدها `tools/rating_coverage.py`)،
  دفعات ٤٠ منتج في اليوم كتير عليها. المنتج اللي لسه متقراش بياخد `rating: null` و`reviews: 0` صريحين
  في `catalog.json`، وبيتسجل في القايمة — مش بيفضل فاضي. الأرضية بتحكم على اللي معاه تقييم بس؛
  غير كده الكتالوج كله هيقع يوم ما أرضية التقييمات تتحط.
- القراءة بيعملها شخص على الصفحة الحية. مفيش أداة آلية في الريبو بتفتح صفحة أمازون (قاعدة ٢٤ ديسمبر).
- التقييم بيظهر **بالرقم وعدد التقييمات مع بعض**، و`aggregateRating` في الماركب بس لما النجوم ظاهرة على الصفحة.

## اللون
- منتج عنوانه بيقول لون والصور بتوضح لون تاني = **خارج**، مهما كان كويس.

## التوافر
- التوافر من عمود W في الشيت أو من قراءة حية يبعتها المالك. «مش مقروء» = مجهول، مش «غير متاح».
- قراءتين متعارضتين = المنتج يتحجز بره، ويتسجل override بتاريخ التعارض في `data/availability-overrides.json`.

## الصور والكلام
- الصور محلية بس (`assets/scenes`)، ممنوع CDN أمازون.
- كلام المالك هو الأساس: تتغيّر التنسيقات مش الكلمات، والصفة اللي الصورة تناقضها تتشال مش تتبدّل.

## أمازون والتاج
- **التاج `lo2tastore11-21` للناس بس.** ممنوع أي أداة آلية تفتح لينك أمازون، أو تحمل التاج وتقدر تعمل request.
  `tools/amazon_guard.py` بيفشّل البناء لو النمط ده رجع، وبيتشغّل في `.ci/run.sh` قبل البناء.
- كل تعديل كود أو تصميم: PR → merge → dispatch لـ`daily-build` → تأكيد حي بـcache-buster.

## الصفحات المحجوبة
- `site.config.json` → `blockedAsins`: الصفحة بترجع ٢٠٠ بشكل تنبيه، بدون JSON-LD، بدون تقييم، ومش في الـsitemap ولا الكتالوج.

## A product's status lives in two places, and they must match (27 Dec 2026)

`data/products.csv` carries a `status` column at the end, and it mirrors column O of the
catalogue sheet verbatim. The sheet is the source of truth for a product's production state;
the repo row is a copy so a code reader sees the same word a sheet reader does.

When a status changes, change the sheet first, then the same row in the CSV. If the sheet and
the site disagree about whether a page exists, the sheet is wrong and gets fixed, not the site
- unless the site itself is the one that broke, and then it is reported.

Three products on the site (B0FT6T529V, B0F7CTFQD3, B0HTFYD69W) had no sheet row on
27 Dec 2026; their CSV status says the page is on the site and the sheet still needs the row.

## A photo must match the title before a page goes live (27 Dec 2026)

Eight live pages were showing a different colour, or a different item, than their title said.
That is the failure the colour rule names, and it had reached the site because the check lived
only in someone's head. It is now a build step: `tools/photo_gate.py`.

- The record lives in `data/photo-check.json`, one entry per ASIN: `verdict` (ok | mismatch),
  the `checked` date, and a `note` saying what was compared. A scene row in `data/scenes.json`
  with both `review` and `checked` filled is the older form of the same record.
- A product still in the catalogue with a recorded `mismatch` fails the build.
- A product with no record at all is listed as a warning with the count, so the gap shrinks.
- Every new product gets its entry in the same change that adds its page.

A photo that does not show what the title says can sell someone the wrong thing, which costs
more than a missing product.

## The card shows the whole item (27 Dec 2026)

Five new cards went live cut: connectors trimmed, a scale display sliced off, backpack straps
gone, and one lamp card carrying the listing's five inset panels. The cause was mechanical -
the picks rail draws a card image into a 4:5 box with `object-fit: cover`, so a square photo
lost 20% top and bottom - and the fix is mechanical too.

- `.dpick .dpimg img` uses `contain`, never `cover`.
- Every card image is built on the card aspect itself: 960x1200 (4:5), white background, the
  whole item inside, at least 8% margin on every side. `tools/card_frame.py` does it.
- A source photo that carries extra panels (insets, thumbnails, a second angle) is cropped to
  the product before framing. Nothing else from the listing appears inside the card.
- The card is judged by eye on the final file, not by a check that passed: a test cannot see a
  crop.
- The same rule covers the share card (`tools/sharecards.py`): it fits the whole photo inside the
  600x600 frame on white with a 5% margin, never centre-crops. A tall bottle lost its cap and
  base to a square crop on 27 Dec 2026, which is why this is written down.

## The card shows the whole item (27 Dec 2026)

Five new cards went live cut: connectors trimmed, a scale display sliced off, backpack straps
gone, and one lamp card carrying the listing's five inset panels. The cause was mechanical -
the picks rail draws a card image into a 4:5 box with `object-fit: cover`, so a square photo
lost 20% top and bottom - and the fix is mechanical too.

- `.dpick .dpimg img` uses `contain`, never `cover`.
- Every card image is built on the card aspect itself: 960x1200 (4:5), white background, the
  whole item inside, at least 8% margin on every side. `tools/card_frame.py` does it.
- A source photo that carries extra panels (insets, thumbnails, a second angle) is cropped to
  the product before framing. Nothing else from the listing appears inside the card.
- The card is judged by eye on the final file, not by a check that passed: a test cannot see a
  crop.
- The same rule covers the share card (`tools/sharecards.py`): it fits the whole photo inside the
  600x600 frame on white with a 5% margin, never centre-crops. A tall bottle lost its cap and
  base to a square crop on 27 Dec 2026, which is why this is written down.

## Two sheet rows for one product (30 Dec 2026)

The catalogue sheet has carried two rows for the same ASIN: a staging row typed when the
product was picked (no site code yet) and the row that later got its code. The owner's sheet
is never edited by a script - his decision on 30 Dec - so the fix sits in the reader:
`tools/sheet_dedupe.py` keeps one row per ASIN, the last row that carries a code wins (the
code is what the product page and the search box are keyed on), and when no row has a code
the last row wins. Every ignored row is printed with its sheet row number, so the duplicate
stays visible. `tools/import_sheet.py` and `tools/sheet_sync.py` both read through it, so a
duplicate row cannot become a second page or a second reel.

The status column O still mirrors into `data/products.csv` (see the section above): 63 rows
were resynced from the sheet on 30 Dec, because the CSV still said «جاهز» for products the
sheet had already marked «مستثنى — سعر» or «مستثنى — تقييم».

## The sheet is the source for a product's state (30 Dec 2026)

Column O in the catalogue sheet is the truth about where a product stands, and the site
follows it. When the sheet and the site disagree, the sheet is corrected first - unless the
page itself is what broke, and then the page is fixed and the sheet is told.

Three rows were corrected in the sheet on 30 Dec, all three because the sheet was the one
that was wrong: B0HBNZDPM3 (its newest row said «جديد — مستني فيلم» while the product is live),
B0FVVPBF2C (column O said «غير متاح» while column W said «متاح» and the page is live), and
B0DP5FVCHR (a note said the page was broken; the live page is fine). All three now read
«جاهز — الصفحة على الموقع».

## Publishing goes through one script, never by hand (30 Dec 2026)

The site is published by `publish.sh` (in the agent workspace, not in this repo): it syncs the
repo to a local copy, builds, runs the gates, pushes the difference to `gh-pages`, and then
checks the changed pages on the live site byte for byte before it calls the publish done.

- **No manual rsync, no manual commit on `gh-pages`.** On 30 Dec a hand-run `rsync --delete`
  without the `.nojekyll` exclusion deleted that file from the branch, which is what turns the
  Pages build into a Jekyll build. The script's own `touch` had been covering it; the manual
  command was not.
- **One publish at a time.** The script takes a lock. Three pushes inside one minute got three
  Pages builds cancelled in a row, and the Pages API reports a cancelled build as
  «Page build failed.» - which reads like a failure and is not one.
- **A publish is not done until the live page is checked.** The script compares the changed
  pages and the home page against the built files, retries once, and fails loudly if they do
  not match.
- **Every catalogue product must have a page** before anything is pushed; the script fails if
  one is missing.
