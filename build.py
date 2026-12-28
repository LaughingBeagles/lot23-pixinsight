#!/usr/bin/env python3
"""Builds the PixInsight update package and docs/updates.xri."""
import hashlib
import re
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"
SCRIPTS = ROOT / "src/scripts/LOT23"

# Version of the package. Raise it for every release, whichever script changed.
RELEASE = "1.3.0"


def version(name):
    text = (SCRIPTS / name).read_text(encoding="utf-8")
    return re.search(r'#define VERSION\s+"([^"]+)"', text).group(1)


today = date.today()
stamp = today.strftime("%Y%m%d")

DOCS.mkdir(exist_ok=True)
for old in DOCS.glob("LOT23-scripts-*.zip"):
    old.unlink()
package = DOCS / f"LOT23-scripts-{RELEASE}.zip"
with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted((ROOT / "src").rglob("*")):
        if f.is_file():
            info = zipfile.ZipInfo(f.relative_to(ROOT).as_posix(),
                                   (today.year, today.month, today.day, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, f.read_bytes())
sha1 = hashlib.sha1(package.read_bytes()).hexdigest()

(DOCS / "updates.xri").write_text(f"""<?xml version="1.0" encoding="UTF-8"?>
<xri version="1.0">
   <description>
      <p>PixInsight scripts from LOT23 Observatory.</p>
   </description>
   <platform os="all" arch="noarch" version="1.8.9:1.9.99">
      <package fileName="{package.name}" sha1="{sha1}" type="script" releaseDate="{stamp}">
         <title>LOT23 Scripts {RELEASE}</title>
         <description>
            <p><b>XISF to FIT {version("XISF_Masters_to_FITS.js")}</b>: converts XISF images to FITS,
            including multi-image WBPP masters and whole folder trees.</p>
            <p><b>Mega Merge GUI {version("Mega_Merge_GUI.js")}</b>: a window for mmm.exe, the command
            line version of Mega Merge Mosaic, which is not included.</p>
            <p><b>Panel Gradient Removal {version("Panel_Gradient_Removal.js")}</b>: new. Removes gradients from a
            folder of mosaic panels, with PixInsight's own tools or with GraXpert,
            which is not included.</p>
            <p>All are in Script &gt; LOT23.</p>
            <p>Copyright (c) 2026 Pete Murdoch. MIT License.</p>
         </description>
      </package>
   </platform>
</xri>
""", encoding="utf-8", newline="\n")
print(package.name, sha1)
