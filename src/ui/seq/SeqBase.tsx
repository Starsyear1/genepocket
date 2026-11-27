/**
 * 单碱基渲染单元。
 *
 * 固定宽度（`charWidth` px）+ 等宽字体，是「缩放后刻度不错位」的基础。
 * 颜色只作辅助信息通道：选中/高亮同时有背景色，搜索当前命中还有下划线。
 */
import Box from '@mui/material/Box';

export interface SeqBaseProps {
  base: string;
  charWidth: number;
  color: string;
  /** 选中态 */
  selected?: boolean;
  /** 高亮（酶切/比对/跳转） */
  highlighted?: boolean;
  /** 搜索命中 */
  hit?: boolean;
  /** 搜索 / 引物错配位点（用不同底色突出） */
  mismatch?: boolean;
  /** 当前搜索命中（额外下划线） */
  active?: boolean;
  /** 非 ACGT（简并碱基）用次级色 */
  muted?: boolean;
  /** 用户着色（'#RRGGBB'）；undefined / null = 未着色 */
  paint?: string | null;
  /** 被甲基化的碱基（灰色显示，与普通碱基区分） */
  methylated?: boolean;
  selectionColor: string;
  highlightColor: string;
  hitColor: string;
}

/** 单碱基 */
export function SeqBase(props: SeqBaseProps): JSX.Element {
  // GenePad：橙黄选区高亮由 SelectionOverlay 在「碱基之下」统一绘制（跨越正/反链），
  // 这里 selected 不画背景，只保持深色文字；highlight / hit 仍走逐碱基背景。
  // 甲基化碱基：浅蓝底 + 深蓝字，比灰色更醒目
  const methylBg = props.methylated === true && props.selected !== true && props.highlighted !== true && props.hit !== true
    ? '#D5E6FF'
    : 'transparent';

  const bg = props.selected === true
    ? 'transparent'
    : props.mismatch === true
      ? '#FFC9C9'
      : props.highlighted === true
        ? props.highlightColor
        : props.hit === true
          ? props.hitColor
          : props.paint != null
            ? `${props.paint}2E`
            : methylBg;

  return (
    <Box
      component="span"
      sx={{
        display: 'inline-block',
        width: props.charWidth,
        textAlign: 'center',
        color:
          props.mismatch === true
            ? '#A61B1B'
            : props.paint ??
              (props.methylated === true
                ? '#0B4FA8'
                : props.muted === true
                  ? undefined
                  : props.color),
        fontWeight: props.mismatch === true || props.paint != null ? 700 : undefined,
        bgcolor: bg,
        borderRadius: props.selected === true ? '2px' : 0,
        textDecoration: props.active === true ? 'underline' : 'none',
        textDecorationThickness: '2px',
        textUnderlineOffset: '1px',
        opacity: props.muted === true ? 0.55 : 1,
      }}
    >
      {props.base}
    </Box>
  );
}

export default SeqBase;
