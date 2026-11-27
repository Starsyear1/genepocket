/**
 * 顶部常驻线性概览轨（GenePad 1:1，约 64px，sticky 在内容区顶部）。
 *
 * - 全序列比例映射：复用 windowXOf({ windowStart:0, windowBases:seqLength })
 * - 蓝色透明视口窗：windowStart/windowBases 由页面随滚动上报，指出当前可见区间
 * - 刻度 0 / 2k / 4k / 6k / 7.6k（按长度自适应 500/1k/2k/5k…）
 * - 彩色特征箭头：gpFeatureColor + gpArrowClip；窄而小（高 10px、字号 8），
 *   浅色下颜色加深（与黑混 35%），渲染宽度 < 26px 只画箭头不画文字；
 *   strand 0（无方向）→ 平头矩形
 * - 不显示酶切信息（用户明确：缩略图不要酶名 / ▼）
 * - 交互：pointerdown / 按住拖动（setPointerCapture）→ onSeek(base)，
 *   视口窗中心跳到该碱基（页面内 scrollToBase）
 */
import Box from '@mui/material/Box';
import { useMemo } from 'react';

import { layoutLinearFeatures, splitFeatureSpans, truncateToWidth, windowXOf } from '../../core/geometry';
import type { Feature, Range } from '../../types';
import {
  GP_SEQ,
  gpArrowClip,
  gpFeatureColor,
  gpFeatureColorDark,
  type GpPalette,
} from '../genepad/gp';

/** 刻度候选步长（bp），取「刻度数 ≤ 6」的最小档 */
const TICK_STEPS: readonly number[] = Object.freeze([
  500, 1000, 2000, 5000, 10000, 20000, 50000, 100000,
]);
const PAD = 12;
const FEATURE_BAND_TOP = 16;
/** 渲染宽度低于该值的特征只画箭头不画文字 */
const FEATURE_TEXT_MIN_W = 26;

export interface GpOverviewTrackProps {
  seqLength: number;
  /** 轨道容器宽（px，含左右内边距） */
  width: number;
  features: readonly Feature[];
  focusBase: number | null;
  selection: Range | null;
  /** 当前可视窗口首碱基（0-based，页面随滚动上报） */
  windowStart?: number;
  /** 当前可视窗口覆盖的碱基数 */
  windowBases?: number;
  palette: GpPalette;
  dark: boolean;
  onSeek: (base: number) => void;
}

