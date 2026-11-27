/**
 * 特征新增 / 编辑弹层（PRD §5.1 第 5 条 + T12 的 FeatureEditor）。
 *
 * - 预设元件一键填名/类型/颜色（`data/featurePresets.ts`）
 * - 颜色沿用类型默认色（`io/colorMap.ts`），用户可改；改动记为 `colorSource: 'user'`
 * - 起止坐标显示为 1-based，转换统一走 core/coords
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import { fromDisplayBase, toDisplayBase } from '../../core/coords';
import { FEATURE_PRESETS } from '../../data/featurePresets';
import { t } from '../../i18n';
import { FEATURE_COLORS, FEATURE_TYPES, featureColorFor, randomPaletteColor } from '../../io/colorMap';
import type { Feature, FeatureType, Range, Strand } from '../../types';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import SegmentedControl from '../components/SegmentedControl';

export interface FeatureDraft {
  name: string;
  type: FeatureType;
  start: number;
  end: number;
  strand: Strand;
  color: string;
  note: string;
}

export interface FeatureEditorProps {
  open: boolean;
  seqLength: number;
  /** 已存在的特征 = 编辑模式 */
  feature: Feature | null;
  /** 无特征时用这个区间作为初值（来自选区） */
  presetRange: Range | null;
  onClose: () => void;
  onSave: (draft: FeatureDraft) => void;
  onDelete?: (id: string) => void;
}

type StrandKey = '1' | '0' | '-1';

/** 特征编辑器 */
export function FeatureEditor(props: FeatureEditorProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const [name, setName] = useState('');
  const [type, setType] = useState<FeatureType>('misc');
  const [strand, setStrand] = useState<StrandKey>('1');
  const [start1, setStart1] = useState('1');
  const [end1, setEnd1] = useState('1');
  const [color, setColor] = useState(() => randomPaletteColor());
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const feature = props.feature;
    if (feature !== null) {
      setName(feature.name);
      setType(feature.type);
      setStrand(String(feature.strand) as StrandKey);
      setStart1(String(toDisplayBase(feature.start, props.seqLength)));
      setEnd1(String(toDisplayBase(feature.end - 1, props.seqLength)));
      setColor(feature.color);
      setNote(feature.note ?? '');
      return;
    }
    const range = props.presetRange;
    setName('');
    setType('misc');
    setStrand('1');
    setStart1(String(toDisplayBase(range !== null ? range.start : 0, props.seqLength)));
    setEnd1(
      String(toDisplayBase(range !== null ? Math.max(range.start, range.end - 1) : 0, props.seqLength)),
    );
    // 新建标注：默认随机分配取色板一色
    setColor(randomPaletteColor());
    setNote('');
  }, [props.open, props.feature, props.presetRange, props.seqLength, resolvedMode]);

  const start0 = fromDisplayBase(Number.parseInt(start1.replace(/[^0-9]/g, ''), 10), props.seqLength);
  const end0 = Math.min(
    props.seqLength,
    fromDisplayBase(Number.parseInt(end1.replace(/[^0-9]/g, ''), 10), props.seqLength) + 1,
  );
  const valid = name.trim().length > 0 && end0 > start0;

  const palette = useMemo(() => {
    const base = FEATURE_TYPES.map((ft) => FEATURE_COLORS[ft][resolvedMode === 'dark' ? 'dark' : 'light']);
    return Array.from(new Set([...base, color]));
  }, [resolvedMode, color]);

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={props.feature === null ? t('seq.feature.add') : t('common.edit')}
      actions={
        <Box sx={{ display: 'flex', gap: 1 }}>
          {props.feature !== null && props.onDelete !== undefined && (
            <Button
              color="error"
              variant="outlined"
              sx={{ minHeight: 48, flex: '0 0 auto' }}
              onClick={() => props.onDelete?.(props.feature?.id ?? '')}
            >
              {t('common.delete')}
            </Button>
          )}
          <Button
            fullWidth
            variant="contained"
            disabled={!valid}
            sx={{ minHeight: 48 }}
            onClick={() => {
              props.onSave({
                name: name.trim(),
                type,
                start: start0,
                end: end0,
                strand: Number(strand) as Strand,
                color,
                note,
              });
            }}
          >
            {t('common.save')}
          </Button>
        </Box>
      }
    >
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.5 }}>
        {FEATURE_PRESETS.map((preset) => (
          <Chip
            key={preset.id}
            size="small"
            label={t(`feature.preset.${preset.id}`)}
            onClick={() => {
              setName(t(`feature.preset.${preset.id}`));
              setType(preset.type);
              setColor(preset.color ?? featureColorFor(preset.type, resolvedMode));
            }}
            sx={{ height: 30, fontSize: 12 }}
          />
        ))}
      </Box>

      <TextField
        fullWidth
        margin="dense"
        label={t('common.name')}
        value={name}
        inputProps={{ 'aria-label': t('common.name') }}
        onChange={(event) => setName(event.target.value)}
      />

      <TextField
        fullWidth
        select
        margin="dense"
        label={t('common.type')}
        value={type}
        onChange={(event) => {
          const next = event.target.value as FeatureType;
          setType(next);
          setColor(featureColorFor(next, resolvedMode));
        }}
      >
        {FEATURE_TYPES.map((ft) => (
          <MenuItem key={ft} value={ft}>
            {t(`feat.type.${ft}`)}
          </MenuItem>
        ))}
      </TextField>

      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        <TextField
          fullWidth
          margin="dense"
          label={t('common.position')}
          value={start1}
          inputProps={{ inputMode: 'numeric' }}
          onChange={(event) => setStart1(event.target.value)}
        />
        <TextField
          fullWidth
          margin="dense"
          label="—"
          value={end1}
          inputProps={{ inputMode: 'numeric' }}
          onChange={(event) => setEnd1(event.target.value)}
        />
      </Box>

      <Box sx={{ mt: 1.5 }}>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mb: 0.5 }}>
          {t('common.strand')}
        </Typography>
        <SegmentedControl<StrandKey>
          options={[
            { value: '1', label: '+' },
            { value: '0', label: '·' },
            { value: '-1', label: '−' },
          ]}
          value={strand}
          onChange={setStrand}
          ariaLabel={t('common.strand')}
        />
      </Box>

      <Box sx={{ mt: 1.5 }}>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mb: 0.5 }}>
          {t('common.color')}
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {palette.map((c) => (
            <Box
              key={c}
              role="button"
              tabIndex={0}
              aria-label={c}
              onClick={() => setColor(c)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  setColor(c);
                }
              }}
              sx={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                bgcolor: c,
                cursor: 'pointer',
                outline: color === c ? `2px solid ${tokens.primary}` : 'none',
                outlineOffset: 2,
              }}
            />
          ))}
        </Box>
      </Box>

      <TextField
        fullWidth
        margin="dense"
        label={t('common.note')}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        sx={{ mt: 1.5 }}
      />
    </BottomSheet>
  );
}

export default FeatureEditor;
