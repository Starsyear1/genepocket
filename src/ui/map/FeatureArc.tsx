/**
 * 特征弧（环状图谱，GenePad 1:1 复刻）。
 *
 * - 颜色由「渲染层」传入：调用方用 `gpFeatureColor(feature.type, feature.strand)`
 *   映射，绝不写回 `feature.color`。
 * - 画在双环带的内侧 / 外侧（半径 r 由调用方按链方向决定），粗描边 + 箭头端，
 *   形成 GenePad 那种「彩色箭头弧贴着黑色圆环」的效果。
 * - 跨原点不需要特判：`endAngle - startAngle` 超过 360 时由 arcPath 自动拆段。
 */
import { angleOfBase, arrowArcPath, arcPath } from '../../core/geometry';
import type { Feature } from '../../types';

export interface FeatureArcProps {
  feature: Feature;
  cx: number;
  cy: number;
  r: number;
  seqLength: number;
  rotationDeg: number;
  /** 渲染层映射色（gpFeatureColor），不是 feature.color */
  color: string;
  selected: boolean;
  dimmed: boolean;
}

/** 环状特征弧 */
export function FeatureArc(props: FeatureArcProps): JSX.Element {
  const { feature, cx, cy, r, seqLength, rotationDeg } = props;
  const startAngle = angleOfBase(feature.start, seqLength, rotationDeg);
  const span = ((feature.end - feature.start) / Math.max(1, seqLength)) * 360;
  // 极短特征也保证有可见的弧与箭头，退化成纯三角形会让命中区消失
  const endAngle = startAngle + Math.max(span, 1.5);
  const head = Math.min(9, Math.max(4, span * 0.3));

  const path =
    feature.strand === 0
      ? arcPath(cx, cy, r, startAngle, endAngle)
      : feature.strand === 1
        ? arrowArcPath(cx, cy, r, startAngle, endAngle, head)
        : arrowArcPath(cx, cy, r, endAngle, startAngle, head);

  return (
    <path
      d={path}
      fill="none"
      stroke={props.color}
      strokeWidth={props.selected ? 14 : 10}
      strokeLinecap="butt"
      strokeLinejoin="round"
      opacity={props.dimmed ? 0.35 : 1}
      vectorEffect="non-scaling-stroke"
    />
  );
}

export default FeatureArc;
