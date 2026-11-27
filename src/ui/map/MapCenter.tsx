/**
 * 环心信息（GenePad 化）。
 *
 * 两行：
 *   - `<长度>` 大号深灰（如 `7,603 bp`，带千分位）
 *   - 文档文件名小号浅灰（长名按可用宽度截断）
 *
 * 原「Circular / Linear」小字行已换成 doc.name；拓扑由环/线分支本身表达。
 */
import { formatLength } from '../../core/format';

export interface MapCenterProps {
  /** 文档文件名（长名自动截断） */
  name: string;
  seqLength: number;
  cx: number;
  cy: number;
  radius: number;
  /** 大号文字色（深灰） */
  textColor: string;
  /** 小号文字色（浅灰） */
  secondaryColor: string;
}

/** 环心信息 */
export function MapCenter(props: MapCenterProps): JSX.Element {
  const { cx, cy, radius } = props;
  const big = Math.max(16, Math.min(30, radius / 5.5));
  const small = Math.max(10, Math.min(15, radius / 11));
  // 文件名按环内可用宽度截断（小字号 × 0.6px/字符估算，两侧各留 8% 余量）
  const maxChars = Math.max(6, Math.floor((radius * 1.7) / (small * 0.6)));
  const name =
    props.name.length > maxChars ? `${props.name.slice(0, maxChars - 1)}…` : props.name;

  return (
    <g pointerEvents="none">
      <text
        x={cx}
        y={cy - 2}
        textAnchor="middle"
        fill={props.textColor}
        fontSize={big}
        fontWeight={700}
      >
        {formatLength(props.seqLength)}
      </text>
      <text
        x={cx}
        y={cy + big * 0.95}
        textAnchor="middle"
        fill={props.secondaryColor}
        fontSize={small}
      >
        {name}
      </text>
    </g>
  );
}

export default MapCenter;