/** hex 与黑色按 amount 比例混合（amount=0.35 → 颜色加深 35%） */
function darken(hex: string, amount: number): string {
  const raw = hex.replace('#', '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw;
  if (full.length !== 6) {
    return hex;
  }
  const mix = (channel: string): string => {
    const value = Number.parseInt(channel, 16);
    if (Number.isNaN(value)) {
      return '00';
    }
    return Math.round(value * (1 - amount))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${mix(full.slice(0, 2))}${mix(full.slice(2, 4))}${mix(full.slice(4, 6))}`;
}

function tickLabel(v: number): string {
  if (v >= 1000) {
    return v % 1000 === 0 ? `${v / 1000}k` : `${(v / 1000).toFixed(1)}k`;
  }
  return `${v}`;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measureText(text: string): number {
  if (typeof document === 'undefined') {
    return text.length * 5.0;
  }
  if (measureCtx === null) {
    measureCtx = document.createElement('canvas').getContext('2d');
  }
  if (measureCtx === null) {
    return text.length * 5.0;
  }
  // 与概览轨酶名 / 特征名的实际字号保持一致（fontSize 8 / fontWeight 500），
  // 避让与截断才准确
  measureCtx.font = '500 8px system-ui, -apple-system, sans-serif';
  return measureCtx.measureText(text).width;
}

/** 顶部线性概览轨 */
export function GpOverviewTrack(props: GpOverviewTrackProps): JSX.Element {
  const { seqLength, width, features, palette } = props;
  const innerW = Math.max(1, width - PAD * 2);

  const xOf = useMemo(
    () => windowXOf({ windowStart: 0, windowBases: Math.max(1, seqLength), width: innerW, padding: PAD }),
    [innerW, seqLength],
  );

  // 刻度数字
  const ticks = useMemo(() => {
    const step = TICK_STEPS.find((candidate) => seqLength / candidate <= 6) ?? 100_000;
    const out: number[] = [];
    for (let base = 0; base < seqLength; base += step) {
      out.push(base);
    }
    const last = out[out.length - 1] ?? 0;
    if (seqLength - last > step * 0.35) {
      out.push(seqLength);
    } else if (out.length > 0) {
      out[out.length - 1] = seqLength;
    }
    return out;
  }, [seqLength]);

  /**
   * 特征箭头（单泳道，全序列；strand 0 → 平头矩形）
   */
  const featureBars = useMemo(() => {
    // 跨原点特征（end > seqLength）拆成「末尾 + 开头」两段，避免开头一半不显示
    const items: Array<{ id: string; start: number; end: number; feature: Feature }> = [];
    for (const feature of features) {
      splitFeatureSpans(feature, seqLength).forEach((span, index) => {
        items.push({
          id: `${feature.id}#${index}`,
          start: span.start,
          end: span.end,
          feature,
        });
      });
    }
    return layoutLinearFeatures(items, {
      xOf,
      width,
      padding: PAD,
      maxLanes: 1,
      gap: 3,
      minWidth: 4,
    }).bars;
  }, [features, width, xOf, seqLength]);

  const cursor = props.focusBase ?? (props.selection !== null ? props.selection.start : null);

  // ---- 蓝色透明视口窗（页面随滚动上报的可见区间）----
  const winStart = Math.max(0, Math.min(props.windowStart ?? 0, Math.max(0, seqLength - 1)));
  const winBases = Math.max(1, Math.min(props.windowBases ?? seqLength, seqLength));
  const winLeft = xOf(winStart);
  const winWidth = Math.max(2, (winBases / Math.max(1, seqLength)) * innerW);

  // ---- 交互：pointerdown → 视口窗中心跳到该碱基；按住拖动连续 seek ----
  const seekFromPointer = (event: React.PointerEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const raw = Math.round(((localX - PAD) / innerW) * seqLength);
    props.onSeek(Math.max(0, Math.min(Math.max(0, seqLength - 1), raw)));
  };

  return (
    <Box
      onPointerDown={(event) => {
        // 捕获指针：按住拖出轨道也能连续 seek
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          // 捕获失败不影响点击 seek
        }
        seekFromPointer(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons !== 0) {
          seekFromPointer(event);
        }
      }}
      sx={{
        position: 'sticky',
        top: 0,
        zIndex: 6,
        flex: '0 0 auto',
        height: GP_SEQ.overviewH,
        boxSizing: 'border-box',
        bgcolor: palette.surface,
        borderBottom: `1px solid ${palette.border}`,
        overflow: 'hidden',
        cursor: 'pointer',
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      {/* 刻度数字 */}
      {ticks.map((base) => (
        <Box
          key={`tick-${base}`}
          component="span"
          sx={{
            position: 'absolute',
            left: xOf(base),
            top: 1,
            fontSize: 9,
            lineHeight: '12px',
            color: palette.sub,
            fontVariantNumeric: 'tabular-nums',
            fontFamily: 'var(--gp-font-ui)',
            transform: 'translateX(-1px)',
          }}
        >
          {tickLabel(base)}
        </Box>
      ))}

      {/* 彩色特征箭头（窄而小：高 10px、字号 8；浅色下颜色加深 35%；strand 0 平头） */}
      {featureBars.map((bar) => {
        const feature = bar.item.feature;
        const w = Math.max(4, bar.x2 - bar.x1);
        const strand: 1 | -1 | 0 = feature.strand === 0 ? 0 : feature.strand === -1 ? -1 : 1;
        const baseColor = props.dark
          ? feature.color || gpFeatureColorDark(feature.type, feature.strand)
          : darken(feature.color || gpFeatureColor(feature.type, feature.strand), 0.35);
        const label = truncateToWidth(feature.name, Math.max(0, w - 8), measureText);
        return (
          <Box
            key={bar.item.id}
            title={feature.name}
            sx={{
              position: 'absolute',
              left: bar.x1,
              top: FEATURE_BAND_TOP,
              width: w,
              height: 10,
              bgcolor: baseColor,
              clipPath: gpArrowClip(strand, 6),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              px: '3px',
            }}
          >
            {w >= FEATURE_TEXT_MIN_W && (
              <Box
                component="span"
                sx={{
                  fontSize: 8,
                  lineHeight: '10px',
                  color: palette.text,
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label.text}
              </Box>
            )}
          </Box>
        );
      })}

      {/* 蓝色透明视口窗：框出当前滚动可见区间 */}
      <Box
        sx={{
          position: 'absolute',
          left: winLeft,
          top: 4,
          width: winWidth,
          height: GP_SEQ.overviewH - 24,
          bgcolor: `${palette.blue}38`,
          border: `1px solid ${palette.blue}`,
          borderRadius: '3px',
          boxSizing: 'border-box',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {/* 蓝色竖线光标（focusBase / 选区起点） */}
      {cursor !== null && (
        <Box
          sx={{
            position: 'absolute',
            left: xOf(cursor) - 1,
            top: 0,
            width: 2,
            height: GP_SEQ.overviewH,
            bgcolor: palette.blue,
            zIndex: 2,
          }}
        />
      )}
    </Box>
  );
}

export default GpOverviewTrack;
