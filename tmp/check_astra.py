import urllib.request
import re

req = urllib.request.Request("https://bikesense.org/assets/main-PUpJDihM.js", headers={"User-Agent": "Mozilla/5.0"})
try:
    js = urllib.request.urlopen(req).read().decode("utf-8", errors="ignore")
    print("main JS length:", len(js))
    urls = re.findall(r"[\"']([^\"']+\.json[^\"']*)[\"']", js)
    print("json URLs:", set(urls[:50]))
    # Search for keywords
    for word in ["games", "catalog", "astra", "achroma", "cuphead", "cloud"]:
        matches = re.findall(rf".{{0,30}}{word}.{{0,30}}", js, re.IGNORECASE)
        print(f"Matches for {word}:", len(matches))
        for m in matches[:3]:
            print(f"  {m}")
except Exception as e:
    print("err:", e)
