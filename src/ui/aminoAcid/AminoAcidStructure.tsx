/**
 * 氨基酸化学结构（骨架式 SVG，ChemDraw ACS Document 1996 风格）。
 *
 * - 键长 / 键角统一，实楔形表示朝向读者、虚楔形表示背离读者；
 * - 原子标签用底色描边（paint-order: stroke）遮住键线，模拟 ChemDraw 的断键留白；
 * - 每个结构按包围盒水平居中，纵向基线一致，便于在表格中并排比较。
 */
import { useMemo } from 'react';

import {
  AA_STRUCTURES,
  structureBounds,
  type AaBond,
} from '../../data/aaStructures';

/** 统一视图框高度（3.5 个键长）；宽度按结构包围盒自适应，保证结构尽量填满卡片 */
const VIEW_H = 3.5;
const VIEW_TOP = -1.75;
const PAD_X = 0.32;

const BOND_W = 0.06;
const FONT = 0.42;

export interface AminoAcidStructureProps {
  /** 单字母代号（A/R/N/D/...） */
  aa: string;
  /** 键线与原子标签颜色 */
  color: string;
  /** 标签描边色（应与所在卡片底色一致，用于断开键线） */
  halo: string;
  /** 渲染高度（宽度按视图框比例自适应） */
  height?: number;
  /** 无障碍描述 */
  label?: string;
}

function Bond({ bond, color }: { bond: AaBond; color: string }): JSX.Element {
  const [ax, ay] = bond.a;
  const [bx, by] = bond.b;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  // 法线（屏幕坐标）
  const nx = -uy;
  const ny = ux;

  if (bond.kind === 'double') {
    const o = 0.085;
    return (
      <>
        <line x1={ax + nx * o} y1={ay + ny * o} x2={bx + nx * o} y2={by + ny * o} stroke={color} strokeWidth={BOND_W} strokeLinecap="round" />
        <line x1={ax - nx * o} y1={ay - ny * o} x2={bx - nx * o} y2={by - ny * o} stroke={color} strokeWidth={BOND_W} strokeLinecap="round" />
      </>
    );
  }

  if (bond.kind === 'wedge') {
    const w0 = 0.03;
    const w1 = 0.115;
    const points = [
      [ax + nx * w0, ay + ny * w0],
      [bx + nx * w1, by + ny * w1],
      [bx - nx * w1, by - ny * w1],
      [ax - nx * w0, ay - ny * w0],
    ]
      .map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`)
      .join(' ');
    return <polygon points={points} fill={color} />;
  }

  if (bond.kind === 'hash') {
    const lines: JSX.Element[] = [];
    const count = 7;
    for (let i = 1; i <= count; i += 1) {
      const t = 0.14 + (i / count) * 0.82;
      const half = 0.02 + (i / count) * 0.085;
      const cx = ax + ux * len * t;
      const cy = ay + uy * len * t;
      lines.push(
        <line
          key={i}
          x1={cx + nx * half}
          y1={cy + ny * half}
          x2={cx - nx * half}
          y2={cy - ny * half}
          stroke={color}
          strokeWidth={BOND_W}
          strokeLinecap="round"
        />,
      );
    }
    return <>{lines}</>;
  }

  return <line x1={ax} y1={ay} x2={bx} y2={by} stroke={color} strokeWidth={BOND_W} strokeLinecap="round" />;
}

export function AminoAcidStructure(props: AminoAcidStructureProps): JSX.Element | null {
  const { aa, color, halo, height = 92, label } = props;
  const structure = AA_STRUCTURES[aa.toUpperCase()];
  const viewBox = useMemo(() => {
    if (structure === undefined) {
      return `-2 ${VIEW_TOP} 4 ${VIEW_H}`;
    }
    const bounds = structureBounds(structure);
    const width = Math.max(2.4, bounds.maxX - bounds.minX + PAD_X * 2);
    return `${bounds.minX - PAD_X} ${VIEW_TOP} ${width} ${VIEW_H}`;
  }, [structure]);

  /** 顶点上的原子标签（O / NH / N / S…）：把相连的键端缩进标签边缘，模拟 ChemDraw 断键 */
  const bonds = useMemo(() => {
    if (structure === undefined) {
      return [];
    }
    const labels = structure.atoms.filter((atom) => atom.anchor === 'middle');
    return structure.bonds.map((bond) => {
      const trim = (p: [number, number], other: [number, number]): [number, number] => {
        const dx = other[0] - p[0];
        const dy = other[1] - p[1];
        const len = Math.hypot(dx, dy) || 1;
        let cut = 0;
        for (const atom of labels) {
          if (Math.hypot(atom.p[0] - p[0], atom.p[1] - p[1]) < 0.06) {
            cut = Math.max(cut, atom.text.length * 0.115 + 0.09);
          }
        }
        const t = Math.min(cut, len * 0.42);
        return [p[0] + (dx / len) * t, p[1] + (dy / len) * t];
      };
      const a = trim([bond.a[0], bond.a[1]], [bond.b[0], bond.b[1]]);
      const b = trim([bond.b[0], bond.b[1]], [bond.a[0], bond.a[1]]);
      return { ...bond, a, b };
    });
  }, [structure]);

  if (structure === undefined) {
    return null;
  }

  return (
    <svg
      viewBox={viewBox}
      width="100%"
      height={height}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={label ?? `${aa} chemical structure`}
      style={{ display: 'block', overflow: 'visible' }}
    >
      {bonds.map((bond, index) => (
        <Bond key={`b${index}`} bond={bond} color={color} />
      ))}
      {structure.atoms.map((atom, index) => (
        <text
          key={`a${index}`}
          x={atom.p[0]}
          y={atom.p[1]}
          fontSize={FONT}
          fontFamily="Arial, Helvetica, sans-serif"
          fontWeight={500}
          fill={color}
          stroke={halo}
          strokeWidth={0.05}
          strokeLinejoin="round"
          paintOrder="stroke"
          textAnchor={atom.anchor === 'middle' ? 'middle' : atom.anchor === 'start' ? 'start' : 'end'}
          dominantBaseline="central"
        >
          {atom.text}
        </text>
      ))}
    </svg>
  );
}

export default AminoAcidStructure;
