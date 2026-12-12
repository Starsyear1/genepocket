/**
 * 自定义引物库管理（设置 → 分子生物学 → 引物库）。
 *
 * 自动收录所有已保存序列里的引物，库内只读：不能新建、编辑、重命名或删除。
 * 条目可查看全部来源文件与结合位置，选择后跳转到对应序列视图。
 */
import CheckIcon from '@mui/icons-material/Check';
import DownloadIcon from '@mui/icons-material/Download';
import SortIcon from '@mui/icons-material/Sort';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import {
  findPrimerBindings,
  formatPrimerLibraryDate,
  normalizePrimerSequence,
} from '../../core/primerLibrary';
import { gpT } from '../../i18n/gp';
import { loadDocument } from '../../store/persist';
import { useDocStore } from '../../store/docStore';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { PrimerLibraryEntry } from '../../types';
import BottomSheet from '../components/BottomSheet';
import { exportPrimerLibraryExcel, exportPrimerLibraryFasta } from '../primerFileActions';

export interface PrimerLibraryManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

interface JumpTarget {
  docId: string;
  docName: string;
  start: number;
  end: number;
  strand: 1 | -1;
  name: string;
}

/** 引物库排序字段：名称 / 修改时间 */
type PrimerSortKey = 'name' | 'mtime';
type PrimerSortDir = 'asc' | 'desc';

const PRIMER_SORT_STORAGE_KEY = 'gp.primerLibrarySort.v1';
const PRIMER_SORT_KEYS: readonly PrimerSortKey[] = ['name', 'mtime'];
const DEFAULT_PRIMER_SORT: { key: PrimerSortKey; dir: PrimerSortDir } = { key: 'mtime', dir: 'desc' };

function loadPrimerSort(): { key: PrimerSortKey; dir: PrimerSortDir } {
  try {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_PRIMER_SORT;
    }
    const raw = localStorage.getItem(PRIMER_SORT_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_PRIMER_SORT;
    }
    const parsed = JSON.parse(raw) as { key?: unknown; dir?: unknown };
    if (
      typeof parsed.key === 'string' &&
      PRIMER_SORT_KEYS.includes(parsed.key as PrimerSortKey) &&
      (parsed.dir === 'asc' || parsed.dir === 'desc')
    ) {
      return { key: parsed.key as PrimerSortKey, dir: parsed.dir };
    }
  } catch {
    // 偏好损坏时回退默认排序
  }
  return DEFAULT_PRIMER_SORT;
}

function comparePrimerName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** 条目修改时间：手动编辑时间优先，缺失时回退 0 */
function primerEntryTime(entry: PrimerLibraryEntry): number {
  return entry.manualCreatedAt ?? entry.createdAt ?? 0;
}

