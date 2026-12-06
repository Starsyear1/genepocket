/**
 * 选区信息条（PRD §5.1：松手后从底部浮出）。
 *
 * 显示「601–626 · 26 bp · Tm 62.3 ℃ · GC 57.7%」+ 三个主操作
 * （复制 / 设计引物 / 编辑）—— 全部放在拇指区。
 */
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DesignServicesIcon from '@mui/icons-material/DesignServices';
import EditIcon from '@mui/icons-material/Edit';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';

import { rangeLength, sliceRange } from '../../core/coords';
import { formatGc, formatLength, formatRange, formatTm } from '../../core/format';
import { gcContent } from '../../core/seq';
import { calculateTm } from '../../core/tm';
import { t } from '../../i18n';
import type { Range, SequenceDoc, TmOptions } from '../../types';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

export interface SelectionBarProps {
  doc: SequenceDoc;
  range: Range;
  tmOpts: TmOptions;
  onCopy: () => void;
  onDesignPrimers: () => void;
  onEdit: () => void;
}

/** 选区信息条 */
export function SelectionBar(props: SelectionBarProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const stats = useMemo(() => {
    const seq = sliceRange(props.doc.sequence, props.range, props.doc.topology);
    const len = rangeLength(props.range, props.doc.seqLength, props.doc.topology);
    return {
      len,
      gc: gcContent(seq),
      tm: calculateTm(seq, props.tmOpts),
      rangeText: formatRange(props.range, props.doc.seqLength, props.doc.topology),
    };
  }, [props.doc, props.range, props.tmOpts]);

  return (
    <Box
      sx={{
        flex: '0 0 auto',
        bgcolor: tokens.bg.surface,
        borderTop: `1px solid ${tokens.border}`,
        boxShadow: '0 -4px 16px rgba(0,0,0,0.10)',
        px: 1.5,
        pt: 1,
        pb: 1,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
        <Typography
          sx={{
            fontSize: 14,
            fontWeight: 700,
            fontFamily: 'var(--gp-font-mono)',
          }}
        >
          {stats.rangeText}
        </Typography>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {formatLength(stats.len)}
        </Typography>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {`${t('seq.selection.tm')} ${formatTm(stats.tm)}`}
        </Typography>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {`${t('seq.selection.gc')} ${formatGc(stats.gc)}`}
        </Typography>
      </Box>

      <Box sx={{ display: 'flex', gap: 1, mt: 0.75 }}>
        <Button
          size="small"
          variant="outlined"
          startIcon={<ContentCopyIcon fontSize="small" />}
          onClick={props.onCopy}
          sx={{ flex: '1 1 0', minHeight: 44 }}
        >
          {t('common.copy')}
        </Button>
        <Button
          size="small"
          variant="contained"
          startIcon={<DesignServicesIcon fontSize="small" />}
          onClick={props.onDesignPrimers}
          sx={{ flex: '1 1 0', minHeight: 44 }}
        >
          {t('primer.design')}
        </Button>
        <Button
          size="small"
          variant="outlined"
          startIcon={<EditIcon fontSize="small" />}
          onClick={props.onEdit}
          sx={{ flex: '0 0 auto', minHeight: 44 }}
        >
          {t('common.edit')}
        </Button>
      </Box>
    </Box>
  );
}

export default SelectionBar;
