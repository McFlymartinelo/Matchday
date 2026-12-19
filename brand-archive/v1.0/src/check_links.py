import re, urllib.request, os

html = open(r"brand/index.html", encoding="utf-8").read()
links = sorted(set(re.findall(r'(?:href|src)="([^"]+)"', html)))
bad = []
for l in links:
    if l.startswith("#") or l.startswith("http"):
        continue
    p = l.split("?")[0]
    fs = os.path.join("brand", p.replace("/", os.sep))
    ok = os.path.isfile(fs)
    try:
        code = urllib.request.urlopen("http://127.0.0.1:8766/brand/" + p, timeout=5).status
    except Exception as e:
        code = getattr(e, "code", "ERR")
    good = ok and code == 200
    print(("OK " if good else "BAD"), l, code)
    if not good:
        bad.append(l)
print("BAD COUNT", len(bad), bad)
