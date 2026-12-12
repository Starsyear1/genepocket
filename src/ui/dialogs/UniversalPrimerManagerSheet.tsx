/**
 * 通用引物库管理（设置 → 分子生物学 → 通用引物库）。
 *
 * 每个库对应一家测序公司（如擎科、生工），从 Excel 读取「引物名称 / 引物序列」。
 * 通用引物只作为应用内注释来源，不写入 GenBank；改名 / 删除会同步所有文件。
 */
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import SortIcon from '@mui/icons-material/Sort';
import UploadFileIcon from '@mui/icons-material/UploadFile';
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

import { normalizePrimerSequence } from '../../core/primerLibrary';
import { gpT } from '../../i18n/gp';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';
import {
  removeUniversalPrimersEverywhere,
  renameUniversalLibraryEverywhere,
  renameUniversalPrimerEverywhere,
} from '../../store/primerSync';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { UniversalPrimerEntry } from '../../types';
import BottomSheet from '../components/BottomSheet';
import { pickPrimerWorkbook } from '../primerFileActions';

export interface UniversalPrimerManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

/** 通用引物排序字段：名称 / 修改时间 */
type UniversalSortKey = 'name' | 'mtime';
type UniversalSortDir = 'asc' | 'desc';

const UNIVERSAL_SORT_STORAGE_KEY = 'gp.universalPrimerSort.v1';
const UNIVERSAL_SORT_KEYS: readonly UniversalSortKey[] = ['name', 'mtime'];
const DEFAULT_UNIVERSAL_SORT: { key: UniversalSortKey; dir: UniversalSortDir } = {
  key: 'mtime',
  dir: 'desc',
};

function loadUniversalSort(): { key: UniversalSortKey; dir: UniversalSortDir } {
  try {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_UNIVERSAL_SORT;
    }
    const raw = localStorage.getItem(UNIVERSAL_SORT_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_UNIVERSAL_SORT;
    }
    const parsed = JSON.parse(raw) as { key?: unknown; dir?: unknown };
    if (
      typeof parsed.key === 'string' &&
      UNIVERSAL_SORT_KEYS.includes(parsed.key as UniversalSortKey) &&
      (parsed.dir === 'asc' || parsed.dir === 'desc')
    ) {
      return { key: parsed.key as UniversalSortKey, dir: parsed.dir };
    }
  } catch {
    // 偏好损坏时回退默认排序
  }
  return DEFAULT_UNIVERSAL_SORT;
}

function comparePrimerName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** 条目修改时间：旧数据没有该字段时回退 0 */
function universalEntryTime(entry: UniversalPrimerEntry): number {
  return entry.updatedAt ?? 0;
}

