/**
 * 自动注释标签管理（设置 → 分子生物学）。
 *
 * 内置标签可修改序列（本地覆盖）并可逐个启用 / 停用；自定义标签可新建、编辑、删除；
 * 「恢复默认」重新启用全部内置标签。
 */
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import {
  BUILTIN_FEATURE_LIBRARY,
  FEATURE_LIB_CATEGORIES,
  featureLibCategoryMeta,
  type FeatureLibCategory,
} from '../../data/featureLibrary';
import { gpT } from '../../i18n/gp';
import { FEATURE_TYPES } from '../../io/colorMap';
import { useFeatureLibraryStore } from '../../store/featureLibraryStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { FeatureType } from '../../types';
import {
  exportFeatureLibraryExcel,
  exportFeatureLibraryFasta,
} from '../featureLibraryFileActions';
import BottomSheet from '../components/BottomSheet';

export interface FeatureLibraryManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

const TYPE_LABELS: Readonly<Record<FeatureType, { zh: string; en: string }>> = {
  promoter: { zh: '启动子', en: 'Promoter' },
  cds: { zh: 'CDS', en: 'CDS' },
  terminator: { zh: '终止子', en: 'Terminator' },
  ori: { zh: '复制原点', en: 'Origin' },
  resistance: { zh: '抗性基因', en: 'Resistance' },
  tag: { zh: '标签', en: 'Tag' },
  primer_bind: { zh: '引物结合', en: 'Primer bind' },
  rbs: { zh: 'RBS', en: 'RBS' },
  polyA: { zh: 'polyA', en: 'polyA' },
  ltr: { zh: 'LTR', en: 'LTR' },
  misc: { zh: '其他元件', en: 'Misc' },
  other: { zh: '其他', en: 'Other' },
};

/** 当前编辑目标：null = 新建自定义 */
type Editing = { kind: 'builtin' | 'custom'; id: string } | null;

