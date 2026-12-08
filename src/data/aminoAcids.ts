/**
 * 氨基酸编码参考数据（用户第 3 条补充需求）。
 *
 * 20 种天然氨基酸：单字母 / 三字母 / 中英文名 / DNA 密码子（T 版）/
 * 游离分子量 / 肽内残基平均分子量 / 等电点 / 分子式 / 类别。
 *
 * 数值来源：团队提供的速查表，逐字采用，请勿改动。
 * 分子式为游离氨基酸的中性形式（NH₂ / COOH），与化学结构图的画法一致。
 */

export type AminoAcidCategory =
  | 'aliphatic'
  | 'aromatic'
  | 'acidic'
  | 'basic'
  | 'hydroxylic'
  | 'sulfur'
  | 'amide';

export interface AminoAcidInfo {
  /** 单字母 */
  aa: string;
  /** 三字母 */
  aa3: string;
  /** 英文名 */
  en: string;
  /** 中文名 */
  cn: string;
  /** DNA 密码子（T 版） */
  codons: string[];
  /** 游离氨基酸分子量 g/mol */
  mw: number;
  /** 肽内残基平均分子量 g/mol */
  residueMw: number;
  /** 等电点 */
  pi: number;
  /** 分子式（中性游离形式） */
  formula: string;
  category: AminoAcidCategory;
}

/** 类别中文名（浅色标签用） */
export const AA_CATEGORY_CN: Readonly<Record<AminoAcidCategory, string>> = {
  aliphatic: '脂肪族',
  aromatic: '芳香族',
  acidic: '酸性',
  basic: '碱性',
  hydroxylic: '羟基',
  sulfur: '含硫',
  amide: '酰胺',
};

/** 类别英文名 */
export const AA_CATEGORY_EN: Readonly<Record<AminoAcidCategory, string>> = {
  aliphatic: 'Aliphatic',
  aromatic: 'Aromatic',
  acidic: 'Acidic',
  basic: 'Basic',
  hydroxylic: 'Hydroxylic',
  sulfur: 'Sulfur',
  amide: 'Amide',
};

/**
 * 类别浅色底色（与序列页共用同一套）。
 * 取自用户参考图的 7 组分类色（红/黄绿/橙/蓝/粉/琥珀/藏青），按 30% 混白得到浅色底，
 * chip / 标签底色用这个，文字统一深色 #1F2937。
 */
export const AA_CATEGORY_BG: Readonly<Record<AminoAcidCategory, string>> = {
  aliphatic: '#EEB9BA',
  aromatic: '#E7EFCA',
  acidic: '#FBD1B9',
  basic: '#D5E2F3',
  hydroxylic: '#FDE0EC',
  sulfur: '#FDE6B3',
  amide: '#BEC2DA',
};

/**
 * 类别标准色（取色自用户参考图，用于分类圆环 / 字母徽标）。
 * 深色底上的白字与浅色底上的深字都可读。
 */
export const AA_CATEGORY_COLOR: Readonly<Record<AminoAcidCategory, string>> = {
  aliphatic: '#CF1517',
  aromatic: '#AEC94D',
  acidic: '#F16616',
  basic: '#739FD8',
  hydroxylic: '#F796BE',
  sulfur: '#F7AB01',
  amide: '#253584',
};

/** 必需氨基酸（参考图用虚线圆环表示；9 种） */
export const ESSENTIAL_AA: ReadonlySet<string> = new Set([
  'F', 'H', 'I', 'L', 'K', 'M', 'T', 'W', 'V',
]);

