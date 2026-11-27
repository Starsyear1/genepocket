/**
 * 标准遗传密码表 + 翻译（纯函数，ARCHITECTURE §5.5）。
 * 终止符用 '*'（UI 渲染为醒目方块，避免与字母混淆）。
 */

/** 64 个密码子 → 氨基酸（标准表，The Genetic Codes: Table 1） */
export const GENETIC_CODE: Readonly<Record<string, string>> = {
  TTT: 'F',
  TTC: 'F',
  TTA: 'L',
  TTG: 'L',
  CTT: 'L',
  CTC: 'L',
  CTA: 'L',
  CTG: 'L',
  ATT: 'I',
  ATC: 'I',
  ATA: 'I',
  ATG: 'M',
  GTT: 'V',
  GTC: 'V',
  GTA: 'V',
  GTG: 'V',
  TCT: 'S',
  TCC: 'S',
  TCA: 'S',
  TCG: 'S',
  CCT: 'P',
  CCC: 'P',
  CCA: 'P',
  CCG: 'P',
  ACT: 'T',
  ACC: 'T',
  ACA: 'T',
  ACG: 'T',
  GCT: 'A',
  GCC: 'A',
  GCA: 'A',
  GCG: 'A',
  TAT: 'Y',
  TAC: 'Y',
  TAA: '*',
  TAG: '*',
  CAT: 'H',
  CAC: 'H',
  CAA: 'Q',
  CAG: 'Q',
  AAT: 'N',
  AAC: 'N',
  AAA: 'K',
  AAG: 'K',
  GAT: 'D',
  GAC: 'D',
  GAA: 'E',
  GAG: 'E',
  TGT: 'C',
  TGC: 'C',
  TGA: '*',
  TGG: 'W',
  CGT: 'R',
  CGC: 'R',
  CGA: 'R',
  CGG: 'R',
  AGT: 'S',
  AGC: 'S',
  AGA: 'R',
  AGG: 'R',
  GGT: 'G',
  GGC: 'G',
  GGA: 'G',
  GGG: 'G',
};

/**
 * 从 frame 位置起三联体读取，末尾不足 3 个碱基丢弃。
 * 简并/未知密码子（含 N 等）→ 'X'。
 */
export function translate(seq: string, frame: 0 | 1 | 2 = 0): string {
  const upper = seq.toUpperCase();
  let out = '';
  for (let i = frame; i + 3 <= upper.length; i += 3) {
    const codon = upper.slice(i, i + 3);
    out += GENETIC_CODE[codon] ?? 'X';
  }
  return out;
}

/** 是否为终止密码子 */
export function isStopCodon(codon: string): boolean {
  return GENETIC_CODE[codon.toUpperCase()] === '*';
}
