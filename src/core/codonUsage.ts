/**
 * 密码子使用频率表（纯函数）。
 *
 * 统计口径（严格按用户要求与 F:\PycharmProjects\研究生 参考实现）：
 *  - 只统计「序列注释为氨基酸」的 CDS：type === 'cds'，或带 /translation 的 tag；
 *    启动子 / 终止子 / ori / misc 等非编码注释一律排除；
 *  - 没有任何 CDS 注释时返回空结果，绝不偷偷统计整条序列；
 *  - 每条 CDS 从自身起点开始按 3bp 读框（不是全文档 frame 0），不足 3bp 的尾巴丢弃；
 *  - 负链 CDS（strand === -1）先 reverseComplement 再读框；
 *  - 环状跨原点用 sliceRange 自动环绕；join/order 分段按 segments 顺序拼接；
 *  - 终止密码子 TAA/TAG/TGA 计入统计；含 N/简并碱基的密码子计入 skipped；
 *  - 频率% = count / total * 100（2 位小数）；
 *  - RSCU = 该密码子计数 / 同氨基酸家族平均计数
 *          = count * 家族中出现过的密码子种类数 / 家族总计数（Stop 不计算，返回 null）。
 *
 * 64 密码子表与中文名映射从参考 Python「合成基因密码子筛查.py」逐字移植。
 */
import { sliceRange } from './coords';
import { complement, reverseComplement } from './seq';
import { GENETIC_CODE } from './geneticCode';
import type { Feature, Range, SequenceDoc } from '../types';

/** 标准遗传密码表：密码子 → 氨基酸三字母缩写（参考 Python codon_table）。 */
export const CODON_TABLE: Readonly<Record<string, string>> = Object.freeze({
  TTT: 'Phe', TTC: 'Phe', TTA: 'Leu', TTG: 'Leu',
  CTT: 'Leu', CTC: 'Leu', CTA: 'Leu', CTG: 'Leu',
  ATT: 'Ile', ATC: 'Ile', ATA: 'Ile', ATG: 'Met',
  GTT: 'Val', GTC: 'Val', GTA: 'Val', GTG: 'Val',
  TCT: 'Ser', TCC: 'Ser', TCA: 'Ser', TCG: 'Ser',
  CCT: 'Pro', CCC: 'Pro', CCA: 'Pro', CCG: 'Pro',
  ACT: 'Thr', ACC: 'Thr', ACA: 'Thr', ACG: 'Thr',
  GCT: 'Ala', GCC: 'Ala', GCA: 'Ala', GCG: 'Ala',
  TAT: 'Tyr', TAC: 'Tyr', TAA: 'Stop', TAG: 'Stop',
  CAT: 'His', CAC: 'His', CAA: 'Gln', CAG: 'Gln',
  AAT: 'Asn', AAC: 'Asn', AAA: 'Lys', AAG: 'Lys',
  GAT: 'Asp', GAC: 'Asp', GAA: 'Glu', GAG: 'Glu',
  TGT: 'Cys', TGC: 'Cys', TGA: 'Stop', TGG: 'Trp',
  CGT: 'Arg', CGC: 'Arg', CGA: 'Arg', CGG: 'Arg',
  AGT: 'Ser', AGC: 'Ser', AGA: 'Arg', AGG: 'Arg',
  GGT: 'Gly', GGC: 'Gly', GGA: 'Gly', GGG: 'Gly',
});

/** 氨基酸中文名称映射（参考 Python aa_cn）。 */
export const AA_CN: Readonly<Record<string, string>> = Object.freeze({
  Phe: '苯丙氨酸(Phe)',
  Leu: '亮氨酸(Leu)',
  Ile: '异亮氨酸(Ile)',
  Met: '甲硫氨酸(Met)',
  Val: '缬氨酸(Val)',
  Ser: '丝氨酸(Ser)',
  Pro: '脯氨酸(Pro)',
  Thr: '苏氨酸(Thr)',
  Ala: '丙氨酸(Ala)',
  Tyr: '酪氨酸(Tyr)',
  Stop: '终止密码子(Stop)',
  His: '组氨酸(His)',
  Gln: '谷氨酰胺(Gln)',
  Asn: '天冬酰胺(Asn)',
  Lys: '赖氨酸(Lys)',
  Asp: '天冬氨酸(Asp)',
  Glu: '谷氨酸(Glu)',
  Cys: '半胱氨酸(Cys)',
  Trp: '色氨酸(Trp)',
  Arg: '精氨酸(Arg)',
  Gly: '甘氨酸(Gly)',
});

