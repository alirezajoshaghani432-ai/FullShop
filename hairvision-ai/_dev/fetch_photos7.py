#!/usr/bin/env python3
"""Fetch hairstyle candidates from Openverse (CC0/PDM/BY only) with polite pacing."""
import json, os, re, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "_cand7")
UA = "HairVisionBuild/1.0 (hairstyle catalog; contact: local)"
CELL_W, CELL_H = 240, 310
PER = 8

STYLES = [
    ("hs_001", ["skin fade haircut", "fade haircut barber", "undercut hairstyle"]),
    ("hs_041", ["bob haircut", "bob hairstyle woman", "blunt bob hair"]),
    ("hs_021", ["quiff hairstyle", "pompadour hairstyle", "textured crop haircut"]),
    ("hs_057", ["curtain bangs", "bangs hairstyle", "fringe hairstyle"]),
    ("hs_002", ["low fade haircut", "taper fade haircut", "barber shop haircut"]),
    ("hs_043", ["long bob haircut", "lob haircut", "shoulder length bob"]),
    ("hs_010", ["buzz cut", "crew cut hairstyle", "shaved head man"]),
    ("hs_051", ["butterfly haircut", "layered haircut long hair", "shag haircut"]),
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
            if "429" in str(e):
                print("   429, waiting", 20 * (i + 1), "s", flush=True)
                time.sleep(20 * (i + 1))
            else:
                raise
    raise last


def search(q, n=20):
    qs = urllib.parse.urlencode({
        "q": q, "page_size": str(n), "category": "photograph",
        "license": "cc0,pdm,by", "mature": "false", "size": "large",
    })
    try:
        d = json.loads(get("https://api.openverse.org/v1/images/?" + qs))
    except Exception as e:
        print("  search fail", q, e, file=sys.stderr)
        return []
    return d.get("results", [])


def download(url, path):
    try:
        raw = get(url, binary=True, timeout=35, tries=3)
        with open(path, "wb") as f:
            f.write(raw)
        im = Image.open(path)
        im.load()
        if im.width < 500 or im.height < 600:
            os.remove(path)
            return False
        return True
    except Exception:
        if os.path.exists(path):
            os.remove(path)
        return False


meta = {}
os.makedirs(OUT, exist_ok=True)
for sid, queries in STYLES:
    print("==", sid, flush=True)
    d = os.path.join(OUT, sid)
    os.makedirs(d, exist_ok=True)
    for f in os.listdir(d):
        os.remove(os.path.join(d, f))
    pool, seen = [], set()
    for q in queries:
        res = search(q)
        print("   ", q, "->", len(res), flush=True)
        for im in res:
            u = im.get("url") or ""
            if u and u not in seen and re.search(r"\.(jpg|jpeg|png|webp)($|\?)", u, re.I):
                seen.add(u)
                pool.append(im)
        if len(pool) >= PER * 2:
            break
        time.sleep(4.0)
    meta[sid] = []
    n = 0
    for c in pool:
        if n >= PER:
            break
        path = os.path.join(d, "%d.jpg" % n)
        if not download(c["url"], path):
            continue
        meta[sid].append({
            "idx": n, "file": os.path.relpath(path, ROOT).replace("\\", "/"),
            "title": c.get("title"), "creator": c.get("creator"),
            "license": (c.get("license") or "") + " " + (c.get("license_version") or ""),
            "source": c.get("foreign_landing_url"), "src": c["url"],
        })
        n += 1
    print("   candidates:", n, flush=True)
    time.sleep(4.0)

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
