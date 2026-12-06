/**
 * ORF 轨道泳道排布：同一行内重叠的 ORF 自动分到不同泳道，避免相互覆盖。
 *
 * 输入为整条序列的 ORF 列表与当前行的碱基区间 [rowStart, rowEnd)；
 * 采用「按起点排序 + 贪心放第一条可容纳泳道」的区间着色算法，
 * 返回每个 ORF 的泳道号与总泳道数（决定本行 ORF 轨道高度）。
 */
import type { Orf } from '../../core/orfs';
import { splitFeatureSpans } from '../../core/geometry';

export interface OrfLaneItem {
  orf: Orf;
  lane: number;
  /** 本行可见区间（跨原点 ORF 的环绕段单独一条，from/to 为拆分后的坐标） */
  from: number;
  to: number;
}

export interface OrfLaneLayout {
  items: OrfLaneItem[];
  laneCount: number;
}

/**
 * 计算某一行可见 ORF 的泳道分配。
 * 传入 seqLength 时，跨原点 ORF（end > seqLength）会拆成「末尾 + 开头」两段，
 * 与特征条一致，避免序列开头那一段 ORF 轨道缺失。
 */
export function layoutOrfLanes(
  orfs: readonly Orf[],
  rowStart: number,
  rowEnd: number,
  seqLength?: number,
): OrfLaneLayout {
  const spans: Array<{ orf: Orf; start: number; end: number }> = [];
  for (const orf of orfs) {
    const parts =
      seqLength !== undefined && orf.end > seqLength
        ? splitFeatureSpans(orf, seqLength)
        : [{ start: orf.start, end: orf.end }];
    for (const part of parts) {
      spans.push({ orf, start: part.start, end: part.end });
    }
  }
  const visible = spans
    .filter((span) => span.end > rowStart && span.start < rowEnd)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const laneEnds: number[] = [];
  const items: OrfLaneItem[] = [];
  for (const span of visible) {
    const start = Math.max(span.start, rowStart);
    const end = Math.min(span.end, rowEnd);
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    items.push({ orf: span.orf, lane, from: start, to: end });
  }
  return { items, laneCount: laneEnds.length };
}
