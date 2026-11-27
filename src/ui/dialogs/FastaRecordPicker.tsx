/**
 * 多记录 FASTA 选择（PRD D7 / T10）。
 * 单记录 FASTA 直接打开；> 1 条时弹这里；> 50 条时出现搜索框。
 */
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';

import { formatLength } from '../../core/format';
import { t } from '../../i18n';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';

/** 出现搜索框的记录数阈值 */
const SEARCH_THRESHOLD = 50;

/** 多记录 FASTA 选择弹层 */
export function FastaRecordPicker(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const pending = useDocStore((state) => state.pendingFasta);
  const importFastaRecord = useDocStore((state) => state.importFastaRecord);
  const cancelFastaImport = useDocStore((state) => state.cancelFastaImport);
  const showToast = useUiStore((state) => state.showToast);
  const setTab = useUiStore((state) => state.setTab);
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    if (pending === null) {
      return [];
    }
    const needle = query.trim().toLowerCase();
    return pending.records
      .map((record, index) => ({ record, index }))
      .filter(({ record }) => needle.length === 0 || record.name.toLowerCase().includes(needle));
  }, [pending, query]);

  const handleSelect = async (index: number): Promise<void> => {
    const outcome = await importFastaRecord(index);
    if (outcome.kind === 'doc') {
      showToast({ message: t('toast.imported', { name: outcome.doc.name }) });
      setTab('seq');
      setQuery('');
    } else if (outcome.kind === 'error') {
      showToast({ message: t(`err.parse.${outcome.code}`) });
    }
  };

  return (
    <BottomSheet
      open={pending !== null}
      onClose={() => {
        cancelFastaImport();
        setQuery('');
      }}
      title={t('files.pickRecord')}
      flush
    >
      {pending !== null && (
        <Box>
          <Typography sx={{ px: 2, pb: 1, fontSize: 12, color: tokens.text.secondary }}>
            {t('files.pickRecord.hint', { n: pending.records.length })}
          </Typography>

          {pending.records.length > SEARCH_THRESHOLD && (
            <Box sx={{ px: 2, pb: 1 }}>
              <TextField
                fullWidth
                size="small"
                value={query}
                placeholder={t('files.pickRecord.search')}
                onChange={(event) => setQuery(event.target.value)}
                inputProps={{ 'aria-label': t('files.pickRecord.search') }}
              />
            </Box>
          )}

          {rows.length === 0 ? (
            <Typography sx={{ px: 2, py: 4, textAlign: 'center', color: tokens.text.secondary }}>
              {t('files.pickRecord.empty')}
            </Typography>
          ) : (
            rows.map(({ record, index }) => (
              <ButtonBase
                key={`${record.name}-${index}`}
                onClick={() => {
                  void handleSelect(index);
                }}
                sx={{
                  width: '100%',
                  minHeight: 56,
                  px: 2,
                  justifyContent: 'space-between',
                  gap: 1,
                  borderBottom: `1px solid ${tokens.border}`,
                }}
              >
                <Box sx={{ minWidth: 0, textAlign: 'left' }}>
                  <Typography
                    sx={{
                      fontSize: 14,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {record.name}
                  </Typography>
                  <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                    {formatLength(record.len)}
                  </Typography>
                </Box>
                <ChevronRightIcon fontSize="small" sx={{ color: tokens.text.secondary }} />
              </ButtonBase>
            ))
          )}
        </Box>
      )}
    </BottomSheet>
  );
}

export default FastaRecordPicker;
