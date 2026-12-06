/**
 * 多序列比对历史记录弹窗。
 *
 * 一条记录 = 一次多序列比对（模板 + 本次导入的全部序列），与打开的文件无关。
 * 层级：历史列表 → 本次比对的序列列表 → 单条序列的差异窗口。
 */
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import type { AlignAlphabet } from '../../core/align';
import { formatBase, formatRange, groupThousands } from '../../core/format';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import {
  useMultiAlignHistoryStore,
  type MultiAlignHistoryEntry,
} from '../../store/multiAlignHistoryStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import { projectAlignment, sliceAlignWindow } from './alignProjection';

const WINDOW = 30;

function lengthLabel(length: number, alphabet: AlignAlphabet): string {
  return `${groupThousands(length)} ${alphabet === 'protein' ? 'aa' : 'bp'}`;
}

export interface MultiAlignHistorySheetProps {
  open: boolean;
  onClose: () => void;
}

export function MultiAlignHistorySheet(props: MultiAlignHistorySheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const entries = useMultiAlignHistoryStore((state) => state.entries);
  /** 当前查看的历史记录 / 序列下标（null = 停留在上一层） */
  const [detailId, setDetailId] = useState<string | null>(null);
  const [recordIndex, setRecordIndex] = useState<number | null>(null);

  useEffect(() => {
    void useMultiAlignHistoryStore.getState().hydrate();
  }, []);

  // 关闭后重置层级，下次从列表开始
  useEffect(() => {
    if (!props.open) {
      setDetailId(null);
      setRecordIndex(null);
    }
  }, [props.open]);

  const detail = entries.find((entry) => entry.id === detailId) ?? null;
  const record =
    detail !== null && recordIndex !== null ? (detail.records[recordIndex] ?? null) : null;

  const backRow = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1, minWidth: 0 }}>
      <IconButton
        size="small"
        aria-label={gpT('gp.common.back', '返回', 'Back')}
        onClick={() => {
          if (recordIndex !== null) {
            setRecordIndex(null);
          } else {
            setDetailId(null);
          }
        }}
      >
        <ArrowBackIcon fontSize="small" />
      </IconButton>
      <Typography sx={{ fontSize: 12, color: tokens.text.secondary }} noWrap>
        {recordIndex === null
          ? gpT('gp.multi.history', '历史记录', 'History')
          : (detail?.templateName ?? '')}
      </Typography>
    </Box>
  );

  const renderList = (): JSX.Element => (
    <Box sx={{ pb: 2 }}>
      {entries.length === 0 ? (
        <Typography sx={{ fontSize: 13, py: 3, textAlign: 'center', color: tokens.text.secondary }}>
          {gpT('gp.multi.historyEmpty', '还没有历史记录', 'No history yet')}
        </Typography>
      ) : (
        entries.map((entry) => (
          <Box
            key={entry.id}
            role="button"
            tabIndex={0}
            onClick={() => {
              setDetailId(entry.id);
              setRecordIndex(null);
            }}
            sx={{
              px: 2,
              py: 1,
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              borderBottom: `1px solid ${tokens.border}`,
              cursor: 'pointer',
            }}
          >
            <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }} noWrap>
                {gpT('gp.multi.historyTemplate', '模板', 'Template')} {entry.templateName}
              </Typography>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary }} noWrap>
                {gpT(
                  'gp.multi.historyRecords',
                  `${entry.records.length} 条序列`,
                  `${entry.records.length} sequence(s)`,
                )}{' '}
                · {new Date(entry.createdAt).toLocaleString()}
              </Typography>
            </Box>
            <IconButton
              size="small"
              aria-label={gpT('gp.multi.historyDelete', '删除历史记录', 'Delete history entry')}
              onClick={(event) => {
                event.stopPropagation();
                useMultiAlignHistoryStore.getState().remove(entry.id);
              }}
            >
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Box>
        ))
      )}
    </Box>
  );

  const renderEntry = (entry: MultiAlignHistoryEntry): JSX.Element => (
    <Box sx={{ px: 2, pb: 2 }}>
      {backRow}
      <Typography sx={{ fontSize: 16, fontWeight: 700 }} noWrap>
        {entry.templateName}
      </Typography>
      <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
        {lengthLabel(entry.templateSequence.length, entry.alphabet)} ·{' '}
        {entry.alphabet === 'protein'
          ? gpT('gp.common.protein', '蛋白', 'Protein')
          : gpT('gp.common.nucleicAcid', '核酸', 'Nucleic acid')}{' '}
        · {new Date(entry.createdAt).toLocaleString()}
      </Typography>
      <Box sx={{ mt: 1, border: `1px solid ${tokens.border}`, borderRadius: '10px', overflow: 'hidden' }}>
        {entry.records.map((item, index) => (
          <Box
            key={`${entry.id}-${index}`}
            role="button"
            tabIndex={0}
            onClick={() => {
              if (item.result !== null) {
                setRecordIndex(index);
              }
            }}
            sx={{
              px: 1.25,
              py: 0.9,
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              borderBottom:
                index === entry.records.length - 1 ? 'none' : `1px solid ${tokens.border}`,
              cursor: item.result === null ? 'default' : 'pointer',
            }}
          >
            <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
              <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
                {item.name}
              </Typography>
              <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }} noWrap>
                {lengthLabel(item.sequence.length, entry.alphabet)}
                {item.error === undefined ? '' : ` · ${item.error}`}
              </Typography>
            </Box>
            {item.result !== null && (
              <Chip
                size="small"
                label={`${item.result.identity.toFixed(1)}%`}
                sx={{ height: 22, fontSize: 10 }}
              />
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );

  const renderRecord = (entry: MultiAlignHistoryEntry, index: number): JSX.Element => {
    const item = entry.records[index];
    const result = item.result;
    if (result === null) {
      return <Box />;
    }
    const columns = projectAlignment(entry.templateSequence, item.sequence, result);
    const windows = result.diffs.slice(0, 8).flatMap((diff, diffIndex) => {
      const view = sliceAlignWindow(columns, diff.refPos, diff.length, WINDOW);
      return view === null ? [] : [{ index: diffIndex, diff, view }];
    });
    return (
      <Box sx={{ px: 2, pb: 2 }}>
        {backRow}
        <Typography sx={{ fontSize: 16, fontWeight: 700 }} noWrap>
          {item.name}
        </Typography>
        <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
          {gpT('gp.multi.historyTemplate', '模板', 'Template')} {entry.templateName} ·{' '}
          {lengthLabel(item.sequence.length, entry.alphabet)}
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, mt: 1.25 }}>
          {(
            [
              [t('align.identity'), `${result.identity.toFixed(1)}%`],
              [t('align.mismatch'), String(result.mismatchCount)],
              [t('align.insertion'), String(result.insertionCount)],
              [t('align.deletion'), String(result.deletionCount)],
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
              <Typography sx={{ fontSize: 15, fontWeight: 700 }}>{value}</Typography>
              <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>{label}</Typography>
            </Box>
          ))}
        </Box>
        <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 1 }}>
          {gpT('gp.multi.coverageShort', '覆盖', 'Cov')}{' '}
          {formatRange(result.refRange, entry.templateSequence.length, entry.templateTopology)}
        </Typography>
        {windows.map((window) => (
          <Box
            key={`${entry.id}-${index}-${window.index}`}
            sx={{
              mt: 1,
              p: 1,
              borderRadius: 1.5,
              bgcolor: tokens.bg.surface,
              border: `1px solid ${tokens.border}`,
              overflowX: 'auto',
            }}
          >
            <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
              {formatBase(Math.max(0, window.view.startRef), entry.templateSequence.length)} ·{' '}
              {window.diff.kind}
            </Typography>
            <Typography sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', whiteSpace: 'nowrap' }}>
              {window.view.refLine}
            </Typography>
            <Typography
              sx={{
                fontSize: 11,
                fontFamily: 'var(--gp-font-mono)',
                whiteSpace: 'nowrap',
                color: tokens.diff.mismatch,
              }}
            >
              {window.view.symLine}
            </Typography>
            <Typography sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', whiteSpace: 'nowrap' }}>
              {window.view.queryLine}
            </Typography>
          </Box>
        ))}
      </Box>
    );
  };

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={gpT('gp.multi.history', '历史记录', 'History')}
      flush
    >
      {detail === null
        ? renderList()
        : record !== null && recordIndex !== null
          ? renderRecord(detail, recordIndex)
          : renderEntry(detail)}
    </BottomSheet>
  );
}

export default MultiAlignHistorySheet;
