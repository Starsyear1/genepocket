"""生成用于 GenePad 1:1 视觉对照的 7,603 bp 示例质粒。

参考：用户提供的 GenePad 图谱页截图中央文字 `7,603 bp / Circular`，
以及序列页 `3430 / 3440 / 3450 …` 附近的注释与酶切位点。
序列为合成序列，不对应任何真实质粒；只用于 UI 逐屏验收。
"""
from __future__ import annotations

import random
from pathlib import Path

OUT = Path(__file__).with_name("pgm1190-stvacp3-cdd3.gb")
LENGTH = 7603
NAME = "pgm1190-stvacp3-cdd3"

rng = random.Random(20261115)
seq = list("".join(rng.choices("ACGT", weights=[27, 23, 23, 27], k=LENGTH)))

# 在固定坐标注入常见酶识别序列，让序列页/概览轨出现红色酶名标记
SITES = [
    (900,  "CCATGG"),  # NcoI
    (1200, "AAGCTT"),  # HindIII
    (680,  "GGATCC"),  # BamHI
    (400,  "CTGCAG"),  # PstI
    (3340, "CACGTG"),  # Eco72I
    (3400, "ATTAAT"),  # AseI
    (3440, "GCTAGC"),  # NheI
    (3500, "ACCGGT"),  # AgeI
    (3600, "ACGCGT"),  # MluI
    (5240, "AGATCT"),  # BglII
    (7430, "CTCGAG"),  # XhoI
    (7440, "GAATTC"),  # EcoRI
]
for pos1, site in SITES:
    for i, ch in enumerate(site):
        seq[pos1 - 1 + i] = ch
sequence = "".join(seq)

# (key, location, label, note) —— 1-based 闭区间，GenBank 写法
FEATURES = [
    ("source",           "1..7603",                  None, None),
    ("enhancer",         "1..300",                   "CMV enhancer", None),
    ("promoter",         "301..600",                 "CMV promoter", None),
    ("misc_feature",     "601..700",                 "MCS", None),
    ("primer_bind",      "612..628",                 "M13 Forward", None),
    ("primer_bind",      "660..680",                 "T7", None),
    ("CDS",              "701..1400",                "EGFP", None),
    ("primer_bind",      "complement(1360..1380)",   "EGFP-R", None),
    ("CDS",              "complement(1401..2100)",   "NeoR/KanR", None),
    ("primer_bind",      "complement(1900..1920)",   "Neo-R", None),
    ("rep_origin",       "complement(2101..2700)",   "pUC ori", None),
    ("primer_bind",      "2150..2170",               "pBR322ori-F", None),
    ("misc_feature",     "2701..2760",               "oriT", None),
    ("CDS",              "2761..3200",               "acc(3)IV", None),
    ("protein_bind",     "3201..3250",               "CAP binding site", None),
    ("promoter",         "3295..3343",               "tipA promoter", None),
    ("rbs",              "3320..3332",               "RBS", None),
    ("CDS",              "3304..4200",               "Express protein", None),
    ("primer_bind",      "complement(3340..3360)",   "EGFP-N", None),
    ("misc_feature",     "3340..3352",               "Kozak sequence", None),
    ("CDS",              "3400..3450",               "thrombin", None),
    ("CDS",              "3457..5000",               "stvACP3", None),
    ("rep_origin",       "4900..5300",               "SV40 ori", None),
    ("promoter",         "complement(5300..5500)",   "SV40 promoter", None),
    ("rep_origin",       "5900..6500",               "ori", None),
    ("CDS",              "6500..7200",               "lacZα", None),
    ("misc_feature",     "7200..7300",               "HIS-tag", None),
]

lines = [
    f"LOCUS       {NAME:<24}{LENGTH} bp    DNA     circular SYN 15-NOV-2026",
    f"DEFINITION  GenePad 1:1 parity reference plasmid (synthetic, 7,603 bp).",
    "ACCESSION   GP_PARITY_001",
    "VERSION     GP_PARITY_001.1",
    "KEYWORDS    GenePad; GenePocket; UI parity; demo; synthetic.",
    "SOURCE      synthetic construct",
    "  ORGANISM  synthetic construct",
    "            other sequences; artificial sequences.",
    "COMMENT     Generated for GenePad 1:1 UI parity verification.",
    "            Sequence is synthetic and does not correspond to a real plasmid.",
    "FEATURES             Location/Qualifiers",
]

for key, loc, label, note in FEATURES:
    lines.append(f"     {key:<16}{loc}")
    if label:
        lines.append(f'                     /label="{label}"')
    if note:
        lines.append(f'                     /note="{note}"')

lines.append("ORIGIN")
for start in range(1, LENGTH + 1, 60):
    chunk = sequence[start - 1:start + 59]
    groups = " ".join(chunk[i:i + 10] for i in range(0, len(chunk), 10))
    lines.append(f"{start:>9} {groups.lower()}")
lines.append("//")

OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"wrote {OUT} ({LENGTH} bp, {len(FEATURES) - 1} features)")
