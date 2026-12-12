/**
 * 引物二级结构示意图（SVG，纯展示）。
 *
 * 画法：
 *   - 灰色横线 = 糖磷酸骨架；碱基方块 A 链浅红、B 链浅蓝（发夹只有一条链，统一浅红）；
 *   - 互补碱基之间一条浅紫虚线；未配对碱基弱化（无底色、字色更淡）；
 *   - 两端标 5′ / 3′；3′ 端碱基下方一条短横线，3′ 标注加粗；
 *   - 二聚体 = 两条水平反向平行链；发夹 = 横向茎环（下链向右、环、上链向左）。
 *
 * 宽度按碱基列数自适应，超宽时由外层容器负责横向滚动（本组件不自带滚动）。
 */
import { useMemo } from 'react';

import type { PrimerStructure } from '../../core/primerStructures';
import { useThemeMode } from '../../theme/ThemeProvider';

export type PrimerStructureDiagramMode = 'light' | 'dark';

interface DiagramColors {
  /** 糖磷酸骨架 */
  chain: string;
  /** A 链（浅红） */
  aFill: string;
  aText: string;
  /** B 链（浅蓝） */
  bFill: string;
  bText: string;
  /** 互补碱基之间的虚线（浅紫） */
  pair: string;
  /** 5′ / 3′ 标注 */
  label: string;
  /** 未配对碱基 */
  faint: string;
}

const LIGHT_COLORS: DiagramColors = {
  chain: '#C9CED6',
  aFill: '#FBE3E1',
  aText: '#A6392F',
  bFill: '#E2ECFB',
  bText: '#2F5B9E',
  pair: '#C3B2EE',
  label: '#6B7280',
  faint: '#B9BEC6',
};

const DARK_COLORS: DiagramColors = {
  chain: '#4A515C',
  aFill: '#4B2A2B',
  aText: '#F6C3BE',
  bFill: '#22374F',
  bText: '#B7D1F5',
  pair: '#8A79C8',
  label: '#9AA1AC',
  faint: '#5B626D',
};

/** 碱基列宽 */
const COL_W = 17;
/** 碱基方块高 */
const BOX_H = 16;
/** 两条链之间的行距（虚线长度） */
const ROW_GAP = 30;
const PAD_X = 26;
const PAD_Y = 16;
const FONT_SIZE = 10;
const LOOP_FONT_SIZE = 8;

export interface PrimerStructureDiagramProps {
  structure: PrimerStructure;
  /** 5′→3′ 序列 A（二聚体为第一条；发夹为唯一一条） */
  seqA: string;
  /** 5′→3′ 序列 B（异源二聚体必填；同源 / 发夹可省略） */
  seqB?: string;
  /** 主题；默认跟随全局 */
  mode?: PrimerStructureDiagramMode;
  /** 每个碱基的横向宽度（px），默认 17 */
  baseWidth?: number;
}

interface DiagramNode {
  /** 该链上的 0-based 索引 */
  index: number;
  /** 列号（同列即配对位置） */
  col: number;
  base: string;
  paired: boolean;
}

/** 两行链的排版结果 */
interface DiagramLayout {
  armA: DiagramNode[];
  armB: DiagramNode[];
  minCol: number;
  maxCol: number;
  loopLength: number;
  loopFirstIndex: number;
  loopR: number;
  width: number;
  height: number;
  topY: number;
  bottomY: number;
}

