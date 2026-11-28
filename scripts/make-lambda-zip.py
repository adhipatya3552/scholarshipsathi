"""Build the Lambda deployment ZIP with POSIX (forward-slash) entry names.

Windows PowerShell 5.1 Compress-Archive writes backslash paths, which Lambda (Linux)
treats as literal file names - so dist/index.html would never be found. This script
avoids that. Usage (from the project root, after `npm run build`):

    python scripts/make-lambda-zip.py            -> .aws-deploy/lambda.zip
"""
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, ".aws-deploy")
OUT = os.path.join(OUT_DIR, "lambda.zip")

os.makedirs(OUT_DIR, exist_ok=True)
dist = os.path.join(ROOT, "dist")
if not os.path.isfile(os.path.join(dist, "index.html")):
    sys.exit("dist/index.html missing - run `npm run build` first")

with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for name in ("handler.mjs", "static.mjs"):
        z.write(os.path.join(ROOT, "lambda", name), name)
    for base, _, files in os.walk(dist):
        for f in files:
            full = os.path.join(base, f)
            z.write(full, "dist/" + os.path.relpath(full, dist).replace(os.sep, "/"))

with zipfile.ZipFile(OUT) as z:
    names = z.namelist()
    assert not any("\\" in n for n in names), "backslash entry found"
    for must in ("handler.mjs", "static.mjs", "dist/index.html", "dist/tesseract/eng.traineddata.gz"):
        assert must in names, f"missing {must}"
    unzipped = sum(i.file_size for i in z.infolist())

size = os.path.getsize(OUT)
print(f"{OUT}: {len(names)} entries, {size/1e6:.1f} MB zipped, {unzipped/1e6:.1f} MB unzipped")
assert size < 50e6 and unzipped < 250e6, "exceeds Lambda direct-upload limits"
