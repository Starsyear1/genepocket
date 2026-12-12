/**
 * 二级结构翻页弹层：一屏一个完整结构（图 + ΔG + bp + 3′ 重叠 + Tm）。
 *
 * 左右箭头 / 左右滑动切换，底部圆点 + 「1 / N」；到首尾时对应箭头置灰，**不循环**。
 */
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';

import type { PrimerStructure, PrimerStructureKind } from '../../core/primerStructures';
import { gpT } from '../../i18n/gp';
import { PrimerStructureDiagram } from './PrimerStructureDiagram';

/** 左右滑动判定阈值（px） */
const SWIPE_THRESHOLD = 40;

export interface PrimerStructureDialogProps {
  open: boolean;
  onClose: () => void;
  kind: PrimerStructureKind;
  /** 已按 ΔG 升序排列的结构列表 */
  structures: readonly PrimerStructure[];
  /** 5′→3′ 序列 A（二聚体第一条；发夹唯一一条） */
  seqA: string;
  /** 5′→3′ 序列 B（异源二聚体必填） */
  seqB?: string;
}

function dialogTitle(kind: PrimerStructureKind): string {
  if (kind === 'homodimer') {
    return gpT('gp.structure.homodimerTitle', '同源二聚体结构', 'Homodimer structure');
  }
  if (kind === 'heterodimer') {
    return gpT('gp.structure.heterodimerTitle', '异源二聚体结构', 'Heterodimer structure');
  }
  return gpT('gp.structure.hairpinTitle', '单体结构', 'Hairpin structure');
}

export function PrimerStructureDialog(props: PrimerStructureDialogProps): JSX.Element {
  const { open, onClose, kind, structures, seqA, seqB } = props;
  const [index, setIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  // 换列表 / 重新打开时回到第一条
  useEffect(() => {
    setIndex(0);
  }, [open, structures]);

  const total = structures.length;
  const current = total === 0 ? null : structures[Math.min(index, total - 1)];
  const safeIndex = total === 0 ? 0 : Math.min(index, total - 1);

  const go = (next: number): void => {
    if (next < 0 || next >= total) {
      return;
    }
    setIndex(next);
  };

  const stats = structureStats(current);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ pb: 0.5 }}>{dialogTitle(kind)}</DialogTitle>
      <DialogContent>
        {current === null ? (
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary', py: 3 }}>
            {gpT(
              'gp.structure.empty',
              '未发现 3 bp 以上的连续互补结构。',
              'No complementary structure of 3 bp or longer was found.',
            )}
          </Typography>
        ) : (
          <Box
            onTouchStart={(event: ReactTouchEvent<HTMLDivElement>) => {
              const el = scrollerRef.current;
              const target = event.target;
              // 图本身超宽时，手指在图上的横滑交给外层横向滚动，不切页
              const onScroller =
                el !== null && target instanceof Node && el.contains(target) &&
                el.scrollWidth > el.clientWidth + 1;
              touchStartX.current = onScroller ? null : event.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(event: ReactTouchEvent<HTMLDivElement>) => {
              const start = touchStartX.current;
              touchStartX.current = null;
              const end = event.changedTouches[0]?.clientX;
              if (start === null || end === undefined) {
                return;
              }
              const delta = end - start;
              if (Math.abs(delta) < SWIPE_THRESHOLD) {
                return;
              }
              // 左滑看下一个，右滑看上一个
              go(delta < 0 ? safeIndex + 1 : safeIndex - 1);
            }}
          >
            <Box
              ref={scrollerRef}
              sx={{
                overflowX: 'auto',
                overflowY: 'hidden',
                py: 1,
                mx: -1,
                px: 1,
                touchAction: 'pan-x',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <PrimerStructureDiagram
                structure={current}
                seqA={seqA}
                seqB={seqB}
              />
            </Box>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 1,
                mt: 1,
              }}
            >
              {stats.map((item) => (
                <Box
                  key={item.label}
                  sx={{
                    bgcolor: 'action.hover',
                    borderRadius: '10px',
                    px: 1,
                    py: 0.75,
                    minWidth: 0,
                  }}
                >
                  <Typography sx={{ fontSize: 10.5, color: 'text.secondary' }} noWrap>
                    {item.label}
                  </Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: 700, color: 'text.primary' }} noWrap>
                    {item.value}
                  </Typography>
                </Box>
              ))}
            </Box>

            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 0.5,
                mt: 1.5,
              }}
            >
              <IconButton
                size="small"
                disabled={safeIndex === 0}
                onClick={() => go(safeIndex - 1)}
                aria-label={gpT('gp.structure.prev', '上一个结构', 'Previous structure')}
              >
                <ChevronLeftIcon fontSize="small" />
              </IconButton>
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 0.5,
                  justifyContent: 'center',
                  maxWidth: 160,
                }}
              >
                {structures.map((structure, i) => (
                  <Box
                    key={`${structure.kind}-${structure.aStart}-${structure.bStart}-${i}`}
                    component="button"
                    type="button"
                    aria-label={`${i + 1} / ${total}`}
                    onClick={() => go(i)}
                    sx={{
                      width: 7,
                      height: 7,
                      p: 0,
                      borderRadius: '50%',
                      border: 'none',
                      cursor: 'pointer',
                      bgcolor: i === safeIndex ? 'primary.main' : 'divider',
                    }}
                  />
                ))}
              </Box>
              <IconButton
                size="small"
                disabled={safeIndex >= total - 1}
                onClick={() => go(safeIndex + 1)}
                aria-label={gpT('gp.structure.next', '下一个结构', 'Next structure')}
              >
                <ChevronRightIcon fontSize="small" />
              </IconButton>
            </Box>

            <Typography sx={{ textAlign: 'center', fontSize: 11.5, color: 'text.secondary' }}>
              {`${safeIndex + 1} / ${total}`}
            </Typography>
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 一屏四个指标：ΔG / 配对 bp / 3′ 重叠 / Tm */
function structureStats(
  structure: PrimerStructure | null,
): ReadonlyArray<{ label: string; value: string }> {
  const labels = [
    gpT('gp.structure.dg', 'ΔG', 'ΔG'),
    gpT('gp.structure.bp', '配对 bp', 'Base pairs'),
    gpT('gp.structure.overlap', '3′ 重叠', '3′ overlap'),
    'Tm',
  ];
  if (structure === null) {
    return labels.map((label) => ({ label, value: '—' }));
  }
  return [
    { label: labels[0], value: `${structure.deltaG.toFixed(1)} kcal/mol` },
    { label: labels[1], value: `${structure.basePairs} bp` },
    { label: labels[2], value: `${structure.threePrimeOverlap} bp` },
    { label: labels[3], value: `${structure.tm.toFixed(1)} ℃` },
  ];
}

export default PrimerStructureDialog;
