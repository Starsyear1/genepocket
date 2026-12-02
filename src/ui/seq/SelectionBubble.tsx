/**
 * 选区信息卡。默认就近浮在选区上/下方（白色圆角卡 + 阴影）并 clamp 到视口；
 * 竖屏可固定为底部 TabBar 上方的白色留白条（无圆角 / 无阴影）；
 * 横屏作为顶栏 Aa 左侧的行内信息（透明底、无边框）。内容包括：
 *   `3418..3451`（范围，深灰）/ `34 bp`（蓝色粗体）/ `GC: 70.6%` / `Tm: 75.1 °C` / `复制`
 * 浮动模式右上角可显示区间内酶名（灰字 `Eco72I`）+ 灰 ▼。
 *
 * GC 由选区序列实算，Tm 用 core/tm.calculateTm()，复制走页面传入的剪贴板回调。
 */
import Box from '@mui/material/Box';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { rangeLength, sliceRange, toDisplayBase } from '../../core/coords';
import { groupThousands } from '../../core/format';
import { gcContent } from '../../core/seq';
import { calculateTm } from '../../core/tm';
import { gpT } from '../../i18n/gp';
import type { Range, TmOptions, Topology } from '../../types';
import type { GpPalette } from '../gp/gp';

export type SelectionBubblePlacement = 'floating' | 'bottom' | 'topbar';

export interface SelectionBubbleProps {
  range: Range;
  sequence: string;
  seqLength: number;
  topology: Topology;
  tmOpts: TmOptions;
  /** viewport 坐标（pointer 位置 / 长按点），由 usePointerSelect 上报；bottom/topbar 可不传 */
  anchor: { x: number; y: number } | null;
  palette: GpPalette;
  onCopy: () => void;
  /** 区间内酶名（灰字，右上角） */
  enzymeName?: string | null;
  onEnzyme?: () => void;
  /** 默认就近浮动；bottom = 竖屏底部白色留白条；topbar = 横屏顶栏 Aa 左侧 */
  placement?: SelectionBubblePlacement;
}

/** 卡片估测尺寸（首帧用于定位，渲染后按真实尺寸修正，避免横向溢出） */
const BUBBLE_W = 250;
const BUBBLE_H = 44;
const GAP = 14;
const EDGE = 8;

