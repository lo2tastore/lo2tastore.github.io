#!/usr/bin/env python3
"""DISABLED — no automated Amazon read.

This script used to pull live prices and availability from the Amazon Creators API and
write data/prices.json. The owner stopped automated Amazon reads on 26 Dec 2026, after the
click-data incident: availability now comes only from the sheet (column W) and no price is
published on the site at all.

The file stays in the repo as a record of what was there. It refuses to run, nothing in the
build or the daily sync calls it, and re-enabling it needs the owner's explicit instruction.
"""
import sys


def main():
    print('creators_fetch: DISABLED - no automated Amazon read. '
          'Availability comes from the sheet; no price is published.')
    return 3


if __name__ == '__main__':
    sys.exit(main())
