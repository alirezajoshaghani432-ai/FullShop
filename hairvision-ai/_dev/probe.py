import sys, urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

for url in [
    "https://loremflickr.com/600/800/hairstyle",
    "https://loremflickr.net/600/800/hairstyle",
    "https://api.flickr.com/services/feeds/photos_public.gne?tags=hairstyle&format=json&nojsoncallback=1",
]:
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=25)
        data = r.read()
        print("OK", r.status, r.headers.get("Content-Type"), len(data), "<-", url)
        if "json" in (r.headers.get("Content-Type") or ""):
            print(data[:300])
    except Exception as e:
        print("FAIL", type(e).__name__, e, "<-", url)
