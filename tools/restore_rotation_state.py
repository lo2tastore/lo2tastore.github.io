#!/usr/bin/env python3
"""Restore the rotation state published by the previous build.

The workflow publishes data/rotation-state.json to gh-pages as _state/rotation-state.json
(main cannot take a workflow push: every push there needs an approving review). At the start
of the next run .ci/run.sh fetches that file and hands it here, so rotate.py sees the last
day that actually ran instead of the committed seed.

Usage: python3 tools/restore_rotation_state.py /tmp/rotation-state.published.json
Fails quietly (exit 0, keeps the committed state) when the file is missing or unusable.
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
TARGET = ROOT / 'data/rotation-state.json'


def main():
    if len(sys.argv) < 2:
        print('restore_rotation_state: no path given; keeping the committed state')
        return 0
    src = pathlib.Path(sys.argv[1])
    if not src.is_file():
        print('restore_rotation_state: %s not found; keeping the committed state' % src)
        return 0
    try:
        data = json.loads(src.read_text(encoding='utf-8'))
    except (ValueError, OSError) as exc:
        print('restore_rotation_state: %s is not valid JSON (%s); keeping the committed state' % (src, exc))
        return 0
    if not isinstance(data, dict) or 'last_run' not in data:
        print('restore_rotation_state: %s has no last_run; keeping the committed state' % src)
        return 0
    TARGET.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
    print('rotation state restored from the published build: last_run=%s, %d recent asins'
          % (data.get('last_run'), len(data.get('recent') or [])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
