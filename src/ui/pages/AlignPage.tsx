/**
 * 测序比对页（PRD §5.5 线框图 / T16）。
 *
 * 结果分层：结论（一致度 + 三类计数 + 覆盖区间 + 方向）→ 差异列表 → 对齐视图。
 * 对齐视图只渲染差异 ±30 bp 窗口，用 `‖ ∴ -` 区分（不靠颜色）。
 */
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';

import { formatBase, formatLength, formatRange } from '../../core/format';
import { parseFastaRecords } from '../../io/fasta';
import { SUPPORTED_EXTENSIONS } from '../../io/naming';
import { t } from '../../i18n';
import { useAnalysisStore } from '../../store/analysisStore';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import { projectAlignment, sliceAlignWindow, type AlignWindow } from '../align/alignProjection';
import BottomSheet from '../components/BottomSheet';
import EmptyState from '../components/EmptyState';
import TopBar from '../components/TopBar';
import VirtualList from '../components/VirtualList';
import type { Range } from '../../types';

/** 对齐视图窗口 */
const WINDOW = 30;

/**
 * Android WebView 对 .fasta 这类扩展名没有稳定 MIME 映射，只写扩展名会让系统选择器
 * 按 text/plain 过滤，下载目录里的 FASTA 可能直接变灰不可选；补常见 MIME 兜底。
 */
const ALIGN_ACCEPT = [
  ...SUPPORTED_EXTENSIONS,
  '.txt',
  'text/plain',
  'application/octet-stream',
  'chemical/seq-na-fasta',
  'text/x-fasta',
  'application/x-fasta',
].join(',');

