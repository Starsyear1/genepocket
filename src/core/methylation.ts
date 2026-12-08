/**
 * 甲基化位点预测（dam / dcm / EcoBI / EcoKI / CpG）。
 *
 * 识别序列与甲基化碱基位置按 NEB / REBASE 的通用注释整理：
 *   dam    GATC             → 两条链的腺嘌呤（N6-mA）
 *   dcm    CCWGG (W = A/T)  → 内部胞嘧啶（C5-mC，两条链）
 *   EcoKI  AAC(N6)GTGC      → I 型系统，每链 1 个腺嘌呤
 *   EcoBI  TGA(N8)TGCT      → I 型系统，每链 1 个腺嘌呤
 *   CpG    CG               → 胞嘧啶（C5-mC，真核）
 *
 * 只做序列层面的「可能位点」预测，不区分菌株、不做甲基化保护判断。
 */
import { getLanguage } from '../i18n';
import type { Topology } from '../types';

/** dam / dcm / 两个 I 型系统合并为一组 / CpG */
export type MethylSystem = 'dam' | 'dcm' | 'typeI' | 'cpg';

export type MethylSelections = Record<MethylSystem, boolean>;

export const EMPTY_METHYL_SELECTIONS: MethylSelections = {
  dam: false,
  dcm: false,
  typeI: false,
  cpg: false,
};

export interface MethylSite {
  system: MethylSystem;
  /** 具体系统名：Dam / Dcm / EcoKI / EcoBI / CpG */
  enzyme: string;
  /** 0-based 起点（环状序列不会超过 seqLength） */
  start: number;
  /** 识别序列（IUPAC，正链） */
  motif: string;
  /** 正链上被甲基化的碱基偏移（相对识别序列起点） */
  topOffsets: number[];
  /** 负链上被甲基化的碱基偏移（相对识别序列起点） */
  bottomOffsets: number[];
}

export interface MethylScanResult {
  sites: MethylSite[];
  /** 正链被甲基化的碱基（0-based；环状已回绕） */
  topBases: Set<number>;
  /** 负链被甲基化的碱基（0-based；环状已回绕） */
  bottomBases: Set<number>;
  /** 位点过多被截断（只保留前 MAX_METHYL_SITES 个） */
  truncated: boolean;
}

interface MethylPattern {
  system: MethylSystem;
  enzyme: string;
  motif: string;
  topOffsets: number[];
  bottomOffsets: number[];
}

/** 反向互补（IUPAC 简并碱基保留） */
const COMPLEMENT: Record<string, string> = {
  A: 'T',
  C: 'G',
  G: 'C',
  T: 'A',
  W: 'W',
  N: 'N',
};

export function reverseComplementMotif(motif: string): string {
  return motif
    .split('')
    .reverse()
    .map((char) => COMPLEMENT[char] ?? char)
    .join('');
}

function rc(motif: string, topOffsets: number[], bottomOffsets: number[]): {
  motif: string;
  topOffsets: number[];
  bottomOffsets: number[];
} {
  const length = motif.length;
  return {
    motif: reverseComplementMotif(motif),
    // 正/负链互换：原正链的甲基化碱基在反向序列里变成负链
    topOffsets: bottomOffsets.map((offset) => length - 1 - offset).sort((a, b) => a - b),
    bottomOffsets: topOffsets.map((offset) => length - 1 - offset).sort((a, b) => a - b),
  };
}

const ECO_KI = { motif: 'AACNNNNNNGTGC', topOffsets: [0], bottomOffsets: [10] };
const ECO_BI = { motif: 'TGANNNNNNNNTGCT', topOffsets: [2], bottomOffsets: [11] };

