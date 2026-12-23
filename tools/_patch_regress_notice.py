import io

p = 'tools/regress.py'
s = io.open(p, encoding='utf-8').read()

# normalize the notice strip on both sides of the founder comparison
old = "    got = got.replace(NEW_DISC, '<DISC/>')\n    base = base.replace(PACK_DISC, '<DISC/>')\n"
assert s.count(old) == 1
s = s.replace(old, old + "    got = NOTICE_RE.sub('', got)\n    base = NOTICE_RE.sub('', base)\n")

anchor = "PACK_DISC = "
i = s.index(anchor)
s = s[:i] + "NOTICE_RE = re.compile(r'<div class=\"noticebar\">.*?</div></div>', re.S)\n" + s[i:]

# a drift guard: the strip must be on the home page with both sentences
old_guard = "notes.append('brand line and storefront link: %s'"
assert old_guard in s
add = ("if 'class=\"noticebar\"' not in home_html or 'As an Amazon Associate I earn from qualifying purchases.' not in home_html or 'trademarks of Amazon.com, Inc. or its affiliates.' not in home_html:\n"
       "    fails.append('the notices strip is missing from the home page (Associates disclosure + trademark)')\n")
s = s.replace(old_guard, add + old_guard)

io.open(p, 'w', encoding='utf-8').write(s)
print('regress patched')
