/**
 * 自定义引物库管理（设置 → 分子生物学 → 引物库）。
 *
 * 自动收录所有已保存序列里的引物；支持搜索、逐条/批量编辑、新建、
 * Excel / FASTA 导出。条目的创建日期取所有来源中最早的一个。
 */
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import { formatPrimerLibraryDate, normalizePrimerSequence } from '../../core/primerLibrary';
import { gpT } from '../../i18n/gp';
import { loadDocument } from '../../store/persist';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import { exportPrimerLibraryExcel, exportPrimerLibraryFasta } from '../primerFileActions';

export interface PrimerLibraryManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

export function PrimerLibraryManagerSheet(props: PrimerLibraryManagerSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const entries = usePrimerLibraryStore((state) => state.entries);
  const scanDocs = usePrimerLibraryStore((state) => state.scanDocs);
  const addEntry = usePrimerLibraryStore((state) => state.addEntry);
  const updateEntry = usePrimerLibraryStore((state) => state.updateEntry);
  const removeEntries = usePrimerLibraryStore((state) => state.removeEntries);
  const renameEntries = usePrimerLibraryStore((state) => state.renameEntries);
  const recent = useDocStore((state) => state.recent);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; name: string; sequence: string } | null>(
    null,
  );
  const [batchOpen, setBatchOpen] = useState(false);
  const [prefix, setPrefix] = useState('Primer');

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

  const allSelected = filtered.length > 0 && filtered.every((entry) => selected.has(entry.id));

  const toggleAll = (): void => {
    setSelected(allSelected ? new Set() : new Set(filtered.map((entry) => entry.id)));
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

  const confirmDelete = (ids: string[]): void => {
    if (ids.length === 0) {
      return;
    }
    openConfirm({
      title: T('gp.primerLib.deleteTitle', '删除引物', 'Delete primers'),
      body: T(
        'gp.primerLib.deleteBody',
        `从引物库删除选中的 ${ids.length} 条引物？已写入序列文件的引物不受影响。`,
        `Remove ${ids.length} primer(s) from the library? Primers already in sequence files are unaffected.`,
      ),
      confirmLabel: T('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        removeEntries(ids);
        setSelected(new Set());
      },
    });
  };

  const saveEditing = (): void => {
    if (editing === null) {
      return;
    }
    const name = editing.name.trim();
    const sequence = normalizePrimerSequence(editing.sequence);
    if (name === '' || sequence.length === 0) {
      showToast({
        message: T('gp.primerLib.invalid', '请填写引物名称和有效序列', 'Enter a name and valid sequence'),
      });
      return;
    }
    if (editing.id === null) {
      addEntry(name, sequence);
    } else {
      updateEntry(editing.id, { name, sequence });
    }
    setEditing(null);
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
        await exportPrimerLibraryFasta(chosen);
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
            '自动收录所有已导入序列中的引物，同名同序列只保留一条；创建日期取最早来源。点击条目可修改名称或序列。',
            'Primers from all imported sequences are collected automatically. Same name + sequence is merged; the earliest source date is kept. Tap an entry to edit.',
          )}
        </Typography>

        <Box sx={{ display: 'flex', gap: 1, mb: 1, flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setEditing({ id: null, name: '', sequence: '' })}
          >
            {T('gp.primerLib.new', '新建', 'New')}
          </Button>
          <Button size="small" variant="outlined" onClick={() => void runExport('xlsx')}>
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

        <TextField
          size="small"
          fullWidth
          placeholder={T('gp.primerLib.search', '搜索名称或序列…', 'Search name or sequence…')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          sx={{ mb: 1 }}
        />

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
          {selected.size > 0 && (
            <>
              <Button size="small" onClick={() => setBatchOpen(true)}>
                {T('gp.primerLib.batchRename', '批量重命名', 'Batch rename')}
              </Button>
              <Button
                size="small"
                color="error"
                startIcon={<DeleteOutlineIcon />}
                onClick={() => confirmDelete([...selected])}
              >
                {T('gp.common.delete', '删除', 'Delete')}
              </Button>
            </>
          )}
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
          {filtered.map((entry, index) => (
            <Box
              key={entry.id}
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 0.5,
                px: 1,
                py: 0.9,
                borderBottom:
                  index === filtered.length - 1 ? 'none' : `1px solid ${tokens.border}`,
              }}
            >
              <Checkbox
                size="small"
                checked={selected.has(entry.id)}
                onChange={() => toggleOne(entry.id)}
                sx={{ p: 0.5, mt: 0.2 }}
              />
              <ButtonBase
                onClick={() =>
                  setEditing({ id: entry.id, name: entry.name, sequence: entry.sequence })
                }
                sx={{ flex: '1 1 auto', minWidth: 0, display: 'block', textAlign: 'left' }}
              >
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
                <Typography sx={{ fontSize: 10, color: tokens.text.secondary, mt: 0.25 }} noWrap>
                  {formatPrimerLibraryDate(entry.createdAt)} ·{' '}
                  {entry.sources.length > 0
                    ? entry.sources.map((source) => source.docName).join('、')
                    : T('gp.primerLib.manual', '手动创建', 'Manual')}
                </Typography>
              </ButtonBase>
              <Button
                size="small"
                color="error"
                onClick={() => confirmDelete([entry.id])}
                sx={{ minWidth: 0, px: 0.5 }}
              >
                <DeleteOutlineIcon fontSize="small" />
              </Button>
            </Box>
          ))}
        </Box>
      </BottomSheet>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} fullWidth maxWidth="sm">
        <DialogTitle>
          {editing?.id === null
            ? T('gp.primerLib.new', '新建引物', 'New primer')
            : T('gp.primerLib.edit', '编辑引物', 'Edit primer')}
        </DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label={T('gp.primerLib.name', '引物名称', 'Primer name')}
            value={editing?.name ?? ''}
            onChange={(event) =>
              setEditing((prev) => (prev === null ? prev : { ...prev, name: event.target.value }))
            }
            sx={{ mt: 1 }}
          />
          <TextField
            fullWidth
            size="small"
            multiline
            minRows={3}
            label={T('gp.primerLib.sequence', "引物序列 (5'-3')", "Primer sequence (5'-3')")}
            value={editing?.sequence ?? ''}
            onChange={(event) =>
              setEditing((prev) =>
                prev === null ? prev : { ...prev, sequence: event.target.value },
              )
            }
            sx={{ mt: 1.5, '& textarea': { fontFamily: 'var(--gp-font-mono, monospace)' } }}
          />
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 0.75 }}>
            {T(
              'gp.primerLib.editHint',
              '保存后创建日期会更新为当前时间。',
              'The creation date is updated to now after saving.',
            )}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>{T('gp.common.cancel', '取消', 'Cancel')}</Button>
          <Button variant="contained" onClick={saveEditing}>
            {T('gp.common.save', '保存', 'Save')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={batchOpen} onClose={() => setBatchOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{T('gp.primerLib.batchRename', '批量重命名', 'Batch rename')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label={T('gp.primerLib.prefix', '名称前缀', 'Name prefix')}
            value={prefix}
            onChange={(event) => setPrefix(event.target.value)}
            sx={{ mt: 1 }}
          />
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 0.75 }}>
            {T('gp.primerLib.batchHint', '将选中的引物重命名为「前缀 + 序号」。', 'Selected primers will be renamed prefix + number.')}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBatchOpen(false)}>{T('gp.common.cancel', '取消', 'Cancel')}</Button>
          <Button
            variant="contained"
            onClick={() => {
              renameEntries([...selected], prefix.trim() === '' ? 'Primer' : prefix.trim());
              setBatchOpen(false);
              setSelected(new Set());
            }}
          >
            {T('gp.common.save', '保存', 'Save')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export default PrimerLibraryManagerSheet;
