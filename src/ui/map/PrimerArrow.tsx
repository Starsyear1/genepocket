/**
 * 引物短箭头（环状图谱外圈 r+16）。
 * 方向：正链 5'→3' 顺时针；反链逆时针（用带箭头的弧表达）。
 */
import { angleOfBase, arrowArcPath } from '../../core/geometry';
import type { Primer } from '../../types';

export interface PrimerArrowProps {
  primer: Primer;
  cx: number;
  cy: number;
  r: number;
  seqLength: number;
  rotationDeg: number;
  color: string;
  selected: boolean;
}

/** 环状引物箭头 */
export function PrimerArrow(props: PrimerArrowProps): JSX.Element {
  const { primer, cx, cy, r, seqLength, rotationDeg } = props;
  const startAngle = angleOfBase(primer.bindStart, seqLength, rotationDeg);
  const endAngle = angleOfBase(Math.max(primer.bindEnd - 1, primer.bindStart), seqLength, rotationDeg);
  const path =
    primer.strand === 1
      ? arrowArcPath(cx, cy, r, startAngle, endAngle + 1, 6)
      : arrowArcPath(cx, cy, r, endAngle + 1, startAngle, 6);

  return (
    <path
      d={path}
      fill={props.color}
      stroke={props.color}
      strokeWidth={props.selected ? 5 : 3}
      vectorEffect="non-scaling-stroke"
    />
  );
}

export default PrimerArrow;
