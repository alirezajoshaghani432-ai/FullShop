#!/usr/bin/env python3
"""Second pass: the styles missed by fetch_photos4 (rate-limited), with backoff."""
import json, os, re, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "_cand5")
UA = "HairVisionBuild/1.0 (hairstyle catalog; contact: local)"
CELL_W, CELL_H = 240, 310
PER = 8

STYLES = [
    ("hs_057", ["Category:Bangs (hairstyle)", "Category:Bangs", "Category:Hairstyles with bangs",
                "Category:Fringe (hairstyle)", "Category:Hair", "Category:Long hair"]),
    ("hs_002", ["Category:Fade haircut", "Category:Tapered hair", "Category:Crew cut",
                "Category:Men's hairstyles", "Category:Hair clipping", "Category:Undercut"]),
    ("hs_043", ["Category:Bob haircut (shoulder-length)", "Category:Bob haircut (angle-length)",
                "Category:Bob haircut", "Category:Bob haircut (chin-length)"]),
    ("hs_010", ["Category:Buzz cut", "Category:Crew cut", "Category:Shaved heads",
                "Category:Hair clipping", "Category:Men's short hair", "Category:Undercut"]),
]


def get(u, binary=False, timeout=30, tries=5):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(u, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read() if binary else r.read().decode("utf-8", "replace")
        except Exception as e:
            last = e
            if "429" in str(e) or "timed out" in str(e).lower():
                time.sleep(8 * (i + 1))
            else:
                raise
    raise last


def api(params):
    return json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)))


def category_images(cat, n=20):
    try:
        d = api({"action": "query", "list": "categorymembers", "cmtitle": cat,
                 "cmtype": "file", "cmlimit": str(n), "format": "json"})
    except Exception as e:
        print("  cat fail", cat, e, file=sys.stderr)
        return []
    titles = [m["title"] for m in d.get("query", {}).get("categorymembers", [])
              if re.search(r"\.(jpg|jpeg|png)$", m["title"], re.I)]
    if not titles:
        return []
    out = []
    for i in range(0, len(titles), 20):
        try:
            d2 = api({"action": "query", "titles": "|".join(titles[i:i + 20]),
                      "prop": "imageinfo", "iiprop": "url|size|extmetadata",
                      "iiurlwidth": "900", "format": "json"})
        except Exception:
            continue
        for _, v in (d2.get("query", {}).get("pages") or {}).items():
            ii = (v.get("imageinfo") or [{}])[0]
            if not ii.get("thumburl"):
                continue
            if (ii.get("width") or 0) < 500 or (ii.get("height") or 0) < 500:
                continue
            em = ii.get("extmetadata") or {}
            out.append({
                "src": ii["thumburl"], "title": v.get("title"),
                "license": (em.get("LicenseShortName") or {}).get("value") or "",
                "author": re.sub("<[^>]+>", "", (em.get("Artist") or {}).get("value") or "")[:70],
                "source": ii.get("descriptionurl"), "via": cat,
            })
        time.sleep(1.0)
    return out


def download(url, path):
    try:
        raw = get(url, binary=True, timeout=35, tries=3)
        with open(path, "wb") as f:
            f.write(raw)
        im = Image.open(path)
        im.load()
        if im.width < 420 or im.height < 420:
            os.remove(path)
            return False
        return True
    except Exception:
        if os.path.exists(path):
            os.remove(path)
        return False


meta = {}
os.makedirs(OUT, exist_ok=True)
for sid, cats in STYLES:
    print("==", sid, flush=True)
    d = os.path.join(OUT, sid)
    os.makedirs(d, exist_ok=True)
    for f in os.listdir(d):
        os.remove(os.path.join(d, f))
    pool, seen = [], set()
    for c in cats:
        imgs = category_images(c)
        print("   ", c, "->", len(imgs), flush=True)
        for im in imgs:
            if im["src"] not in seen:
                seen.add(im["src"])
                pool.append(im)
        if len(pool) >= PER * 2:
            break
        time.sleep(1.5)
    meta[sid] = []
    n = 0
    for c in pool:
        if n >= PER:
            break
        path = os.path.join(d, "%d.jpg" % n)
        if not download(c["src"], path):
            continue
        c["idx"] = n
        c["file"] = os.path.relpath(path, ROOT).replace("\\", "/")
        meta[sid].append(c)
        n += 1
    print("   candidates:", n, flush=True)

rows, cols = len(STYLES), PER
sheet = Image.new("RGB", (cols * CELL_W, rows * CELL_H), (22, 22, 26))
dr = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("arial.ttf", 15)
except Exception:
    font = ImageFont.load_default()
for r, (sid, _) in enumerate(STYLES):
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
