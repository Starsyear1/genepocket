/**
 * 比对覆盖区间高亮弧（含方向箭头，PRD §5.5 第 6 条）。
 * 数据来自 `uiStore.highlightRange`（source = 'align'）。
 */
import { angleOfBase, arrowArcPath } from '../../core/geometry';
import type { Range, Strand } from '../../types';

export interface CoverageArcProps {
  range: Range;
  strand: Strand;
  cx: number;
  cy: number;
  r: number;
  seqLength: number;
  rotationDeg: number;
  color: string;
}

/** 比对覆盖弧 */
export function CoverageArc(props: CoverageArcProps): JSX.Element {
  const { range, cx, cy, r, seqLength, rotationDeg } = props;
  const startAngle = angleOfBase(range.start, seqLength, rotationDeg);
  const span = ((range.end - range.start) / Math.max(1, seqLength)) * 360;
  const endAngle = startAngle + span;
  const path =
    props.strand === -1
      ? arrowArcPath(cx, cy, r, endAngle, startAngle, 10)
      : arrowArcPath(cx, cy, r, startAngle, endAngle, 10);

  return (
    <path
      d={path}
      fill="none"
      stroke={props.color}
      strokeWidth={20}
      opacity={0.35}
      strokeLinecap="butt"
      vectorEffect="non-scaling-stroke"
    />
  );
}

export default CoverageArc;
