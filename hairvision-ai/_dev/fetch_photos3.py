#!/usr/bin/env python3
"""Targeted second pass for the styles the first pool could not satisfy."""
import json, os, re, sys, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "_cand3")
UA = "HairVisionBuild/1.0 (hairstyle catalog; contact: local)"
CELL_W, CELL_H = 240, 310
PER = 10

TARGETS = [
    ("hs_021", ["pompadour", "quiff,hair", "mensquiff", "hairwax"],
               ["pompadour hairstyle", "quiff haircut men", "men's hairstyle pompadour"]),
    ("hs_057", ["curtainbangs", "hairfringe", "bangshair", "sidebangs"],
               ["curtain bangs hairstyle", "fringe hairstyle woman", "bangs haircut"]),
    ("hs_010", ["buzzcut,man", "shavedhead,man", "clippercuthair", "crewcut,man"],
               ["buzz cut hairstyle", "crew cut haircut", "shaved head man"]),
]


def get(u, binary=False, timeout=30):
    req = urllib.request.Request(u, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read() if binary else r.read().decode("utf-8", "replace")


def commons(q, n=10):
    p = {"action": "query", "generator": "search", "gsrsearch": q, "gsrnamespace": "6",
         "gsrlimit": str(n), "prop": "imageinfo", "iiprop": "url|size|extmetadata",
         "iiurlwidth": "900", "format": "json"}
    try:
        d = json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(p)))
    except Exception as e:
        print("  commons fail", q, e, file=sys.stderr)
        return []
    out = []
    for _, v in ((d.get("query") or {}).get("pages") or {}).items():
        ii = (v.get("imageinfo") or [{}])[0]
        if not ii.get("thumburl") or not re.search(r"\.(jpg|jpeg|png)$", ii.get("thumburl", ""), re.I):
            continue
        if (ii.get("width") or 0) < 500:
            continue
        em = ii.get("extmetadata") or {}
        out.append({"src": ii["thumburl"], "title": v.get("title"),
                    "license": (em.get("LicenseShortName") or {}).get("value") or "",
                    "author": re.sub("<[^>]+>", "", (em.get("Artist") or {}).get("value") or "")[:60],
                    "source": ii.get("descriptionurl"), "via": "commons"})
    return out


def flickr(tag, n=10):
    u = ("https://api.flickr.com/services/feeds/photos_public.gne?format=json&nojsoncallback=1&tags="
         + urllib.parse.quote(tag))
    try:
        items = json.loads(get(u))["items"]
    except Exception as e:
        print("  flickr fail", tag, e, file=sys.stderr)
        return []
    out = []
    for it in items[:n]:
        m = it.get("media", {}).get("m", "")
        if not m:
            continue
        out.append({"src": re.sub(r"_m\.jpg$", "_b.jpg", m), "title": it.get("title"),
                    "license": "Flickr (owner copyright)",
                    "author": (it.get("author") or "").replace("nobody@flickr.com", ""),
                    "source": it.get("link"), "via": "flickr:" + tag})
    return out


def download(url, path):
    try:
        raw = get(url, binary=True, timeout=35)
        with open(path, "wb") as f:
            f.write(raw)
        im = Image.open(path); im.load()
        if im.width < 420 or im.height < 420:
            os.remove(path); return False
        return True
    except Exception:
        if os.path.exists(path):
            os.remove(path)
        return False


meta = {}
os.makedirs(OUT, exist_ok=True)
for sid, ftags, cqs in TARGETS:
    print("==", sid)
    d = os.path.join(OUT, sid)
    os.makedirs(d, exist_ok=True)
    for f in os.listdir(d):
        os.remove(os.path.join(d, f))
    pool, seen = [], set()
    for t in ftags:
        pool += flickr(t)
    for q in cqs:
        pool += commons(q)
    meta[sid] = []
    n = 0
    for c in pool:
        if n >= PER:
            break
        if c["src"] in seen:
            continue
        seen.add(c["src"])
        path = os.path.join(d, "%d.jpg" % n)
        if not download(c["src"], path):
            continue
        c["idx"] = n
        c["file"] = os.path.relpath(path, ROOT).replace("\\", "/")
        meta[sid].append(c)
        n += 1
    print("   candidates:", n)

rows, cols = len(TARGETS), PER
sheet = Image.new("RGB", (cols * CELL_W, rows * CELL_H), (22, 22, 26))
dr = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("arial.ttf", 15)
except Exception:
    font = ImageFont.load_default()
for r, (sid, _, _) in enumerate(TARGETS):
    for c in range(cols):
        x, y = c * CELL_W, r * CELL_H
        cand = [m for m in meta[sid] if m["idx"] == c]
        if not cand:
            continue
        try:
            im = Image.open(os.path.join(ROOT, cand[0]["file"])).convert("RGB")
        except Exception:
            continue
        s = max(CELL_W / im.width, CELL_H / im.height)
        im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
        l, t = (im.width - CELL_W) // 2, (im.height - CELL_H) // 2
        im = im.crop((l, t, l + CELL_W, t + CELL_H))
        sheet.paste(im, (x, y))
        dr.rectangle([x, y, x + 104, y + 22], fill=(0, 0, 0))
        dr.text((x + 5, y + 3), "%s #%d" % (sid[-3:], c), fill=(255, 255, 255), font=font)
sheet.save(os.path.join(OUT, "sheet.jpg"), quality=87)
with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, ensure_ascii=False, indent=1)
print("total:", sum(len(v) for v in meta.values()), "->", os.path.join(OUT, "sheet.jpg"))
