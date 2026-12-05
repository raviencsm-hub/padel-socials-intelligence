"""Builds report/index.html from AUDIT_REPORT.md (page for reading; the Markdown stays the source)."""
import re, os, markdown
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
for s in ['legacy-confirm-d06-offline-rest-refused','legacy-confirm-d05-before-double-tap','legacy-confirm-d05-after-double-tap','legacy-confirm-d03-player-page-viewport','legacy-confirm-d04-second-correction-same-set']:
    im = Image.open(f'{root}/app/screenshots/{s}.png').convert('RGB'); w, h = im.size
    im = im.resize((600, int(h * 600 / w)), Image.LANCZOS)
    if im.size[1] > 1500: im = im.crop((0, 0, 600, 1500))
    im.save(f'{here}/img/{s}.jpg', quality=82)
md = open(f'{root}/AUDIT_REPORT.md', encoding='utf-8').read()
title, rest = md.split('\n', 1)
html = markdown.markdown(rest, extensions=['tables'])
html = html.replace('src="report/img/', 'src="img/')
html = re.sub(r'<table>', '<div class="tw"><table>', html).replace('</table>', '</table></div>')
def fig(m):
    alt, src = m.group(1), m.group(2)
    kind = 'chart' if src.endswith('.png') else 'shot'
    return f'<figure class="{kind}"><img src="{src}" alt="{alt}" loading="lazy"><figcaption>{alt}</figcaption></figure>'
html = re.sub(r'<p><img alt="([^"]*)" src="([^"]*)"\s*/?></p>', fig, html)
html = re.sub(r'((?:<figure class="shot">.*?</figure>\s*)+)', r'<div class="shots">\1</div>', html, flags=re.S)
for p in ['P0', 'P1', 'P2', 'P3']:
    html = re.sub(rf'<h3>{p}:', f'<h3><span class="pri {p.lower()}">{p}</span>', html)
page = open(f'{here}/template.html', encoding='utf-8').read().replace('{{BODY}}', html)
open(f'{here}/index.html', 'w', encoding='utf-8').write(page)
print(len(page), html.count('<figure'), html.count('<table'))
