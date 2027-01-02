import json, re, sys, urllib.parse, urllib.request

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")


def get(u, ref=None, binary=False):
    h = {"User-Agent": UA, "Accept": "*/*"}
    if ref:
        h["Referer"] = ref
    data = urllib.request.urlopen(urllib.request.Request(u, headers=h), timeout=25).read()
    return data if binary else data.decode("utf-8", "replace")


q = sys.argv[1] if len(sys.argv) > 1 else "bob haircut portrait"
html = get("https://duckduckgo.com/?q=" + urllib.parse.quote(q) + "&iax=images&ia=images")
m = re.search(r'vqd=["\']?([\d\-]+)', html)
print("vqd:", m.group(1) if m else "NONE", "htmllen", len(html))
if not m:
    sys.exit(1)
u = "https://duckduckgo.com/i.js?" + urllib.parse.urlencode(
    {"l": "us-en", "o": "json", "q": q, "vqd": m.group(1), "f": ",,,", "p": "1"})
d = json.loads(get(u, ref="https://duckduckgo.com/"))
res = d.get("results", [])
print("results", len(res))
for r in res[:8]:
    print(" ", r.get("width"), "x", r.get("height"), "|", (r.get("title") or "")[:45], "|", (r.get("image") or "")[:110])