/** 20 种天然氨基酸（按单字母字母序排列，供速查表逐行渲染） */
export const AMINO_ACIDS: readonly AminoAcidInfo[] = [
  {
    aa: 'A', aa3: 'Ala', en: 'Alanine', cn: '丙氨酸',
    codons: ['GCT', 'GCC', 'GCA', 'GCG'],
    mw: 89.09, residueMw: 71.08, pi: 6.00, formula: 'C3H7NO2', category: 'aliphatic',
  },
  {
    aa: 'R', aa3: 'Arg', en: 'Arginine', cn: '精氨酸',
    codons: ['CGT', 'CGC', 'CGA', 'CGG', 'AGA', 'AGG'],
    mw: 174.20, residueMw: 156.19, pi: 10.76, formula: 'C6H14N4O2', category: 'basic',
  },
  {
    aa: 'N', aa3: 'Asn', en: 'Asparagine', cn: '天冬酰胺',
    codons: ['AAT', 'AAC'],
    mw: 132.12, residueMw: 114.10, pi: 5.41, formula: 'C4H8N2O3', category: 'amide',
  },
  {
    aa: 'D', aa3: 'Asp', en: 'Aspartic acid', cn: '天冬氨酸',
    codons: ['GAT', 'GAC'],
    mw: 133.10, residueMw: 115.09, pi: 2.77, formula: 'C4H7NO4', category: 'acidic',
  },
  {
    aa: 'C', aa3: 'Cys', en: 'Cysteine', cn: '半胱氨酸',
    codons: ['TGT', 'TGC'],
    mw: 121.16, residueMw: 103.14, pi: 5.07, formula: 'C3H7NO2S', category: 'sulfur',
  },
  {
    aa: 'Q', aa3: 'Gln', en: 'Glutamine', cn: '谷氨酰胺',
    codons: ['CAA', 'CAG'],
    mw: 146.15, residueMw: 128.13, pi: 5.65, formula: 'C5H10N2O3', category: 'amide',
  },
  {
    aa: 'E', aa3: 'Glu', en: 'Glutamic acid', cn: '谷氨酸',
    codons: ['GAA', 'GAG'],
    mw: 147.13, residueMw: 129.12, pi: 3.22, formula: 'C5H9NO4', category: 'acidic',
  },
  {
    aa: 'G', aa3: 'Gly', en: 'Glycine', cn: '甘氨酸',
    codons: ['GGT', 'GGC', 'GGA', 'GGG'],
    mw: 75.07, residueMw: 57.05, pi: 5.97, formula: 'C2H5NO2', category: 'aliphatic',
  },
  {
    aa: 'H', aa3: 'His', en: 'Histidine', cn: '组氨酸',
    codons: ['CAT', 'CAC'],
    mw: 155.16, residueMw: 137.14, pi: 7.59, formula: 'C6H9N3O2', category: 'basic',
  },
  {
    aa: 'I', aa3: 'Ile', en: 'Isoleucine', cn: '异亮氨酸',
    codons: ['ATT', 'ATC', 'ATA'],
    mw: 131.17, residueMw: 113.16, pi: 5.94, formula: 'C6H13NO2', category: 'aliphatic',
  },
  {
    aa: 'L', aa3: 'Leu', en: 'Leucine', cn: '亮氨酸',
    codons: ['TTA', 'TTG', 'CTT', 'CTC', 'CTA', 'CTG'],
    mw: 131.17, residueMw: 113.16, pi: 5.98, formula: 'C6H13NO2', category: 'aliphatic',
  },
  {
    aa: 'K', aa3: 'Lys', en: 'Lysine', cn: '赖氨酸',
    codons: ['AAA', 'AAG'],
    mw: 146.19, residueMw: 128.17, pi: 9.74, formula: 'C6H14N2O2', category: 'basic',
  },
  {
    aa: 'M', aa3: 'Met', en: 'Methionine', cn: '甲硫氨酸',
    codons: ['ATG'],
    mw: 149.21, residueMw: 131.19, pi: 5.74, formula: 'C5H11NO2S', category: 'sulfur',
  },
  {
    aa: 'F', aa3: 'Phe', en: 'Phenylalanine', cn: '苯丙氨酸',
    codons: ['TTT', 'TTC'],
    mw: 165.19, residueMw: 147.18, pi: 5.48, formula: 'C9H11NO2', category: 'aromatic',
  },
  {
    aa: 'P', aa3: 'Pro', en: 'Proline', cn: '脯氨酸',
    codons: ['CCT', 'CCC', 'CCA', 'CCG'],
    mw: 115.13, residueMw: 97.12, pi: 6.30, formula: 'C5H9NO2', category: 'aliphatic',
  },
  {
    aa: 'S', aa3: 'Ser', en: 'Serine', cn: '丝氨酸',
    codons: ['TCT', 'TCC', 'TCA', 'TCG', 'AGT', 'AGC'],
    mw: 105.09, residueMw: 87.08, pi: 5.68, formula: 'C3H7NO3', category: 'hydroxylic',
  },
  {
    aa: 'T', aa3: 'Thr', en: 'Threonine', cn: '苏氨酸',
    codons: ['ACT', 'ACC', 'ACA', 'ACG'],
    mw: 119.12, residueMw: 101.11, pi: 5.60, formula: 'C4H9NO3', category: 'hydroxylic',
  },
  {
    aa: 'W', aa3: 'Trp', en: 'Tryptophan', cn: '色氨酸',
    codons: ['TGG'],
    mw: 204.23, residueMw: 186.21, pi: 5.89, formula: 'C11H12N2O2', category: 'aromatic',
  },
  {
    aa: 'Y', aa3: 'Tyr', en: 'Tyrosine', cn: '酪氨酸',
    codons: ['TAT', 'TAC'],
    mw: 181.19, residueMw: 163.18, pi: 5.66, formula: 'C9H11NO3', category: 'aromatic',
  },
  {
    aa: 'V', aa3: 'Val', en: 'Valine', cn: '缬氨酸',
    codons: ['GTT', 'GTC', 'GTA', 'GTG'],
    mw: 117.15, residueMw: 99.13, pi: 5.96, formula: 'C5H11NO2', category: 'aliphatic',
  },
];

/**
 * L-型游离氨基酸 CAS 号（单字母 → CAS）。
 * 详情弹窗展示用；氨基酸主数据保持原样，不把商业编号混进速查表。
 */
export const AA_CAS: Readonly<Record<string, string>> = {
  A: '56-41-7',
  R: '74-79-3',
  N: '70-47-3',
  D: '56-84-8',
  C: '52-90-4',
  Q: '56-85-9',
  E: '56-86-0',
  G: '56-40-6',
  H: '71-00-1',
  I: '73-32-5',
  L: '61-90-5',
  K: '56-87-1',
  M: '63-68-3',
  F: '63-91-2',
  P: '147-85-3',
  S: '56-45-1',
  T: '72-19-5',
  W: '73-22-3',
  Y: '60-18-4',
  V: '72-18-4',
};
