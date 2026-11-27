import os
import shutil

stage = r"D:\WorkBuddy\2026-11-15-01-44-42\_src_stage"
out = r"D:\Documents\Trae-CN\temp_20261115_01"

zip_path = shutil.make_archive(
    os.path.join(out, "GenePocket-v1.2.0-src"), "zip", root_dir=stage, base_dir="GenePocket-1.2.0"
)
tar_path = shutil.make_archive(
    os.path.join(out, "GenePocket-v1.2.0-src"), "gztar", root_dir=stage, base_dir="GenePocket-1.2.0"
)

for p in (zip_path, tar_path):
    print(os.path.basename(p), os.path.getsize(p))
