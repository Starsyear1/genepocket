/**
 * 内切酶生化反应计算器（工具页）。
 *
 * 输入模板 DNA 浓度与「体积 / 质量」二选一，总体积按 10× Buffer 计算；
 * 每个酶可二选一输入：酶浓度 + U/μg，或直接 μL/μg。输出完整反应体系并用水补足。
 * 商品酶含 50% 甘油，体系甘油 > 5% 时提示星号活性风险。
 * 「应用」后保存到历史记录，可载入修改、重命名、删除。
 */
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import {
  computeDigestReaction,
  type DigestEnzymeMode,
  type DigestReactionResult,
} from '../../core/digestReaction';
import { convertConc, type DpniConcUnit } from '../../core/dpni';
import { gpT } from '../../i18n/gp';
import { useCalcLibraryStore, type SavedCalculation } from '../../store/calcLibraryStore';
import { loadCalcDraft, saveCalcDraft } from '../../store/calcDraftStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { gpPalette, type GpPalette } from '../gp/gp';
import TopBar from '../components/TopBar';
import { CalcActionBar } from '../components/CalcActionBar';
import { CalcHistoryDialog } from '../dialogs/CalcHistoryDialog';

type DnaInputMode = 'volume' | 'mass';

interface EnzymeRow {
  id: string;
  name: string;
  mode: DigestEnzymeMode;
  conc: string;
  concUnit: DpniConcUnit;
  unitsPerUg: string;
  ulPerUg: string;
}

interface DigestForm {
  dnaConc: string;
  inputMode: DnaInputMode;
  dnaVolume: string;
  dnaMass: string;
  totalVolume: string;
  enzymes: EnzymeRow[];
}

function newEnzyme(index: number): EnzymeRow {
  return {
    id: `enzyme-${Date.now().toString(36)}-${index}`,
    name: '',
    mode: 'units',
    conc: '',
    concUnit: 'U/μL',
    unitsPerUg: '10',
    ulPerUg: '1',
  };
}

const DEFAULT_FORM: DigestForm = {
  dnaConc: '50',
  inputMode: 'volume',
  dnaVolume: '20',
  dnaMass: '1',
  totalVolume: '50',
  enzymes: [newEnzyme(1)],
};

/** 默认表单的独立副本 */
function freshDefaultForm(): DigestForm {
  return {
    ...DEFAULT_FORM,
    enzymes: DEFAULT_FORM.enzymes.map((row) => ({ ...row })),
  };
}