/** 测序比对页 */
export function AlignPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const doc = useDocStore((state) => state.current);
  const readSequenceOf = useDocStore((state) => state.readSequenceOf);
  const back = useUiStore((state) => state.back);
  const setTab = useUiStore((state) => state.setTab);
  const setSelection = useUiStore((state) => state.setSelection);
  const setHighlight = useUiStore((state) => state.setHighlight);
  const showToast = useUiStore((state) => state.showToast);

  const alignQuery = useAnalysisStore((state) => state.alignQuery);
  const alignResult = useAnalysisStore((state) => state.alignResult);
  const alignStatus = useAnalysisStore((state) => state.alignStatus);
  const alignError = useAnalysisStore((state) => state.alignError);
  const setAlignQuery = useAnalysisStore((state) => state.setAlignQuery);
  const runAlign = useAnalysisStore((state) => state.runAlign);
  const resetAlign = useAnalysisStore((state) => state.resetAlign);

  const inputRef = useRef<HTMLInputElement>(null);
  const [rawOpen, setRawOpen] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const recent = useDocStore((state) => state.recent);

  const diffs = alignResult?.diffs ?? [];

  const coverage: Range | null = alignResult === null ? null : alignResult.refRange;

  const columns = useMemo(() => {
    if (alignResult === null || doc === null || alignQuery === null) {
      return [];
    }
    return projectAlignment(doc.sequence, alignQuery.sequence, alignResult);
  }, [alignResult, doc, alignQuery]);

  const windows = useMemo(() => {
    if (alignResult === null || columns.length === 0) {
      return [];
    }
    const built: Array<{ index: number; diff: (typeof alignResult.diffs)[number]; view: AlignWindow }> = [];
    alignResult.diffs.slice(0, 12).forEach((diff, index) => {
      const view = sliceAlignWindow(columns, diff.refPos, diff.length, WINDOW);
      if (view !== null) {
        built.push({ index, diff, view });
      }
    });
    return built;
  }, [alignResult, columns]);

  const handleFile = async (files: FileList | null): Promise<void> => {
    const file = files?.[0];
    if (file === undefined) {
      return;
    }
    const text = await file.text();
    const records = parseFastaRecords(text);
    if (records.length === 0) {
      showToast({ message: t('err.parse.empty') });
      return;
    }
    const first = records[0];
    setAlignQuery({ fileName: file.name, sequence: first.sequence.toUpperCase(), len: first.sequence.length });
    if (inputRef.current !== null) {
      inputRef.current.value = '';
    }
  };

  if (doc === null) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
        <TopBar title={t('align.title')} onBack={() => void back()} />
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<CompareArrowsIcon />}
            title={t('align.noDoc')}
            message={t('seq.empty.body')}
            actionLabel={t('seq.openFile')}
            onAction={() => setTab('files')}
          />
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar
        title={t('align.title')}
        subtitle={t('align.ref', { name: doc.name })}
        onBack={() => void back()}
      />

      <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 2, py: 1.5 }}>
        {/* 读段选择 */}
        <Box
          sx={{
            p: 1.5,
            borderRadius: 2,
            bgcolor: tokens.bg.surface,
            border: `1px solid ${tokens.border}`,
          }}
        >
          <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
            {t('align.query')}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
            <Typography sx={{ fontSize: 13, flex: '1 1 auto', minWidth: 0 }} noWrap>
              {alignQuery === null
                ? t('align.pick')
                : `${alignQuery.fileName} · ${formatLength(alignQuery.len)}`}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              startIcon={<UploadFileIcon fontSize="small" />}
              onClick={() => inputRef.current?.click()}
              sx={{ minHeight: 44 }}
            >
              {t('align.pickFile')}
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() => setRecentOpen(true)}
              sx={{ minHeight: 44 }}
            >
              {t('align.fromRecent')}
            </Button>
          </Box>
          <input
            ref={inputRef}
            type="file"
            accept={ALIGN_ACCEPT}
            hidden
            onChange={(event) => {
              void handleFile(event.target.files);
            }}
          />
        </Box>

        {/* 结论 */}
        {alignResult !== null && (
          <Box sx={{ mt: 1.5 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1 }}>
              {(
                [
                  [t('align.identity'), `${alignResult.identity.toFixed(1)}%`],
                  [t('align.mismatch'), String(alignResult.mismatchCount)],
                  [t('align.insertion'), String(alignResult.insertionCount)],
                  [t('align.deletion'), String(alignResult.deletionCount)],
                ] as const
              ).map(([label, value]) => (
                <Box
                  key={label}
                  sx={{
                    p: 1,
                    borderRadius: 2,
                    bgcolor: tokens.bg.surface,
                    border: `1px solid ${tokens.border}`,
                    textAlign: 'center',
                  }}
                >
                  <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{value}</Typography>
                  <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>{label}</Typography>
                </Box>
              ))}
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1, flexWrap: 'wrap' }}>
              <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                {t('align.coverage')}
              </Typography>
              <Typography sx={{ fontSize: 12, fontFamily: 'var(--gp-font-mono)' }}>
                {t('align.coverageValue', {
                  range: coverage === null ? '—' : formatRange(coverage, doc.seqLength, doc.topology),
                  total: formatLength(doc.seqLength),
                })}
              </Typography>
              <Chip
                size="small"
                label={
                  alignResult.strand === -1 ? t('align.strand.reverse') : t('align.strand.forward')
                }
                sx={{ height: 24, fontSize: 11 }}
              />
            </Box>

            {/* 差异列表 */}
            <Box sx={{ mt: 1.5 }}>
              <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 0.5 }}>
                {t('align.diffCount', { n: diffs.length })}
              </Typography>
              {diffs.length === 0 ? (
                <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                  {t('align.diffNone')}
                </Typography>
              ) : (
                <Box sx={{ height: Math.min(240, diffs.length * 48 + 4) }}>
                  <VirtualList
                    items={diffs}
                    rowHeight={48}
                    keyOf={(diff, index) => `${diff.kind}-${diff.refPos}-${index}`}
                    renderRow={(diff) => (
                      <Box
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelection({
                            start: diff.refPos,
                            end: Math.min(doc.seqLength, diff.refPos + Math.max(1, diff.length)),
                          });
                          setHighlight(
                            {
                              start: diff.refPos,
                              end: Math.min(doc.seqLength, diff.refPos + Math.max(1, diff.length)),
                            },
                            'align',
                          );
                          setTab('seq');
                        }}
                        sx={{
                          height: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                          px: 1.5,
                          borderBottom: `1px solid ${tokens.border}`,
                          cursor: 'pointer',
                        }}
                      >
                        <Chip
                          size="small"
                          label={
                            diff.kind === 'mismatch'
                              ? t('align.mismatch')
                              : diff.kind === 'insertion'
                                ? t('align.insertion')
                                : t('align.deletion')
                          }
                          sx={{ height: 24, fontSize: 10, minWidth: 46 }}
                        />
                        <Typography sx={{ fontSize: 12, fontFamily: 'var(--gp-font-mono)' }}>
                          {formatBase(diff.refPos, doc.seqLength)}
                        </Typography>
                        <Typography sx={{ fontSize: 12, fontFamily: 'var(--gp-font-mono)' }} noWrap>
                          {`${diff.refBase || '—'}→${diff.queryBase || '—'}`}
                        </Typography>
                      </Box>
                    )}
                  />
                </Box>
              )}
            </Box>

            {/* 对齐视图 */}
            {windows.length > 0 && (
              <Box sx={{ mt: 1.5 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 0.5 }}>
                  {t('align.view')}
                </Typography>
                {windows.map((item) => (
                  <Box
                    key={item.index}
                    sx={{
                      mb: 1,
                      p: 1,
                      borderRadius: 1.5,
                      bgcolor: tokens.bg.surface,
                      border: `1px solid ${tokens.border}`,
                      overflowX: 'auto',
                    }}
                  >
                    <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
                      {formatBase(Math.max(0, item.view.startRef), doc.seqLength)}
                    </Typography>
                    <Typography sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', whiteSpace: 'nowrap' }}>
                      {item.view.refLine}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: 11,
                        fontFamily: 'var(--gp-font-mono)',
                        whiteSpace: 'nowrap',
                        color: tokens.diff.mismatch,
                      }}
                    >
                      {item.view.symLine}
                    </Typography>
                    <Typography sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', whiteSpace: 'nowrap' }}>
                      {item.view.queryLine}
                    </Typography>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        )}

        {alignStatus === 'nomatch' && (
          <Box
            sx={{
              mt: 1.5,
              p: 2,
              borderRadius: 2,
              bgcolor: tokens.bg.surface,
              border: `1px solid ${tokens.border}`,
            }}
          >
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{t('align.none')}</Typography>
            <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mt: 0.5 }}>
              {t('align.none.hint')}
            </Typography>
            <Button variant="outlined" sx={{ mt: 1.5, minHeight: 44 }} onClick={() => setRawOpen(true)}>
              {t('align.viewRaw')}
            </Button>
          </Box>
        )}

        {alignError !== null && (
          <Typography sx={{ mt: 1.5, fontSize: 13, color: tokens.warning }}>
            {t(alignError)}
          </Typography>
        )}
      </Box>

      {/* 主操作（拇指区） */}
      <Box
        sx={{
          flex: '0 0 auto',
          display: 'flex',
          gap: 1,
          px: 1.5,
          py: 1,
          bgcolor: tokens.bg.surface,
          borderTop: `1px solid ${tokens.border}`,
        }}
      >
        <Button
          fullWidth
          variant="contained"
          onClick={() => {
            void runAlign().then(() => {
              if (useAnalysisStore.getState().alignStatus === 'ok') {
                showToast({ message: t('toast.alignDone') });
              }
            });
          }}
          disabled={alignStatus === 'running' || alignQuery === null}
          sx={{ minHeight: 48 }}
        >
          {alignStatus === 'running' ? t('align.running') : t('align.run')}
        </Button>
        <Button
          variant="outlined"
          startIcon={<MyLocationIcon fontSize="small" />}
          disabled={alignResult === null}
          onClick={() => {
            if (alignResult === null) {
              return;
            }
            setHighlight(alignResult.refRange, 'align');
            setSelection(alignResult.refRange);
            setTab('map');
          }}
          sx={{ minHeight: 48, flex: '0 0 auto', fontSize: 12 }}
        >
          {t('align.locate')}
        </Button>
        <Button
          variant="text"
          onClick={() => {
            resetAlign();
          }}
          sx={{ minHeight: 48, flex: '0 0 auto', fontSize: 12 }}
        >
          {t('common.clear')}
        </Button>
      </Box>

      {/* 从最近文件选测序读段 */}
      <BottomSheet
        open={recentOpen}
        onClose={() => setRecentOpen(false)}
        title={t('align.fromRecent')}
        flush
      >
        <Box sx={{ pb: 2 }}>
          {recent.map((entry) => (
            <Box
              key={entry.docId}
              role="button"
              tabIndex={0}
              onClick={() => {
                void readSequenceOf(entry.docId).then((result) => {
                  if (result === null) {
                    showToast({ message: t('err.file.notFound') });
                    return;
                  }
                  setAlignQuery({
                    fileName: result.name,
                    sequence: result.sequence,
                    len: result.sequence.length,
                  });
                  setRecentOpen(false);
                });
              }}
              sx={{
                minHeight: 56,
                px: 2,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                borderBottom: `1px solid ${tokens.border}`,
                cursor: 'pointer',
              }}
            >
              <Typography sx={{ fontSize: 14, fontWeight: 600 }} noWrap>
                {entry.name}
              </Typography>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                {formatLength(entry.seqLength)}
              </Typography>
            </Box>
          ))}
        </Box>
      </BottomSheet>

      {/* 原始读段 */}
      <BottomSheet open={rawOpen} onClose={() => setRawOpen(false)} title={t('align.rawTitle')}>
        <Typography sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', wordBreak: 'break-all' }}>
          {alignQuery?.sequence ?? ''}
        </Typography>
      </BottomSheet>
    </Box>
  );
}

export default AlignPage;
