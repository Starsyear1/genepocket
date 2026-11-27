/**
 * 酶切反应片段计算（纯算术，不扫序列）。
 *
 * 输入每个酶的全部位点，按正链切口 cutTop 归并成切点，
 * 相邻切点之间即一个片段：
 *   - 环状：首尾相接，最后一段跨原点（end 可 > seqLength）；
 *   - 线性：两端各有一段不完整片段，端点的切酶 / 突出端显示为「—」。
 *
 * 突出端类型取自酶的 overhang 字段（<0 → 5' 突出；>0 → 3' 突出；0 → 平端），
 * 与位点所在链无关：同一个酶在两条链上切出的末端类型相同。
 */
import type { EnzymeSite, Topology } from '../types';

export interface DigestEnzymeInput {
  name: string;
  /** 酶自身的突出端：<0 → 5'；>0 → 3'；0 → 平端 */
  overhang: number;
  sites: readonly EnzymeSite[];
}

export interface DigestFragment {
  /** 片段起点（0-based，含） */
  start: number;
  /** 片段终点（0-based，不含）；环状跨原点时可 > seqLength */
  end: number;
  length: number;
  /** 起点处的切酶（可能多个酶同位点） */
  leftCutters: string[];
  /** 起点切酶的突出端类型（0 = 端点无切酶） */
  leftOverhang: number;
  /** 终点处的切酶 */
  rightCutters: string[];
  /** 终点切酶的突出端类型（0 = 端点无切酶） */
  rightOverhang: number;
}

interface CutPoint {
  enzymes: string[];
  overhang: number;
}

function normalizePos(pos: number, seqLength: number, topology: Topology): number {
  if (topology === 'circular') {
    return ((pos % seqLength) + seqLength) % seqLength;
  }
  return Math.min(seqLength, Math.max(0, pos));
}

/** 计算酶切反应片段表 */
export function digestFragments(
  inputs: readonly DigestEnzymeInput[],
  seqLength: number,
  topology: Topology,
): DigestFragment[] {
  if (seqLength <= 0) {
    return [];
  }
  const byPos = new Map<number, CutPoint>();
  for (const input of inputs) {
    for (const site of input.sites) {
      const pos = normalizePos(site.cutTop, seqLength, topology);
      const existing = byPos.get(pos);
      if (existing === undefined) {
        byPos.set(pos, { enzymes: [input.name], overhang: input.overhang });
      } else if (!existing.enzymes.includes(input.name)) {
        existing.enzymes.push(input.name);
      }
    }
  }
  // 线性序列末端（= seqLength）的切口不产生片段边界
  const positions = [...byPos.keys()]
    .filter((pos) => topology === 'circular' || pos < seqLength)
    .sort((a, b) => a - b);

  if (positions.length === 0) {
    return [
      {
        start: 0,
        end: seqLength,
        length: seqLength,
        leftCutters: [],
        leftOverhang: 0,
        rightCutters: [],
        rightOverhang: 0,
      },
    ];
  }

  const out: DigestFragment[] = [];
  const cutAt = (pos: number): CutPoint | undefined => byPos.get(pos);

  if (topology === 'circular') {
    for (let i = 0; i < positions.length; i += 1) {
      const start = positions[i];
      const nextIndex = i + 1 < positions.length ? i + 1 : 0;
      const end = nextIndex === 0 ? positions[0] + seqLength : positions[nextIndex];
      const left = cutAt(start);
      const right = cutAt(positions[nextIndex]);
      out.push({
        start,
        end,
        length: end - start,
        leftCutters: left?.enzymes ?? [],
        leftOverhang: left?.overhang ?? 0,
        rightCutters: right?.enzymes ?? [],
        rightOverhang: right?.overhang ?? 0,
      });
    }
    return out;
  }

  // 线性：第一个切点之前的不完整片段
  const first = positions[0];
  if (first > 0) {
    const right = cutAt(first);
    out.push({
      start: 0,
      end: first,
      length: first,
      leftCutters: [],
      leftOverhang: 0,
      rightCutters: right?.enzymes ?? [],
      rightOverhang: right?.overhang ?? 0,
    });
  }
  for (let i = 0; i < positions.length; i += 1) {
    const start = positions[i];
    const end = i + 1 < positions.length ? positions[i + 1] : seqLength;
    if (end <= start) {
      continue;
    }
    const left = cutAt(start);
    const right = i + 1 < positions.length ? cutAt(positions[i + 1]) : undefined;
    out.push({
      start,
      end,
      length: end - start,
      leftCutters: left?.enzymes ?? [],
      leftOverhang: left?.overhang ?? 0,
      rightCutters: right?.enzymes ?? [],
      rightOverhang: right?.overhang ?? 0,
    });
  }
  return out;
}

/** 突出端显示：-1 → 5'，1 → 3'，0 → 平端 */
export function overhangKind(overhang: number): -1 | 0 | 1 {
  if (overhang < 0) {
    return -1;
  }
  return overhang > 0 ? 1 : 0;
}