/** 监听视口尺寸，横竖屏切换后重新 clamp */
function useViewportSize(): { w: number; h: number } {
  const [size, setSize] = useState(() => ({
    w: typeof window === 'undefined' ? 360 : window.innerWidth,
    h: typeof window === 'undefined' ? 640 : window.innerHeight,
  }));
  useEffect(() => {
    const update = (): void => {
      setSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return size;
}

/** 选区信息泡 */
export function SelectionBubble(props: SelectionBubbleProps): JSX.Element | null {
  const {
    range,
    sequence,
    seqLength,
    topology,
    tmOpts,
    anchor,
    palette,
    placement = 'floating',
  } = props;

  const stats = useMemo(() => {
    const seq = sliceRange(sequence, range, topology);
    const len = rangeLength(range, seqLength, topology);
    const gc = gcContent(seq);
    const tm = calculateTm(seq, tmOpts);
    const start1 = groupThousands(toDisplayBase(range.start, seqLength));
    const end1 = groupThousands(toDisplayBase(Math.max(range.start, range.end - 1), seqLength));
    return { len, gc, tm, rangeText: `${start1}..${end1}` };
  }, [sequence, range, seqLength, topology, tmOpts]);

  const viewport = useViewportSize();
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [bubbleSize, setBubbleSize] = useState({ w: BUBBLE_W, h: BUBBLE_H });

  // 内容宽度随范围/酶名变化，渲染后按真实尺寸重新定位，保证不越界
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (el === null) {
      return;
    }
    const rect = el.getBoundingClientRect();
    if (Math.abs(rect.width - bubbleSize.w) > 0.5 || Math.abs(rect.height - bubbleSize.h) > 0.5) {
      setBubbleSize({ w: rect.width, h: rect.height });
    }
  }, [bubbleSize.w, bubbleSize.h, range, seqLength, viewport.w, viewport.h, props.enzymeName]);

  if (placement === 'floating' && anchor === null) {
    return null;
  }

  const vw = viewport.w;
  const vh = viewport.h;
  const maxWidth = Math.max(120, vw - EDGE * 2);
  const width = Math.min(bubbleSize.w, maxWidth);
  const height = bubbleSize.h;

  let left = 0;
  let top = 0;
  if (placement === 'floating' && anchor !== null) {
    left = Math.max(EDGE, Math.min(anchor.x - width / 2, vw - width - EDGE));
    top = anchor.y - height - GAP;
    if (top < EDGE) {
      top = anchor.y + GAP;
    }
    top = Math.max(EDGE, Math.min(top, vh - height - EDGE));
  }

  const gcLabel = stats.gc === null ? '—' : `${stats.gc.toFixed(1)}%`;
  const tmL = stats.tm === null ? '—' : `${stats.tm.toFixed(1)} °C`;

  return (
    <Box
      ref={bubbleRef}
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 1,
        rowGap: 0.25,
        px: 1.25,
        py: 0.75,
        minHeight: BUBBLE_H,
        boxSizing: 'border-box',
        bgcolor: palette.surface,
        color: palette.text,
        border: `1px solid ${palette.border}`,
        borderRadius: '10px',
        boxShadow: '0 6px 20px rgba(0,0,0,0.20)',
        opacity: 0.97,
        backdropFilter: 'blur(3px)',
        fontFamily: 'var(--gp-font-ui)',
        fontSize: 12,
        whiteSpace: 'nowrap',
        userSelect: 'none',
        ...(placement === 'floating'
          ? {
              position: 'fixed',
              left,
              top,
              maxWidth,
              maxHeight: `calc(100vh - ${EDGE * 2}px)`,
              // 必须低于 MUI Dialog/BottomSheet（1300），否则会盖住弹窗并拦截点击
              zIndex: 1200,
              // 卡片本体不拦指针：气泡常浮在选中行上方，会挡住蓝手柄 / 选区热区，
              // 让手指"穿透"到下面的序列仍能拉起分界线；只有按钮自己接收点击
              pointerEvents: 'none',
            }
          : {}),
        ...(placement === 'bottom'
          ? {
              // 铺满 TabBar 上方的白色留白条：无圆角、无阴影、无边框
              position: 'fixed',
              left: 0,
              right: 0,
              bottom: 'calc(var(--gp-tabbar-height, 56px) + var(--gp-safe-bottom, 0px))',
              width: '100%',
              maxWidth: '100vw',
              height: 'var(--gp-safe-bottom-extra, 32px)',
              minHeight: 0,
              px: '12px',
              py: 0,
              gap: 1,
              rowGap: 0,
              flexWrap: 'nowrap',
              bgcolor: palette.surface,
              border: 'none',
              borderRadius: 0,
              boxShadow: 'none',
              opacity: 1,
              backdropFilter: 'none',
              fontSize: 11.5,
              overflow: 'hidden',
              zIndex: 1200,
              pointerEvents: 'none',
            }
          : {}),
        ...(placement === 'topbar'
          ? {
              // 顶栏操作区里的行内信息：透明底，不做成浮窗
              position: 'relative',
              flex: '0 0 auto',
              maxWidth: 'min(44vw, 480px)',
              minHeight: 0,
              px: 0.5,
              py: 0,
              gap: 0.75,
              rowGap: 0,
              fontSize: 11,
              flexWrap: 'nowrap',
              bgcolor: 'transparent',
              border: 'none',
              borderRadius: 0,
              boxShadow: 'none',
              opacity: 1,
              backdropFilter: 'none',
              zIndex: 'auto',
              pointerEvents: 'auto',
            }
          : {}),
      }}
    >
      {/* 范围（深灰）；空间不够时只压缩这一段，bp / GC / Tm / 复制保持完整 */}
      <Box
        component="span"
        sx={{
          color: palette.text,
          fontVariantNumeric: 'tabular-nums',
          flexShrink: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {stats.rangeText}
      </Box>

      {/* N bp（蓝色粗体） */}
      <Box component="span" sx={{ color: palette.blue, fontWeight: 700, flexShrink: 0 }}>
        {`${groupThousands(stats.len)} ${gpT('gp.sel.bp', 'bp', 'bp')}`}
      </Box>

      {/* GC */}
      <Box component="span" sx={{ color: palette.sub, flexShrink: 0 }}>
        {`${gpT('gp.sel.gc', 'GC', 'GC')}: ${gcLabel}`}
      </Box>

      {/* Tm */}
      <Box component="span" sx={{ color: palette.sub, flexShrink: 0 }}>
        {`${gpT('gp.sel.tm', 'Tm', 'Tm')}: ${tmL}`}
      </Box>

      {/* 复制（蓝色文字按钮） */}
      <Box
        component="button"
        type="button"
        onClick={props.onCopy}
        sx={{
          border: 'none',
          background: 'transparent',
          p: 0,
          px: 0.25,
          ml: 'auto',
          display: 'inline-flex',
          alignItems: 'center',
          alignSelf: 'stretch',
          color: palette.blue,
          fontWeight: 600,
          fontSize: 12,
          cursor: 'pointer',
          pointerEvents: 'auto',
          fontFamily: 'inherit',
          '&:active': { opacity: 0.6 },
        }}
      >
        {gpT('gp.sel.copy', '复制', 'Copy')}
      </Box>

      {/* 右上角：区间内酶名（灰字）+ 灰 ▼；底部条 / 顶栏空间紧，只在浮动卡片显示 */}
      {placement === 'floating' && props.enzymeName != null && props.enzymeName.length > 0 && (
        <Box
          component="button"
          type="button"
          onClick={props.onEnzyme}
          sx={{
            border: 'none',
            background: 'transparent',
            p: 0,
            ml: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.25,
            color: palette.sub,
            fontSize: 10.5,
            cursor: props.onEnzyme ? 'pointer' : 'default',
            pointerEvents: 'auto',
            fontFamily: 'inherit',
          }}
        >
          {props.enzymeName}
          <Box component="span" sx={{ fontSize: 9, color: palette.faint }}>
            ▼
          </Box>
        </Box>
      )}
    </Box>
  );
}

export default SelectionBubble;
