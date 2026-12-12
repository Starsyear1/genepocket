/**
 * Gibson 反应计算器（分析模块）。
 *
 * 用户输入：每个组分（载体 + 若干片段）的质量浓度 ng/μL、碱基数 bp、摩尔比，
 * 以及反应总体积（与其中 DNA 合计加入体积），输出每个组分该加多少 μL。
 *
 * 计算全部在 core/gibson.ts 里完成（纯函数，有单测），本页只负责输入 / 展示。
 *
 * 保存机制（v1.2.4 起）：
 * - 不再随输入自动记忆；填好后点「应用」→ 命名（默认「新建反应 N」）→ 存档；
 * - 「历史记录」里可勾选删除、重命名，点条目可载入并修改（再次应用覆盖原记录）；
 * - 序列页「保存为选区 N」存下的碱基数，可在每行输入框下方一键填入。
 */
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState } from 'react';

import { computeGibson, formatVolume, type GibsonComponent } from '../../core/gibson';
import { gpT } from '../../i18n/gp';
import { writeClipboard } from '../../native/clipboard';
import { useCalcLibraryStore, type SavedReaction } from '../../store/calcLibraryStore';
import { loadCalcDraft, saveCalcDraft } from '../../store/calcDraftStore';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { gpPalette, type GpPalette } from '../gp/gp';
import TopBar from '../components/TopBar';
import { CalcActionBar } from '../components/CalcActionBar';

/** 一行输入（数值用字符串保存，允许用户输入 "0." 这类中间态） */
interface RowState {
  id: string;
  concentration: string;
  length: string;
  ratio: string;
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

/** 计算器表单 */
interface GibsonConfig {
  vector: RowState;
  fragments: RowState[];
  totalVolume: string;
  dnaVolume: string;
}

const DEFAULT_CONFIG: GibsonConfig = {
  vector: { id: 'vector', concentration: '50', length: '', ratio: '1' },
  fragments: [{ id: 'frag-1', concentration: '50', length: '', ratio: '3' }],
  totalVolume: '10',
  dnaVolume: '5',
};

/** 默认配置的独立副本 */
function freshDefaultConfig(): GibsonConfig {
  return {
    vector: { ...DEFAULT_CONFIG.vector },
    fragments: DEFAULT_CONFIG.fragments.map((row) => ({ ...row })),
    totalVolume: DEFAULT_CONFIG.totalVolume,
    dnaVolume: DEFAULT_CONFIG.dnaVolume,
  };
}

function isRowState(value: unknown): value is RowState {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    typeof row.concentration === 'string' &&
    typeof row.length === 'string' &&
    typeof row.ratio === 'string'
  );
}

/** 把草稿 payload 还原成合法配置；不合法返回 null */
function parseDraftConfig(payload: unknown): GibsonConfig | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const item = payload as Record<string, unknown>;
  const fragments = item.fragments;
  if (!isRowState(item.vector) || !Array.isArray(fragments) || !fragments.every(isRowState)) {
    return null;
  }
  return {
    vector: { ...item.vector },
    fragments: fragments.map((row) => ({ ...row })),
    totalVolume:
      typeof item.totalVolume === 'string' ? item.totalVolume : DEFAULT_CONFIG.totalVolume,
    dnaVolume: typeof item.dnaVolume === 'string' ? item.dnaVolume : DEFAULT_CONFIG.dnaVolume,
  };
}

/** 时间戳 → 紧凑的本地时间文本（历史记录副标题） */
function formatTime(ts: number): string {
  const date = new Date(ts);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 带标签的数值输入框 */
function NumField(props: {
  label: string;
  value: string;
  placeholder?: string;
  palette: GpPalette;
  onChange: (value: string) => void;
}): JSX.Element {
  const { palette } = props;
  return (
    <Box sx={{ flex: '1 1 0', minWidth: 0 }}>
      <Typography sx={{ fontSize: 10.5, color: palette.sub, mb: 0.25, whiteSpace: 'nowrap' }}>
        {props.label}
      </Typography>
      <Box
        component="input"
        type="text"
        inputMode="decimal"
        value={props.value}
        placeholder={props.placeholder}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => props.onChange(event.target.value)}
        sx={{
          width: '100%',
          height: 36,
          px: 0.875,
          boxSizing: 'border-box',
          borderRadius: '8px',
          border: `1px solid ${palette.border}`,
          bgcolor: palette.canvas,
          color: palette.text,
          fontSize: 14,
          fontFamily: 'var(--gp-font-mono)',
          fontVariantNumeric: 'tabular-nums',
          outline: 'none',
          '&:focus': { borderColor: palette.blue },
          '&::placeholder': { color: palette.faint },
        }}
      />
    </Box>
  );
}