export function FeatureLibraryManagerSheet(props: FeatureLibraryManagerSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.language);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const exportLineWidth = useUiStore((state) => state.settings.exportLineWidth);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const custom = useFeatureLibraryStore((state) => state.custom);
  const disabledBuiltinIds = useFeatureLibraryStore((state) => state.disabledBuiltinIds);
  const builtinOverrides = useFeatureLibraryStore((state) => state.builtinOverrides);
  const addCustom = useFeatureLibraryStore((state) => state.addCustom);
  const updateCustom = useFeatureLibraryStore((state) => state.updateCustom);
  const removeCustom = useFeatureLibraryStore((state) => state.removeCustom);
  const setBuiltinEnabled = useFeatureLibraryStore((state) => state.setBuiltinEnabled);
  const updateBuiltin = useFeatureLibraryStore((state) => state.updateBuiltin);
  const resetBuiltin = useFeatureLibraryStore((state) => state.resetBuiltin);
  const restoreBuiltins = useFeatureLibraryStore((state) => state.restoreBuiltins);

  const [editing, setEditing] = useState<Editing>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<FeatureType>('misc');
  const [category, setCategory] = useState<FeatureLibCategory>('resistance');
  const [sequence, setSequence] = useState('');
  const [extendToOrf, setExtendToOrf] = useState(false);
  /** 列表搜索：公共库加入后条目上千，用搜索定位 */
  const [query, setQuery] = useState('');

  const allEntries = useMemo(
    () => [
      ...BUILTIN_FEATURE_LIBRARY.map((entry) => ({
        ...entry,
        ...(builtinOverrides[entry.id] ?? {}),
        enabled: !disabledBuiltinIds.includes(entry.id),
      })),
      ...custom.map((entry) => ({ ...entry, builtin: false, enabled: true })),
    ],
    [custom, disabledBuiltinIds, builtinOverrides],
  );

  const filteredEntries = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (keyword === '') {
      return allEntries;
    }
    return allEntries.filter((entry) => {
      const typeLabel = language === 'zh' ? TYPE_LABELS[entry.type].zh : TYPE_LABELS[entry.type].en;
      const catMeta = featureLibCategoryMeta(entry.category);
      const categoryText = language === 'zh' ? catMeta.zh : catMeta.en;
      return `${entry.name} ${typeLabel} ${categoryText}`.toLowerCase().includes(keyword);
    });
  }, [allEntries, query, language]);

  const loadEntry = (kind: 'builtin' | 'custom', id: string): void => {
    const entry = allEntries.find(
      (item) => item.id === id && item.builtin === (kind === 'builtin'),
    );
    if (entry === undefined) {
      return;
    }
    setEditing({ kind, id });
    setName(entry.name);
    setType(entry.type);
    setCategory(entry.category);
    setSequence(entry.sequence);
    setExtendToOrf(entry.extendToOrf === true);
  };

  // 打开时默认选第一条内置标签
  useEffect(() => {
    if (props.open) {
      loadEntry('builtin', BUILTIN_FEATURE_LIBRARY[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const startNew = (): void => {
    setEditing(null);
    setName('');
    setType('misc');
    setCategory('resistance');
    setSequence('');
    setExtendToOrf(false);
  };

  const editingBuiltin = editing?.kind === 'builtin';
  const editingEntry =
    editing === null
      ? undefined
      : allEntries.find((entry) => entry.id === editing.id && entry.builtin === (editing.kind === 'builtin'));
  const enabled = editing?.kind === 'builtin' ? !disabledBuiltinIds.includes(editing.id) : true;

  const save = (): void => {
    if (name.trim() === '') {
      showToast({ message: T('gp.autoLib.needName', '请填写标签名称', 'Enter a tag name') });
      return;
    }
    if (sequence.trim() === '') {
      showToast({ message: T('gp.autoLib.needSeq', '请填写检索序列', 'Enter a search sequence') });
      return;
    }
    if (editing !== null && editing.kind === 'builtin') {
      const ok = updateBuiltin(editing.id, { name, type, category, sequence, extendToOrf });
      showToast({
        message: ok
          ? T('gp.autoLib.updated', '内置标签已修改', 'Built-in tag updated')
          : T(
              'gp.autoLib.badSeq',
              '序列无效：只接受 IUPAC 碱基字母，长度至少 6 bp',
              'Invalid sequence: use IUPAC base letters, at least 6 bp',
            ),
      });
      return;
    }
    if (editing === null) {
      const id = addCustom({ name, type, category, sequence, extendToOrf });
      if (id !== null) {
        setEditing({ kind: 'custom', id });
        showToast({ message: T('gp.autoLib.added', '自定义标签已保存', 'Custom tag saved') });
      } else {
        showToast({
          message: T(
            'gp.autoLib.badSeq',
            '序列无效：只接受 IUPAC 碱基字母，长度至少 6 bp',
            'Invalid sequence: use IUPAC base letters, at least 6 bp',
          ),
        });
      }
      return;
    }
    if (editing.kind === 'custom') {
      updateCustom(editing.id, { name, type, category, sequence, extendToOrf });
      showToast({ message: T('gp.autoLib.updated', '标签已更新', 'Tag updated') });
    }
  };

  const remove = (): void => {
    if (editing === null || editing.kind !== 'custom') {
      return;
    }
    const target = custom.find((entry) => entry.id === editing.id);
    if (target === undefined) {
      return;
    }
    removeCustom(editing.id);
    showToast({
      message: T('gp.autoLib.removed', `已删除「${target.name}」`, `Deleted “${target.name}”`),
    });
    startNew();
  };

  const resetCurrent = (): void => {
    if (editing === null || editing.kind !== 'builtin') {
      return;
    }
    const raw = BUILTIN_FEATURE_LIBRARY.find((entry) => entry.id === editing.id);
    if (raw === undefined) {
      return;
    }
    resetBuiltin(editing.id);
    setName(raw.name);
    setType(raw.type);
    setCategory(raw.category);
    setSequence(raw.sequence);
    setExtendToOrf(raw.extendToOrf === true);
    showToast({
      message: T('gp.autoLib.resetOneDone', '已恢复该内置标签', 'Built-in tag reset'),
    });
  };

  const recover = (): void => {
    openConfirm({
      title: T('gp.autoLib.restore', '恢复默认内置标签', 'Restore built-in tags'),
      body: T(
        'gp.autoLib.restoreBody',
        '将重新启用全部内置标签并恢复默认序列；自定义标签保留。',
        'All built-in tags will be re-enabled with their default sequences. Custom tags are kept.',
      ),
      confirmLabel: T('gp.autoLib.restoreAction', '恢复默认', 'Restore'),
      destructive: false,
      onConfirm: () => {
        restoreBuiltins();
        showToast({
          message: T('gp.autoLib.restored', '已恢复默认内置标签', 'Built-in tags restored'),
        });
      },
    });
  };

  const categoryLabel = (id: FeatureLibCategory): string => {
    const meta = featureLibCategoryMeta(id);
    return language === 'zh' ? meta.zh : meta.en;
  };

  const runExport = async (kind: 'xlsx' | 'fasta'): Promise<void> => {
    try {
      if (allEntries.length === 0) {
        showToast({ message: T('gp.autoLib.emptyLib', '标签库为空', 'Tag library is empty') });
        return;
      }
      if (kind === 'xlsx') {
        await exportFeatureLibraryExcel(allEntries);
      } else {
        await exportFeatureLibraryFasta(allEntries, exportLineWidth);
      }
      showToast({ message: T('gp.autoLib.exported', '已导出', 'Exported') });
    } catch (error) {
      console.error('[gp:autoLib] export failed', error);
      showToast({ message: T('gp.autoLib.exportFail', '导出失败', 'Export failed') });
    }
  };

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={T('gp.autoLib.title', '自动注释标签管理', 'Auto-annotation tags')}
      actions={
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="outlined" onClick={startNew} sx={{ flex: '1 1 0', minHeight: 44 }}>
            {T('gp.autoLib.new', '新建', 'New')}
          </Button>
          <Button
            variant="contained"
            onClick={save}
            sx={{ flex: '1 1 0', minHeight: 44 }}
          >
            {T('gp.autoLib.save', '保存', 'Save')}
          </Button>
        </Box>
      }
    >
      <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 1, lineHeight: 1.55 }}>
        {T(
          'gp.autoLib.hint',
          '内置标签可修改名称、类型与序列（只影响本机，可随时恢复默认）；也可以新建自定义标签。长基因只需填写起始片段并开启「扩展到完整 ORF」。列表可导出为 Excel 或 FASTA。',
          'Built-in tags are editable locally (restore defaults anytime). Custom tags can be added. For long genes, enter a partial sequence and enable “Extend to ORF”. The list can be exported as Excel or FASTA.',
        )}
      </Typography>

      <Box sx={{ display: 'flex', gap: 1, mb: 1, flexWrap: 'wrap' }}>
        <Button
          size="small"
          variant="outlined"
          startIcon={<DownloadIcon />}
          onClick={() => void runExport('xlsx')}
        >
          Excel
        </Button>
        <Button size="small" variant="outlined" onClick={() => void runExport('fasta')}>
          FASTA
        </Button>
      </Box>

      <TextField
        fullWidth
        size="small"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={T(
          'gp.autoLib.search',
          `搜索标签名称 / 类型 / 分类（共 ${allEntries.length} 条）`,
          `Search name / type / category (${allEntries.length} tags)`,
        )}
        sx={{ mb: 1 }}
      />

      <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: 2, overflow: 'hidden', maxHeight: '44vh', overflowY: 'auto' }}>
        <Box
          role="button"
          tabIndex={0}
          onClick={startNew}
          sx={{
            px: 1.25,
            py: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            cursor: 'pointer',
            color: 'primary.main',
            borderBottom: `1px solid ${tokens.border}`,
            bgcolor: editing === null ? tokens.bg.surfaceAlt : 'transparent',
          }}
        >
          <AddIcon fontSize="small" />
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
            {T('gp.autoLib.new', '新建自定义标签', 'New custom tag')}
          </Typography>
        </Box>
        {filteredEntries.map((entry, index) => {
          const isEditing = editing !== null && editing.id === entry.id && editing.kind === (entry.builtin ? 'builtin' : 'custom');
          return (
            <Box
              key={`${entry.builtin ? 'b' : 'c'}-${entry.id}`}
              role="button"
              tabIndex={0}
              onClick={() => loadEntry(entry.builtin ? 'builtin' : 'custom', entry.id)}
              sx={{
                px: 1.25,
                py: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                cursor: 'pointer',
                bgcolor: isEditing ? tokens.bg.surfaceAlt : 'transparent',
                opacity: entry.enabled ? 1 : 0.45,
                borderBottom: index === filteredEntries.length - 1 ? 'none' : `1px solid ${tokens.border}`,
              }}
            >
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
                  {entry.name}
                </Typography>
                <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }} noWrap>
                  {`${categoryLabel(entry.category)} · ${
                    language === 'zh' ? TYPE_LABELS[entry.type].zh : TYPE_LABELS[entry.type].en
                  } · ${entry.sequence.length} bp${entry.extendToOrf === true ? ' · ORF' : ''}`}
                </Typography>
              </Box>
              <Chip
                size="small"
                variant="outlined"
                label={
                  entry.builtin
                    ? T('gp.autoLib.builtin', '内置', 'Built-in')
                    : T('gp.autoLib.custom', '自定义', 'Custom')
                }
                sx={{ height: 20, fontSize: 10 }}
              />
              {!entry.enabled && (
                <Chip
                  size="small"
                  label={T('gp.autoLib.disabled', '已停用', 'Off')}
                  sx={{ height: 20, fontSize: 10 }}
                />
              )}
            </Box>
          );
        })}
        {filteredEntries.length === 0 && (
          <Typography sx={{ px: 1.25, py: 2, fontSize: 12, color: tokens.text.secondary, textAlign: 'center' }}>
            {T('gp.autoLib.empty', '没有匹配的标签', 'No matching tags')}
          </Typography>
        )}
      </Box>

      <Divider sx={{ my: 1.5 }} />

      <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.75 }}>
        {editing === null
          ? T('gp.autoLib.newTitle', '新建自定义标签', 'New custom tag')
          : editingBuiltin
            ? T('gp.autoLib.builtinTitle', '内置标签（可修改）', 'Built-in tag (editable)')
            : T('gp.autoLib.editTitle', '编辑自定义标签', 'Edit custom tag')}
      </Typography>

      {editingBuiltin && (
        <FormControlLabel
          sx={{ mb: 1, alignItems: 'center' }}
          control={
            <Switch
              checked={enabled}
              onChange={(event) => {
                if (editing !== null) {
                  setBuiltinEnabled(editing.id, event.target.checked);
                }
              }}
            />
          }
          label={
            <Typography sx={{ fontSize: 12.5 }}>
              {T('gp.autoLib.enable', '参与自动注释', 'Use in auto-annotation')}
            </Typography>
          }
        />
      )}

      <TextField
        fullWidth
        size="small"
        label={T('gp.autoLib.name', '标签名称', 'Tag name')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        sx={{ mb: 1 }}
      />

      <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
        <TextField
          select
          fullWidth
          size="small"
          label={T('gp.autoLib.type', '标注类型', 'Feature type')}
          value={type}
          onChange={(event) => setType(event.target.value as FeatureType)}
        >
          {FEATURE_TYPES.map((item) => (
            <MenuItem key={item} value={item}>
              {language === 'zh' ? TYPE_LABELS[item].zh : TYPE_LABELS[item].en}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          fullWidth
          size="small"
          label={T('gp.autoLib.category', '分类', 'Category')}
          value={category}
          onChange={(event) => setCategory(event.target.value as FeatureLibCategory)}
        >
          {FEATURE_LIB_CATEGORIES.map((item) => (
            <MenuItem key={item.id} value={item.id}>
              {language === 'zh' ? item.zh : item.en}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      <TextField
        fullWidth
        multiline
        minRows={3}
        label={T('gp.autoLib.sequence', '检索序列（5′→3′）', 'Search sequence (5′→3′)')}
        value={sequence}
        onChange={(event) => setSequence(event.target.value)}
        placeholder="ATG..."
        inputProps={{ style: { fontFamily: 'var(--gp-font-mono)', fontSize: 12 } }}
      />
      <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 0.5 }}>
        {T(
          'gp.autoLib.seqHint',
          '支持 ACGT 与 IUPAC 简并码（N / R / Y 等）；自动注释会同时扫描正反链。内置标签序列也可以直接修改。',
          'ACGT and IUPAC codes are supported; both strands are scanned. Built-in sequences are editable.',
        )}
      </Typography>

      <FormControlLabel
        sx={{ mt: 1, alignItems: 'flex-start' }}
        control={
          <Switch
            checked={extendToOrf}
            onChange={(event) => setExtendToOrf(event.target.checked)}
          />
        }
        label={
          <Box>
            <Typography sx={{ fontSize: 12.5 }}>
              {T('gp.autoLib.extend', '扩展到完整 ORF', 'Extend to full ORF')}
            </Typography>
            <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
              {T(
                'gp.autoLib.extendHint',
                '适合长抗性基因：命中片段后向上找起始密码子、向下找终止密码子。',
                'For long CDS: expand from the hit to the start and stop codons.',
              )}
            </Typography>
          </Box>
        }
      />

      {editingBuiltin && (
        <Button variant="text" onClick={resetCurrent} sx={{ mt: 1, minHeight: 38 }}>
          {T('gp.autoLib.resetOne', '恢复此条内置序列', 'Reset this built-in tag')}
        </Button>
      )}

      <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
        <Button
          variant="outlined"
          color="error"
          startIcon={<DeleteOutlineIcon />}
          disabled={editing === null || editing.kind !== 'custom' || editingEntry === undefined}
          onClick={remove}
          sx={{ minHeight: 42 }}
        >
          {T('gp.autoLib.delete', '删除', 'Delete')}
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button variant="text" onClick={recover} sx={{ minHeight: 42 }}>
          {T('gp.autoLib.restore', '恢复默认', 'Restore defaults')}
        </Button>
      </Box>
    </BottomSheet>
  );
}

export default FeatureLibraryManagerSheet;
