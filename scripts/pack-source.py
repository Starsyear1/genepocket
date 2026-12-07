#!/usr/bin/env python3
"""打包 GenePocket 源码（zip + tar.gz），目录结构与 GitHub 仓库一致。

用法：python scripts/pack-source.py [输出目录]
默认输出到 ../../deliverables/
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
NAME = f"genepocket-{VERSION}"

# 与 .gitignore 对应：绝不进源码包的东西
EXCLUDE_DIRS = {
    "node_modules", "dist", "dist-ssr", ".git", ".vite", "coverage",
    "build", ".gradle", ".idea", ".vscode", "release", "assets-src",
    "__pycache__", ".workbuddy",
}
EXCLUDE_FILES = {
    ".DS_Store", "Thumbs.db", "keystore.properties", "local.properties",
}
EXCLUDE_SUFFIX = {".jks", ".keystore", ".log", ".apk", ".aab"}


def keep(path: Path) -> bool:
    parts = set(path.parts)
    if parts & EXCLUDE_DIRS:
        return False
    if path.name in EXCLUDE_FILES:
        return False
    if path.suffix in EXCLUDE_SUFFIX:
        return False
    return True


def collect() -> list[Path]:
    files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        current = Path(dirpath)
        dirnames[:] = [d for d in dirnames if d not in EXCLUDE_DIRS]
        for name in filenames:
            p = current / name
            rel = p.relative_to(ROOT)
            if keep(rel):
                files.append(p)
    return sorted(files)


def main() -> int:
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "deliverables"
    out_dir.mkdir(parents=True, exist_ok=True)

    files = collect()
    zip_path = out_dir / f"GenePocket-{VERSION}-src.zip"
    tar_path = out_dir / f"GenePocket-{VERSION}-src.tar.gz"

    # 固定时间戳，保证可复现
    epoch = 1763200000

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for p in files:
            rel = p.relative_to(ROOT)
            arc = Path(NAME) / rel
            info = zipfile.ZipInfo(str(arc).replace(os.sep, "/"), date_time=(2026, 11, 15, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(p, "rb") as fh:
                zf.writestr(info, fh.read())

    with tarfile.open(tar_path, "w:gz") as tf:
        for p in files:
            rel = p.relative_to(ROOT)
            info = tf.gettarinfo(str(p), arcname=str(Path(NAME) / rel).replace(os.sep, "/"))
            info.mtime = epoch
            info.uid = info.gid = 0
            info.uname = info.gname = "root"
            with open(p, "rb") as fh:
                tf.addfile(info, fh)

    total = sum(p.stat().st_size for p in files)
    print(f"files      : {len(files)}")
    print(f"raw bytes  : {total / 1024 / 1024:.1f} MB")
    print(f"zip        : {zip_path}  ({zip_path.stat().st_size / 1024 / 1024:.1f} MB)")
    print(f"tar.gz     : {tar_path}  ({tar_path.stat().st_size / 1024 / 1024:.1f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
