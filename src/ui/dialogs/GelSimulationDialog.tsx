/**
 * 酶切电泳模拟图弹层。
 *
 * 1% 琼脂糖凝胶示意：Marker + 每个酶单切 + 组合酶切。
 * 图片为纯 SVG，可下载 SVG / PNG，也可打包成 zip（参考项目里已有的打包方式）。
 */
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';

import {
  bandIntensity,
  buildGelSvg,
  formatGelSize,
  type GelLane,
} from '../../core/gel';
import { zipStore } from '../../core/zip';
import { gpT } from '../../i18n/gp';
import { shareBinaryFile } from '../../native/share';
import { useGelMarkerStore } from '../../store/gelMarkerStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { DigestFragment } from '../../core/digest';

export interface GelLaneInput {
  label: string;
  fragments: readonly DigestFragment[];
}

export interface GelSimulationDialogProps {
  open: boolean;
  onClose: () => void;
  /** 例如 EcoRI + NdeI */
  enzymeLabel: string;
  lanes: readonly GelLaneInput[];
}

interface GroupedBand {
  size: number;
  count: number;
  intensity: number;
  label: string;
}

/** 同长度片段合并成一条带（如 1.5 kb ×2） */
function groupBands(fragments: readonly DigestFragment[], maxSize: number): GroupedBand[] {
  const bySize = new Map<number, { count: number; mass: number }>();
  for (const fragment of fragments) {
    const size = Math.max(1, Math.round(fragment.length));
    const current = bySize.get(size) ?? { count: 0, mass: 0 };
    current.count += 1;
    current.mass += fragment.length;
    bySize.set(size, current);
  }
  return [...bySize.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([size, value]) => ({
      size,
      count: value.count,
      intensity: Math.min(1, bandIntensity(value.mass / value.count, maxSize) + Math.min(0.25, (value.count - 1) * 0.08)),
      label: `${formatGelSize(size)}${value.count > 1 ? ` ×${value.count}` : ''}`,
    }));
}

function buildLanes(
  input: readonly GelLaneInput[],
  markerBands: readonly number[],
  markerLabel: string,
): GelLane[] {
  const maxFragment = Math.max(
    1,
    ...input.flatMap((lane) => lane.fragments.map((fragment) => fragment.length)),
  );
  const maxBand = Math.max(1, ...markerBands);
  const ladder: GelLane = {
    label: markerLabel,
    ladder: true,
    bands: markerBands.map((size) => ({
      size,
      intensity: bandIntensity(size, maxBand),
      label: formatGelSize(size),
    })),
  };
  const digestLanes: GelLane[] = input.map((lane) => ({
    label: lane.label,
    bands: groupBands(lane.fragments, maxFragment),
  }));
  return [ladder, ...digestLanes];
}

function fileBase(label: string): string {
  return label.replace(/[^\w\u4e00-\u9fa5+-]+/g, '-').replace(/^-+|-+$/g, '') || 'gel';
}

async function svgToPngBytes(svg: string, scale = 2): Promise<Uint8Array> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('SVG load failed'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const width = Math.max(1, Math.round((image.width || 760) * scale));
  const height = Math.max(1, Math.round((image.height || 520) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('canvas unsupported');
  }
  ctx.fillStyle = '#040b10';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => {
      if (value === null) {
        reject(new Error('PNG encode failed'));
      } else {
        resolve(value);
      }
    }, 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export function GelSimulationDialog(props: GelSimulationDialogProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const showToast = useUiStore((state) => state.showToast);
  const [busy, setBusy] = useState(false);

  const marker = useGelMarkerStore((state) =>
    state.markers.find((item) => item.id === state.selectedId) ?? state.markers[0],
  );

  const lanes = useMemo(
    () => buildLanes(props.lanes, marker.bands, marker.name),
    [props.lanes, marker],
  );
  const svg = useMemo(
    () =>
      buildGelSvg({
        title: gpT('gp.gel.title', '电泳模拟图', 'Gel simulation'),
        subtitle: props.enzymeLabel,
        lanes,
        ladderSizes: marker.bands,
        width: 560,
        height: 680,
        agarose: gpT('gp.gel.agarose', '1% 琼脂糖', '1% agarose'),
      }),
    [lanes, props.enzymeLabel],
  );

  const download = async (format: 'png' | 'zip'): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const base = `gel-${fileBase(props.enzymeLabel)}`;
      const png = await svgToPngBytes(svg);
      if (format === 'png') {
        await shareBinaryFile(new Blob([png], { type: 'image/png' }), `${base}.png`, {
          text: props.enzymeLabel,
        });
      } else {
        const zip = zipStore([
          { name: `${base}.svg`, data: new TextEncoder().encode(svg) },
          { name: `${base}.png`, data: png },
        ]);
        await shareBinaryFile(new Blob([zip], { type: 'application/zip' }), `${base}.zip`, {
          text: props.enzymeLabel,
        });
      }
      showToast({ message: gpT('gp.gel.saved', '电泳图已导出', 'Gel image exported') });
    } catch (error) {
      console.error('[gp:gel] export failed', error);
      showToast({ message: gpT('gp.gel.failed', '导出失败，请重试', 'Export failed, please retry') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="md">
      <Box sx={{ display: 'flex', alignItems: 'flex-start', px: 2, pt: 1.5, pb: 1 }}>
        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
          <Typography sx={{ fontSize: 17, fontWeight: 800 }}>
            {gpT('gp.gel.title', '电泳模拟图', 'Gel simulation')}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
            {props.enzymeLabel} · {gpT('gp.gel.hint', '按片段大小绘制的 1% 琼脂糖凝胶示意', '1% agarose gel schematic by fragment size')}
          </Typography>
        </Box>
        <IconButton aria-label="close" onClick={props.onClose} size="small">
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>

      <Box
        sx={{
          px: 2,
          pb: 1,
          overflow: 'auto',
          '& svg': {
            width: '100%',
            maxWidth: 560,
            height: 'auto',
            maxHeight: '64vh',
            display: 'block',
            mx: 'auto',
            borderRadius: '10px',
          },
        }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />

      <Box sx={{ display: 'flex', gap: 1, px: 2, pb: 2, pt: 0.5, flexWrap: 'wrap' }}>
        <Button
          variant="contained"
          startIcon={<DownloadIcon />}
          disabled={busy}
          onClick={() => void download('png')}
          sx={{ flex: '1 1 140px' }}
        >
          PNG
        </Button>
        <Button
          variant="outlined"
          startIcon={<DownloadIcon />}
          disabled={busy}
          onClick={() => void download('zip')}
          sx={{ flex: '1 1 160px' }}
        >
          {gpT('gp.gel.zip', '打包 ZIP（PNG + SVG）', 'ZIP (PNG + SVG)')}
        </Button>
        <Button variant="text" onClick={props.onClose} disabled={busy}>
          {gpT('gp.common.close', '关闭', 'Close')}
        </Button>
      </Box>
    </Dialog>
  );
}

export default GelSimulationDialog;
