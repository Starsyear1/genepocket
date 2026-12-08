/**
 * Benchling 风格纵向比对视图（1 对 1）。
 *
 * 自上而下：模板序列 → 峰图（仅 AB1）→ 测序读段 → 底部细条（质量 / 差异）。
 * 用 Canvas 绘制并用 sticky 画布做横向虚拟化：无论读段多长，DOM 都只有一块画布，
 * 滚动时只重绘可见列，手机上也能流畅放大缩小。
 */
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from 'react';

import type { Ab1Trace } from '../../core/ab1';
import { formatLength } from '../../core/format';
import { gpT } from '../../i18n/gp';
import { useUiStore } from '../../store/uiStore';
import type { AlignResult } from '../../types';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor, type ThemeTokens } from '../../theme/tokens';
import type { AlignColumn } from './alignProjection';

/** Canvas 里不能解析 CSS 变量，写死等宽字体栈 */
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, 'Roboto Mono', monospace";

const LABEL_W = 44;
const RULER_H = 16;
const DIFF_H = 14;
const BAR_H = 12;
const PAD_TOP = 2;
const PAD_BOTTOM = 6;
const PEAK_H = 92;
const MIN_BW = 6;
const MAX_BW = 26;
const DEFAULT_BW = 10;
const CHANNELS = ['A', 'C', 'G', 'T'] as const;

/** 定向后的峰图：反向比对的读段把各数组整体反转，索引与对齐列一致 */
interface OrientedTrace {
  qualities: number[];
  peaks: number[];
  channels: Ab1Trace['channels'];
}

function orientTrace(trace: Ab1Trace, strand: number): OrientedTrace {
  if (strand !== -1) {
    return { qualities: trace.qualities, peaks: trace.peaks, channels: trace.channels };
  }
  return {
    qualities: [...trace.qualities].reverse(),
    peaks: [...trace.peaks].reverse(),
    channels: trace.channels,
  };
}

