/**
 * 序列页酶切轨道标记（纯函数，可单测）。
 *
 * 目标是「任何情况下不出现两个文字重叠」：
 * 1. 像素上过近（< mergePx）的位点先聚合成一个标记（`▾N`，N = 该位置合并的酶数）
 * 2. 再按 56px 最小文字间距筛选：放得下就画酶名，放不下就只画 `▼`
 *
 * 这样既保留了「密集区有信息」（▾N 可点开列表），又保证视觉干净。
 */

export interface EnzymeMarkerInput {
  name: string;
  /** 位点起点（0-based） */
  base: number;
}

export interface EnzymeMarker {
  /** 屏幕 x（由调用方提供的 xOf 计算） */
  x: number;
  /** 该标记的代表位点（合并时取第一个） */
  base: number;
  /** 该位置上所有酶名（按字母序，便于展示） */
  names: string[];
  /** 合并数量 */
  count: number;
  /** 是否画文字标签 */
  showLabel: boolean;
  /** 文字标签内容（count > 1 时为 `▾N`） */
  label: string;
}

export interface EnzymeMarkerOptions {
  xOf: (base: number) => number;
  /** 像素距离小于该值的位点合并，默认 10 */
  mergePx?: number;
  /** 相邻文字标签的最小起点间距，默认 56 */
  minLabelGapPx?: number;
  /** 文字宽度预算（仅用于聚合标记的自检，默认 6.2px/字符） */
  measure?: (text: string) => number;
}

/**
 * 生成酶切轨道标记。
 * @returns 按 x 升序的标记数组
 */
export function groupEnzymeMarkers(
  sites: readonly EnzymeMarkerInput[],
  opts: EnzymeMarkerOptions,
): EnzymeMarker[] {
  const mergePx = opts.mergePx ?? 10;
  const minLabelGap = opts.minLabelGapPx ?? 56;
  const measure = opts.measure ?? ((text: string) => text.length * 6.2);

  const sorted = sites
    .map((site) => ({ ...site, x: opts.xOf(site.base) }))
    .sort((a, b) => a.x - b.x || a.base - b.base);

  /** 第一步：像素聚簇 */
  const merged: Array<{ x: number; base: number; names: string[] }> = [];
  for (const site of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && site.x - last.x < mergePx) {
      last.names.push(site.name);
      continue;
    }
    merged.push({ x: site.x, base: site.base, names: [site.name] });
  }

  /** 第二步：按 56px 间距决定是否画文字 */
  const markers: EnzymeMarker[] = [];
  let lastLabelEnd = Number.NEGATIVE_INFINITY;
  for (const group of merged) {
    const names = [...new Set(group.names)].sort((a, b) => a.localeCompare(b));
    const count = names.length;
    const label = count > 1 ? `▾${count}` : names[0];
    const fits = group.x >= lastLabelEnd + minLabelGap;
    markers.push({
      x: group.x,
      base: group.base,
      names,
      count,
      showLabel: fits,
      label,
    });
    if (fits) {
      lastLabelEnd = group.x + measure(label);
    }
  }
  return markers;
}
