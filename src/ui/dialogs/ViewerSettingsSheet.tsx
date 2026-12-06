/**
 * 序列页显示设置（V-01 / V-09：多行↔单行、碱基着色、阅读框、轨道开关、8 档缩放）。
 * 单行模式在 > 20 kb 时禁用（ARCHITECTURE §6.3）。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';

import { t } from '../../i18n';
import { SINGLE_LINE_LIMIT } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import type { BaseCase } from '../../types';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import SegmentedControl from '../components/SegmentedControl';
import { SEQ_FONT_STEPS, indexOfFontStep } from '../seq/seqMetrics';

export interface ViewerSettingsSheetProps {
  open: boolean;
  seqLength: number;
  onClose: () => void;
  onNotify: (message: string) => void;
}

/** 显示设置 */
export function ViewerSettingsSheet(props: ViewerSettingsSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const seqView = useUiStore((state) => state.settings.seqView);
  const setSeqView = useUiStore((state) => state.setSeqView);
  const acknowledged = useUiStore((state) => state.longSeqWarningAcknowledged);
  const acknowledge = useUiStore((state) => state.acknowledgeLongSeq);

  const singleDisabled = props.seqLength > SINGLE_LINE_LIMIT;
  const stepIndex = indexOfFontStep(seqView.fontSizePx);

  const toggleRow = (
    label: string,
    checked: boolean,
    onChange: (next: boolean) => void,
    disabled = false,
  ): JSX.Element => (
    <FormControlLabel
      control={
        <Switch
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          inputProps={{ 'aria-label': label }}
        />
      }
      label={<Typography sx={{ fontSize: 14 }}>{label}</Typography>}
      sx={{ minHeight: 44, justifyContent: 'space-between', ml: 0, mr: 0, width: '100%' }}
    />
  );

  return (
    <BottomSheet open={props.open} onClose={props.onClose} title={t('seq.menu.settings')}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <SegmentedControl
          options={[
            { value: 'multi', label: t('seq.multi') },
            { value: 'single', label: t('seq.single') },
          ]}
          value={seqView.mode}
          onChange={(mode) => {
            if (mode === 'single') {
              if (singleDisabled) {
                props.onNotify(t('hint.seq.singleLineTooLong'));
                return;
              }
              if (props.seqLength > 5000 && !acknowledged) {
                acknowledge();
                props.onNotify(t('seq.singleLineHint'));
              }
            }
            setSeqView({ mode });
          }}
          ariaLabel={t('seq.multi')}
        />

        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Button
            size="small"
            variant="outlined"
            disabled={stepIndex === 0}
            onClick={() => setSeqView({ fontSizePx: SEQ_FONT_STEPS[Math.max(0, stepIndex - 1)] })}
            aria-label={t('map.zoomOut')}
            sx={{ minWidth: 44, minHeight: 44 }}
          >
            −
          </Button>
          <Typography
            sx={{ fontSize: 12, color: tokens.text.secondary, minWidth: 52, textAlign: 'center' }}
          >
            {t('seq.zoom', { n: seqView.fontSizePx })}
          </Typography>
          <Button
            size="small"
            variant="outlined"
            disabled={stepIndex === SEQ_FONT_STEPS.length - 1}
            onClick={() =>
              setSeqView({
                fontSizePx: SEQ_FONT_STEPS[Math.min(SEQ_FONT_STEPS.length - 1, stepIndex + 1)],
              })
            }
            aria-label={t('map.zoomIn')}
            sx={{ minWidth: 44, minHeight: 44 }}
          >
            +
          </Button>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <Typography sx={{ fontSize: 13, color: tokens.text.secondary }}>
          {t('seq.baseCase')}
        </Typography>
        <SegmentedControl
          options={[
            { value: 'upper', label: t('seq.baseCase.upper') },
            { value: 'lower', label: t('seq.baseCase.lower') },
            { value: 'original', label: t('seq.baseCase.original') },
          ]}
          value={seqView.baseCase}
          onChange={(value) => setSeqView({ baseCase: value as BaseCase })}
          ariaLabel={t('seq.baseCase')}
        />
      </Box>

      {toggleRow(t('seq.colorBases'), seqView.colorBases, (next) => setSeqView({ colorBases: next }))}
      {toggleRow(t('seq.showTranslation'), seqView.showTranslation, (next) =>
        setSeqView({ showTranslation: next }),
      )}
      {toggleRow(t('seq.showFeatureTrack'), seqView.showFeatureTrack, (next) =>
        setSeqView({ showFeatureTrack: next }),
      )}
      {toggleRow(t('seq.showEnzymeTrack'), seqView.showEnzymeTrack, (next) =>
        setSeqView({ showEnzymeTrack: next }),
      )}
      {toggleRow(t('seq.showRuler'), seqView.showRuler, (next) => setSeqView({ showRuler: next }))}

      <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mt: 1 }}>
        {t('seq.selection.handles')}
      </Typography>
    </BottomSheet>
  );
}

export default ViewerSettingsSheet;