/** 氨基酸英文名称映射（英文界面使用） */
export const AA_EN: Readonly<Record<string, string>> = Object.freeze({
  Phe: 'Phenylalanine (Phe)',
  Leu: 'Leucine (Leu)',
  Ile: 'Isoleucine (Ile)',
  Met: 'Methionine (Met)',
  Val: 'Valine (Val)',
  Ser: 'Serine (Ser)',
  Pro: 'Proline (Pro)',
  Thr: 'Threonine (Thr)',
  Ala: 'Alanine (Ala)',
  Tyr: 'Tyrosine (Tyr)',
  Stop: 'Stop codon (Stop)',
  His: 'Histidine (His)',
  Gln: 'Glutamine (Gln)',
  Asn: 'Asparagine (Asn)',
  Lys: 'Lysine (Lys)',
  Asp: 'Aspartic acid (Asp)',
  Glu: 'Glutamic acid (Glu)',
  Cys: 'Cysteine (Cys)',
  Trp: 'Tryptophan (Trp)',
  Arg: 'Arginine (Arg)',
  Gly: 'Glycine (Gly)',
});

export interface CodonUsageRow {
  codon: string;
  /** 三字母缩写，如 'Leu' */
  aa: string;
  /** 中文 + 缩写，如 '亮氨酸(Leu)' */
  aaCn: string;
  count: number;
  /** count / total * 100，2 位小数 */
  freqPct: number;
  /** 相对同义密码子使用度；Stop 为 null */
  rscu: number | null;
}

export interface CodonUsageResult {
  /** 按频数降序（同频数按密码子字典序） */
  rows: CodonUsageRow[];
  totalCodons: number;
  cdsCount: number;
  cdsNames: string[];
  gcPct: number;
  /** 含 N / 简并碱基被跳过的密码子数 */
  skipped: number;
}

export interface CodonUsageOptions {
  /** 仅统计带 /translation 氨基酸注释的 CDS */
  translationOnly?: boolean;
  /** 只统计这些 Feature id（不传 = 全部编码注释） */
  featureIds?: readonly string[];
}

/** 是否含有非空的 /translation qualifier（大小写不敏感）。 */
export function hasTranslation(feature: Feature): boolean {
  const q = feature.qualifiers;
  if (q === undefined || q === null) {
    return false;
  }
  for (const [key, value] of Object.entries(q)) {
    if (key.toLowerCase() !== 'translation') {
      continue;
    }
    const text = Array.isArray(value) ? value.join('') : value;
    if (text.trim().length > 0) {
      return true;
    }
  }
  return false;
}

/** 只取编码氨基酸的注释：cds，或带翻译的 tag。 */
export function isCodingFeature(feature: Feature): boolean {
  return feature.type === 'cds' || (feature.type === 'tag' && hasTranslation(feature));
}

/** 当前文档里所有可参与密码子统计的编码注释（供 UI 手动勾选用）。 */
export function codingFeaturesOf(doc: SequenceDoc): Feature[] {
  return doc.features.filter(isCodingFeature);
}

/**
 * 序列视图翻译 chip 表：键 = 密码子 3bp 中最左碱基（0-based），值 = 单字母氨基酸。
 *
 * - 只翻译 CDS / 带 translation 的 tag；标注编辑器的 showTranslation 显式开关优先；
 * - 负链按互补碱基读（先逐碱基取互补，再按读框顺序拼密码子），否则氨基酸会反向；
 * - 分段按 segments 顺序展开，环状跨原点取模折回。
 */