export function PrimerLibraryManagerSheet(props: PrimerLibraryManagerSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const entries = usePrimerLibraryStore((state) => state.entries);
  const scanDocs = usePrimerLibraryStore((state) => state.scanDocs);
  const exportLineWidth = useUiStore((state) => state.settings.exportLineWidth);
  const recent = useDocStore((state) => state.recent);
  const showToast = useUiStore((state) => state.showToast);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const [query, setQuery] = useState('');
  /** 列表排序（本地持久化，默认按修改时间从新到旧） */
  const [sort, setSort] = useState(loadPrimerSort);
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpTargets, setJumpTargets] = useState<JumpTarget[]>([]);
  const [jumpTitle, setJumpTitle] = useState('');

  const scanAll = async (): Promise<void> => {
    setScanning(true);
    try {
      const docs = [];
      for (const item of recent) {
        const doc = await loadDocument(item.docId);
        if (doc !== null) {
          docs.push(doc);
        }
      }
      scanDocs(docs);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (props.open) {
      void scanAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === '') {
      return entries;
    }
    return entries.filter(
      (entry) =>
        entry.name.toLowerCase().includes(q) || entry.sequence.toLowerCase().includes(q),
    );
  }, [entries, query]);

  /** 排序只影响渲染顺序，选中 / 批量操作仍基于过滤后的集合 */
  const visible = useMemo(() => {
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) =>
      sort.key === 'name'
        ? factor * comparePrimerName(a.name, b.name)
        : factor * (primerEntryTime(a) - primerEntryTime(b)),
    );
  }, [filtered, sort]);

  // 排序偏好写回本地，重启后保持
  useEffect(() => {
    try {
      localStorage.setItem(PRIMER_SORT_STORAGE_KEY, JSON.stringify(sort));
    } catch {
      // 存储不可用时只在本次会话内生效
    }
  }, [sort]);

  const sortLabel = (key: PrimerSortKey): string => {
    if (key === 'name') {
      return T('primerLib.sort.name', '名称', 'Name');
    }
    return T('primerLib.sort.mtime', '修改时间', 'Modified');
  };

  const allSelected = filtered.length > 0 && filtered.every((entry) => selected.has(entry.id));

  const toggleAll = (): void => {
    setSelected(allSelected ? new Set() : new Set(filtered.map((entry) => entry.id)));
  };

  const invertSelection = (): void => {
    setSelected((prev) => {
      const next = new Set<string>();
      for (const entry of filtered) {
        if (!prev.has(entry.id)) {
          next.add(entry.id);
        }
      }
      return next;
    });
  };

  const toggleOne = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  /** 收集该引物在所有来源文件中的注释位置（没有注释时回退到序列匹配位点） */
  const collectTargets = async (entry: PrimerLibraryEntry): Promise<void> => {
    const targets: JumpTarget[] = [];
    const seen = new Set<string>();
    for (const source of entry.sources) {
      const doc = await loadDocument(source.docId);
      if (doc === null) {
        continue;
      }
      const sequence = normalizePrimerSequence(entry.sequence);
      const annotated = doc.primers.filter(
        (primer) => normalizePrimerSequence(primer.sequence) === sequence,
      );
      const positions =
        annotated.length > 0
          ? annotated.map((primer) => ({
              start: primer.bindStart,
              end: primer.bindEnd,
              strand: (primer.strand === -1 ? -1 : 1) as 1 | -1,
              name: primer.name,
            }))
          : findPrimerBindings(doc.sequence, sequence, doc.topology).map((binding) => ({
              start: binding.start,
              end: binding.end,
              strand: binding.strand,
              name: entry.name,
            }));
      for (const position of positions) {
        const key = `${doc.id}|${position.start}|${position.strand}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        targets.push({
          docId: doc.id,
          docName: doc.name,
          start: position.start,
          end: position.end,
          strand: position.strand,
          name: position.name,
        });
      }
    }
    targets.sort((a, b) => a.docName.localeCompare(b.docName) || a.start - b.start);
    if (targets.length === 0) {
      showToast({
        message: T('gp.primerLib.noSource', '来源文件中没有找到该引物的位置', 'No position found in source files'),
      });
      return;
    }
    // 只有一个位置时直接跳转；多个位置 / 多个文件时才弹窗选择
    if (targets.length === 1) {
      await jumpTo(targets[0]);
      return;
    }
    setJumpTitle(entry.name);
    setJumpTargets(targets);
    setJumpOpen(true);
  };

  const jumpTo = async (target: JumpTarget): Promise<void> => {
    setJumpOpen(false);
    props.onClose();
    await useDocStore.getState().open(target.docId);
    useUiStore.getState().setSelection({ start: target.start, end: target.end });
    useUiStore.getState().setHighlight({ start: target.start, end: target.end }, 'feature');
    useUiStore.getState().setFocusBase(target.start);
    useUiStore.getState().setTab('seq');
  };

  const runExport = async (kind: 'xlsx' | 'fasta'): Promise<void> => {
    try {
      const chosen = selected.size > 0 ? entries.filter((entry) => selected.has(entry.id)) : entries;
      if (chosen.length === 0) {
        showToast({ message: T('gp.primerLib.empty', '引物库为空', 'Primer library is empty') });
        return;
      }
      if (kind === 'xlsx') {
        await exportPrimerLibraryExcel(chosen);
      } else {
        await exportPrimerLibraryFasta(chosen, exportLineWidth);
      }
      showToast({ message: T('gp.primerLib.exported', '已导出', 'Exported') });
    } catch (error) {
      console.error('[gp:primerLib] export failed', error);
      showToast({ message: T('gp.primerLib.exportFail', '导出失败', 'Export failed') });
    }
  };

  return (
    <>
      <BottomSheet
        open={props.open}
        onClose={props.onClose}
        title={T('gp.primerLib.title', '引物库', 'Primer library')}
        actions={
          <Button variant="outlined" fullWidth onClick={props.onClose} sx={{ minHeight: 44 }}>
            {T('gp.common.close', '关闭', 'Close')}
          </Button>
        }
      >
        <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 1, lineHeight: 1.55 }}>
          {T(
            'gp.primerLib.hint',
            '自动收录所有已导入序列中的引物，同名同序列只保留一条，创建日期取最早来源。引物库只读；点击「查看位置」可跳转到来源序列中的注释位置。',
            'Primers from all imported sequences are collected automatically. Same name + sequence is merged and the earliest source date is kept. The library is read-only; tap “View position” to jump to the annotation in its source sequence.',
          )}
        </Typography>

        <Box sx={{ display: 'flex', gap: 1, mb: 1, flexWrap: 'wrap' }}>
          <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => void runExport('xlsx')}>
            Excel
          </Button>
          <Button size="small" variant="outlined" onClick={() => void runExport('fasta')}>
            FASTA
          </Button>
          <Button size="small" variant="outlined" onClick={() => void scanAll()} disabled={scanning}>
            {scanning
              ? T('gp.primerLib.scanning', '读取中…', 'Scanning…')
              : T('gp.primerLib.rescan', '重新读取文件', 'Rescan files')}
          </Button>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <TextField
            size="small"
            placeholder={T('gp.primerLib.search', '搜索名称或序列…', 'Search name or sequence…')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            sx={{ flex: '1 1 auto', minWidth: 0 }}
          />
          <IconButton
            aria-label={T('primerLib.sort', '排序', 'Sort')}
            onClick={(event) => setSortAnchor(event.currentTarget)}
          >
            <SortIcon />
          </IconButton>
        </Box>

        <Menu
          anchorEl={sortAnchor}
          open={sortAnchor !== null}
          onClose={() => setSortAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        >
          {PRIMER_SORT_KEYS.map((key) => {
            const active = sort.key === key;
            return (
              <MenuItem
                key={key}
                selected={active}
                onClick={() => {
                  setSort((prev) =>
                    prev.key === key
                      ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
                      : { key, dir: key === 'name' ? 'asc' : 'desc' },
                  );
                }}
              >
                <ListItemIcon sx={{ minWidth: 26 }}>
                  {active ? <CheckIcon fontSize="small" /> : null}
                </ListItemIcon>
                <Typography sx={{ fontSize: 13.5 }}>
                  {sortLabel(key)}
                  {active ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
                </Typography>
              </MenuItem>
            );
          })}
        </Menu>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
          <Checkbox
            size="small"
            checked={allSelected}
            indeterminate={selected.size > 0 && !allSelected}
            onChange={toggleAll}
          />
          <Typography sx={{ flex: '1 1 auto', fontSize: 11.5, color: tokens.text.secondary }}>
            {T(
              'gp.primerLib.count',
              `${filtered.length} 条 · 已选 ${selected.size}`,
              `${filtered.length} entries · ${selected.size} selected`,
            )}
          </Typography>
          <Button size="small" onClick={invertSelection}>
            {T('gp.primerLib.invert', '反选', 'Invert')}
          </Button>
        </Box>

        <Box
          sx={{
            border: `1px solid ${tokens.border}`,
            borderRadius: 2,
            maxHeight: '46vh',
            overflowY: 'auto',
          }}
        >
          {filtered.length === 0 && (
            <Typography sx={{ p: 2, fontSize: 12, color: tokens.text.secondary, textAlign: 'center' }}>
              {T('gp.primerLib.empty', '引物库为空', 'Primer library is empty')}
            </Typography>
          )}
          {visible.map((entry, index) => (
            <Box
              key={entry.id}
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 0.5,
                px: 1,
                py: 0.9,
                borderBottom:
                  index === visible.length - 1 ? 'none' : `1px solid ${tokens.border}`,
              }}
            >
              <Checkbox
                size="small"
                checked={selected.has(entry.id)}
                onChange={() => toggleOne(entry.id)}
                sx={{ p: 0.5, mt: 0.2 }}
              />
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Typography sx={{ fontSize: 12, color: tokens.text.secondary, minWidth: 22 }}>
                    {index + 1}
                  </Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: 700 }} noWrap>
                    {entry.name}
                  </Typography>
                  <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                    {entry.sequence.length} bp
                  </Typography>
                </Box>
                <Typography
                  sx={{
                    fontSize: 10.5,
                    color: tokens.text.secondary,
                    fontFamily: 'var(--gp-font-mono, monospace)',
                    wordBreak: 'break-all',
                  }}
                >
                  {entry.sequence.length > 48
                    ? `${entry.sequence.slice(0, 48)}…`
                    : entry.sequence}
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25, flexWrap: 'wrap' }}>
                  <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
                    {formatPrimerLibraryDate(entry.createdAt)}
                  </Typography>
                  <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>·</Typography>
                  {entry.sources.length > 0 ? (
                    entry.sources.map((source) => (
                      <ButtonBase
                        key={source.docId}
                        onClick={() => void collectTargets(entry)}
                        sx={{
                          px: 0.5,
                          minHeight: 20,
                          borderRadius: '5px',
                          color: tokens.primary,
                          fontSize: 10,
                          fontWeight: 700,
                          textDecoration: 'underline',
                        }}
                      >
                        {source.docName}
                      </ButtonBase>
                    ))
                  ) : (
                    <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
                      {T('gp.primerLib.manual', '手动创建', 'Manual')}
                    </Typography>
                  )}
                </Box>
              </Box>
              <Button
                size="small"
                onClick={() => void collectTargets(entry)}
                disabled={entry.sources.length === 0}
                sx={{ minWidth: 0, px: 0.75, fontSize: 11 }}
              >
                {T('gp.primerLib.viewPosition', '查看位置', 'Position')}
              </Button>
            </Box>
          ))}
        </Box>
      </BottomSheet>

      <Dialog open={jumpOpen} onClose={() => setJumpOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          {T('gp.primerLib.jumpTitle', `查看位置 · ${jumpTitle}`, `View position · ${jumpTitle}`)}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 1 }}>
            {T(
              'gp.primerLib.jumpHint',
              '该引物在多个位置或文件中存在，请选择要跳转的序列位置。',
              'This primer exists at multiple positions/files. Choose where to jump.',
            )}
          </Typography>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {jumpTargets.map((target) => (
              <ButtonBase
                key={`${target.docId}|${target.start}|${target.strand}`}
                onClick={() => void jumpTo(target)}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  px: 1.25,
                  py: 1,
                  borderRadius: '9px',
                  border: `1px solid ${tokens.border}`,
                  textAlign: 'left',
                }}
              >
                <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 700 }} noWrap>
                    {target.docName}
                  </Typography>
                  <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                    {target.start + 1}–{target.end} · {target.strand === -1 ? '←' : '→'} ·{' '}
                    {target.name}
                  </Typography>
                </Box>
              </ButtonBase>
            ))}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setJumpOpen(false)}>{T('gp.common.cancel', '取消', 'Cancel')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export default PrimerLibraryManagerSheet;
