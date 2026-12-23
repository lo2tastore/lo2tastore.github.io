#!/usr/bin/env python3
"""Pull live prices for Lo2ta Store from the Amazon Creators API.

Credentials come from the environment, never from the repo:
  CREATORS_CREDENTIAL_ID, CREATORS_CREDENTIAL_SECRET
  CREATORS_VERSION   default 3.2 (EU, LWA token endpoint api.amazon.co.uk)
Optional:
  PARTNER_TAG        default lo2tastore11-21
  MARKETPLACE        default www.amazon.eg
  OUT_DIR            default <repo>/data

Writes:
  data/prices.json  {asin: {amount, listPrice, currency, updatedAt}}  <- read by the site
  data/feed.json    same plus title, image, availability              <- audit trail

Rules this respects:
  * 10 ASINs per request, 1 request per second
  * nothing is written unless at least one price came back, so a failed
    run can never blank the live prices
  * a listing that is not in stock is dropped from prices.json
"""

import json
import os
import pathlib
import sys
import time
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
SDK = pathlib.Path(__file__).resolve().parent / "creatorsapi-python-sdk"
sys.path.insert(0, str(SDK))

from creatorsapi_python_sdk.api_client import ApiClient          # noqa: E402
from creatorsapi_python_sdk.api.default_api import DefaultApi     # noqa: E402
from creatorsapi_python_sdk.exceptions import ApiException        # noqa: E402
from creatorsapi_python_sdk.models.get_items_request_content import (  # noqa: E402
    GetItemsRequestContent,
)

PARTNER_TAG = os.environ.get("PARTNER_TAG", "lo2tastore11-21")
MARKETPLACE = os.environ.get("MARKETPLACE", "www.amazon.eg")
VERSION = os.environ.get("CREATORS_VERSION", "3.2")
OUT_DIR = pathlib.Path(os.environ.get("OUT_DIR", ROOT / "data"))
BATCH = 10          # API maximum
SLEEP = 1.1         # 1 TPS limit

RESOURCES = [
    "itemInfo.title",
    "images.primary.large",
    "offersV2.listings.price",
    "offersV2.listings.availability",
    "offersV2.listings.condition",
]


def asins_from_catalog():
    cat = json.loads((ROOT / "data" / "products.json").read_text(encoding="utf-8"))
    rows = cat if isinstance(cat, list) else cat.get("products", [])
    cfg = json.loads((ROOT / "site.config.json").read_text(encoding="utf-8"))
    blocked = set(cfg.get("blockedAsins") or [])
    return [r["asin"] for r in rows if r.get("asin") and r["asin"] not in blocked]


def money(d):
    """{'amount': 123.0, 'currency': 'EGP'} or a bare number -> float."""
    if isinstance(d, dict):
        for key in ("amount", "value"):
            if d.get(key) is not None:
                try:
                    return float(d[key])
                except (TypeError, ValueError):
                    return None
    elif isinstance(d, (int, float)):
        return float(d)
    return None


def dig(node, key):
    """First value found under `key` anywhere in a nested dict/list."""
    if isinstance(node, dict):
        if key in node:
            return node[key]
        for value in node.values():
            found = dig(value, key)
            if found is not None:
                return found
    elif isinstance(node, list):
        for value in node:
            found = dig(value, key)
            if found is not None:
                return found
    return None


def best_listing(listings):
    """Buy Box listing when one is flagged, else the cheapest in-stock offer."""
    if not isinstance(listings, list):
        return None
    usable = []
    for listing in listings:
        if not isinstance(listing, dict):
            continue
        availability = listing.get("availability") or {}
        kind = str(availability.get("type", "")).upper()
        if kind and kind not in ("IN_STOCK", "AVAILABLE", "IN_STOCK_AND_AVAILABLE"):
            continue
        amount = money((listing.get("price") or {}).get("money"))
        if amount is None:
            continue
        usable.append((amount, listing))
    if not usable:
        return None
    buy_box = [pair for pair in usable if pair[1].get("isBuyBoxWinner") is True]
    if buy_box:
        return buy_box[0][1]
    usable.sort(key=lambda pair: pair[0])
    return usable[0][1]


def main():
    cred_id = os.environ.get("CREATORS_CREDENTIAL_ID", "").strip()
    cred_secret = os.environ.get("CREATORS_CREDENTIAL_SECRET", "").strip()
    if not cred_id or not cred_secret:
        print("missing CREATORS_CREDENTIAL_ID / CREATORS_CREDENTIAL_SECRET", file=sys.stderr)
        return 2

    asins = asins_from_catalog()
    if not asins:
        print("no ASINs in data/products.json", file=sys.stderr)
        return 2

    api = DefaultApi(
        ApiClient(
            credential_id=cred_id,
            credential_secret=cred_secret,
            version=VERSION,
        )
    )

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    prices, feed, errors = {}, {}, []

    for start in range(0, len(asins), BATCH):
        batch = asins[start:start + BATCH]
        request = GetItemsRequestContent(
            partner_tag=PARTNER_TAG,
            item_ids=batch,
            resources=RESOURCES,
        )
        try:
            response = api.get_items(
                x_marketplace=MARKETPLACE,
                get_items_request_content=request,
            )
        except ApiException as exc:
            errors.append(f"batch {start // BATCH + 1}: {exc.status} {exc.reason}")
            time.sleep(SLEEP)
            continue
        except Exception as exc:  # network, auth, anything else
            errors.append(f"batch {start // BATCH + 1}: {type(exc).__name__}: {exc}")
            time.sleep(SLEEP)
            continue

        payload = response.to_dict() if hasattr(response, "to_dict") else response
        items = dig(payload, "items") or []
        for item in items:
            asin = item.get("asin")
            if not asin:
                continue
            listing = best_listing((item.get("offersV2") or {}).get("listings"))
            title = dig(item.get("itemInfo") or {}, "displayValue")
            image = dig(item.get("images") or {}, "url")
            if listing is None:
                feed[asin] = {"title": title, "image": image, "availability": "out_of_stock",
                              "updatedAt": now}
                continue
            amount = money((listing.get("price") or {}).get("money"))
            basis = dig(listing, "savingBasis")
            list_price = money(dig(basis, "money")) if basis else None
            if list_price is not None and list_price <= amount:
                list_price = None
            prices[asin] = {
                "amount": round(amount, 2),
                "listPrice": round(list_price, 2) if list_price else None,
                "currency": dig((listing.get("price") or {}).get("money"), "currency") or "EGP",
                "updatedAt": now,
            }
            feed[asin] = {
                "title": title,
                "image": image,
                "amount": prices[asin]["amount"],
                "listPrice": prices[asin]["listPrice"],
                "availability": "in_stock",
                "updatedAt": now,
            }
        time.sleep(SLEEP)

    print(f"priced {len(prices)} of {len(asins)} ASINs, {len(errors)} batch errors")
    for line in errors:
        print("  " + line, file=sys.stderr)

    if not prices:
        print("no prices returned; leaving data/prices.json untouched", file=sys.stderr)
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "prices.json").write_text(
        json.dumps(prices, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (OUT_DIR / "feed.json").write_text(
        json.dumps(feed, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT_DIR / 'prices.json'} and {OUT_DIR / 'feed.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