export function buildFeatureCodonMap(doc: SequenceDoc): Map<number, string> {
  const map = new Map<number, string>();
  const seqUpper = doc.sequence.toUpperCase();
  const seqLen = seqUpper.length;
  if (seqLen === 0) {
    return map;
  }
  const wrap = (base: number): number => ((base % seqLen) + seqLen) % seqLen;
  for (const feature of doc.features) {
    // 标注编辑器里的「显示氨基酸」开关优先：显式关闭 → 不翻译；
    // 显式开启 → 任意类型都翻译。未设置（老文件 / 导入）沿用 CDS / translation 规则。
    if (feature.showTranslation === false) {
      continue;
    }
    if (feature.showTranslation !== true && !isCodingFeature(feature)) {
      continue;
    }
    const segments =
      feature.segments !== undefined && feature.segments.length > 0
        ? feature.segments
        : [{ start: feature.start, end: feature.end }];
    // 按读框顺序展开碱基下标（负链 = 逆序走段、段内逆序走碱基）
    const order: number[] = [];
    if (feature.strand === -1) {
      for (let si = segments.length - 1; si >= 0; si -= 1) {
        const seg = segments[si];
        for (let b = seg.end - 1; b >= seg.start; b -= 1) {
          order.push(wrap(b));
        }
      }
    } else {
      for (const seg of segments) {
        for (let b = seg.start; b < seg.end; b += 1) {
          order.push(wrap(b));
        }
      }
    }
    const codonCount = Math.floor(order.length / 3);
    const forceMet = feature.startCodonAsMet === true;
    for (let i = 0; i < codonCount; i += 1) {
      const b0 = order[i * 3];
      const b1 = order[i * 3 + 1];
      const b2 = order[i * 3 + 2];
      // 负链的编码链 = 正链逐碱基互补；缺少这一步会把密码子读成“反向”的错误氨基酸
      const baseAt = (index: number): string => {
        const raw = seqUpper[index] ?? 'N';
        return feature.strand === -1 ? complement(raw) : raw;
      };
      const codon = baseAt(b0) + baseAt(b1) + baseAt(b2);
      // 起始密码子（该标注读框的第 1 个密码子）按标注选项统一显示为 M
      const aa = i === 0 && forceMet ? 'M' : (GENETIC_CODE[codon] ?? 'X');
      // chip 锚定密码子 3bp 中最左的碱基（负链 / 分段时读框顺序与坐标顺序相反）
      const left = Math.min(b0, b1, b2);
      if (!map.has(left)) {
        map.set(left, aa);
      }
    }
  }
  return map;
}

/** 取单条 CDS 的编码序列：分段拼接 + 环状跨原点 + 负链反向互补。 */
function codingSequenceOf(feature: Feature, doc: SequenceDoc): string {
  const topo = doc.topology;
  let raw: string;
  if (feature.segments !== undefined && feature.segments.length > 0) {
    raw = feature.segments
      .map((seg: Range) => sliceRange(doc.sequence, seg, topo))
      .join('');
  } else {
    raw = sliceRange(doc.sequence, { start: feature.start, end: feature.end }, topo);
  }
  return (feature.strand === -1 ? reverseComplement(raw) : raw).toUpperCase();
}

function countGc(seq: string): number {
  let n = 0;
  for (let i = 0; i < seq.length; i += 1) {
    if (seq[i] === 'G' || seq[i] === 'C') {
      n += 1;
    }
  }
  return n;
}

/**
 * 统计密码子使用频率。
 * @param translationOnly 仅统计带 /translation 的 CDS（默认 false）
 */
