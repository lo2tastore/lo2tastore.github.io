#!/usr/bin/env python3
"""Line-by-line review gate for pull requests against the Lo2ta Store site."""
import json, re, subprocess, sys
REPO = 'lo2tastore/lo2tastore.github.io'
TAG = 'lo2tastore11-21'
PR = sys.argv[1]
TOKEN = json.load(open('/tmp/ghtok.json'))['access_token']

def api(path):
    out = subprocess.run(['curl','-s','-H','Authorization: token '+TOKEN,'-H','Accept: application/vnd.github+json','https://api.github.com'+path],capture_output=True,text=True).stdout
    return json.loads(out) if out.strip() else {}

def risk(path, status):
    p = path.lower()
    if p.endswith(('.mjs','.js','.html')) or 'workflows' in p: return 'HIGH'
    if status == 'added': return 'HIGH'
    return 'LOW'

pr = api('/repos/%s/pulls/%s' % (REPO, PR))
print('PR #%s: %s  (%s -> %s)  state=%s' % (PR, pr.get('title'), pr.get('head',{}).get('ref'), pr.get('base',{}).get('ref'), pr.get('state')))
files = api('/repos/%s/pulls/%s/files?per_page=100' % (REPO, PR))
high = [f for f in files if risk(f['filename'], f['status'])=='HIGH']
print('changed files: %d  |  need line-by-line review: %d' % (len(files), len(high)))
flags = []
ALLOW = ('amazon.eg','amazon.com','t.me','github.com','lo2tastore.github.io','googletagmanager.com','google-analytics.com','gc.zgo.at','wa.me','facebook.com','tiktok.com','youtube.com','instagram.com')
for f in files:
    name, patch = f['filename'], f.get('patch','')
    body = '\n'.join(l[1:] for l in patch.splitlines() if l.startswith('+') and not l.startswith('+++'))
    for m in re.finditer(r'https?://([^/"\'\s)]+)', body):
        host = m.group(1).lower()
        if not any(host.endswith(d) for d in ALLOW): flags.append('%s: new external host %s' % (name, host))
    if re.search(r'\b(eval|atob|btoa|new Function|document\.write)\b', body): flags.append('%s: dynamic code execution' % name)
    if '<script' in body and name.endswith(('.html','.js')): flags.append('%s: adds or changes a <script> block' % name)
    if re.search(r'fetch\(|XMLHttpRequest|sendBeacon', body): flags.append('%s: adds a network call' % name)
    if re.search(r'<form[^>]+action="https?://(?!lo2tastore)', body): flags.append('%s: form posts to an external host' % name)
    if name.endswith('.html'):
        for href in re.findall(r'href="(https?://[^"]*amazon[^"]*)"', body):
            if 'tag=' + TAG not in href: flags.append('%s: amazon link without our tag: %s' % (name, href[:80]))
        if re.search(r'media-amazon|mzstatic', body): flags.append('%s: amazon-hosted image' % name)
        if re.search(r'[\d\u0660-\u0669]{2,}\s*(?:\u062c\u0646\u064a\u0647|EGP)', body): flags.append('%s: a price figure' % name)
for f in files:
    cls = risk(f['filename'], f['status'])
    print('\n===== [%s] %s (%s, +%d/-%d) =====' % (cls, f['filename'], f['status'], f.get('additions',0), f.get('deletions',0)))
    print(f.get('patch','(no patch: binary or too large)') if cls=='HIGH' else '  (low risk: data or image change)')
print('\n===== AUTOMATED FLAGS: %d =====' % len(flags))
for x in flags: print('  ! ' + x)
if not flags: print('  none')
print('\nVERDICT: %s' % ('HIGH-risk files present - a person reads the diffs above before merging' if high else 'no code changes - content checks only'))
