/**
 * 对齐结果的「可视投影」（纯函数，便于单测）。
 *
 * `AlignResult.cigar` 是参考为基准的游程编码：
 *   M/X = 参考与读段同时前进；I = 读段多出（参考占位）；D = 参考多出（读段占位）
 * 这里把它展开成逐列，用于「参考行 / 符号行 / 测序行」三段式对齐视图。
 *
 * 符号约定（PRD §5.5 第 5 条）：`‖` 匹配、`∴` 错配、`-` 插入/缺失。
 * 颜色不是唯一信息通道，符号本身即可区分。
 */
import { reverseComplement } from '../../core/seq';
import type { AlignResult } from '../../types';

export interface AlignColumn {
  refBase: string;
  queryBase: string;
  symbol: '‖' | '∴' | '-';
  /** 该列对应的参考坐标（0-based；插入列沿用前一列） */
  refPos: number;
  /** 该列对应的读段坐标（0-based，已按比对方向定向；占位列沿用当前位置） */
  queryPos: number;
}

export interface AlignWindow {
  startRef: number;
  refLine: string;
  symLine: string;
  queryLine: string;
}

/**
 * 展开成逐列对齐。
 * @param queryRange 读段有效区间；正向时从 start 开始消费，反向时先反转互补
 */
export function projectAlignment(
  reference: string,
  query: string,
  result: AlignResult,
): AlignColumn[] {
  const oriented = result.strand === -1 ? reverseComplement(query) : query;
  const refLength = Math.max(1, reference.length);
  const columns: AlignColumn[] = [];
  let refPos = result.refRange.start;
  let queryPos = result.queryRange.start;

  for (const op of result.cigar) {
    for (let k = 0; k < op.length; k += 1) {
      if (op.kind === 'I') {
        columns.push({
          refBase: '-',
          queryBase: oriented[queryPos] ?? '-',
          symbol: '-',
          refPos: Math.max(0, refPos - 1),
          queryPos,
        });
        queryPos += 1;
        continue;
      }
      const refBase = reference[refPos % refLength] ?? 'N';
      if (op.kind === 'D') {
        columns.push({ refBase, queryBase: '-', symbol: '-', refPos, queryPos });
        refPos += 1;
        continue;
      }
      const queryBase = oriented[queryPos] ?? '-';
      columns.push({
        refBase,
        queryBase,
        symbol: refBase.toUpperCase() === queryBase.toUpperCase() ? '‖' : '∴',
        refPos,
        queryPos,
      });
      refPos += 1;
      queryPos += 1;
    }
  }
  return columns;
}

/** 截取差异附近 ±window 列 */
export function sliceAlignWindow(
  columns: readonly AlignColumn[],
  refPos: number,
  span: number,
  window = 30,
): AlignWindow | null {
  if (columns.length === 0) {
    return null;
  }
  let at = columns.findIndex((column) => column.refPos >= refPos);
  if (at < 0) {
    at = columns.length - 1;
  }
  const from = Math.max(0, at - window);
  const to = Math.min(columns.length, at + Math.max(1, span) + window);
  const slice = columns.slice(from, to);
  if (slice.length === 0) {
    return null;
  }
  return {
    startRef: slice[0].refPos,
    refLine: slice.map((column) => column.refBase).join(''),
    symLine: slice.map((column) => column.symbol).join(''),
    queryLine: slice.map((column) => column.queryBase).join(''),
  };
}
