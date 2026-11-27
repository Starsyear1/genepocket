#!/usr/bin/env python3
"""生成 GenePocket 演示用质粒文件（pGP-EGFP，4,732 bp，环状）。

用途：README 截图、使用说明示例、手工验收。序列为合成序列（确定性生成），
不代表任何真实质粒；特征区间与真实表达载体布局类似，便于演示图谱与酶切。
"""
import random
import os

LENGTH = 4732
random.seed(20261115)

BASES = "ATGC"
# 略带 GC 偏好，接近哺乳动物表达载体的 53% GC
seq = [random.choices(BASES, weights=[0.27, 0.27, 0.23, 0.23])[0] for _ in range(LENGTH)]


def put(start, text):
    """把 0-based start 起的内容写入序列（越界回绕）。"""
    for i, ch in enumerate(text):
        seq[(start + i) % LENGTH] = ch


# EGFP 样 ORF：ATG ... TAA，去掉内部终止子
orf_start = 699
orf_len = 720
put(orf_start, "ATG")
put(orf_start + orf_len - 3, "TAA")
for i in range(orf_start + 3, orf_start + orf_len - 3, 3):
    codon = "".join(seq[i:i + 3])
    if codon in ("TAA", "TAG", "TGA"):
        put(i, random.choice(["GCT", "GAC", "GAA", "CTG", "AAG"]))

# 几个常用酶的单一位点，方便演示酶切分析
for pos, site in [(640, "GAATTC"), (660, "GGATCC"), (680, "AAGCTT"),
                  (1450, "CTCGAG"), (1460, "GGTACC"), (2600, "GTCGAC")]:
    put(pos, site)

sequence = "".join(seq)
gc = 100.0 * sum(1 for c in sequence if c in "GC") / LENGTH

features = [
    # (type, start1, end1, strand, label, color)
    ("enhancer", 1, 304, 1, "CMV enhancer", "#8B5CF6"),
    ("promoter", 305, 601, 1, "CMV promoter", "#6366F1"),
    ("misc_feature", 602, 700, 1, "MCS", "#0EA5E9"),
    ("CDS", 700, 1422, 1, "EGFP", "#22C55E"),
    ("polyA_signal", 1423, 1650, 1, "BGH poly(A)", "#94A3B8"),
    ("promoter", 1700, 1900, -1, "SV40 promoter", "#6366F1"),
    ("CDS", 1950, 2750, -1, "NeoR/KanR", "#F59E0B"),
    ("rep_origin", 2900, 3500, -1, "pUC ori", "#EF4444"),
    ("primer_bind", 305, 325, 1, "CMV-F", "#14B8A6"),
    ("primer_bind", 1400, 1420, -1, "EGFP-R", "#14B8A6"),
]


def location(start, end, strand):
    if strand == 1:
        return f"{start}..{end}"
    return f"complement({start}..{end})"


def wrap(s, width=60):
    return "\n".join(s[i:i + width] for i in range(0, len(s), width))


def block(s, width=10, per_line=6):
    out = []
    for i in range(0, len(s), width * per_line):
        chunk = s[i:i + width * per_line]
        parts = [chunk[j:j + width] for j in range(0, len(chunk), width)]
        out.append(f"{i + 1:>9} " + " ".join(parts))
    return "\n".join(out)


header = f"""LOCUS       pGP-EGFP                 {LENGTH} bp    DNA     circular SYN 15-NOV-2026
DEFINITION  GenePocket demo plasmid: CMV-driven EGFP expression vector (synthetic).
ACCESSION   GP_DEMO_001
VERSION     GP_DEMO_001.1
KEYWORDS    GenePocket; demo; EGFP; expression vector.
SOURCE      synthetic construct
  ORGANISM  synthetic construct
            other sequences; artificial sequences.
COMMENT     Generated for GenePocket documentation and manual testing.
            Sequence is synthetic and does not correspond to a real plasmid.
FEATURES             Location/Qualifiers
     source          1..{LENGTH}
                     /organism="synthetic construct"
                     /mol_type="other DNA"
"""

for ftype, start, end, strand, label, color in features:
    header += f"     {ftype:<15}{location(start, end, strand)}\n"
    header += f'                     /label="{label}"\n'
    header += f'                     /ApEinfo_fwdcolor="{color}"\n'
    if ftype == "CDS":
        header += '                     /gene="EGFP"\n'
    if ftype == "primer_bind":
        header += '                     /note="designed with GenePocket"\n'

body = f"""ORIGIN
{block(sequence.lower())}
//
"""

path = os.path.join(os.path.dirname(__file__), "pGP-EGFP.gb")
with open(path, "w", encoding="utf-8", newline="\n") as fh:
    fh.write(header + body)

print(f"wrote {path}  length={LENGTH}  GC={gc:.1f}%  features={len(features)}")
