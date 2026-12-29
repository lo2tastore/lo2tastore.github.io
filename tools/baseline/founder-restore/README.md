# Founder-page baseline pack

`p/` holds the verified founder pages (`f04`, `f07`, `f27`, `f33`, `f35`, `f40`) as they were
checked signed out on 13 Dec 2026. `tools/regress.py` compares each built page against both its
source in `founder/pages/` and this pack, so a founder page cannot drift without someone
noticing.

**Change log for this pack.** A change is recorded here only when the page really changed, never
to make a failing check pass:

- 2026-12-29: the product-code chip moved to the approved badge (white disc, black ring, Latin
  numeral) and its hint now names `lo2tastore.github.io/pages`. Owner decision: a visitor must
  not see two different codes on the same site, and the chip is the store's own element, not the
  copied copy. Only the chip line changed; the page copy, cards, titles and button split are
  untouched. Source and pack were updated together in one change.