/** #RRGGBB → rgba()，用于半透明底纹 */
function withAlpha(hex: string, alpha: number): string {
  if (/^#[0-9a-f]{6}$/i.test(hex)) {
    const r = Number.parseInt(hex.slice(1, 3), 16);
    const g = Number.parseInt(hex.slice(3, 5), 16);
    const b = Number.parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

export interface AlignBenchViewProps {
  templateName: string;
  templateLength: number;
  readName: string;
  columns: readonly AlignColumn[];
  result: AlignResult;
  trace: Ab1Trace | null;
}

export function AlignBenchView(props: AlignBenchViewProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  useUiStore((state) => state.language);
  const [bw, setBw] = useState(DEFAULT_BW);

  const trace = useMemo(
    () => (props.trace === null ? null : orientTrace(props.trace, props.result.strand)),
    [props.trace, props.result.strand],
  );

  const geometry = useMemo(() => {
    const rowH = Math.round(bw * 1.35) + 6;
    const peakH = trace === null ? 0 : PEAK_H;
    const rulerY = PAD_TOP;
    const diffY = rulerY + RULER_H;
    const templateY = diffY + DIFF_H;
    const peakY = templateY + rowH;
    const readY = peakY + peakH;
    const barY = readY + rowH;
    return {
      rowH,
      peakH,
      rulerY,
      diffY,
      templateY,
      peakY,
      readY,
      barY,
      totalHeight: barY + BAR_H + PAD_BOTTOM,
      totalWidth: props.columns.length * bw,
    };
  }, [bw, trace, props.columns.length]);

  const channelMax = useMemo(() => {
    if (trace === null) {
      return 1;
    }
    let max = 1;
    for (const channel of CHANNELS) {
      for (const value of trace.channels[channel]) {
        if (value > max) {
          max = value;
        }
      }
    }
    return max;
  }, [trace]);

  const qualityMax = useMemo(() => {
    if (trace === null) {
      return 1;
    }
    let max = 1;
    for (const value of trace.qualities) {
      if (value > max) {
        max = value;
      }
    }
    return max;
  }, [trace]);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollLeftRef = useRef(0);
  const rafRef = useRef(0);
  const [viewportW, setViewportW] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return undefined;
    }
    const update = (): void => setViewportW(host.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas === null || viewportW <= 0) {
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = viewportW;
    const cssH = geometry.totalHeight;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const columns = props.columns;
    const count = columns.length;
    const offset = scrollLeftRef.current;
    const contentW = Math.max(0, cssW - LABEL_W);
    const first = Math.max(0, Math.floor((offset - bw) / bw));
    const last = Math.min(count - 1, Math.ceil((offset + contentW) / bw) + 1);
    const centerX = (index: number): number => LABEL_W + index * bw + bw / 2 - offset;
    const rowH = geometry.rowH;
    const templateMid = geometry.templateY + rowH / 2;
    const readMid = geometry.readY + rowH / 2;
    const diffMid = geometry.diffY + DIFF_H / 2;
    const fontPx = Math.max(8, Math.min(bw * 1.05, rowH - 6));

    // 分隔线
    ctx.fillStyle = tokens.border;
    for (const y of [
      geometry.diffY,
      geometry.templateY,
      geometry.peakY,
      geometry.readY,
      geometry.barY,
    ]) {
      if (y > 0) {
        ctx.fillRect(LABEL_W, y - 0.5, contentW, 0.5);
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(LABEL_W, 0, contentW, cssH);
    ctx.clip();

    // 坐标尺：每 10 bp 一个刻度（模板序号）
    ctx.font = `8.5px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = tokens.text.secondary;
    for (let index = first; index <= last; index += 1) {
      const column = columns[index];
      if (column === undefined || column.refPos % 10 !== 0) {
        continue;
      }
      const x = centerX(index);
      ctx.fillRect(x, geometry.rulerY + RULER_H - 4, 0.5, 4);
      ctx.fillText(String(column.refPos + 1), x, geometry.rulerY + RULER_H - 6);
    }

    // 变异标记：× 错配 / + 插入 / − 缺失
    ctx.font = `600 9px ${MONO}`;
    ctx.textBaseline = 'middle';
    for (let index = first; index <= last; index += 1) {
      const column = columns[index];
      if (column === undefined || column.symbol === '‖') {
        continue;
      }
      const x = centerX(index);
      if (column.symbol === '∴') {
        ctx.fillStyle = tokens.diff.mismatch;
        ctx.fillText('×', x, diffMid);
      } else if (column.refBase === '-') {
        ctx.fillStyle = tokens.diff.insertion;
        ctx.fillText('+', x, diffMid);
      } else {
        ctx.fillStyle = tokens.diff.deletion;
        ctx.fillText('−', x, diffMid);
      }
    }

    // 模板行
    ctx.font = `${fontPx}px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let index = first; index <= last; index += 1) {
      const column = columns[index];
      if (column === undefined) {
        continue;
      }
      const x = centerX(index);
      let color = tokens.text.primary;
      if (column.symbol === '∴') {
        color = tokens.diff.mismatch;
        ctx.fillStyle = withAlpha(tokens.diff.mismatch, 0.14);
        ctx.fillRect(x - bw / 2, geometry.templateY + 2, bw, rowH - 4);
      } else if (column.queryBase === '-' && column.refBase !== '-') {
        color = tokens.diff.deletion;
        ctx.fillStyle = withAlpha(tokens.diff.deletion, 0.14);
        ctx.fillRect(x - bw / 2, geometry.templateY + 2, bw, rowH - 4);
      } else if (column.refBase === '-') {
        color = tokens.diff.insertion;
      }
      ctx.fillStyle = color;
      ctx.fillText(column.refBase, x, templateMid);
    }

    // 峰图（仅 AB1）
    if (trace !== null) {
      const top = geometry.peakY + 4;
      const bottom = geometry.peakY + geometry.peakH - 6;
      const amp = Math.max(1, bottom - top);
      ctx.lineWidth = Math.min(1.4, Math.max(1, bw / 8));
      ctx.lineJoin = 'round';
      for (const channel of CHANNELS) {
        const values = trace.channels[channel];
        ctx.beginPath();
        let started = false;
        for (let index = first; index <= last; index += 1) {
          const column = columns[index];
          if (column === undefined || column.queryBase === '-' || column.queryPos < 0) {
            continue;
          }
          const scan = trace.peaks[column.queryPos];
          if (scan === undefined) {
            continue;
          }
          const value = values[scan] ?? 0;
          const x = centerX(index);
          if (!started) {
            ctx.moveTo(x - bw / 2, bottom);
            started = true;
          } else {
            ctx.lineTo(x - bw / 2, bottom);
          }
          ctx.lineTo(x, bottom - (value / channelMax) * amp);
        }
        if (started) {
          ctx.strokeStyle = tokens.bases[channel];
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    // 读段行
    for (let index = first; index <= last; index += 1) {
      const column = columns[index];
      if (column === undefined) {
        continue;
      }
      const x = centerX(index);
      if (column.symbol !== '‖') {
        const tint =
          column.symbol === '∴'
            ? tokens.diff.mismatch
            : column.refBase === '-'
              ? tokens.diff.insertion
              : tokens.diff.deletion;
        ctx.fillStyle = withAlpha(tint, 0.14);
        ctx.fillRect(x - bw / 2, geometry.readY + 2, bw, rowH - 4);
      }
      const base = column.queryBase.toUpperCase();
      ctx.fillStyle =
        base === '-'
          ? tokens.diff.deletion
          : (tokens.bases[base as keyof ThemeTokens['bases']] ?? tokens.text.primary);
      ctx.fillText(base === '-' ? '−' : base, x, readMid);
    }

    // 底部细条：AB1 为质量高度，FASTA 为差异指示
    const barTop = geometry.barY + 2;
    const barH = BAR_H - 4;
    for (let index = first; index <= last; index += 1) {
      const column = columns[index];
      if (column === undefined) {
        continue;
      }
      const x = centerX(index);
      const w = Math.max(1, bw - 1);
      if (trace !== null) {
        if (column.queryBase === '-') {
          ctx.fillStyle = tokens.diff.deletion;
          ctx.fillRect(x - bw / 2 + 0.5, barTop, w, barH);
          continue;
        }
        const quality = trace.qualities[column.queryPos] ?? 0;
        const norm = Math.max(0, Math.min(1, quality / qualityMax));
        const height = Math.max(1, norm * barH);
        ctx.fillStyle = norm < 0.35 ? tokens.warning : tokens.primary;
        ctx.globalAlpha = 0.75;
        ctx.fillRect(x - bw / 2 + 0.5, barTop + (barH - height), w, height);
        ctx.globalAlpha = 1;
      } else {
        const color =
          column.symbol === '∴'
            ? tokens.diff.mismatch
            : column.refBase === '-'
              ? tokens.diff.insertion
              : column.queryBase === '-'
                ? tokens.diff.deletion
                : tokens.border;
        ctx.fillStyle = color;
        ctx.globalAlpha = column.symbol === '‖' ? 0.7 : 1;
        ctx.fillRect(x - bw / 2 + 0.5, barTop, w, barH);
        ctx.globalAlpha = 1;
      }
    }

    ctx.restore();

    // 左侧固定标签
    ctx.fillStyle = tokens.bg.surface;
    ctx.fillRect(0, 0, LABEL_W, cssH);
    ctx.fillStyle = tokens.border;
    ctx.fillRect(LABEL_W - 0.5, 0, 0.5, cssH);
    ctx.fillStyle = tokens.text.secondary;
    ctx.font = `10px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(gpT('gp.align.template', '模板', 'Template'), 6, templateMid);
    if (trace !== null) {
      ctx.fillText(gpT('gp.align.peaks', '峰图', 'Peaks'), 6, geometry.peakY + geometry.peakH / 2);
    }
    ctx.fillText(gpT('gp.align.read', '读段', 'Read'), 6, readMid);
    ctx.fillText(
      trace !== null ? gpT('gp.align.quality', '质量', 'Quality') : gpT('gp.align.diff', '差异', 'Diff'),
      6,
      geometry.barY + BAR_H / 2,
    );
  }, [geometry, viewportW, bw, trace, channelMax, qualityMax, tokens, props.columns]);

  const drawRef = useRef(draw);
  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  const onScroll = (event: UIEvent<HTMLDivElement>): void => {
    scrollLeftRef.current = event.currentTarget.scrollLeft;
    if (rafRef.current === 0) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = 0;
        drawRef.current();
      });
    }
  };

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(
    () => () => {
      if (rafRef.current !== 0) {
        window.cancelAnimationFrame(rafRef.current);
      }
    },
    [],
  );

  const legend = [
    [gpT('gp.align.mismatch', '错配', 'Mismatch'), tokens.diff.mismatch],
    [gpT('gp.align.insertion', '插入', 'Insertion'), tokens.diff.insertion],
    [gpT('gp.align.deletion', '缺失', 'Deletion'), tokens.diff.deletion],
  ] as const;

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
          gap: 0.75,
          px: 1.25,
          py: 0.75,
          borderBottom: `1px solid ${tokens.border}`,
          flexWrap: 'wrap',
        }}
      >
        <Typography sx={{ fontSize: 12, fontWeight: 700, minWidth: 0 }} noWrap>
          {props.readName}
        </Typography>
        <Chip
          size="small"
          label={`${props.result.identity.toFixed(1)}%`}
          sx={{ height: 20, fontSize: 10 }}
        />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, ml: 'auto' }}>
          <IconButton
            size="small"
            aria-label={gpT('gp.align.zoomOut', '缩小', 'Zoom out')}
            onClick={() => setBw((value) => Math.max(MIN_BW, value - 2))}
            disabled={bw <= MIN_BW}
          >
            <RemoveIcon fontSize="small" />
          </IconButton>
          <Typography
            sx={{ fontSize: 10.5, color: tokens.text.secondary, width: 36, textAlign: 'center' }}
          >
            {Math.round((bw / DEFAULT_BW) * 100)}%
          </Typography>
          <IconButton
            size="small"
            aria-label={gpT('gp.align.zoomIn', '放大', 'Zoom in')}
            onClick={() => setBw((value) => Math.min(MAX_BW, value + 2))}
            disabled={bw >= MAX_BW}
          >
            <AddIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>

      <Box
        sx={{
          px: 1.25,
          py: 0.5,
          display: 'flex',
          gap: 1.25,
          flexWrap: 'wrap',
          alignItems: 'center',
          borderBottom: `1px solid ${tokens.border}`,
        }}
      >
        <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }} noWrap>
          {gpT('gp.align.template', '模板', 'Template')} {props.templateName} · {formatLength(props.templateLength)}
        </Typography>
        {legend.map(([label, color]) => (
          <Box key={label} sx={{ display: 'flex', alignItems: 'center', gap: 0.35 }}>
            <Box sx={{ width: 7, height: 7, borderRadius: '2px', bgcolor: color }} />
            <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>{label}</Typography>
          </Box>
        ))}
      </Box>

      <Box
        ref={hostRef}
        onScroll={onScroll}
        sx={{ overflowX: 'auto', overflowY: 'hidden', overscrollBehavior: 'contain' }}
      >
        <Box
          sx={{
            width: LABEL_W + geometry.totalWidth,
            height: geometry.totalHeight,
            position: 'relative',
          }}
        >
          <canvas ref={canvasRef} style={{ position: 'sticky', left: 0, top: 0, display: 'block' }} />
        </Box>
      </Box>
    </Box>
  );
}

export default AlignBenchView;
