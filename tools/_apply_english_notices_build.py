import io

p = 'build.mjs'
s = io.open(p, encoding='utf-8').read()

# 1. one constant for the Arabic disclosure: recorded in config, not rendered
anchor = "const STORE_URL = cfg.amazonStoreUrl"
i = s.index(anchor)
line_end = s.index('\n', i) + 1
inject = ("// The Arabic Associates disclosure stays recorded in site.config.json with the URL it\n"
          "// came from, but the owner chose the two English notices only on 21 Dec 2026, so it is\n"
          "// not rendered anywhere. Flip disclosureArRendered in the config to bring it back.\n"
          "const DISC_AR = cfg.disclosureArRendered === false ? '' : cfg.disclosureAr;\n"
          "const NOTICE_EN = cfg.disclosureEn;\n"
          "const NOTICE_TM = cfg.trademarkNoticeEn || '';\n"
          "const noticeBar = () => (NOTICE_EN || NOTICE_TM) ? `<div class=\"noticebar\"><div class=\"wrap nb-in\">"
          "${NOTICE_EN ? `<span class=\"nb-line\">${esc(NOTICE_EN)}</span>` : ''}"
          "${NOTICE_TM ? `<span class=\"nb-line\">${esc(NOTICE_TM)}</span>` : ''}"
          "</div></div>` : '';\n")
s = s[:line_end] + inject + s[line_end:]

# 2. every render site uses the constant
s = s.replace('${esc(cfg.disclosureAr)}', '${esc(DISC_AR)}')

# 3. the strip goes straight after <body>, above the header, on every generated page
old_body = 'data-source="${esc(env.source)}">`;\n}'
assert s.count(old_body) == 1
s = s.replace(old_body, 'data-source="${esc(env.source)}">${noticeBar()}`;\n}')

# 4. tidy the two sites where an empty Arabic paragraph would leave stray markup
s = s.replace('<div class="disc"><div>${esc(DISC_AR)} ${esc(cfg.priceStatementAr)}</div>',
              '<div class="disc"><div>${esc(DISC_AR)}${DISC_AR ? \' \' : \'\'}${esc(cfg.priceStatementAr)}</div>')
s = s.replace('<p>${esc(DISC_AR)}</p><p class="en" style="direction:ltr;text-align:right">${esc(cfg.disclosureEn)}</p>',
              '${DISC_AR ? `<p>${esc(DISC_AR)}</p>` : \'\'}<p class="en" style="direction:ltr;text-align:right">${esc(cfg.disclosureEn)}</p>')

io.open(p, 'w', encoding='utf-8').write(s)
print('build.mjs rewritten')
print('remaining raw disclosureAr renders:', s.count('${esc(cfg.disclosureAr)}'))
print('DISC_AR uses:', s.count('${esc(DISC_AR)}'))