function buildLayout(
  structure: PrimerStructure,
  seqA: string,
  seqB: string,
  hairpin: boolean,
  colW: number,
): DiagramLayout {
  const pairedA = new Set<number>();
  const pairedB = new Set<number>();
  for (const pair of structure.pairs) {
    pairedA.add(pair.a);
    pairedB.add(pair.b);
  }
  const stem = structure.basePairs;
  const armA: DiagramNode[] = [];
  const armB: DiagramNode[] = [];
  let loopLength = 0;
  let loopFirstIndex = 0;

  if (hairpin) {
    // 下链（A）= 5′ 臂 + 5′ 侧悬挂；上链（B）= 3′ 臂 + 3′ 侧悬挂
    const stemEnd = structure.aStart + stem - 1;
    for (let x = 0; x <= stemEnd && x < seqA.length; x += 1) {
      armA.push({ index: x, col: x - structure.aStart, base: seqA[x], paired: pairedA.has(x) });
    }
    const topStart = structure.bStart - stem + 1;
    for (let x = Math.max(0, topStart); x < seqA.length; x += 1) {
      armB.push({ index: x, col: structure.bStart - x, base: seqA[x], paired: pairedB.has(x) });
    }
    loopLength = Math.max(0, topStart - stemEnd - 1);
    loopFirstIndex = stemEnd + 1;
  } else {
    for (let i = 0; i < seqA.length; i += 1) {
      armA.push({ index: i, col: i - structure.aStart, base: seqA[i], paired: pairedA.has(i) });
    }
    for (let i = 0; i < seqB.length; i += 1) {
      armB.push({ index: i, col: structure.bStart - i, base: seqB[i], paired: pairedB.has(i) });
    }
  }

  const cols: number[] = [];
  for (const node of armA) {
    cols.push(node.col);
  }
  for (const node of armB) {
    cols.push(node.col);
  }
  const minCol = cols.length > 0 ? Math.min(...cols) : 0;
  const maxCol = cols.length > 0 ? Math.max(...cols) : Math.max(0, stem - 1);
  const loopR = loopLength > 0 ? Math.max(ROW_GAP * 0.62, (loopLength * 7) / Math.PI + 8) : 0;

  return {
    armA,
    armB,
    minCol,
    maxCol,
    loopLength,
    loopFirstIndex,
    loopR,
    width: PAD_X * 2 + (maxCol - minCol + 1) * colW + (loopR > 0 ? loopR + 10 : 0),
    height: PAD_Y * 2 + BOX_H * 2 + ROW_GAP,
    topY: PAD_Y,
    bottomY: PAD_Y + BOX_H + ROW_GAP,
  };
}

