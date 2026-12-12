/**
 * DpnI 酶量计算器（工具页）。
 *
 * 输入模板 DNA 浓度 / 体积；酶量输入二选一：
 * A. 酶浓度（Units/mL ⇄ U/μL，点单位换算）+ 酶量比 U/μg；
 * B. 直接给加入比例 μL/μg。
 * 输出需要加入的 DpnI 体积。计算全部在 core/dpni.ts（纯函数，有单测）。
 * 「应用」后保存到历史记录，可载入修改、重命名、删除。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import {
  computeDpni,
  convertConc,
  DEFAULT_UNITS_PER_UG,
  type DpniConcUnit,
  type DpniMode,
} from '../../core/dpni';
import { gpT } from '../../i18n/gp';
import { useCalcLibraryStore, type SavedCalculation } from '../../store/calcLibraryStore';
import { loadCalcDraft, saveCalcDraft } from '../../store/calcDraftStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { gpPalette, type GpPalette } from '../gp/gp';
import TopBar from '../components/TopBar';
import { CalcActionBar } from '../components/CalcActionBar';
import { CalcHistoryDialog } from '../dialogs/CalcHistoryDialog';

interface DpniForm {
  dnaConc: string;
  dnaVolume: string;
  mode: DpniMode;
  conc: string;
  concUnit: DpniConcUnit;
  unitsPerUg: string;
  ulPerUg: string;
}

const DEFAULT_FORM: DpniForm = {
  dnaConc: '50',
  dnaVolume: '',
  mode: 'units',
  conc: '',
  concUnit: 'U/μL',
  unitsPerUg: String(DEFAULT_UNITS_PER_UG),
  ulPerUg: '1',
};

/** 字符串 → 有限数字（空串 / 非法 → NaN） */
function num(text: string): number {
  const trimmed = text.trim();
  if (trimmed === '') {
    return Number.NaN;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

/** 去掉多余小数 0（2.500 → 2.5） */
function trim(value: number, digits = 4): string {
  return String(Number(value.toFixed(digits)));
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function parseForm(payload: Record<string, unknown>): DpniForm {
  const mode: DpniMode = payload.mode === 'volume' ? 'volume' : 'units';
  const unit: DpniConcUnit = payload.concUnit === 'U/mL' ? 'U/mL' : 'U/μL';
  return {
    dnaConc: text(payload.dnaConc, DEFAULT_FORM.dnaConc),
    dnaVolume: text(payload.dnaVolume, DEFAULT_FORM.dnaVolume),
    mode,
    conc: text(payload.conc),
    concUnit: unit,
    unitsPerUg: text(payload.unitsPerUg, DEFAULT_FORM.unitsPerUg),
    ulPerUg: text(payload.ulPerUg, DEFAULT_FORM.ulPerUg),
  };
}

function formToInput(form: DpniForm): Parameters<typeof computeDpni>[0] {
  return {
    dnaConc: num(form.dnaConc),
    dnaVolume: num(form.dnaVolume),
    mode: form.mode,
    enzymeConc: num(form.conc),
    enzymeUnit: form.concUnit,
    unitsPerUg: num(form.unitsPerUg),
    ulPerUg: num(form.ulPerUg),
  };
}

function summaryOf(payload: Record<string, unknown>): string {
  const result = computeDpni(formToInput(parseForm(payload)));
  if (!result.valid) {
    return '—';
  }
  return `${trim(result.dnaMass as number)} μg → ${trim(result.enzymeVolume as number)} μL DpnI`;
}

/** 带标签的数值输入框 */
function NumField(props: {
  label: string;
  value: string;
  placeholder?: string;
  palette: GpPalette;
  unit?: string;
  onUnitClick?: () => void;
  onChange: (value: string) => void;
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
          bgcolor: palette.canvas,
        }}
      >
        <Box
          component="input"
          type="text"
          inputMode="decimal"
          value={props.value}
          placeholder={props.placeholder}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => props.onChange(event.target.value)}
          sx={{
            flex: '1 1 auto',
            minWidth: 0,
            height: '100%',
            px: 0.875,
            boxSizing: 'border-box',
            border: 'none',
            bgcolor: 'transparent',
            color: palette.text,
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
            aria-label={props.unit}
            sx={{
              flex: '0 0 auto',
              px: 0.75,
              py: 0.25,
              mr: 0.4,
              borderRadius: '6px',
              bgcolor: palette.blueSoft,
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

/** DpnI 酶量计算器 */
export function DpniPage(): JSX.Element {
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
    () => calculations.filter((record) => record.kind === 'dpni'),
    [calculations],
  );

  const [form, setForm] = useState<DpniForm>(() => {
    const draft = loadCalcDraft<Record<string, unknown>>('dpni');
    return draft === null ? { ...DEFAULT_FORM } : parseForm(draft.payload);
  });
  const [editingId, setEditingId] = useState<string | null>(
    () => loadCalcDraft<Record<string, unknown>>('dpni')?.editingId ?? null,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');

  // 离开页面再回来时恢复上一次填写的内容
  useEffect(() => {
    saveCalcDraft('dpni', form, editingId);
  }, [form, editingId]);

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  const patch = (next: Partial<DpniForm>): void => setForm((prev) => ({ ...prev, ...next }));

  /** 点击单位换算：20000 U/mL ⇄ 20 U/μL */
  const toggleConcUnit = (): void => {
    const value = num(form.conc);
    const next: DpniConcUnit = form.concUnit === 'U/mL' ? 'U/μL' : 'U/mL';
    setForm((prev) => ({
      ...prev,
      concUnit: next,
      conc: Number.isFinite(value) ? trim(convertConc(value, prev.concUnit, next)) : prev.conc,
    }));
  };

  const result = useMemo(() => computeDpni(formToInput(form)), [form]);

  const openSaveAs = (): void => {
    if (!result.valid) {
      showToast({
        message: T('gp.dpni.fillFirst', '请先填写完整的模板与酶量参数', 'Fill in template and enzyme parameters first'),
      });
      return;
    }
    if (editingId === null) {
      return;
    }
    const current = records.find((record) => record.id === editingId);
    setNameInput(
      current === undefined
        ? `${T('gp.dpni.defaultName', 'DpnI 计算', 'DpnI calc')} ${records.length + 1}`
        : `${current.name}${T('gp.calc.copySuffix', ' 副本', ' copy')}`,
    );
    setSaveAsOpen(true);
  };

  /** 保存：有当前历史记录时覆盖，否则新建一条 */
  const saveCurrent = (): void => {
    if (!result.valid) {
      showToast({
        message: T('gp.dpni.fillFirst', '请先填写完整的模板与酶量参数', 'Fill in template and enzyme parameters first'),
      });
      return;
    }
    const payload = { ...form };
    const existing = useCalcLibraryStore
      .getState()
      .calculations.find((record) => record.id === editingId && record.kind === 'dpni');
    if (existing !== undefined) {
      useCalcLibraryStore.getState().saveCalculation({
        id: existing.id,
        kind: 'dpni',
        name: existing.name,
        payload,
      });
      showToast({
        message: T('gp.calc.saved', `已保存「${existing.name}」`, `Saved “${existing.name}”`),
      });
      return;
    }
    const name = `${T('gp.dpni.defaultName', 'DpnI 计算', 'DpnI calc')} ${records.length + 1}`;
    const saved = useCalcLibraryStore.getState().saveCalculation({ kind: 'dpni', name, payload });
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
      kind: 'dpni',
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
      setForm({ ...DEFAULT_FORM });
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

  const concValue = num(form.conc);
  const equiv = form.mode === 'units' && Number.isFinite(concValue) && concValue > 0
    ? form.concUnit === 'U/mL'
      ? `${trim(concValue / 1000)} U/μL`
      : `${trim(concValue * 1000)} U/mL`
    : '';

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: p.canvas, color: p.text }}>
      <TopBar
        title={T('gp.dpni.title', 'DpnI 酶量计算器', 'DpnI Amount Calculator')}
        onBack={() => void back()}
        onHistory={() => setHistoryOpen(true)}
        historyActive={records.length > 0}
      />

      <Box sx={{ flex: '1 1 auto', overflowY: 'auto', p: 2, overscrollBehavior: 'contain' }}>
        {/* 模板 */}
        <Box sx={cardSx}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}>
            {T('gp.dpni.template', '模板 DNA', 'Template DNA')}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <NumField
              label={T('gp.dpni.conc', '浓度 ng/μL', 'Concentration ng/μL')}
              value={form.dnaConc}
              placeholder="50"
              palette={p}
              onChange={(value) => patch({ dnaConc: value })}
            />
            <NumField
              label={T('gp.dpni.volume', '体积 μL', 'Volume μL')}
              value={form.dnaVolume}
              palette={p}
              onChange={(value) => patch({ dnaVolume: value })}
            />
          </Box>
          <Typography sx={{ fontSize: 11, color: p.sub, mt: 0.75 }}>
            {`${T('gp.dpni.mass', '模板质量', 'Template mass')} ${
              result.dnaMass === null ? '—' : `${trim(result.dnaMass)} μg`
            }`}
          </Typography>
        </Box>

        {/* 酶量输入方式 */}
        <Box sx={cardSx}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}>
            {T('gp.dpni.enzyme', 'DpnI 用量', 'DpnI amount')}
          </Typography>
          <Box sx={{ display: 'flex', gap: 0.75, mb: 1.25 }}>
            <Chip
              size="small"
              clickable
              label={T('gp.dpni.modeUnits', '酶浓度 + U/μg', 'Concentration + U/μg')}
              color={form.mode === 'units' ? 'primary' : 'default'}
              variant={form.mode === 'units' ? 'filled' : 'outlined'}
              onClick={() => patch({ mode: 'units' })}
              sx={chipSx}
            />
            <Chip
              size="small"
              clickable
              label={T('gp.dpni.modeVolume', '直接 μL/μg', 'Direct μL/μg')}
              color={form.mode === 'volume' ? 'primary' : 'default'}
              variant={form.mode === 'volume' ? 'filled' : 'outlined'}
              onClick={() => patch({ mode: 'volume' })}
              sx={chipSx}
            />
          </Box>

          {form.mode === 'units' ? (
            <>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <NumField
                  label={T('gp.dpni.enzymeConc', '酶浓度', 'Enzyme concentration')}
                  value={form.conc}
                  placeholder="20000"
                  palette={p}
                  unit={form.concUnit}
                  onUnitClick={toggleConcUnit}
                  onChange={(value) => patch({ conc: value })}
                />
                <NumField
                  label={T('gp.dpni.ratio', '酶量比 U/μg', 'Units per μg')}
                  value={form.unitsPerUg}
                  placeholder="10"
                  palette={p}
                  onChange={(value) => patch({ unitsPerUg: value })}
                />
              </Box>
            </>
          ) : (
            <Box sx={{ display: 'flex', gap: 1 }}>
              <NumField
                label={T('gp.dpni.ulPerUg', '加入比例 μL/μg', 'Volume per μg')}
                value={form.ulPerUg}
                placeholder="1"
                palette={p}
                unit="μL/μg"
                onChange={(value) => patch({ ulPerUg: value })}
              />
              <Box sx={{ flex: '1 1 0' }} />
            </Box>
          )}

          {form.mode === 'units' && equiv.length > 0 && (
            <Typography sx={{ fontSize: 10.5, color: p.sub, mt: 0.6 }}>
              {T(
                'gp.dpni.concEquiv',
                `当前酶浓度 = ${equiv}；点击单位可换算`,
                `Current concentration = ${equiv}; tap the unit to convert`,
              )}
            </Typography>
          )}

          <Typography sx={{ fontSize: 10.5, color: p.faint, mt: 0.8, fontFamily: 'var(--gp-font-mono)' }}>
            {form.mode === 'units'
              ? T(
                  'gp.dpni.formulaUnits',
                  'V(μL) = C(ng/μL) × V(μL) ÷ 1000 × 酶量比(U/μg) ÷ 酶浓度(U/μL)',
                  'V(μL) = C(ng/μL) × V(μL) ÷ 1000 × U/μg ÷ U/μL',
                )
              : T(
                  'gp.dpni.formulaVolume',
                  'V(μL) = C(ng/μL) × V(μL) ÷ 1000 × 加入比例(μL/μg)',
                  'V(μL) = C(ng/μL) × V(μL) ÷ 1000 × μL/μg',
                )}
          </Typography>
        </Box>

        {/* 结果 */}
        <Box sx={cardSx}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}>
            {T('gp.dpni.result', '需要加入的 DpnI', 'DpnI to add')}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
            <Typography
              sx={{
                fontSize: 30,
                lineHeight: 1.1,
                fontWeight: 800,
                color: result.valid ? p.blue : p.faint,
                fontFamily: 'var(--gp-font-mono)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {result.enzymeVolume === null ? '—' : trim(result.enzymeVolume)}
            </Typography>
            <Typography sx={{ fontSize: 13, color: p.sub }}>μL</Typography>
          </Box>
          <Typography sx={{ fontSize: 11, color: p.sub, mt: 0.75 }}>
            {result.requiredUnits === null
              ? T('gp.dpni.noUnits', '按 μL/μg 比例计算', 'Calculated from μL/μg')
              : T(
                  'gp.dpni.unitsNeeded',
                  `所需酶量约 ${trim(result.requiredUnits)} U`,
                  `About ${trim(result.requiredUnits)} U needed`,
                )}
          </Typography>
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
        title={T('gp.dpni.historyTitle', 'DpnI 计算历史', 'DpnI history')}
        records={records}
        editingId={editingId}
        summary={(record) => summaryOf(record.payload)}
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

export default DpniPage;