export function UniversalPrimerManagerSheet(
  props: UniversalPrimerManagerSheetProps,
): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const libraries = usePrimerLibraryStore((state) => state.universal);
  const addLibrary = usePrimerLibraryStore((state) => state.addUniversalLibrary);
  const renameLibrary = usePrimerLibraryStore((state) => state.renameUniversalLibrary);
  const removeLibrary = usePrimerLibraryStore((state) => state.removeUniversalLibrary);
  const updateEntry = usePrimerLibraryStore((state) => state.updateUniversalEntry);
  const removeEntries = usePrimerLibraryStore((state) => state.removeUniversalEntries);
  const renameEntries = usePrimerLibraryStore((state) => state.renameUniversalEntries);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const [expanded, setExpanded] = useState<string | null>(libraries[0]?.id ?? null);
  /** 列表排序（本地持久化，默认按修改时间从新到旧） */
  const [sort, setSort] = useState(loadUniversalSort);
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState('');
  const [editing, setEditing] = useState<{
    libraryId: string;
    entryId: string;
    name: string;
    sequence: string;
  } | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [prefix, setPrefix] = useState('Primer');
  const [libraryRename, setLibraryRename] = useState<{ id: string; name: string } | null>(null);

  /** 每个库的条目按当前排序规则排好序（只影响渲染顺序） */
  const sortedEntries = useMemo(() => {
    const factor = sort.dir === 'asc' ? 1 : -1;
    const map = new Map<string, UniversalPrimerEntry[]>();
    for (const library of libraries) {
      map.set(
        library.id,
        [...library.entries].sort((a, b) =>
          sort.key === 'name'
            ? factor * comparePrimerName(a.name, b.name)
            : factor * (universalEntryTime(a) - universalEntryTime(b)),
        ),
      );
    }
    return map;
  }, [libraries, sort]);

  // 排序偏好写回本地，重启后保持
  useEffect(() => {
    try {
      localStorage.setItem(UNIVERSAL_SORT_STORAGE_KEY, JSON.stringify(sort));
    } catch {
      // 存储不可用时只在本次会话内生效
    }
  }, [sort]);

  const sortLabel = (key: UniversalSortKey): string => {
    if (key === 'name') {
      return T('primerLib.sort.name', '名称', 'Name');
    }
    return T('primerLib.sort.mtime', '修改时间', 'Modified');
  };

  const runImport = async (): Promise<void> => {
    const name = importName.trim();
    if (name === '') {
      showToast({ message: T('gp.uniLib.needName', '请先填写库名称', 'Enter a library name') });
      return;
    }
    const picked = await pickPrimerWorkbook();
    if (picked === null) {
      return;
    }
    if (picked.rows.length === 0) {
      showToast({
        message: T('gp.uniLib.emptyFile', 'Excel 中没有读取到引物', 'No primers found in the Excel file'),
      });
      return;
    }
    const id = addLibrary(name, picked.rows);
    setExpanded(id);
    setImportOpen(false);
    setImportName('');
    showToast({
      message: T(
        'gp.uniLib.imported',
        `已导入 ${picked.rows.length} 条通用引物`,
        `${picked.rows.length} universal primer(s) imported`,
      ),
    });
  };

  const confirmRemoveLibrary = (id: string, name: string): void => {
    openConfirm({
      title: T('gp.uniLib.deleteTitle', '删除通用引物库', 'Delete universal library'),
      body: T(
        'gp.uniLib.deleteBody',
        `删除「${name}」及所有文件中由它产生的通用引物注释？`,
        `Delete “${name}” and all universal annotations it created in every file?`,
      ),
      confirmLabel: T('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        removeLibrary(id);
        void removeUniversalPrimersEverywhere({ libraryId: id });
      },
    });
  };

  const confirmRemoveEntries = (libraryId: string, ids: string[]): void => {
    if (ids.length === 0) {
      return;
    }
    openConfirm({
      title: T('gp.uniLib.deleteEntryTitle', '删除通用引物', 'Delete universal primers'),
      body: T(
        'gp.uniLib.deleteEntryBody',
        `删除选中的 ${ids.length} 条通用引物，并移除所有文件中的对应注释？`,
        `Delete ${ids.length} universal primer(s) and remove their annotations from all files?`,
      ),
      confirmLabel: T('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        removeEntries(libraryId, ids);
        for (const id of ids) {
          void removeUniversalPrimersEverywhere({ libraryId, entryId: id });
        }
        setSelected(new Set());
      },
    });
  };

  const saveEntry = async (): Promise<void> => {
    if (editing === null) {
      return;
    }
    const name = editing.name.trim();
    const sequence = normalizePrimerSequence(editing.sequence);
    if (name === '' || sequence.length === 0) {
      showToast({ message: T('gp.uniLib.invalid', '请填写名称和有效序列', 'Enter a name and valid sequence') });
      return;
    }
    const beforeName = libraries
      .find((library) => library.id === editing.libraryId)
      ?.entries.find((entry) => entry.id === editing.entryId)?.name;
    updateEntry(editing.libraryId, editing.entryId, { name, sequence });
    if (beforeName !== undefined && beforeName !== name) {
      await renameUniversalPrimerEverywhere(editing.libraryId, editing.entryId, name);
    }
    setEditing(null);
  };

  return (
    <>
      <BottomSheet
        open={props.open}
        onClose={props.onClose}
        title={T('gp.uniLib.title', '通用引物库', 'Universal primers')}
        actions={
          <Button variant="outlined" fullWidth onClick={props.onClose} sx={{ minHeight: 44 }}>
            {T('gp.common.close', '关闭', 'Close')}
          </Button>
        }
      >
        <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 1, lineHeight: 1.55 }}>
          {T(
            'gp.uniLib.hint',
            '导入测序公司的通用引物表（Excel，两列：引物名称、引物序列），每家公司可单独命名。通用引物只用于应用内注释，不会写入 GenBank。',
            'Import a sequencing company primer list (Excel with name and sequence columns). Universal primers are annotation-only and are never written to GenBank.',
          )}
        </Typography>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <Button
            variant="contained"
            startIcon={<UploadFileIcon />}
            onClick={() => setImportOpen(true)}
            sx={{ flex: '1 1 auto' }}
          >
            {T('gp.uniLib.import', '导入通用引物库', 'Import universal library')}
          </Button>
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
          {UNIVERSAL_SORT_KEYS.map((key) => {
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

        {libraries.length === 0 && (
          <Typography sx={{ p: 2, fontSize: 12, color: tokens.text.secondary, textAlign: 'center' }}>
            {T('gp.uniLib.empty', '还没有导入通用引物库', 'No universal libraries yet')}
          </Typography>
        )}

        <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: 2, overflow: 'hidden' }}>
          {libraries.map((library) => {
            const open = expanded === library.id;
            return (
              <Box key={library.id} sx={{ borderBottom: `1px solid ${tokens.border}` }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.9 }}>
                  <ButtonBase
                    onClick={() => setExpanded(open ? null : library.id)}
                    sx={{ flex: '1 1 auto', minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.5 }}
                  >
                    <ExpandMoreIcon
                      fontSize="small"
                      sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: '0.15s' }}
                    />
                    <Box sx={{ minWidth: 0, textAlign: 'left' }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 700 }} noWrap>
                        {library.name}
                      </Typography>
                      <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                        {T(
                          'gp.uniLib.entryCount',
                          `${library.entries.length} 条`,
                          `${library.entries.length} primers`,
                        )}
                      </Typography>
                    </Box>
                  </ButtonBase>
                  <Button
                    size="small"
                    onClick={() => setLibraryRename({ id: library.id, name: library.name })}
                  >
                    {T('gp.uniLib.rename', '重命名', 'Rename')}
                  </Button>
                  <Button
                    size="small"
                    color="error"
                    onClick={() => confirmRemoveLibrary(library.id, library.name)}
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </Button>
                </Box>

                {open && (
                  <Box sx={{ px: 1, pb: 1 }}>
                    {library.entries.length > 0 && (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
                        <Checkbox
                          size="small"
                          checked={
                            selected.size > 0 &&
                            library.entries.every((entry) => selected.has(entry.id))
                          }
                          onChange={() => {
                            const all = library.entries.every((entry) => selected.has(entry.id));
                            const next = new Set(selected);
                            for (const entry of library.entries) {
                              if (all) {
                                next.delete(entry.id);
                              } else {
                                next.add(entry.id);
                              }
                            }
                            setSelected(next);
                          }}
                        />
                        <Typography sx={{ flex: '1 1 auto', fontSize: 10.5, color: tokens.text.secondary }}>
                          {T('gp.uniLib.selectHint', '勾选后可批量重命名 / 删除', 'Select for batch actions')}
                        </Typography>
                        <Button
                          size="small"
                          onClick={() =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              for (const entry of library.entries) {
                                if (next.has(entry.id)) {
                                  next.delete(entry.id);
                                } else {
                                  next.add(entry.id);
                                }
                              }
                              return next;
                            })
                          }
                        >
                          {T('gp.primerLib.invert', '反选', 'Invert')}
                        </Button>
                        {library.entries.some((entry) => selected.has(entry.id)) && (
                          <>
                            <Button size="small" onClick={() => setBatchOpen(true)}>
                              {T('gp.primerLib.batchRename', '批量重命名', 'Batch rename')}
                            </Button>
                            <Button
                              size="small"
                              color="error"
                              onClick={() =>
                                confirmRemoveEntries(
                                  library.id,
                                  library.entries
                                    .filter((entry) => selected.has(entry.id))
                                    .map((entry) => entry.id),
                                )
                              }
                            >
                              {T('gp.common.delete', '删除', 'Delete')}
                            </Button>
                          </>
                        )}
                      </Box>
                    )}
                    <Box sx={{ maxHeight: '30vh', overflowY: 'auto' }}>
                      {(sortedEntries.get(library.id) ?? library.entries).map((entry, index) => (
                        <Box
                          key={entry.id}
                          sx={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 0.5,
                            py: 0.45,
                            borderTop: index === 0 ? 'none' : `1px solid ${tokens.border}`,
                          }}
                        >
                          <Checkbox
                            size="small"
                            checked={selected.has(entry.id)}
                            onChange={() => {
                              const next = new Set(selected);
                              if (next.has(entry.id)) {
                                next.delete(entry.id);
                              } else {
                                next.add(entry.id);
                              }
                              setSelected(next);
                            }}
                            sx={{ p: 0.5 }}
                          />
                          <ButtonBase
                            onClick={() =>
                              setEditing({
                                libraryId: library.id,
                                entryId: entry.id,
                                name: entry.name,
                                sequence: entry.sequence,
                              })
                            }
                            sx={{ flex: '1 1 auto', minWidth: 0, textAlign: 'left', display: 'block' }}
                          >
                            <Typography sx={{ fontSize: 12.5, fontWeight: 600 }} noWrap>
                              {index + 1}. {entry.name}{' '}
                              <Typography component="span" sx={{ fontSize: 10, color: tokens.text.secondary }}>
                                {entry.sequence.length} bp
                              </Typography>
                            </Typography>
                            <Typography
                              sx={{
                                fontSize: 10,
                                color: tokens.text.secondary,
                                fontFamily: 'var(--gp-font-mono, monospace)',
                                wordBreak: 'break-all',
                              }}
                            >
                              {entry.sequence.length > 42
                                ? `${entry.sequence.slice(0, 42)}…`
                                : entry.sequence}
                            </Typography>
                          </ButtonBase>
                          <Button
                            size="small"
                            color="error"
                            sx={{ minWidth: 0, px: 0.5 }}
                            onClick={() => confirmRemoveEntries(library.id, [entry.id])}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </Button>
                        </Box>
                      ))}
                    </Box>
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      </BottomSheet>

      <Dialog open={importOpen} onClose={() => setImportOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{T('gp.uniLib.import', '导入通用引物库', 'Import universal library')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label={T('gp.uniLib.libraryName', '库名称', 'Library name')}
            value={importName}
            onChange={(event) => setImportName(event.target.value)}
            sx={{ mt: 1 }}
          />
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 0.75 }}>
            {T(
              'gp.uniLib.importHint',
              '下一步选择 Excel 文件；自动识别包含「引物名称 / 引物序列」的工作表与列。',
              'Next choose an Excel file. The sheet containing name/sequence columns is detected automatically.',
            )}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setImportOpen(false)}>{T('gp.common.cancel', '取消', 'Cancel')}</Button>
          <Button variant="contained" onClick={() => void runImport()}>
            {T('gp.uniLib.chooseFile', '选择文件', 'Choose file')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} fullWidth maxWidth="sm">
        <DialogTitle>{T('gp.uniLib.editEntry', '编辑通用引物', 'Edit universal primer')}</DialogTitle>
        <DialogContent>
          <TextField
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
              'gp.uniLib.editHint',
              '改名会同步更新所有文件中该通用引物的注释名称。',
              'Renaming updates this universal primer in every file.',
            )}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>{T('gp.common.cancel', '取消', 'Cancel')}</Button>
          <Button variant="contained" onClick={() => void saveEntry()}>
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
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBatchOpen(false)}>{T('gp.common.cancel', '取消', 'Cancel')}</Button>
          <Button
            variant="contained"
            onClick={() => {
              const library = libraries.find((item) =>
                item.entries.some((entry) => selected.has(entry.id)),
              );
              if (library === undefined) {
                setBatchOpen(false);
                return;
              }
              const ids = library.entries
                .filter((entry) => selected.has(entry.id))
                .map((entry) => entry.id);
              const base = prefix.trim() === '' ? 'Primer' : prefix.trim();
              const before = new Map(library.entries.map((entry) => [entry.id, entry.name]));
              renameEntries(library.id, ids, base);
              ids.forEach((id, index) => {
                const nextName = `${base}${index + 1}`;
                if (before.get(id) !== nextName) {
                  void renameUniversalPrimerEverywhere(library.id, id, nextName);
                }
              });
              setBatchOpen(false);
              setSelected(new Set());
            }}
          >
            {T('gp.common.save', '保存', 'Save')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={libraryRename !== null} onClose={() => setLibraryRename(null)} fullWidth maxWidth="xs">
        <DialogTitle>{T('gp.uniLib.renameLibrary', '重命名通用引物库', 'Rename universal library')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label={T('gp.uniLib.libraryName', '库名称', 'Library name')}
            value={libraryRename?.name ?? ''}
            onChange={(event) =>
              setLibraryRename((prev) => (prev === null ? prev : { ...prev, name: event.target.value }))
            }
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLibraryRename(null)}>{T('gp.common.cancel', '取消', 'Cancel')}</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (libraryRename !== null) {
                const name = libraryRename.name.trim();
                if (name === '') {
                  showToast({
                    message: T('gp.uniLib.needName', '请先填写库名称', 'Enter a library name'),
                  });
                  return;
                }
                renameLibrary(libraryRename.id, name);
                void renameUniversalLibraryEverywhere(libraryRename.id, name);
                setLibraryRename(null);
              }
            }}
          >
            {T('gp.common.save', '保存', 'Save')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export default UniversalPrimerManagerSheet;