/** 字符串 → 有限数字（空串 / 非法 → NaN） */
function num(text: string): number {
  const trimmed = text.trim();
  if (trimmed === '') {
    return Number.NaN;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

/** 去掉多余小数 0 */
function trim(value: number, digits = 3): string {
  return String(Number(value.toFixed(digits)));
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function parseForm(payload: Record<string, unknown>): DigestForm {
  const inputMode: DnaInputMode = payload.inputMode === 'mass' ? 'mass' : 'volume';
  const rows = Array.isArray(payload.enzymes) ? payload.enzymes : [];
  const enzymes: EnzymeRow[] = [];
  rows.forEach((raw, index) => {
    if (raw === null || typeof raw !== 'object') {
      return;
    }
    const item = raw as Record<string, unknown>;
    enzymes.push({
      id: text(item.id, `enzyme-${index + 1}`),
      name: text(item.name),
      mode: item.mode === 'volume' ? 'volume' : 'units',
      conc: text(item.conc),
      concUnit: item.concUnit === 'U/mL' ? 'U/mL' : 'U/μL',
      unitsPerUg: text(item.unitsPerUg, '10'),
      ulPerUg: text(item.ulPerUg, '1'),
    });
  });
  return {
    dnaConc: text(payload.dnaConc, DEFAULT_FORM.dnaConc),
    inputMode,
    dnaVolume: text(payload.dnaVolume, DEFAULT_FORM.dnaVolume),
    dnaMass: text(payload.dnaMass, DEFAULT_FORM.dnaMass),
    totalVolume: text(payload.totalVolume, DEFAULT_FORM.totalVolume),
    enzymes: enzymes.length > 0 ? enzymes : [newEnzyme(1)],
  };
}

function formToInput(form: DigestForm): Parameters<typeof computeDigestReaction>[0] {
  return {
    dnaConc: num(form.dnaConc),
    dnaVolume: form.inputMode === 'volume' ? num(form.dnaVolume) : undefined,
    dnaMass: form.inputMode === 'mass' ? num(form.dnaMass) : undefined,
    totalVolume: num(form.totalVolume),
    enzymes: form.enzymes.map((row) => ({
      id: row.id,
      mode: row.mode,
      enzymeConc: num(row.conc),
      enzymeUnit: row.concUnit,
      unitsPerUg: num(row.unitsPerUg),
      ulPerUg: num(row.ulPerUg),
    })),
  };
}

/** 带标签的数值输入框 */
function NumField(props: {
  label: string;
  value: string;
  placeholder?: string;
  palette: GpPalette;
  unit?: string;
  readOnly?: boolean;
  onUnitClick?: () => void;
  onChange?: (value: string) => void;
}): JSX.Element {
  const { palette } = props;
  return (
    <Box sx={{ flex: '1 1 0', minWidth: 0 }}>
      <Typography sx={{ fontSize: 10.5, color: palette.sub, mb: 0.25, whiteSpace: 'nowrap' }}>
        {props.label}
      </Typography>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          height: 36,
          borderRadius: '8px',
          border: `1px solid ${palette.border}`,
          bgcolor: props.readOnly === true ? palette.surface : palette.canvas,
        }}
      >
        <Box
          component="input"
          type="text"
          inputMode="decimal"
          value={props.value}
          placeholder={props.placeholder}
          readOnly={props.readOnly === true}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => props.onChange?.(event.target.value)}
          sx={{
            flex: '1 1 auto',
            minWidth: 0,
            height: '100%',
            px: 0.875,
            boxSizing: 'border-box',
            border: 'none',
            bgcolor: 'transparent',
            color: props.readOnly === true ? palette.sub : palette.text,
            fontSize: 14,
            fontFamily: 'var(--gp-font-mono)',
            fontVariantNumeric: 'tabular-nums',
            outline: 'none',
            '&::placeholder': { color: palette.faint },
          }}
        />
        {props.unit !== undefined && (
          <ButtonBase
            onClick={props.onUnitClick}
            disabled={props.readOnly === true || props.onUnitClick === undefined}
            aria-label={props.unit}
            sx={{
              flex: '0 0 auto',
              px: 0.75,
              py: 0.25,
              mr: 0.4,
              borderRadius: '6px',
              bgcolor: props.onUnitClick === undefined ? 'transparent' : palette.blueSoft,
              color: palette.blue,
              fontSize: 10.5,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              fontFamily: 'var(--gp-font-mono)',
            }}
          >
            {props.unit}
          </ButtonBase>
        )}
      </Box>
    </Box>
  );
}

/** 结果表一行 */
function ResultRow(props: {
  label: string;
  value: string;
  palette: GpPalette;
  strong?: boolean;
}): JSX.Element {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 1,
        py: 0.6,
        borderBottom: `1px dashed ${props.palette.border}`,
      }}
    >
      <Typography sx={{ fontSize: 12, color: props.palette.sub }}>{props.label}</Typography>
      <Typography
        sx={{
          fontSize: props.strong === true ? 14 : 13,
          fontWeight: props.strong === true ? 800 : 600,
          color: props.strong === true ? props.palette.blue : props.palette.text,
          fontFamily: 'var(--gp-font-mono)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {props.value}
      </Typography>
    </Box>
  );
}