export function computeCodonUsage(
  doc: SequenceDoc,
  opts: CodonUsageOptions = {},
): CodonUsageResult {
  const coding = doc.features.filter(isCodingFeature);
  const idFilter =
    opts.featureIds === undefined ? null : new Set(opts.featureIds);
  const scoped = idFilter === null ? coding : coding.filter((feature) => idFilter.has(feature.id));
  const selected = opts.translationOnly === true ? scoped.filter(hasTranslation) : scoped;

  const counts = new Map<string, number>();
  const cdsNames: string[] = [];
  let totalCodons = 0;
  let skipped = 0;
  let gcCount = 0;
  let totalBases = 0;

  for (const feature of selected) {
    const seq = codingSequenceOf(feature, doc).toUpperCase().replace(/U/g, 'T');
    cdsNames.push(feature.name);
    gcCount += countGc(seq);
    totalBases += seq.length;
    for (let i = 0; i + 3 <= seq.length; i += 3) {
      const codon = seq.slice(i, i + 3);
      if (Object.prototype.hasOwnProperty.call(CODON_TABLE, codon)) {
        counts.set(codon, (counts.get(codon) ?? 0) + 1);
        totalCodons += 1;
      } else {
        skipped += 1;
      }
    }
  }

  // RSCU：按氨基酸家族汇总（Stop 不参与）
  const family = new Map<string, { size: number; total: number }>();
  for (const [codon, count] of counts) {
    const aa = CODON_TABLE[codon];
    const entry = family.get(aa) ?? { size: 0, total: 0 };
    entry.size += 1;
    entry.total += count;
    family.set(aa, entry);
  }

  const rows: CodonUsageRow[] = [];
  for (const [codon, count] of counts) {
    const aa = CODON_TABLE[codon];
    let rscu: number | null = null;
    if (aa !== 'Stop') {
      const fam = family.get(aa);
      if (fam !== undefined && fam.total > 0) {
        rscu = Math.round(((count * fam.size) / fam.total) * 1000) / 1000;
      }
    }
    rows.push({
      codon,
      aa,
      aaCn: AA_CN[aa] ?? aa,
      count,
      freqPct: totalCodons > 0 ? Math.round((count / totalCodons) * 10000) / 100 : 0,
      rscu,
    });
  }
  rows.sort((a, b) => b.count - a.count || a.codon.localeCompare(b.codon));

  return {
    rows,
    totalCodons,
    cdsCount: selected.length,
    cdsNames,
    gcPct: totalBases > 0 ? Math.round((gcCount / totalBases) * 10000) / 100 : 0,
    skipped,
  };
}

/** CSV 字段转义（参考 Python csv.writer：含逗号 / 引号 / 换行时加双引号）。 */
function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * 导出 CSV：UTF-8 BOM + 与参考一致的列（序号/密码子/氨基酸/频数/频率%/RSCU）。
 * 末尾附一行汇总（参考进阶版菌株 CSV 的汇总行），携带文档名与 GC/CDS/总数摘要。
 * @param name 文档名（写入汇总行，便于追溯导出来源）
 */
export function codonUsageToCsv(
  result: CodonUsageResult,
  name: string,
  lang: 'zh' | 'en' = 'zh',
): string {
  const en = lang === 'en';
  const lines: string[] = [];
  lines.push(
    (en
      ? ['No.', 'Codon', 'Amino acid', 'Count', 'Frequency %', 'RSCU']
      : ['序号', '密码子', '氨基酸', '频数', '频率%', 'RSCU']
    )
      .map(csvCell)
      .join(','),
  );
  result.rows.forEach((row, index) => {
    lines.push(
      [
        index + 1,
        row.codon,
        en ? (AA_EN[row.aa] ?? row.aa) : row.aaCn,
        row.count,
        row.freqPct.toFixed(2),
        row.rscu === null ? 'N/A' : String(Number(row.rscu.toPrecision(3))),
      ]
        .map(csvCell)
        .join(','),
    );
  });
  lines.push(
    (en
      ? [
          `Summary (${name})`,
          `GC%: ${result.gcPct.toFixed(2)}%`,
          `CDS count: ${result.cdsCount}`,
          `Total codons: ${result.totalCodons}`,
          'Frequency total: 100.00%',
          `Skipped: ${result.skipped}`,
        ]
      : [
          `汇总(${name})`,
          `GC%: ${result.gcPct.toFixed(2)}%`,
          `CDS数: ${result.cdsCount}`,
          `频数汇总: ${result.totalCodons}`,
          '频率汇总: 100.00%',
          `跳过: ${result.skipped}`,
        ]
    )
      .map(csvCell)
      .join(','),
  );
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
