/**
 * 编辑弹层（插入 / 替换 / 删除，PRD §5.1 第 8 条）。
 * 坐标只在这里做 1-based ↔ 0-based 转换，且统一走 core/coords。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import { fromDisplayBase, rangeLength, toDisplayBase } from '../../core/coords';
import { sanitizeSequence } from '../../core/seq';
import { t } from '../../i18n';
import type { Range } from '../../types';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import SegmentedControl from '../components/SegmentedControl';

export type EditMode = 'insert' | 'replace' | 'delete';

export interface EditDialogProps {
  open: boolean;
  seqLength: number;
  selection: Range | null;
  onClose: () => void;
  onInsert: (at: number, text: string) => void;
  onReplace: (range: Range, text: string) => void;
  onDelete: (range: Range) => void;
}

/** 编辑序列 */
export function EditDialog(props: EditDialogProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const [mode, setMode] = useState<EditMode>('insert');
  const [position, setPosition] = useState('1');
  const [text, setText] = useState('');

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const hasSelection = props.selection !== null;
    setMode(hasSelection ? 'replace' : 'insert');
    setText('');
    setPosition(
      String(
        toDisplayBase(
          props.selection !== null ? props.selection.start : 0,
          props.seqLength,
        ),
      ),
    );
  }, [props.open, props.selection, props.seqLength]);

  const selectionLen = useMemo(() => {
    if (props.selection === null) {
      return 0;
    }
    return rangeLength(props.selection, props.seqLength, 'linear');
  }, [props.selection, props.seqLength]);

  const cleanText = sanitizeSequence(text);
  const needSelection = mode !== 'insert' && props.selection === null;
  const canSubmit =
    !needSelection &&
    (mode === 'delete' ? true : cleanText.length > 0) &&
    (mode === 'insert' ? Number.isFinite(Number.parseInt(position, 10)) : true);

  const submit = (): void => {
    if (!canSubmit) {
      return;
    }
    if (mode === 'insert') {
      const at = fromDisplayBase(Number.parseInt(position.replace(/[^0-9]/g, ''), 10), props.seqLength);
      props.onInsert(at, cleanText);
      return;
    }
    if (props.selection === null) {
      return;
    }
    if (mode === 'replace') {
      props.onReplace(props.selection, cleanText);
      return;
    }
    props.onDelete(props.selection);
  };

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={t('seq.edit.title')}
      actions={
        <Button
          fullWidth
          variant="contained"
          color={mode === 'delete' ? 'error' : 'primary'}
          onClick={submit}
          disabled={!canSubmit}
          sx={{ minHeight: 48 }}
        >
          {mode === 'insert' ? t('seq.edit.insert') : mode === 'replace' ? t('seq.edit.replace') : t('seq.edit.delete')}
        </Button>
      }
    >
      <SegmentedControl<EditMode>
        options={[
          { value: 'insert', label: t('seq.edit.insert') },
          { value: 'replace', label: t('seq.edit.replace') },
          { value: 'delete', label: t('seq.edit.delete') },
        ]}
        value={mode}
        onChange={setMode}
        ariaLabel={t('seq.edit.title')}
      />

      <Box sx={{ mt: 2 }}>
        {mode === 'insert' && (
          <TextField
            fullWidth
            margin="dense"
            label={t('seq.edit.at')}
            value={position}
            inputProps={{ inputMode: 'numeric', 'aria-label': t('seq.edit.at') }}
            onChange={(event) => setPosition(event.target.value)}
          />
        )}

        {needSelection && (
          <Typography sx={{ fontSize: 13, color: tokens.warning, mt: 1 }}>
            {t('seq.edit.needSelection')}
          </Typography>
        )}

        {mode !== 'delete' && (
          <TextField
            fullWidth
            margin="dense"
            multiline
            minRows={2}
            label={t('seq.edit.text')}
            placeholder={t('seq.edit.placeholder')}
            value={text}
            inputProps={{ 'aria-label': t('seq.edit.text') }}
            onChange={(event) => setText(event.target.value)}
            sx={{ '& textarea': { fontFamily: 'var(--gp-font-mono)', letterSpacing: '1px' } }}
          />
        )}

        {mode === 'delete' && props.selection !== null && (
          <Typography sx={{ fontSize: 13, mt: 1 }}>
            {t('seq.edit.deleteLen', { n: selectionLen })}
          </Typography>
        )}

        <Typography sx={{ mt: 1, fontSize: 12, color: tokens.text.secondary }}>
          {t('seq.length', { value: props.seqLength })}
        </Typography>
      </Box>
    </BottomSheet>
  );
}

export default EditDialog;