/** 内切酶生化反应计算器 */
export function DigestReactionPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const p = gpPalette(resolvedMode);
  // 订阅语言，切换语言时重渲染
  useUiStore((s) => s.language);
  const back = useUiStore((s) => s.back);
  const showToast = useUiStore((s) => s.showToast);
  const openConfirm = useUiStore((s) => s.openConfirm);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const calculations = useCalcLibraryStore((s) => s.calculations);
  const ensureLoaded = useCalcLibraryStore((s) => s.ensureLoaded);
  const records = useMemo(
    () => calculations.filter((record) => record.kind === 'digest'),
    [calculations],
  );

  const [form, setForm] = useState<DigestForm>(() => {
    const draft = loadCalcDraft<Record<string, unknown>>('digest');
    return draft === null ? freshDefaultForm() : parseForm(draft.payload);
  });
  const [editingId, setEditingId] = useState<string | null>(
    () => loadCalcDraft<Record<string, unknown>>('digest')?.editingId ?? null,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');

  // 离开页面再回来时恢复上一次填写的内容
  useEffect(() => {
    saveCalcDraft('digest', form, editingId);
  }, [form, editingId]);

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  const patch = (next: Partial<DigestForm>): void => setForm((prev) => ({ ...prev, ...next }));

  const patchEnzyme = (id: string, next: Partial<EnzymeRow>): void =>
    setForm((prev) => ({
      ...prev,
      enzymes: prev.enzymes.map((row) => (row.id === id ? { ...row, ...next } : row)),
    }));

  const addEnzyme = (): void =>
    setForm((prev) => ({ ...prev, enzymes: [...prev.enzymes, newEnzyme(prev.enzymes.length + 1)] }));

  const removeEnzyme = (id: string): void =>
    setForm((prev) => ({
      ...prev,
      enzymes: prev.enzymes.length <= 1 ? prev.enzymes : prev.enzymes.filter((row) => row.id !== id),
    }));

  const result: DigestReactionResult = useMemo(() => computeDigestReaction(formToInput(form)), [form]);

  /** 未被直接输入的另一个量：由浓度自动计算 */
  const computedOther = useMemo(() => {
    const conc = num(form.dnaConc);
    if (!Number.isFinite(conc) || conc <= 0) {
      return '';
    }
    if (form.inputMode === 'volume') {
      const volume = num(form.dnaVolume);
      return Number.isFinite(volume) && volume > 0 ? trim((volume * conc) / 1000) : '';
    }
    const mass = num(form.dnaMass);
    return Number.isFinite(mass) && mass > 0 ? trim((mass * 1000) / conc) : '';
  }, [form.dnaConc, form.dnaMass, form.dnaVolume, form.inputMode]);

  const openSaveAs = (): void => {
    if (!result.valid) {
      showToast({
        message: T('gp.digest.fillFirst', '请先填写完整的 DNA 与酶量参数', 'Fill in DNA and enzyme parameters first'),
      });
      return;
    }
    if (editingId === null) {
      return;
    }
    const current = records.find((record) => record.id === editingId);
    setNameInput(
      current === undefined
        ? `${T('gp.digest.defaultName', '酶切反应', 'Digest')} ${records.length + 1}`
        : `${current.name}${T('gp.calc.copySuffix', ' 副本', ' copy')}`,
    );
    setSaveAsOpen(true);
  };

  /** 保存：有当前历史记录时覆盖，否则新建一条 */
  const saveCurrent = (): void => {
    if (!result.valid) {
      showToast({
        message: T('gp.digest.fillFirst', '请先填写完整的 DNA 与酶量参数', 'Fill in DNA and enzyme parameters first'),
      });
      return;
    }
    const payload = { ...form };
    const existing = useCalcLibraryStore
      .getState()
      .calculations.find((record) => record.id === editingId && record.kind === 'digest');
    if (existing !== undefined) {
      useCalcLibraryStore.getState().saveCalculation({
        id: existing.id,
        kind: 'digest',
        name: existing.name,
        payload,
      });
      showToast({
        message: T('gp.calc.saved', `已保存「${existing.name}」`, `Saved “${existing.name}”`),
      });
      return;
    }
    const name = `${T('gp.digest.defaultName', '酶切反应', 'Digest')} ${records.length + 1}`;
    const saved = useCalcLibraryStore.getState().saveCalculation({ kind: 'digest', name, payload });
    setEditingId(saved.id);
    showToast({ message: T('gp.calc.saved', `已保存「${saved.name}」`, `Saved “${saved.name}”`) });
  };

  /** 另存为：新建一条历史记录 */
  const confirmSaveAs = (): void => {
    const name = nameInput.trim();
    if (name === '') {
      return;
    }
    const saved = useCalcLibraryStore.getState().saveCalculation({
      kind: 'digest',
      name,
      payload: { ...form },
    });
    setEditingId(saved.id);
    setSaveAsOpen(false);
    showToast({
      message: T('gp.calc.savedAsNew', `已另存为新记录「${saved.name}」`, `Saved as a new record “${saved.name}”`),
    });
  };

  /** 新建：从未保存过历史记录时二次确认 */
  const startNew = (): void => {
    const reset = (): void => {
      setForm(freshDefaultForm());
      setEditingId(null);
      setSaveAsOpen(false);
      setNameInput('');
    };
    if (editingId === null) {
      openConfirm({
        title: T('gp.calc.newTitle', '新建体系', 'New setup'),
        body: T(
          'gp.calc.newBody',
          '当前体系还没有保存到历史记录，新建后已填写的内容会清空。确定要新建吗？',
          'This setup has not been saved yet. Creating a new one will clear your inputs. Continue?',
        ),
        confirmLabel: T('gp.calc.newConfirm', '新建', 'New'),
        destructive: true,
        onConfirm: reset,
      });
      return;
    }
    reset();
  };

  const loadRecord = (record: SavedCalculation): void => {
    const next = parseForm(record.payload);
    setForm(next);
    setEditingId(record.id);
    setHistoryOpen(false);
    showToast({ message: T('gp.calc.loaded', `已载入「${record.name}」`, `Loaded "${record.name}"`) });
  };

  const cardSx = {
    bgcolor: p.surface,
    border: `1px solid ${p.border}`,
    borderRadius: '12px',
    p: 1.5,
    mb: 1.5,
  } as const;

  const chipSx = { height: 30, fontSize: 11.5, '& .MuiChip-label': { px: 1.1 } } as const;

  const enzymeLabel = (index: number): string => {
    const name = form.enzymes[index]?.name.trim() ?? '';
    return name.length > 0 ? name : T('gp.digest.enzymeN', `酶 ${index + 1}`, `Enzyme ${index + 1}`);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: p.canvas, color: p.text }}>
      <TopBar
        title={T('gp.digest.title', '酶切反应计算器', 'Digestion Reaction Calculator')}
        onBack={() => void back()}
        onHistory={() => setHistoryOpen(true)}
        historyActive={records.length > 0}
      />

      <Box sx={{ flex: '1 1 auto', overflowY: 'auto', p: 2, overscrollBehavior: 'contain' }}>
        {/* 模板 DNA */}
        <Box sx={cardSx}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}>
            {T('gp.digest.dna', '模板 DNA', 'Template DNA')}
          </Typography>
          <NumField
            label={T('gp.dpni.conc', '浓度 ng/μL', 'Concentration ng/μL')}
            value={form.dnaConc}
            placeholder="50"
            palette={p}
            onChange={(value) => patch({ dnaConc: value })}
          />
          <Box sx={{ display: 'flex', gap: 0.75, mt: 1 }}>
            <Chip
              size="small"
              clickable
              label={T('gp.digest.byVolume', '按体积', 'By volume')}
              color={form.inputMode === 'volume' ? 'primary' : 'default'}
              variant={form.inputMode === 'volume' ? 'filled' : 'outlined'}
              onClick={() => patch({ inputMode: 'volume' })}
              sx={chipSx}
            />
            <Chip
              size="small"
              clickable
              label={T('gp.digest.byMass', '按质量', 'By mass')}
              color={form.inputMode === 'mass' ? 'primary' : 'default'}
              variant={form.inputMode === 'mass' ? 'filled' : 'outlined'}
              onClick={() => patch({ inputMode: 'mass' })}
              sx={chipSx}
            />
          </Box>
          <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
            {form.inputMode === 'volume' ? (
              <>
                <NumField
                  label={T('gp.dpni.volume', '体积 μL', 'Volume μL')}
                  value={form.dnaVolume}
                  placeholder="20"
                  palette={p}
                  onChange={(value) => patch({ dnaVolume: value })}
                />
                <NumField
                  label={T('gp.digest.massAuto', '质量 μg（自动）', 'Mass μg (auto)')}
                  value={computedOther}
                  placeholder="—"
                  palette={p}
                  readOnly
                />
              </>
            ) : (
              <>
                <NumField
                  label={T('gp.digest.mass', '质量 μg', 'Mass μg')}
                  value={form.dnaMass}
                  placeholder="1"
                  palette={p}
                  onChange={(value) => patch({ dnaMass: value })}
                />
                <NumField
                  label={T('gp.digest.volumeAuto', '体积 μL（自动）', 'Volume μL (auto)')}
                  value={computedOther}
                  placeholder="—"
                  palette={p}
                  readOnly
                />
              </>
            )}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
            <NumField
              label={T('gp.digest.total', '反应总体积 μL', 'Total volume μL')}
              value={form.totalVolume}
              placeholder="50"
              palette={p}
              onChange={(value) => patch({ totalVolume: value })}
            />
            <Box sx={{ flex: '1 1 0' }} />
          </Box>
        </Box>

        {/* 酶 */}
        <Box sx={cardSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 700, flex: '1 1 auto' }}>
              {T('gp.digest.enzymes', '内切酶', 'Enzymes')}
            </Typography>
            <Button
              size="small"
              startIcon={<AddIcon />}
              onClick={addEnzyme}
              sx={{ fontSize: 11.5, fontWeight: 700 }}
            >
              {T('gp.digest.addEnzyme', '添加酶', 'Add enzyme')}
            </Button>
          </Box>

          {form.enzymes.map((row, index) => (
            <Box
              key={row.id}
              sx={{
                border: `1px solid ${p.border}`,
                borderRadius: '10px',
                p: 1.25,
                mb: index === form.enzymes.length - 1 ? 0 : 1.25,
                bgcolor: p.canvas,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.75 }}>
                <Typography sx={{ fontSize: 12, fontWeight: 700, color: p.text }}>
                  {T('gp.digest.enzymeN', `酶 ${index + 1}`, `Enzyme ${index + 1}`)}
                </Typography>
                <Box
                  component="input"
                  type="text"
                  value={row.name}
                  placeholder={T('gp.digest.namePlaceholder', '名称（可选）', 'Name (optional)')}
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                    patchEnzyme(row.id, { name: event.target.value })
                  }
                  sx={{
                    flex: '1 1 auto',
                    minWidth: 0,
                    height: 24,
                    px: 0.6,
                    border: 'none',
                    borderRadius: '6px',
                    bgcolor: 'transparent',
                    color: p.text,
                    fontSize: 12,
                    outline: 'none',
                    '&::placeholder': { color: p.faint },
                  }}
                />
                <IconButton
                  size="small"
                  aria-label={T('gp.digest.removeEnzyme', '删除该酶', 'Remove enzyme')}
                  disabled={form.enzymes.length <= 1}
                  onClick={() => removeEnzyme(row.id)}
                >
                  <DeleteOutlineIcon sx={{ fontSize: 18, color: p.sub }} />
                </IconButton>
              </Box>

              <Box sx={{ display: 'flex', gap: 0.75, mb: 0.9 }}>
                <Chip
                  size="small"
                  clickable
                  label={T('gp.dpni.modeUnits', '酶浓度 + U/μg', 'Concentration + U/μg')}
                  color={row.mode === 'units' ? 'primary' : 'default'}
                  variant={row.mode === 'units' ? 'filled' : 'outlined'}
                  onClick={() => patchEnzyme(row.id, { mode: 'units' })}
                  sx={chipSx}
                />
                <Chip
                  size="small"
                  clickable
                  label={T('gp.dpni.modeVolume', '直接 μL/μg', 'Direct μL/μg')}
                  color={row.mode === 'volume' ? 'primary' : 'default'}
                  variant={row.mode === 'volume' ? 'filled' : 'outlined'}
                  onClick={() => patchEnzyme(row.id, { mode: 'volume' })}
                  sx={chipSx}
                />
              </Box>

              {row.mode === 'units' ? (
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <NumField
                    label={T('gp.dpni.enzymeConc', '酶浓度', 'Enzyme concentration')}
                    value={row.conc}
                    placeholder="10"
                    palette={p}
                    unit={row.concUnit}
                    onUnitClick={() => {
                      const value = num(row.conc);
                      const next: DpniConcUnit = row.concUnit === 'U/mL' ? 'U/μL' : 'U/mL';
                      patchEnzyme(row.id, {
                        concUnit: next,
                        conc: Number.isFinite(value) ? trim(convertConc(value, row.concUnit, next), 6) : row.conc,
                      });
                    }}
                    onChange={(value) => patchEnzyme(row.id, { conc: value })}
                  />
                  <NumField
                    label={T('gp.dpni.ratio', '酶量比 U/μg', 'Units per μg')}
                    value={row.unitsPerUg}
                    placeholder="10"
                    palette={p}
                    onChange={(value) => patchEnzyme(row.id, { unitsPerUg: value })}
                  />
                </Box>
              ) : (
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <NumField
                    label={T('gp.dpni.ulPerUg', '加入比例 μL/μg', 'Volume per μg')}
                    value={row.ulPerUg}
                    placeholder="1"
                    palette={p}
                    unit="μL/μg"
                    onChange={(value) => patchEnzyme(row.id, { ulPerUg: value })}
                  />
                  <Box sx={{ flex: '1 1 0' }} />
                </Box>
              )}
            </Box>
          ))}
        </Box>

        {/* 结果 */}
        <Box sx={cardSx}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.75 }}>
            {T('gp.digest.result', '反应体系', 'Reaction setup')}
          </Typography>

          <ResultRow
            label={T('gp.digest.dnaRow', '模板 DNA', 'Template DNA')}
            value={
              result.dnaVolume === null
                ? '—'
                : `${trim(result.dnaVolume)} μL${result.dnaMass === null ? '' : `（${trim(result.dnaMass)} μg）`}`
            }
            palette={p}
          />
          <ResultRow
            label={T('gp.digest.bufferRow', '10× Buffer', '10× Buffer')}
            value={result.bufferVolume === null ? '—' : `${trim(result.bufferVolume)} μL`}
            palette={p}
          />
          {form.enzymes.map((row, index) => (
            <ResultRow
              key={row.id}
              label={enzymeLabel(index)}
              value={
                result.enzymes[index]?.volume === null || result.enzymes[index] === undefined
                  ? '—'
                  : `${trim(result.enzymes[index].volume as number)} μL`
              }
              palette={p}
            />
          ))}
          <ResultRow
            label={T('gp.digest.waterRow', 'ddH2O 补足', 'ddH2O to fill')}
            value={result.waterVolume === null ? '—' : `${trim(result.waterVolume)} μL`}
            palette={p}
          />
          <ResultRow
            label={T('gp.digest.totalRow', '总体积', 'Total')}
            value={Number.isFinite(num(form.totalVolume)) ? `${trim(num(form.totalVolume))} μL` : '—'}
            palette={p}
            strong
          />

          <Typography sx={{ fontSize: 10.5, color: p.sub, mt: 0.9 }}>
            {result.glycerolPercent === null
              ? ''
              : T(
                  'gp.digest.glycerol',
                  `酶液合计 ${trim(result.enzymeVolume)} μL，甘油占比约 ${trim(result.glycerolPercent, 2)}%`,
                  `Enzyme volume ${trim(result.enzymeVolume)} μL, glycerol ≈ ${trim(result.glycerolPercent, 2)}%`,
                )}
          </Typography>

          {result.glycerolRisk && (
            <Box
              sx={{
                mt: 0.75,
                p: 1,
                borderRadius: '8px',
                bgcolor: 'transparent',
                border: `1px solid ${p.selection}`,
              }}
            >
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: p.danger }}>
                {T(
                  'gp.digest.glycerolWarn',
                  '甘油超过 5%，可能产生星号活性：建议减少酶用量或放大反应体系。',
                  'Glycerol above 5% may cause star activity: reduce enzyme volume or scale up the reaction.',
                )}
              </Typography>
            </Box>
          )}

          {result.overVolume && (
            <Box
              sx={{
                mt: 0.75,
                p: 1,
                borderRadius: '8px',
                bgcolor: 'transparent',
                border: `1px solid ${p.danger}`,
              }}
            >
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: p.danger }}>
                {T(
                  'gp.digest.overVolume',
                  'DNA、Buffer 与酶合计已超过总体积，请增大总体积或减少加入量。',
                  'DNA, buffer and enzymes exceed the total volume. Increase total volume or reduce inputs.',
                )}
              </Typography>
            </Box>
          )}
        </Box>

        <CalcActionBar
          canSave={result.valid}
          canSaveAs={editingId !== null}
          onNew={startNew}
          onSave={saveCurrent}
          onSaveAs={openSaveAs}
        />
      </Box>

      <CalcHistoryDialog
        open={historyOpen}
        title={T('gp.digest.historyTitle', '酶切反应历史', 'Digest history')}
        records={records}
        editingId={editingId}
        summary={(record) => {
          const stored = parseForm(record.payload);
          const computed = computeDigestReaction(formToInput(stored));
          if (!computed.valid) {
            return '—';
          }
          const mass = computed.dnaMass as number;
          return `${trim(mass)} μg · ${text(record.payload.totalVolume)} μL · ${T('gp.digestRx.enzymeCount', `${stored.enzymes.length} 酶`, `${stored.enzymes.length} enzyme(s)`)}`;
        }}
        onClose={() => setHistoryOpen(false)}
        onLoad={loadRecord}
        onDeleted={(ids) => {
          if (editingId !== null && ids.includes(editingId)) {
            setEditingId(null);
          }
        }}
      />

      <Dialog open={saveAsOpen} onClose={() => setSaveAsOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{T('gp.calc.saveAsTitle', '另存为新记录', 'Save as new record')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            label={T('gp.calc.name', '名称', 'Name')}
            value={nameInput}
            onChange={(event) => setNameInput(event.target.value)}
            sx={{ '& .MuiOutlinedInput-root': { fontSize: 14 } }}
          />
          <Typography sx={{ fontSize: 11, color: p.sub, mt: 0.75, lineHeight: 1.5 }}>
            {T('gp.calc.saveNewHint', '将新建一条历史记录，不会覆盖已有记录。', 'Creates a new history entry without overwriting existing ones.')}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2 }}>
          <Button color="inherit" onClick={() => setSaveAsOpen(false)}>
            {T('gp.common.cancel', '取消', 'Cancel')}
          </Button>
          <Button variant="contained" onClick={confirmSaveAs} disabled={nameInput.trim() === ''}>
            {T('gp.calc.saveAs', '另存为', 'Save as')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default DigestReactionPage;
