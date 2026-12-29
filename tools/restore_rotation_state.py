#!/usr/bin/env python3
"""Restore the rotation output published by the previous build.

The workflow cannot commit to main (every push there needs an approving review), so the
rotation output is published with the site instead: .ci/run.sh copies data/rotation-state.json,
data/featured.json and data/picks.json into dist/_state/, and at the start of the next run it
fetches those three files back and hands the folder to this script.

Restoring all three, not just the state, keeps a second run on the same day faithful: rotate.py
skips a day it already ran, and without the published picks that skip would rebuild the home
page from an older committed list.

Usage: python3 tools/restore_rotation_state.py /tmp/rotation-state
Fails quietly (exit 0, keeps whatever the repo has) when a file is missing or unusable.
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
NAMES = ('rotation-state', 'featured', 'picks')


def valid(name, value):
    # Each published file has its own shape: rotation-state and featured are objects
    # ({last_run, recent} and {asins}), picks is an object holding the lists. Checking for a
    # bare list rejected featured and picks every time, so the repo copy always won and the
    # published rotation was never restored.
    if name == 'rotation-state':
        return isinstance(value, dict) and 'last_run' in value
    if name == 'featured':
        return isinstance(value, dict) and isinstance(value.get('asins'), list) and len(value['asins']) > 0
    if name == 'picks':
        return isinstance(value, dict) and isinstance(value.get('lists'), list) and len(value['lists']) > 0
    return isinstance(value, list) and len(value) > 0


def main():
    if len(sys.argv) < 2:
        print('restore_rotation_state: no folder given; keeping the committed rotation files')
        return 0
    src = pathlib.Path(sys.argv[1])
    restored, kept = [], []
    for name in NAMES:
        fp = src / (name + '.json')
        if not fp.is_file():
            kept.append(name)
            continue
        try:
            value = json.loads(fp.read_text(encoding='utf-8'))
        except (ValueError, OSError):
            kept.append(name)
            continue
        if not valid(name, value):
            kept.append(name)
            continue
        (DATA / (name + '.json')).write_text(json.dumps(value, ensure_ascii=False, indent=1), encoding='utf-8')
        restored.append(name)
    print('restore_rotation_state: restored %s; kept from the repo %s'
          % (restored or 'nothing', kept or 'nothing'))
    if 'rotation-state' in restored:
        st = json.loads((DATA / 'rotation-state.json').read_text(encoding='utf-8'))
        print('restore_rotation_state: last_run=%s, %d recent asins'
              % (st.get('last_run'), len(st.get('recent') or [])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
