/**
 * 修改记录弹层（序列页顶栏「历史」按钮）。
 *
 * 数据来自 docStore.undoStack（本次打开后的最近 30 次编辑）：
 * - 最新一条即当前状态，不可再回退；
 * - 任选一条「回退」= 撤销它之后的所有修改，回到该次修改后的状态；
 * - 底部「初始版本」= 撤销全部修改。
 * 回退本身可再撤销 / 重做，不会弹二次确认。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { t } from '../../i18n';
import type { HistoryEntry } from '../../store/docStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';

export interface EditHistorySheetProps {
  open: boolean;
  entries: readonly HistoryEntry[];
  onClose: () => void;
  /** 保留前 index 条修改（0 = 回到打开时） */
  onRevert: (index: number) => void;
}

/** 时间戳 → HH:mm */
function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function EditHistorySheet(props: EditHistorySheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const rows = [...props.entries].reverse();

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={t('seq.history.title')}
      maxHeightVh={70}
    >
      <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 1 }}>
        {t('seq.history.tip')}
      </Typography>

      {rows.length === 0 && (
        <Typography sx={{ py: 3, textAlign: 'center', fontSize: 12, color: tokens.text.secondary }}>
          {t('seq.history.empty')}
        </Typography>
      )}

      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          py: 1,
          borderBottom: `1px solid ${tokens.border}`,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{t('seq.history.current')}</Typography>
        </Box>
      </Box>

      {rows.map((entry, index) => {
        const keep = props.entries.length - index;
        return (
          <Box
            key={`${entry.at}-${index}`}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              py: 1,
              borderBottom: `1px solid ${tokens.border}`,
            }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography noWrap sx={{ fontSize: 13, fontWeight: 500 }}>
                {t(entry.label)}
              </Typography>
              <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                {formatTime(entry.at)}
              </Typography>
            </Box>
            <Button
              size="small"
              variant="outlined"
              onClick={() => props.onRevert(keep)}
              sx={{ flex: '0 0 auto', minWidth: 64, fontSize: 12 }}
            >
              {t('seq.history.revert')}
            </Button>
          </Box>
        );
      })}

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1.25 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
            {t('seq.history.original')}
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          disabled={props.entries.length === 0}
          onClick={() => props.onRevert(0)}
          sx={{ flex: '0 0 auto', minWidth: 64, fontSize: 12 }}
        >
          {t('seq.history.revert')}
        </Button>
      </Box>
    </BottomSheet>
  );
}

export default EditHistorySheet;
