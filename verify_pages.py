"""Verify the Pages search engine against manually checked Ganjoor examples."""

import json
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

from export_pages import preprocess


if __name__ == "__main__":
    with ZipFile(sys.argv[1]) as archive:
        names = archive.namelist()
        poems = [
            preprocess(json.loads(archive.read(next(name for name in names if name.endswith(suffix)))))
            for suffix in ("/hafez/ghazal/sh1.json", "/hafez/ghazal/sh2.json",
                           "/abolhasan/divan/ghazal/sh23.json", "/moulavi/masnavi/daftar1/sh1.json")
        ]
    subprocess.run(["node", str(Path(__file__).with_name("verify_pages.mjs"))],
                   input=json.dumps(poems), text=True, check=True)
