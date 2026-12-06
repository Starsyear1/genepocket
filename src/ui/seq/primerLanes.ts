/**
 * 引物标签分层（序列视图 / 行高计算共用）。
 *
 * 需求：同一行里多条引物互相压住时，不再重叠隐藏，而是「一层叠一层」——
 * 每条引物分到一条子泳道，行高随子泳道数增高，名字全部可读。
 *
 * 纪律：SeqLine（画）与 SequencePage（算行高）必须用**同一个**布局函数，
 * 否则会出现「行高留了两层，实际只画了一层」的错位。
 */
import type { Primer } from '../../types';

export interface PrimerLaneItem {
  primer: Primer;
  forward: boolean;
  /** 0 = 紧贴碱基的一条；越大越往外 */
  lane: number;
}

export interface PrimerLaneLayout {
  items: PrimerLaneItem[];
  /** 正向引物子泳道数（0 = 本行无正向引物） */
  fwdLanes: number;
  /** 反向引物子泳道数（0 = 本行无反向引物） */
  revLanes: number;
}

/** 单条引物子泳道高度：与旧版 GP_SEQ.primerH / 2（36 / 2）一致 */
export const PRIMER_SUBLANE_H = 18;

/** 名字宽度估算（8.5px 粗体，偏保守，宁多留一层也不压字） */
const LABEL_CHAR_W = 4.9;
const MIN_BAR_W = 10;
const LANE_GAP = 1;

/**
 * 给一行内的引物分配子泳道。
 *
 * @param primers   文档全部引物（函数内部按行过滤）
 * @param rowStart  本行首个碱基（0-based，含）
 * @param rowEnd    本行结束碱基（不含）
 * @param charWidth 单碱基像素宽
 * @param xOf       碱基 → 行内相对像素（两个方向只需同一比例，常数偏移不影响分层）
 */
export function layoutPrimerLanes(
  primers: readonly Primer[],
  rowStart: number,
  rowEnd: number,
  charWidth: number,
  xOf?: (base: number) => number,
): PrimerLaneLayout {
  const xOfBase =
    xOf ?? ((base: number): number => Math.max(0, base - rowStart) * charWidth);
  const fwdEnd: number[] = [];
  const revEnd: number[] = [];
  const items: PrimerLaneItem[] = [];

  const visible = primers
    .filter((primer) => primer.bindEnd > rowStart && primer.bindStart < rowEnd)
    // 左端优先：先放的占靠近碱基的层，后来的往外叠
    .sort((a, b) => a.bindStart - b.bindStart || a.bindEnd - b.bindEnd);

  for (const primer of visible) {
    const x1 = Math.max(0, xOfBase(Math.max(primer.bindStart, rowStart)));
    const x2 = Math.max(x1, xOfBase(Math.min(primer.bindEnd, rowEnd)));
    // 名字向右伸展：把「名字宽度」也算进占位，避免同一层里名字互相压住
    const occupiedEnd = Math.max(
      x2,
      x1 + Math.max(MIN_BAR_W, primer.name.length * LABEL_CHAR_W),
    );
    const forward = primer.strand !== -1;
    const ends = forward ? fwdEnd : revEnd;
    let lane = ends.findIndex((lastEnd) => lastEnd + LANE_GAP <= x1);
    if (lane === -1) {
      lane = ends.length;
    }
    ends[lane] = occupiedEnd;
    items.push({ primer, forward, lane });
  }

  return { items, fwdLanes: fwdEnd.length, revLanes: revEnd.length };
}
