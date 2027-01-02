#!/usr/bin/env python3
"""Pull candidate hairstyle photos from the keyless Flickr public feed and build a contact sheet."""
import json, os, re, sys, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "_cand")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
CELL_W, CELL_H = 250, 320
PER = 6

STYLES = [
    ("hs_001", ["skinfade", "fade,haircut"]),
    ("hs_041", ["bob,haircut", "bobcut"]),
    ("hs_021", ["quiff", "pompadour"]),
    ("hs_057", ["bangs", "fringe,hair"]),
    ("hs_002", ["fadehaircut", "taper,haircut"]),
    ("hs_043", ["longbob", "lob,haircut"]),
    ("hs_010", ["buzzcut", "buzz,haircut"]),
    ("hs_051", ["butterflycut", "longlayers"]),
]


def get(u, binary=False, timeout=30):
    req = urllib.request.Request(u, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
    return data if binary else data.decode("utf-8", "replace")


def feed(tag):
    u = ("https://api.flickr.com/services/feeds/photos_public.gne?format=json&nojsoncallback=1&tags="
         + urllib.parse.quote(tag))
    try:
        return json.loads(get(u))["items"]
    except Exception as e:
        print("  feed fail", tag, e, file=sys.stderr)
        return []


def big(url):
    # _m (500) -> _b (1024); fall back to the original size
    m = re.match(r"(.*)_m\.jpg$", url)
    return m.group(1) + "_b.jpg" if m else url


meta = {}
os.makedirs(OUT, exist_ok=True)

for sid, tags in STYLES:
    print("==", sid, tags)
    d = os.path.join(OUT, sid)
    os.makedirs(d, exist_ok=True)
    for f in os.listdir(d):
        os.remove(os.path.join(d, f))
    seen, picked = set(), []
    for t in tags:
        for it in feed(t):
            if len(picked) >= PER:
                break
            src = big(it.get("media", {}).get("m", ""))
            pid = it.get("link", "")
            if not src or pid in seen:
                continue
            seen.add(pid)
            picked.append((t, it, src))
    meta[sid] = []
    n = 0
    for t, it, src in picked:
        if n >= PER:
            break
        path = os.path.join(d, "%d.jpg" % n)
        try:
            raw = get(src, binary=True)
            with open(path, "wb") as f:
                f.write(raw)
            im = Image.open(path)
            im.load()
            if im.width < 380 or im.height < 380:
                os.remove(path)
                continue
        except Exception:
            if os.path.exists(path):
                os.remove(path)
            continue
        meta[sid].append({
            "idx": n, "file": os.path.relpath(path, ROOT).replace("\\", "/"),
            "title": it.get("title"), "tags": t,
            "author": (it.get("author") or "").replace("nobody@flickr.com", ""),
            "license": "Flickr public feed (owner retains copyright — verify before shipping)",
            "source": it.get("link"), "src": src,
        })
        n += 1
    print("   candidates:", n)

rows, cols = len(STYLES), PER
sheet = Image.new("RGB", (cols * CELL_W, rows * CELL_H), (24, 24, 28))
dr = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("arial.ttf", 15)
except Exception:
    font = ImageFont.load_default()

for r, (sid, tags) in enumerate(STYLES):
    for c in range(cols):
        x, y = c * CELL_W, r * CELL_H
        cand = [m for m in meta[sid] if m["idx"] == c]
        if not cand:
            dr.text((x + 8, y + 8), "-", fill=(120, 120, 130), font=font)
            continue
        try:
            im = Image.open(os.path.join(ROOT, cand[0]["file"])).convert("RGB")
        except Exception:
            continue
        scale = max(CELL_W / im.width, CELL_H / im.height)
        im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
        im = im.crop(((im.width - CELL_W) // 2, (im.height - CELL_H) // 2,
                      (im.width - CELL_W) // 2 + CELL_W, (im.height - CELL_H) // 2 + CELL_H))
        sheet.paste(im, (x, y))
        dr.rectangle([x, y, x + 96, y + 22], fill=(0, 0, 0))
        dr.text((x + 5, y + 3), "%s #%d" % (sid, c), fill=(255, 255, 255), font=font)

sheet.save(os.path.join(OUT, "sheet.jpg"), quality=88)
with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, ensure_ascii=False, indent=1)
print("total:", sum(len(v) for v in meta.values()))
print("sheet:", os.path.join(OUT, "sheet.jpg"))