export function PrimerStructureDiagram(props: PrimerStructureDiagramProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const colors = (props.mode ?? resolvedMode) === 'dark' ? DARK_COLORS : LIGHT_COLORS;
  const colW = props.baseWidth ?? COL_W;
  const seqA = props.seqA.toUpperCase();
  const seqB = (props.seqB ?? props.seqA).toUpperCase();
  const structure = props.structure;
  const hairpin = structure.kind === 'hairpin';

  const layout = useMemo(
    () => buildLayout(structure, seqA, seqB, hairpin, colW),
    [structure, seqA, seqB, hairpin, colW],
  );

  const xOf = (col: number): number => PAD_X + (col - layout.minCol) * colW;
  const aOnTop = !hairpin;
  const aY = aOnTop ? layout.topY : layout.bottomY;
  const bY = aOnTop ? layout.bottomY : layout.topY;
  const midY = layout.topY + BOX_H / 2 + ROW_GAP / 2;
  const loopR = layout.loopR;
  const loopAnchorX = xOf(layout.maxCol) + colW;
  const pairTop = layout.topY + BOX_H;
  const pairBottom = layout.bottomY;

  /** 一条链：骨架线 + 碱基方块 + 两端 5′/3′ 标注 */
  const renderArm = (nodes: DiagramNode[], y: number, isArmA: boolean): JSX.Element[] => {
    if (nodes.length === 0) {
      return [];
    }
    const fill = isArmA ? colors.aFill : colors.bFill;
    const text = isArmA ? colors.aText : colors.bText;
    // 发夹只有一条序列，3′ 末端索引两条臂相同
    const threePrimeIndex = isArmA || hairpin ? seqA.length - 1 : seqB.length - 1;
    const first = nodes.reduce((m, n) => (n.col < m.col ? n : m), nodes[0]);
    const last = nodes.reduce((m, n) => (n.col > m.col ? n : m), nodes[0]);
    const centerY = y + BOX_H / 2;
    const items: JSX.Element[] = [
      <line
        key={`backbone-${isArmA ? 'a' : 'b'}`}
        x1={xOf(first.col)}
        y1={centerY}
        x2={xOf(last.col) + colW}
        y2={centerY}
        stroke={colors.chain}
        strokeWidth={2}
        strokeLinecap="round"
      />,
    ];

    for (const node of nodes) {
      const x = xOf(node.col);
      if (node.paired) {
        items.push(
          <rect
            key={`box-${isArmA ? 'a' : 'b'}-${node.index}`}
            x={x + 1}
            y={y}
            width={colW - 2}
            height={BOX_H}
            rx={3}
            fill={fill}
          />,
        );
      }
      items.push(
        <text
          key={`base-${isArmA ? 'a' : 'b'}-${node.index}`}
          x={x + colW / 2}
          y={centerY}
          fontSize={FONT_SIZE}
          fontFamily="var(--gp-font-mono, monospace)"
          fontWeight={node.paired ? 600 : 400}
          textAnchor="middle"
          dominantBaseline="central"
          fill={node.paired ? text : colors.faint}
        >
          {node.base}
        </text>,
      );
      if (node.index === threePrimeIndex) {
        // 3′ 端：方块下缘一条短横线，弱化标注但不与碱基混淆
        items.push(
          <line
            key={`tick-${isArmA ? 'a' : 'b'}-${node.index}`}
            x1={x + 2}
            y1={y + BOX_H + 2.5}
            x2={x + colW - 2}
            y2={y + BOX_H + 2.5}
            stroke={colors.label}
            strokeWidth={1.5}
            strokeLinecap="round"
          />,
        );
      }
    }

    items.push(
      <text
        key={`label-left-${isArmA ? 'a' : 'b'}`}
        x={xOf(first.col) - 6}
        y={centerY}
        fontSize={9}
        fontWeight={isArmA ? 600 : 700}
        textAnchor="end"
        dominantBaseline="central"
        fill={colors.label}
      >
        {isArmA ? '5′' : '3′'}
      </text>,
      <text
        key={`label-right-${isArmA ? 'a' : 'b'}`}
        x={xOf(last.col) + colW + 6}
        y={centerY}
        fontSize={9}
        fontWeight={isArmA ? 700 : 600}
        textAnchor="start"
        dominantBaseline="central"
        fill={colors.label}
      >
        {isArmA ? '3′' : '5′'}
      </text>,
    );
    return items;
  };

  const loopPaths: JSX.Element[] = [];
  if (hairpin && loopR > 0) {
    loopPaths.push(
      <path
        key="loop"
        d={`M ${loopAnchorX} ${midY - ROW_GAP / 2} A ${loopR} ${ROW_GAP / 2} 0 0 1 ${loopAnchorX} ${midY + ROW_GAP / 2}`}
        fill="none"
        stroke={colors.chain}
        strokeWidth={2}
      />,
    );
    for (let m = 0; m < layout.loopLength; m += 1) {
      const u = 1 - (m + 0.5) / layout.loopLength;
      const angle = -Math.PI / 2 + Math.PI * u;
      loopPaths.push(
        <text
          key={`loop-base-${m}`}
          x={loopAnchorX + loopR * Math.cos(angle)}
          y={midY + (ROW_GAP / 2) * Math.sin(angle)}
          fontSize={LOOP_FONT_SIZE}
          fontFamily="var(--gp-font-mono, monospace)"
          textAnchor="middle"
          dominantBaseline="central"
          fill={colors.aText}
          opacity={0.75}
        >
          {seqA[layout.loopFirstIndex + m] ?? ''}
        </text>,
      );
    }
  }

  const pairLines = structure.pairs.map((pair, index) => {
    const x = xOf(pair.a - structure.aStart) + colW / 2;
    return (
      <line
        key={`pair-${index}`}
        x1={x}
        y1={pairTop}
        x2={x}
        y2={pairBottom}
        stroke={colors.pair}
        strokeWidth={1.6}
        strokeDasharray="3 3"
        strokeLinecap="round"
      />
    );
  });

  return (
    <svg
      role="img"
      aria-label={`${structure.kind} structure, ΔG ${structure.deltaG} kcal/mol`}
      width={layout.width}
      height={layout.height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      preserveAspectRatio="xMinYMid meet"
      style={{ display: 'block', overflow: 'visible' }}
    >
      {renderArm(layout.armA, aY, true)}
      {renderArm(layout.armB, bY, false)}
      {loopPaths}
      {pairLines}
    </svg>
  );
}

export default PrimerStructureDiagram;