/** 所有可预测的甲基化识别模式（I 型包含正/反两个方向） */
export const METHYL_PATTERNS: readonly MethylPattern[] = [
  { system: 'dam', enzyme: 'Dam', motif: 'GATC', topOffsets: [1], bottomOffsets: [2] },
  { system: 'dcm', enzyme: 'Dcm', motif: 'CCWGG', topOffsets: [1], bottomOffsets: [3] },
  { system: 'typeI', enzyme: 'EcoKI', ...ECO_KI },
  { system: 'typeI', enzyme: 'EcoKI', ...rc(ECO_KI.motif, ECO_KI.topOffsets, ECO_KI.bottomOffsets) },
  { system: 'typeI', enzyme: 'EcoBI', ...ECO_BI },
  { system: 'typeI', enzyme: 'EcoBI', ...rc(ECO_BI.motif, ECO_BI.topOffsets, ECO_BI.bottomOffsets) },
  { system: 'cpg', enzyme: 'CpG', motif: 'CG', topOffsets: [0], bottomOffsets: [1] },
];

/** 单个系统最多列出的位点数（CpG 在长序列上会非常多） */
export const MAX_METHYL_SITES = 2000;

const IUPAC: Record<string, string> = {
  A: 'A',
  C: 'C',
  G: 'G',
  T: 'T',
  W: 'AT',
  N: 'ACGT',
};

/** 在 [seq] 的 [p, p+motif.length) 处是否匹配（支持环状回绕） */
function matchesAt(seq: string, p: number, motif: string): boolean {
  for (let i = 0; i < motif.length; i += 1) {
    const base = seq[(p + i) % seq.length].toUpperCase();
    const allowed = IUPAC[motif[i]] ?? motif[i];
    if (allowed.indexOf(base) === -1) {
      return false;
    }
  }
  return true;
}

/**
 * 扫描甲基化位点。
 *
 * @param sequence 正链序列
 * @param topology linear / circular（环状会跨原点匹配）
 * @param selections 勾选的甲基化系统
 */
export function scanMethylation(
  sequence: string,
  topology: Topology,
  selections: MethylSelections,
): MethylScanResult {
  const sites: MethylSite[] = [];
  const topBases = new Set<number>();
  const bottomBases = new Set<number>();
  const empty: MethylScanResult = { sites, topBases, bottomBases, truncated: false };
  const seq = sequence.toUpperCase();
  const len = seq.length;
  if (len === 0 || !Object.values(selections).some(Boolean)) {
    return empty;
  }

  const circular = topology === 'circular';
  const seen = new Set<string>();
  let truncated = false;
  const patterns = METHYL_PATTERNS.filter((pattern) => selections[pattern.system]);

  for (const pattern of patterns) {
    const span = pattern.motif.length;
    const limit = circular ? len : len - span + 1;
    for (let p = 0; p < limit; p += 1) {
      if (!matchesAt(seq, p, pattern.motif)) {
        continue;
      }
      const key = `${pattern.enzyme}|${p}|${pattern.motif}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      for (const offset of pattern.topOffsets) {
        topBases.add((p + offset) % len);
      }
      for (const offset of pattern.bottomOffsets) {
        bottomBases.add((p + offset) % len);
      }
      if (sites.length < MAX_METHYL_SITES) {
        sites.push({
          system: pattern.system,
          enzyme: pattern.enzyme,
          start: p % len,
          motif: pattern.motif,
          topOffsets: pattern.topOffsets,
          bottomOffsets: pattern.bottomOffsets,
        });
      } else {
        truncated = true;
      }
    }
  }

  sites.sort((a, b) => a.start - b.start || a.enzyme.localeCompare(b.enzyme));
  return { sites, topBases, bottomBases, truncated };
}

/** 系统 → 中文名（位点列表标题用） */
export const METHYL_SYSTEM_LABEL: Record<MethylSystem, string> = {
  dam: 'dam',
  dcm: 'dcm',
  typeI: 'EcoBI / EcoKI',
  cpg: 'CpG',
};

/** 勾选摘要，例如 "dam + dcm" */
export function selectionSummary(selections: MethylSelections): string {
  const parts = (Object.keys(METHYL_SYSTEM_LABEL) as MethylSystem[])
    .filter((system) => selections[system])
    .map((system) => METHYL_SYSTEM_LABEL[system]);
  return parts.length === 0 ? (getLanguage() === 'en' ? 'None selected' : '未选择') : parts.join(' + ');
}
