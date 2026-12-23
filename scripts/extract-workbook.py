"""Turns data/kestrel-mock-data.xlsx into data/kestrel.json, preserving source values. Standard library only."""
import json, os, re, zipfile
from xml.etree import ElementTree as ET

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
z = zipfile.ZipFile(os.path.join(here, "kestrel-mock-data.xlsx"))
ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
shared = [ "".join(t.text or "" for t in si.iter(ns + "t")) for si in ET.fromstring(z.read("xl/sharedStrings.xml")) ] if "xl/sharedStrings.xml" in z.namelist() else []

def sheet(n):
    rows = []
    for row in ET.fromstring(z.read(f"xl/worksheets/sheet{n}.xml")).iter(ns + "row"):
        cells = {}
        for c in row.findall(ns + "c"):
            v, kind = c.find(ns + "v"), c.get("t")
            val = shared[int(v.text)] if kind == "s" else "".join(x.text or "" for x in c.iter(ns + "t")) if kind == "inlineStr" else (v.text if v is not None else "")
            cells[re.sub(r"\d", "", c.get("r"))] = val
        rows.append(cells)
    head = rows[0]
    return [{head[k]: r.get(k, "") for k in head} for r in rows[1:] if any(r.values())]

with open(os.path.join(here, "kestrel.json"), "w") as f:
    json.dump({"keys": sheet(1), "requests": sheet(2)}, f, indent=1, ensure_ascii=False)
print("Wrote data/kestrel.json")
