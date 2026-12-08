/**
 * AB1 四色峰图（Sanger 色谱）。
 *
 * 横向按碱基展开，宽度 = 碱基数 × 8px，外层横向滚动；不压缩整条读段，
 * 保证每个碱基的峰和字母都能看清。四色顺序沿用序列页：
 * A 绿 / T 红 / G 琥珀 / C 蓝。
 */
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';

import type { Ab1Trace } from '../../core/ab1';
import { gpT } from '../../i18n/gp';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

const BASE_COLORS: Record<'A' | 'C' | 'G' | 'T', string> = {
  A: '#2e9e4f',
  C: '#2f6fdb',
  G: '#d99a00',
  T: '#d64545',
};

const PLOT_TOP = 18;
const PLOT_HEIGHT = 150;
const LETTER_Y = 186;
const QUALITY_TOP = 198;
const QUALITY_HEIGHT = 18;
const SVG_HEIGHT = 224;
const BASE_WIDTH = 8;
const PADDING_X = 12;

/** 把一条通道压成 SVG polyline 点串 */
function channelPoints(values: readonly number[], width: number, scanCount: number, max: number): string {
  if (values.length === 0 || scanCount <= 0 || max <= 0) {
    return '';
  }
  const step = Math.max(1, Math.floor(values.length / 3200));
  const points: string[] = [];
  for (let index = 0; index < values.length; index += step) {
    const x = PADDING_X + (index / scanCount) * width;
    const y = PLOT_TOP + (1 - values[index] / max) * PLOT_HEIGHT;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

export interface Ab1ChromatogramProps {
  trace: Ab1Trace;
  /** 高度上限由外层控制；默认完整展示 */
  compact?: boolean;
}

export function Ab1Chromatogram(props: Ab1ChromatogramProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  useUiStore((state) => state.language);
  const { trace } = props;

  const geometry = useMemo(() => {
    const width = Math.max(640, trace.bases.length * BASE_WIDTH);
    let max = 1;
    for (const channel of [trace.channels.A, trace.channels.C, trace.channels.G, trace.channels.T]) {
      for (const value of channel) {
        if (value > max) {
          max = value;
        }
      }
    }
    return {
      width,
      max,
      paths: {
        A: channelPoints(trace.channels.A, width, trace.scanCount, max),
        C: channelPoints(trace.channels.C, width, trace.scanCount, max),
        G: channelPoints(trace.channels.G, width, trace.scanCount, max),
        T: channelPoints(trace.channels.T, width, trace.scanCount, max),
      },
    };
  }, [trace]);

  const sampled = trace.bases.slice(0, 160);
  const qualityMax = Math.max(1, ...trace.qualities);

  return (
    <Box
      sx={{
        border: `1px solid ${tokens.border}`,
        borderRadius: '10px',
        bgcolor: tokens.bg.surface,
        overflow: 'hidden',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 1.25,
          py: 0.75,
          borderBottom: `1px solid ${tokens.border}`,
          flexWrap: 'wrap',
        }}
      >
        <Typography sx={{ fontSize: 12, fontWeight: 700 }} noWrap>
          {trace.name}
        </Typography>
        <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
          {trace.bases.length} bp · {gpT('gp.ab1.visible', `${sampled.length} bp 可见`, `${sampled.length} bp visible`)}
        </Typography>
        <Box sx={{ display: 'flex', gap: 0.75, ml: 'auto' }}>
          {(['A', 'C', 'G', 'T'] as const).map((base) => (
            <Box key={base} sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: BASE_COLORS[base] }} />
              <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>{base}</Typography>
            </Box>
          ))}
        </Box>
      </Box>

      <Box sx={{ overflowX: 'auto', overscrollBehavior: 'contain' }}>
        <Box
          component="svg"
          role="img"
          aria-label={gpT('gp.ab1.title', 'Sanger 色谱峰图', 'Sanger chromatogram')}
          width={geometry.width}
          height={SVG_HEIGHT}
          viewBox={`0 0 ${geometry.width} ${SVG_HEIGHT}`}
          sx={{ display: 'block', minWidth: '100%' }}
        >
          {/* 背景与基线 */}
          <rect x={0} y={0} width={geometry.width} height={SVG_HEIGHT} fill={tokens.bg.surface} />
          <line
            x1={PADDING_X}
            x2={geometry.width - PADDING_X}
            y1={PLOT_TOP + PLOT_HEIGHT}
            y2={PLOT_TOP + PLOT_HEIGHT}
            stroke={tokens.border}
            strokeWidth={1}
          />

          {/* 每 10 个碱基一条淡网格线 */}
          {trace.peaks.map((peak, index) =>
            index % 10 === 0 ? (
              <line
                key={`grid-${index}`}
                x1={PADDING_X + (peak / Math.max(1, trace.scanCount)) * geometry.width}
                x2={PADDING_X + (peak / Math.max(1, trace.scanCount)) * geometry.width}
                y1={PLOT_TOP}
                y2={PLOT_TOP + PLOT_HEIGHT}
                stroke={tokens.border}
                strokeWidth={0.5}
                opacity={0.45}
              />
            ) : null,
          )}

          {/* 四色荧光曲线 */}
          {(['A', 'C', 'G', 'T'] as const).map((base) => (
            <polyline
              key={base}
              points={geometry.paths[base]}
              fill="none"
              stroke={BASE_COLORS[base]}
              strokeWidth={1.4}
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity={0.9}
            />
          ))}

          {/* 峰位置字母 + 质量条 */}
          {trace.peaks.map((peak, index) => {
            const base = trace.bases[index];
            const color = BASE_COLORS[base as 'A' | 'C' | 'G' | 'T'] ?? tokens.text.primary;
            const x = PADDING_X + (peak / Math.max(1, trace.scanCount)) * geometry.width;
            const quality = Math.max(0, Math.min(1, (trace.qualities[index] ?? 0) / qualityMax));
            return (
              <g key={`base-${index}`}>
                <text
                  x={x}
                  y={LETTER_Y}
                  textAnchor="middle"
                  fontSize={9}
                  fontFamily="var(--gp-font-mono)"
                  fontWeight={600}
                  fill={color}
                >
                  {trace.bases[index]}
                </text>
                <rect
                  x={x - 2.5}
                  y={QUALITY_TOP + (1 - quality) * QUALITY_HEIGHT}
                  width={5}
                  height={Math.max(1, quality * QUALITY_HEIGHT)}
                  fill={quality < 0.35 ? tokens.warning : tokens.border}
                  opacity={0.8}
                />
              </g>
            );
          })}
        </Box>
      </Box>
      <Typography sx={{ px: 1.25, py: 0.5, fontSize: 10, color: tokens.text.secondary }}>
        {gpT(
          'gp.ab1.hint',
          '横向滚动查看整条峰图；底部细条为相对质量高度（AB1 原始质量值）。',
          'Scroll horizontally to view the whole trace; the bottom bar shows relative quality height (raw AB1 quality values).',
        )}
      </Typography>
    </Box>
  );
}

export default Ab1Chromatogram;