/** 表单里的小胶囊按钮（选区碱基数 / 清除选中） */
function ChipButton(props: {
  label: string;
  palette: GpPalette;
  tone: 'primary' | 'plain';
  onClick: () => void;
}): JSX.Element {
  const { palette, tone } = props;
  return (
    <Box
      component="button"
      type="button"
      onClick={props.onClick}
      sx={{
        border: `1px solid ${tone === 'primary' ? palette.blue : palette.border}`,
        borderRadius: '7px',
        bgcolor: tone === 'primary' ? palette.blueSoft : 'transparent',
        color: tone === 'primary' ? palette.blue : palette.sub,
        fontSize: 11,
        fontWeight: 700,
        px: 0.9,
        py: 0.4,
        cursor: 'pointer',
      }}
    >
      {props.label}
    </Box>
  );
}

/** Gibson 反应计算器 */
export function GibsonPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const p = gpPalette(resolvedMode);
  // 订阅语言，切换语言时重渲染
  const language = useUiStore((s) => s.language);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);
  const back = useUiStore((s) => s.back);
  const showToast = useUiStore((s) => s.showToast);
  const openConfirm = useUiStore((s) => s.openConfirm);
  const clearSelection = useUiStore((s) => s.clearSelection);
  const selection = useUiStore((s) => s.selection);
  const currentDoc = useDocStore((s) => s.current);

  /** 已保存的选区（序列页长按菜单「保存为选区 N」） */
  const savedSelections = useCalcLibraryStore((s) => s.selections);
  /** 已保存的反应体系 */
  const savedReactions = useCalcLibraryStore((s) => s.reactions);

  /** 序列页框选的碱基数（含首尾），没有选区就是 0 */
  const selectedBp =
    selection.range === null ? 0 : Math.abs(selection.range.end - selection.range.start) + 1;
  /** 当前质粒全长，用作载体碱基数的快捷填法 */
  const docBp = currentDoc === null ? 0 : currentDoc.sequence.length;

  const [initial] = useState(() => {
    const draft = loadCalcDraft<GibsonConfig>('gibson');
    return {
      config: draft === null ? freshDefaultConfig() : (parseDraftConfig(draft.payload) ?? freshDefaultConfig()),
      editingId: draft?.editingId ?? null,
    };
  });
  const [vector, setVector] = useState<RowState>(initial.config.vector);
  const [fragments, setFragments] = useState<RowState[]>(initial.config.fragments);
  const [totalVolume, setTotalVolume] = useState(initial.config.totalVolume);
  const [dnaVolume, setDnaVolume] = useState(initial.config.dnaVolume);
  /** 当前正在编辑的历史记录 id（null = 新反应） */
  const [editingId, setEditingId] = useState<string | null>(initial.editingId);

  // 离开页面再回来时恢复上一次填写的内容
  useEffect(() => {
    saveCalcDraft('gibson', { vector, fragments, totalVolume, dnaVolume }, editingId);
  }, [vector, fragments, totalVolume, dnaVolume, editingId]);

  const editingName =
    editingId === null ? null : (savedReactions.find((item) => item.id === editingId)?.name ?? null);

  /** 'none' | 'apply'（命名保存）| 'history'（历史记录）| 'rename'（重命名） */
  const [dialog, setDialog] = useState<'none' | 'apply' | 'history' | 'rename'>('none');
  const [nameInput, setNameInput] = useState('');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  /** 历史记录长按多选（未进入多选时不显示复选框） */
  const [selectMode, setSelectMode] = useState(false);
  const pressTimerRef = useRef(0);
  const pressLongFiredRef = useRef(false);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');

  useEffect(() => {
    void useCalcLibraryStore.getState().ensureLoaded();
  }, []);

  const defaultReactionName = T(
    'gp.gibson.newReactionName',
    `新建反应 ${savedReactions.length + 1}`,
    `Reaction ${savedReactions.length + 1}`,
  );

  const rows = useMemo(() => [vector, ...fragments], [vector, fragments]);

  const result = useMemo(() => {
    // 组分名按当前语言生成（载体 = 第一项）
    const vectorName = gpT('gp.gibson.vector', '载体', 'Vector');
    const fragmentName = gpT('gp.gibson.fragment', '片段', 'Fragment');
    const components: GibsonComponent[] = rows.map((row, index) => ({
      id: row.id,
      name: index === 0 ? vectorName : `${fragmentName} ${index}`,
      concentration: num(row.concentration),
      length: num(row.length),
      ratio: num(row.ratio),
    }));
    return computeGibson({
      components,
      totalVolume: num(totalVolume),
      dnaVolume: dnaVolume.trim() === '' ? undefined : num(dnaVolume),
    });
  }, [rows, totalVolume, dnaVolume, language]);

  const updateRow = (id: string, patch: Partial<RowState>): void => {
    if (id === 'vector') {
      setVector((prev) => ({ ...prev, ...patch }));
      return;
    }
    setFragments((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const addFragment = (): void => {
    setFragments((prev) => [
      ...prev,
      {
        id: `frag-${Date.now()}`,
        concentration: prev[prev.length - 1]?.concentration ?? '50',
        length: '',
        ratio: '2',
      },
    ]);
  };

  const removeFragment = (id: string): void => {
    setFragments((prev) => prev.filter((row) => row.id !== id));
  };

  const recipeText = (): string => {
    const lines = [
      T('gp.gibson.recipeTitle', '连接反应加样', 'Ligation reaction'),
      `${T('gp.gibson.totalVolume', '反应总体积', 'Total volume')}: ${formatVolume(num(totalVolume))} μL`,
    ];
    result.rows.forEach((row) => {
      lines.push(`${row.name}: ${formatVolume(row.volume)} μL`);
    });
    if (result.remainderVolume > 0) {
      lines.push(
        `${T('gp.gibson.remainder', 'Master Mix / 水', 'Master mix / water')}: ${formatVolume(result.remainderVolume)} μL`,
      );
    }
    return lines.join('\n');
  };

  const copyRecipe = (): void => {
    void writeClipboard(recipeText()).then(
      (ok) =>
        showToast({
          message: ok
            ? T('gp.common.copied', '已复制', 'Copied')
            : T('gp.gibson.copyFail', '复制失败', 'Copy failed'),
        }),
    );
  };

  // ---- 保存 / 历史记录 ----

  /** 另存为：仅当当前内容来自一条历史记录时可用 */
  const openApply = (): void => {
    if (editingId === null) {
      return;
    }
    const current = savedReactions.find((item) => item.id === editingId);
    setNameInput(
      `${current?.name ?? defaultReactionName}${T('gp.calc.copySuffix', ' 副本', ' copy')}`,
    );
    setDialog('apply');
  };

  /** 保存：有当前历史记录时覆盖，否则新建一条 */
  const saveCurrent = (): void => {
    if (!result.valid) {
      showToast({
        message: T('gp.gibson.fillFirst', '请先填写完整的浓度、碱基数与摩尔比', 'Fill in concentration, length and ratio first'),
      });
      return;
    }
    const existing = useCalcLibraryStore
      .getState()
      .reactions.find((item) => item.id === editingId);
    if (existing !== undefined) {
      useCalcLibraryStore.getState().saveReaction({
        id: existing.id,
        name: existing.name,
        vector,
        fragments,
        totalVolume,
        dnaVolume,
      });
      showToast({
        message: T('gp.calc.saved', `已保存「${existing.name}」`, `Saved “${existing.name}”`),
      });
      return;
    }
    const saved = useCalcLibraryStore.getState().saveReaction({
      name: defaultReactionName,
      vector,
      fragments,
      totalVolume,
      dnaVolume,
    });
    setEditingId(saved.id);
    showToast({ message: T('gp.calc.saved', `已保存「${saved.name}」`, `Saved “${saved.name}”`) });
  };

  /** 另存为：始终新建一条记录 */
  const confirmApply = (): void => {
    const name = nameInput.trim() === '' ? defaultReactionName : nameInput.trim();
    const saved = useCalcLibraryStore.getState().saveReaction({
      name,
      vector,
      fragments,
      totalVolume,
      dnaVolume,
    });
    setEditingId(saved.id);
    setDialog('none');
    showToast({
      message: T('gp.calc.savedAsNew', `已另存为新记录「${saved.name}」`, `Saved as a new record “${saved.name}”`),
    });
  };

  /** 新建：从未保存过历史记录时二次确认 */
  const startNew = (): void => {
    const reset = (): void => {
      const fresh = freshDefaultConfig();
      setVector(fresh.vector);
      setFragments(fresh.fragments);
      setTotalVolume(fresh.totalVolume);
      setDnaVolume(fresh.dnaVolume);
      setEditingId(null);
      setDialog('none');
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

  /** 载入一条历史记录到表单（保存会覆盖该记录，另存为会新建） */
  const loadReaction = (record: SavedReaction): void => {
    setVector({ ...record.vector });
    setFragments(record.fragments.map((row) => ({ ...row })));
    setTotalVolume(record.totalVolume);
    setDnaVolume(record.dnaVolume);
    setEditingId(record.id);
    setDialog('none');
    showToast({
      message: T('gp.gibson.loaded', `已载入「${record.name}」`, `Loaded “${record.name}”`),
    });
  };

  // ---- 历史记录多选 ----

  const clearPressTimer = (): void => {
    if (pressTimerRef.current !== 0) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = 0;
    }
    pressStartRef.current = null;
  };

  const exitSelect = (): void => {
    setSelectMode(false);
    setCheckedIds([]);
  };

  const beginSelect = (id: string): void => {
    setSelectMode(true);
    setCheckedIds((prev) => (prev.includes(id) ? prev : [id]));
  };

  const openHistory = (): void => {
    exitSelect();
    setDialog('history');
  };

  const toggleChecked = (id: string): void => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleAllChecked = (): void => {
    setCheckedIds((prev) =>
      prev.length === savedReactions.length ? [] : savedReactions.map((record) => record.id),
    );
  };

  const invertChecked = (): void => {
    setCheckedIds((prev) =>
      savedReactions
        .filter((record) => !prev.includes(record.id))
        .map((record) => record.id),
    );
  };

  const deleteChecked = (): void => {
    if (checkedIds.length === 0) {
      return;
    }
    openConfirm({
      title: T('gp.gibson.deleteTitle', '删除历史记录', 'Delete saved reactions'),
      body: T(
        'gp.gibson.deleteBody',
        `删除选中的 ${checkedIds.length} 条反应体系？此操作不可撤销。`,
        `Delete ${checkedIds.length} selected reaction(s)? This cannot be undone.`,
      ),
      confirmLabel: T('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        useCalcLibraryStore.getState().removeReactions(checkedIds);
        if (editingId !== null && checkedIds.includes(editingId)) {
          setEditingId(null);
        }
        exitSelect();
        showToast({ message: T('gp.gibson.deleted', '已删除', 'Deleted') });
      },
    });
  };

  const openRename = (id: string): void => {
    const target = savedReactions.find((item) => item.id === id);
    if (target === undefined) {
      return;
    }
    setRenameTargetId(id);
    setRenameInput(target.name);
    setDialog('rename');
  };

  const confirmRename = (): void => {
    if (renameTargetId === null) {
      return;
    }
    const name = renameInput.trim();
    if (name === '') {
      return;
    }
    useCalcLibraryStore.getState().renameReaction(renameTargetId, name);
    setDialog(checkedIds.length === 1 ? 'history' : 'none');
    setRenameTargetId(null);
  };

  const cardSx = {
    bgcolor: p.surface,
    border: `1px solid ${p.border}`,
    borderRadius: '12px',
    p: 1.5,
    mb: 1.5,
  } as const;

  const dialogInputSx = {
    '& .MuiOutlinedInput-root': { fontSize: 14 },
  } as const;

  const renderRow = (row: RowState, index: number, rowResult: (typeof result.rows)[number]): JSX.Element => {
    const label = index === 0
      ? T('gp.gibson.vector', '载体', 'Vector')
      : `${T('gp.gibson.fragment', '片段', 'Fragment')} ${index}`;
    return (
      <Box
        key={row.id}
        sx={{
          bgcolor: p.surface,
          border: `1px solid ${p.border}`,
          borderRadius: '12px',
          p: 1.25,
          mb: 1,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, color: index === 0 ? p.blue : p.text }}>
            {label}
          </Typography>
          <Typography sx={{ fontSize: 10.5, color: p.sub, flex: '1 1 auto' }}>
            {rowResult.molarConc === null
              ? ''
              : `${T('gp.gibson.molarConc', '摩尔浓度', 'Molar conc.')} ≈ ${rowResult.molarConc.toFixed(4)} pmol/μL`}
          </Typography>
          <Typography
            sx={{
              fontSize: 15,
              fontWeight: 700,
              color: p.blue,
              fontFamily: 'var(--gp-font-mono)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {formatVolume(rowResult.volume)} μL
          </Typography>
          {index > 0 && (
            <Box
              component="button"
              type="button"
              onClick={() => removeFragment(row.id)}
              aria-label={T('gp.gibson.remove', '删除片段', 'Remove fragment')}
              sx={{
                border: 'none',
                background: 'transparent',
                color: p.sub,
                fontSize: 16,
                lineHeight: 1,
                px: 0.5,
                py: 0.25,
                cursor: 'pointer',
              }}
            >
              ×
            </Box>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <NumField
            label={T('gp.gibson.conc', '质量浓度 ng/μL', 'Concentration ng/μL')}
            value={row.concentration}
            placeholder="50"
            palette={p}
            onChange={(value) => updateRow(row.id, { concentration: value })}
          />
          <NumField
            label={T('gp.gibson.length', '碱基数 bp', 'Length bp')}
            value={row.length}
            placeholder={index === 0 ? '2686' : '500'}
            palette={p}
            onChange={(value) => updateRow(row.id, { length: value })}
          />
          <NumField
            label={T('gp.gibson.ratio', '摩尔比', 'Molar ratio')}
            value={row.ratio}
            placeholder={index === 0 ? '1' : '3'}
            palette={p}
            onChange={(value) => updateRow(row.id, { ratio: value })}
          />
        </Box>
        {/* 碱基数快捷填入：当前选区 / 已保存选区 / 质粒全长 */}
        {(selectedBp > 0 || savedSelections.length > 0 || (index === 0 && docBp > 0)) && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 0.75 }}>
            {selectedBp > 0 && (
              <ChipButton
                label={T(
                  'gp.gibson.useSelection',
                  `用当前选区 ${selectedBp} bp`,
                  `Use selection ${selectedBp} bp`,
                )}
                palette={p}
                tone="primary"
                onClick={() => updateRow(row.id, { length: String(selectedBp) })}
              />
            )}
            {savedSelections.map((item) => (
              <ChipButton
                key={item.id}
                label={`${item.name} · ${item.length} bp`}
                palette={p}
                tone="plain"
                onClick={() => updateRow(row.id, { length: String(item.length) })}
              />
            ))}
            {index === 0 && docBp > 0 && (
              <ChipButton
                label={T('gp.gibson.usePlasmid', `用质粒全长 ${docBp} bp`, `Whole plasmid ${docBp} bp`)}
                palette={p}
                tone="plain"
                onClick={() => updateRow(row.id, { length: String(docBp) })}
              />
            )}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: p.canvas, color: p.text }}>
      <TopBar
        title={T('gp.gibson.title', '连接反应计算器', 'Ligation Calculator')}
        onBack={() => void back()}
        onHistory={openHistory}
        historyActive={savedReactions.length > 0}
      />

      <Box sx={{ flex: '1 1 auto', overflowY: 'auto', p: 2, overscrollBehavior: 'contain' }}>
        {/* 说明 */}
        <Box sx={cardSx}>
          <Typography sx={{ fontSize: 12, color: p.sub, lineHeight: 1.6 }}>
            {T(
              'gp.gibson.hint',
              '适用于 Gibson 组装、T4 DNA 连接酶等按摩尔比加样的反应：输入各组分的质量浓度（ng/μL）与碱基数（bp），碱基数按摩尔质量单位近似，摩尔浓度 = 质量浓度 ÷ 碱基数；体积按 摩尔比 ÷ 摩尔浓度 分配。填好后点「应用」保存为一套反应体系。',
              'For Gibson assembly, T4 DNA ligase and other molar-ratio reactions: enter each part’s mass concentration (ng/μL) and length (bp). bp approximates molar mass, so molar concentration = mass concentration ÷ bp, and volume ∝ molar ratio ÷ molar concentration. Tap Apply to save the setup.',
            )}
          </Typography>
          {selectedBp > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
              <Typography sx={{ fontSize: 11, color: p.sub, flex: '1 1 auto', lineHeight: 1.5 }}>
                {T(
                  'gp.gibson.currentSelection',
                  `序列页当前选区 ${selectedBp} bp，可在下方各组分一键填入。`,
                  `Current selection: ${selectedBp} bp — fill it into any part below.`,
                )}
              </Typography>
              <ChipButton
                label={T('gp.gibson.clearSelection', '清除选中', 'Clear selection')}
                palette={p}
                tone="plain"
                onClick={clearSelection}
              />
            </Box>
          )}
        </Box>

        {/* 组分 */}
        {rows.map((row, index) => renderRow(row, index, result.rows[index]))}

        <Box
          component="button"
          type="button"
          onClick={addFragment}
          sx={{
            width: '100%',
            minHeight: 40,
            mb: 1.5,
            borderRadius: '10px',
            border: `1px dashed ${p.blue}`,
            bgcolor: 'transparent',
            color: p.blue,
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {T('gp.gibson.addFragment', '+ 添加片段', '+ Add fragment')}
        </Box>

        {/* 反应体系 */}
        <Box sx={cardSx}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}>
            {T('gp.gibson.reaction', '反应体系', 'Reaction')}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <NumField
              label={T('gp.gibson.totalVolume', '反应总体积 μL', 'Total volume μL')}
              value={totalVolume}
              placeholder="10"
              palette={p}
              onChange={setTotalVolume}
            />
            <NumField
              label={T('gp.gibson.dnaVolume', 'DNA 合计体积 μL（可空）', 'DNA volume μL (optional)')}
              value={dnaVolume}
              placeholder={totalVolume.trim() === '' ? '5' : totalVolume}
              palette={p}
              onChange={setDnaVolume}
            />
          </Box>
          <Typography sx={{ fontSize: 10.5, color: p.sub, mt: 0.75, lineHeight: 1.5 }}>
            {T(
              'gp.gibson.dnaVolumeHint',
              'DNA 合计体积 = 片段 + 载体之和；留空则全部体积都分给 DNA。要预留 Master Mix，把它改成总体积的一部分。',
              'DNA volume = fragments + vector added together; leave empty to give all volume to DNA. Lower it to leave room for the master mix.',
            )}
          </Typography>

          <Box sx={{ mt: 1.25 }}>
            <CalcActionBar
              canSave={result.valid}
              canSaveAs={editingId !== null}
              onNew={startNew}
              onSave={saveCurrent}
              onSaveAs={openApply}
            />
          </Box>
          {editingName !== null && (
            <Typography sx={{ fontSize: 10.5, color: p.sub, mt: 0.75, lineHeight: 1.5 }}>
              {T(
                'gp.gibson.editingHint',
                `已载入「${editingName}」；保存会覆盖该记录，另存为会新建记录。`,
                `Loaded “${editingName}”; Save overwrites it, Save as creates a new record.`,
              )}
            </Typography>
          )}
        </Box>

        {/* 结果 */}
        <Box sx={cardSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 700, flex: '1 1 auto' }}>
              {T('gp.gibson.result', '加样体积', 'Volumes to add')}
            </Typography>
            <Box
              component="button"
              type="button"
              onClick={copyRecipe}
              disabled={!result.valid}
              sx={{
                border: 'none',
                background: 'transparent',
                color: result.valid ? p.blue : p.faint,
                fontSize: 12,
                fontWeight: 700,
                cursor: result.valid ? 'pointer' : 'default',
                p: 0,
              }}
            >
              {T('gp.gibson.copy', '复制', 'Copy')}
            </Box>
          </Box>

          {result.rows.map((row) => (
            <Box
              key={row.id}
              sx={{
                display: 'flex',
                alignItems: 'baseline',
                gap: 1,
                py: 0.5,
                borderBottom: `1px solid ${p.border}`,
              }}
            >
              <Typography sx={{ flex: '1 1 auto', fontSize: 12.5, color: p.text }}>{row.name}</Typography>
              <Typography sx={{ fontSize: 11, color: p.sub, fontFamily: 'var(--gp-font-mono)' }}>
                {row.pmol === null ? '' : `≈ ${row.pmol.toFixed(4)} pmol`}
              </Typography>
              <Typography
                sx={{
                  minWidth: 74,
                  textAlign: 'right',
                  fontSize: 14,
                  fontWeight: 700,
                  color: p.blue,
                  fontFamily: 'var(--gp-font-mono)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatVolume(row.volume)} μL
              </Typography>
            </Box>
          ))}

          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, pt: 0.75 }}>
            <Typography sx={{ flex: '1 1 auto', fontSize: 12.5, color: p.sub }}>
              {T('gp.gibson.remainder', 'Master Mix / 水', 'Master mix / water')}
            </Typography>
            <Typography
              sx={{
                minWidth: 74,
                textAlign: 'right',
                fontSize: 14,
                fontWeight: 700,
                color: p.text,
                fontFamily: 'var(--gp-font-mono)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {result.remainderVolume.toFixed(2)} μL
            </Typography>
          </Box>

          {result.valid && (
            <Typography sx={{ fontSize: 10.5, color: p.sub, mt: 0.5 }}>
              {T('gp.gibson.totalPmol', 'DNA 合计', 'Total DNA')}
              {` ≈ ${result.totalPmol.toFixed(4)} pmol`}
              <Box component="span" sx={{ display: 'block', fontSize: 10, color: p.faint, mt: 0.25 }}>
                {T(
                  'gp.gibson.pmolApprox',
                  '摩尔数按双链 DNA 平均 1 bp ≈ 660 g/mol 估算',
                  'Moles estimated with 1 bp ≈ 660 g/mol for dsDNA',
                )}
              </Box>
            </Typography>
          )}
        </Box>
      </Box>

      {/* 另存为：命名后新建一条记录 */}
      <Dialog open={dialog === 'apply'} onClose={() => setDialog('none')} fullWidth maxWidth="xs">
        <DialogTitle>{T('gp.calc.saveAsTitle', '另存为新记录', 'Save as new record')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            label={T('gp.gibson.name', '名称', 'Name')}
            placeholder={defaultReactionName}
            value={nameInput}
            onChange={(event) => setNameInput(event.target.value)}
            sx={dialogInputSx}
          />
          <Typography sx={{ fontSize: 11, color: p.sub, mt: 1, lineHeight: 1.5 }}>
            {T(
              'gp.gibson.applyNewHint',
              `将新建一条历史记录，不会覆盖已有记录；不填名称则用「${defaultReactionName}」。`,
              `Creates a new history entry without overwriting existing ones; blank name uses “${defaultReactionName}”.`,
            )}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2 }}>
          <Button color="inherit" onClick={() => setDialog('none')}>
            {T('gp.common.cancel', '取消', 'Cancel')}
          </Button>
          <Button variant="contained" onClick={confirmApply}>
            {T('gp.common.save', '保存', 'Save')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* 历史记录：长按进入多选 → 勾选删除 / 重命名 → 点击载入并修改 */}
      <Dialog
        open={dialog === 'history'}
        onClose={() => {
          exitSelect();
          setDialog('none');
        }}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle sx={{ pb: 0.5 }}>
          {T('gp.gibson.historyTitle', '历史记录', 'History')}
          <Typography
            component="span"
            sx={{ display: 'block', fontSize: 10.5, color: p.sub, fontWeight: 400, mt: 0.25 }}
          >
            {T('gp.gibson.selectHint', '长按记录可勾选批量处理', 'Long-press a record to select')}
          </Typography>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          {savedReactions.length === 0 ? (
            <Typography sx={{ p: 2, fontSize: 12, color: p.sub }}>
              {T('gp.gibson.historyEmpty', '还没有保存过反应体系', 'No saved reactions yet')}
            </Typography>
          ) : (
            savedReactions.map((record) => {
              const checked = checkedIds.includes(record.id);
              const summary = [
                `${T('gp.gibson.vector', '载体', 'Vector')} ${record.vector.length.trim() === '' ? '—' : record.vector.length} bp`,
                ...record.fragments.map(
                  (row, index) =>
                    `${T('gp.gibson.fragment', '片段', 'Fragment')} ${index + 1} ${row.length.trim() === '' ? '—' : row.length} bp`,
                ),
                `${record.totalVolume.trim() === '' ? '—' : record.totalVolume} μL`,
              ].join(' · ');
              return (
                <Box
                  key={record.id}
                  onPointerDown={(event) => {
                    if (event.pointerType === 'mouse' && event.button !== 0) {
                      return;
                    }
                    pressLongFiredRef.current = false;
                    clearPressTimer();
                    pressStartRef.current = { x: event.clientX, y: event.clientY };
                    pressTimerRef.current = window.setTimeout(() => {
                      pressTimerRef.current = 0;
                      pressLongFiredRef.current = true;
                      beginSelect(record.id);
                    }, 500);
                  }}
                  onPointerMove={(event) => {
                    const start = pressStartRef.current;
                    if (start === null) {
                      return;
                    }
                    if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) {
                      clearPressTimer();
                    }
                  }}
                  onPointerUp={clearPressTimer}
                  onPointerLeave={clearPressTimer}
                  onPointerCancel={clearPressTimer}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    beginSelect(record.id);
                  }}
                  onClick={() => {
                    // 长按刚触发过：忽略随后的 click
                    if (pressLongFiredRef.current) {
                      pressLongFiredRef.current = false;
                      return;
                    }
                    if (selectMode) {
                      toggleChecked(record.id);
                    } else {
                      loadReaction(record);
                    }
                  }}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    px: 1,
                    py: 0.75,
                    borderBottom: `1px solid ${p.border}`,
                    bgcolor: checked ? p.blueSoft : 'transparent',
                    cursor: 'pointer',
                  }}
                >
                  {selectMode && (
                    <Checkbox
                      size="small"
                      checked={checked}
                      onClick={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onChange={() => toggleChecked(record.id)}
                      inputProps={{ 'aria-label': record.name }}
                    />
                  )}
                  <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: p.text }} noWrap>
                      {record.name}
                      {record.id === editingId && (
                        <Box component="span" sx={{ ml: 0.75, fontSize: 10.5, color: p.blue, fontWeight: 700 }}>
                          {T('gp.gibson.current', '编辑中', 'Editing')}
                        </Box>
                      )}
                    </Typography>
                    <Typography sx={{ fontSize: 10.5, color: p.sub }} noWrap>
                      {summary}
                    </Typography>
                    <Typography sx={{ fontSize: 10, color: p.faint }} noWrap>
                      {formatTime(record.updatedAt)}
                    </Typography>
                  </Box>
                  {!selectMode && (
                    <>
                      <IconButton
                        size="small"
                        aria-label={T('gp.gibson.rename', '重命名', 'Rename')}
                        onClick={(event) => {
                          event.stopPropagation();
                          openRename(record.id);
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                      >
                        <EditIcon sx={{ fontSize: 17, color: p.sub }} />
                      </IconButton>
                      <IconButton
                        size="small"
                        aria-label={T('gp.gibson.load', '载入', 'Load')}
                        onClick={(event) => {
                          event.stopPropagation();
                          loadReaction(record);
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                      >
                        <Typography sx={{ fontSize: 11, fontWeight: 700, color: p.blue }}>
                          {T('gp.gibson.loadShort', '载入', 'Load')}
                        </Typography>
                      </IconButton>
                    </>
                  )}
                </Box>
              );
            })
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2, gap: 1 }}>
          {selectMode ? (
            <>
              <Button onClick={toggleAllChecked}>
                {checkedIds.length === savedReactions.length
                  ? T('gp.gibson.unselectAll', '取消全选', 'Clear')
                  : T('gp.gibson.selectAll', '全选', 'Select all')}
              </Button>
              <Button onClick={invertChecked}>
                {T('gp.gibson.invert', '反选', 'Invert')}
              </Button>
              <Typography sx={{ fontSize: 11.5, color: p.sub }}>
                {T('gp.gibson.selectedCount', `已选 ${checkedIds.length} 项`, `${checkedIds.length} selected`)}
              </Typography>
              <Box sx={{ flex: '1 1 auto' }} />
              <Button
                color="error"
                startIcon={<DeleteOutlineIcon />}
                disabled={checkedIds.length === 0}
                onClick={deleteChecked}
              >
                {T('gp.gibson.deleteSelected', '删除', 'Delete')}
              </Button>
              <Button
                startIcon={<EditIcon />}
                disabled={checkedIds.length !== 1}
                onClick={() => {
                  if (checkedIds.length === 1) {
                    openRename(checkedIds[0]);
                  }
                }}
              >
                {T('gp.gibson.rename', '重命名', 'Rename')}
              </Button>
              <Button color="inherit" onClick={exitSelect}>
                {T('gp.common.done', '完成', 'Done')}
              </Button>
            </>
          ) : (
            <>
              <Box sx={{ flex: '1 1 auto' }} />
              <Button color="inherit" onClick={() => setDialog('none')}>
                {T('gp.common.cancel', '关闭', 'Close')}
              </Button>
            </>
          )}
        </DialogActions>
      </Dialog>

      {/* 重命名 */}
      <Dialog open={dialog === 'rename'} onClose={() => setDialog('none')} fullWidth maxWidth="xs">
        <DialogTitle>{T('gp.gibson.renameTitle', '重命名反应体系', 'Rename reaction')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            label={T('gp.gibson.name', '名称', 'Name')}
            value={renameInput}
            onChange={(event) => setRenameInput(event.target.value)}
            sx={dialogInputSx}
          />
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2 }}>
          <Button color="inherit" onClick={() => setDialog('none')}>
            {T('gp.common.cancel', '取消', 'Cancel')}
          </Button>
          <Button variant="contained" onClick={confirmRename} disabled={renameInput.trim() === ''}>
            {T('gp.common.save', '保存', 'Save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default GibsonPage;
