#!/usr/bin/env python3
"""Inline dist-single build + runtime-fetched assets into one HTML file."""
import base64
import json
import os
import re

TS = os.path.expanduser('~/workspace/projects/circuitjs1-fork/ts')
DIST = os.path.join(TS, 'dist-single')
PUBLIC = os.path.join(TS, 'public')
OUT = os.path.expanduser('~/workspace/goals/circuitjs-mobile-version-trial-build/files/CircuitJS-手机版-中文.html')

with open(os.path.join(DIST, 'mobile.html'), encoding='utf-8') as f:
    html = f.read()

# --- collect runtime-fetched text assets ---
files = {}

def add(rel, path):
    with open(path, encoding='utf-8', errors='replace') as f:
        files[rel] = f.read()

add('setuplist.txt', os.path.join(PUBLIC, 'setuplist.txt'))
for name in ('locale_en.txt', 'locale_zh.txt', 'locale_zh-tw.txt'):
    add('locale/' + name, os.path.join(PUBLIC, 'locale', name))
circuits_dir = os.path.join(PUBLIC, 'circuits')
for root, _dirs, names in os.walk(circuits_dir):
    for n in names:
        p = os.path.join(root, n)
        rel = 'circuits/' + os.path.relpath(p, circuits_dir).replace(os.sep, '/')
        add(rel, p)

fetch_patch = """
<script>
(function () {
  var FILES = __FILES__;
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  function keyFor(url) {
    var u = String(url);
    var i = u.indexOf('circuits/');
    if (i >= 0) return u.slice(i);
    i = u.indexOf('locale/');
    if (i >= 0) return u.slice(i);
    if (u.endsWith('setuplist.txt')) return 'setuplist.txt';
    return null;
  }
  window.fetch = function (input, init) {
    var url = (typeof input === 'string') ? input : (input && input.url) || '';
    var key = keyFor(url);
    if (key && Object.prototype.hasOwnProperty.call(FILES, key)) {
      return Promise.resolve(new Response(FILES[key], {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      }));
    }
    if (origFetch) return origFetch(input, init);
    return Promise.reject(new Error('offline preview: no fetch for ' + url));
  };
})();
</script>
""".replace('__FILES__', json.dumps(files, ensure_ascii=False))

# --- inline CSS ---
css_name = re.search(r'href="\./circuitjs/([^"]+\.css)"', html).group(1)
with open(os.path.join(DIST, 'circuitjs', css_name), encoding='utf-8') as f:
    css = f.read()
# inline hborder.png referenced from CSS
hb = os.path.join(PUBLIC, 'images', 'hborder.png')
if os.path.exists(hb):
    b64 = base64.b64encode(open(hb, 'rb').read()).decode()
    css = css.replace('url(images/hborder.png)', 'url(data:image/png;base64,' + b64 + ')')
html = re.sub(r'<link rel="stylesheet"[^>]*>', '<style>\n' + css + '\n</style>', html)

# --- inline icon + manifest ---
icon_name = re.search(r'href="\./circuitjs/([^"]+\.png)"', html).group(1)
icon_b64 = base64.b64encode(open(os.path.join(DIST, 'circuitjs', icon_name), 'rb').read()).decode()
html = html.replace('./circuitjs/' + icon_name, 'data:image/png;base64,' + icon_b64)
man_name = re.search(r'href="\./circuitjs/([^"]+\.webmanifest)"', html).group(1)
man_b64 = base64.b64encode(open(os.path.join(DIST, 'circuitjs', man_name), 'rb').read()).decode()
html = html.replace('./circuitjs/' + man_name, 'data:application/manifest+json;base64,' + man_b64)

# --- inline JS (fetch patch must run first) ---
js_name = re.search(r'src="\./circuitjs/([^"]+\.js)"', html).group(1)
with open(os.path.join(DIST, 'circuitjs', js_name), encoding='utf-8') as f:
    js = f.read()
js = js.replace('</script>', '<\\/script>')
html = re.sub(r'<script type="module"[^>]*></script>',
              lambda m: fetch_patch + '<script type="module">\n' + js + '\n</script>', html)

with open(OUT, 'w', encoding='utf-8') as f:
    f.write(html)
print('written', OUT, os.path.getsize(OUT), 'bytes, embedded files:', len(files))
