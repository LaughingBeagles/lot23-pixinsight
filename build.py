#!/usr/bin/env python3
"""Builds the PixInsight update package and docs/updates.xri."""
import hashlib
import re
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"
SCRIPT = ROOT / "src/scripts/LOT23/XISF_Masters_to_FITS.js"

version = re.search(r'#define VERSION\s+"([^"]+)"', SCRIPT.read_text()).group(1)
today = date.today()
stamp = today.strftime("%Y%m%d")

DOCS.mkdir(exist_ok=True)
for old in DOCS.glob("LOT23-scripts-*.zip"):
    old.unlink()
package = DOCS / f"LOT23-scripts-{version}.zip"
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
         <title>LOT23 - XISF to FIT {version}</title>
         <description>
            <p>Converts XISF images to FITS, including multi-image WBPP masters
            and whole folder trees: Script &gt; LOT23 &gt; XISF to FIT.</p>
            <p>Copyright (c) 2026 Pete Murdoch. MIT License.</p>
         </description>
      </package>
   </platform>
</xri>
""")
print(package.name, sha1)
