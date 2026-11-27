/**
 * 跳转坐标弹层（PRD §5.1 ⋮ 菜单 → 跳转坐标）。
 * 输入 1-based 坐标，越界夹取并提示（注意：本组件不做 ±1 手写偏移，统一走 coords）。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import { fromDisplayBase, toDisplayBase } from '../../core/coords';
import { t } from '../../i18n';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';

export interface GotoDialogProps {
  open: boolean;
  seqLength: number;
  initialBase0: number | null;
  onClose: () => void;
  onConfirm: (base0: number) => void;
}

/** 跳转坐标 */
export function GotoDialog(props: GotoDialogProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const [draft, setDraft] = useState('1');
  const [clamped, setClamped] = useState<number | null>(null);

  useEffect(() => {
    if (props.open) {
      const base0 = props.initialBase0 ?? 0;
      setDraft(String(toDisplayBase(base0, props.seqLength)));
      setClamped(null);
    }
  }, [props.open, props.initialBase0, props.seqLength]);

  const parsed = Number.parseInt(draft.replace(/[^0-9]/g, ''), 10);
  const valid = Number.isFinite(parsed) && parsed >= 1;

  const confirm = (): void => {
    if (!valid) {
      return;
    }
    const raw0 = fromDisplayBase(parsed, props.seqLength);
    const display = toDisplayBase(raw0, props.seqLength);
    if (display !== parsed) {
      setClamped(display);
    }
    props.onConfirm(raw0);
  };

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={t('seq.goto')}
      actions={
        <Button fullWidth variant="contained" onClick={confirm} disabled={!valid} sx={{ minHeight: 48 }}>
          {t('common.done')}
        </Button>
      }
    >
      <TextField
        autoFocus
        fullWidth
        margin="dense"
        label={t('seq.goto.label')}
        placeholder={t('seq.goto.placeholder')}
        value={draft}
        inputProps={{ inputMode: 'numeric', 'aria-label': t('seq.goto.label') }}
        onChange={(event) => {
          setDraft(event.target.value);
          setClamped(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            confirm();
          }
        }}
      />
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {t('seq.length', { value: props.seqLength })}
        </Typography>
        {clamped !== null && (
          <Typography sx={{ fontSize: 12, color: tokens.warning }}>
            {t('seq.goto.outOfRange', { n: clamped })}
          </Typography>
        )}
      </Box>
    </BottomSheet>
  );
}

export default GotoDialog;
