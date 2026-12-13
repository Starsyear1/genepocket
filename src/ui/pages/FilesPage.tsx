/**
 * 文件页（文件管理器）。
 *
 * - 顶部「+」三项：新建序列 / 导入序列 / 新建文件夹；底部不再放导入大按钮（保留格式提示）
 * - 文件夹树 + 搜索；文件/文件夹支持打开、复制、剪切（移动）、粘贴、重命名、删除、分享
 * - ⋮ 操作面板显示「原文件位置」（/storage/emulated/0/Download/...）与应用内文件夹位置
 * - Android 走 SAF 原生选择器：拿真实路径；导入后复制到 /storage/emulated/0/GenePocket
 *   并询问是否删除原文件（需要用户先授权该公共文件夹）
 */
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import ContentPasteIcon from '@mui/icons-material/ContentPaste';
import CreateNewFolderIcon from '@mui/icons-material/CreateNewFolder';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import FolderIcon from '@mui/icons-material/Folder';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import HomeIcon from '@mui/icons-material/Home';
import HistoryIcon from '@mui/icons-material/History';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import RefreshIcon from '@mui/icons-material/Refresh';
import SearchIcon from '@mui/icons-material/Search';
import ShareIcon from '@mui/icons-material/Share';
import SortIcon from '@mui/icons-material/Sort';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { App as CapacitorApp } from '@capacitor/app';

import { formatBytes, formatDateTime, formatLength } from '../../core/format';
import { gpT } from '../../i18n/gp';
import { t } from '../../i18n';
import { SUPPORTED_EXTENSIONS } from '../../io/naming';
import { serializeGenBank } from '../../io/genbank';
import { loadDocument } from '../../store/persist';
import {
  copyRealPath,
  copyToPublicFolder,
  deleteSourceFile,
  deleteRealPath,
  ensurePublicFile,
  ensureRealDir,
  GENEPOCKET_ROOT,
  getStorageRoot,
  isNativeFileTools,
  listGenePocketFiles,
  pickNativeFiles,
  pickedFileBytes,
  readGenePocketFile,
  realPathExists,
  renameRealPath,
  selectStorageRoot,
  toRelativePath,
  writeRealText,
} from '../../native/fileTools';
import { exportAndShare } from '../../native/share';
import { useDocStore } from '../../store/docStore';
import {
  folderNamePath,
  folderRealPath,
  folderRelativePath,
  folderSubtree,
  useFolderStore,
  type Folder,
} from '../../store/folderStore';
import { useTrashStore } from '../../store/trashStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import EmptyState from '../components/EmptyState';
import TopBar from '../components/TopBar';
import type { RecentEntry } from '../../types';

const ACCEPT = [
  ...SUPPORTED_EXTENSIONS,
  'text/plain',
  'application/octet-stream',
  'chemical/seq-na-fasta',
  'text/x-fasta',
  'application/x-fasta',
].join(',');

/** 相对路径 → 所在目录（根目录为 ''） */
function dirOf(relative: string): string {
  const slash = relative.lastIndexOf('/');
  return slash < 0 ? '' : relative.slice(0, slash);
}

/** FASTA 60 列折行（新建序列写入真实文件用） */
function wrapFasta(sequence: string): string {
  return sequence.replace(/(.{60})/g, '$1\n').trim();
}

type ActionTarget =
  | { kind: 'file'; entry: RecentEntry; fromRecent?: boolean }
  | { kind: 'folder'; folder: Folder };

interface ImportInput {
  name: string;
  mime: string;
  bytes: Uint8Array;
  sourcePath?: string | null;
  sourceUri?: string | null;
}

/** 文件排序字段：名称 / 类型 / 修改时间 / 大小 */
type FileSortKey = 'name' | 'type' | 'mtime' | 'size';
type SortDir = 'asc' | 'desc';

const FILES_SORT_STORAGE_KEY = 'gp.filesSort.v1';
const SORT_KEYS: readonly FileSortKey[] = ['name', 'type', 'mtime', 'size'];
const DEFAULT_FILE_SORT: { key: FileSortKey; dir: SortDir } = { key: 'mtime', dir: 'desc' };

function loadFileSort(): { key: FileSortKey; dir: SortDir } {
  try {
    const raw = localStorage.getItem(FILES_SORT_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_FILE_SORT;
    }
    const parsed = JSON.parse(raw) as { key?: unknown; dir?: unknown };
    if (
      typeof parsed.key === 'string' &&
      SORT_KEYS.includes(parsed.key as FileSortKey) &&
      (parsed.dir === 'asc' || parsed.dir === 'desc')
    ) {
      return { key: parsed.key as FileSortKey, dir: parsed.dir };
    }
  } catch {
    // 偏好损坏时回退默认排序
  }
  return DEFAULT_FILE_SORT;
}

/** 文件扩展名（无扩展名归到空串，排在最后） */
function fileExtOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

function compareFileName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** 按当前排序规则比较两个文件条目 */
function compareFileEntries(a: RecentEntry, b: RecentEntry, key: FileSortKey): number {
  if (key === 'name') {
    return compareFileName(a.name, b.name);
  }
  if (key === 'type') {
    const byExt = compareFileName(fileExtOf(a.name), fileExtOf(b.name));
    return byExt !== 0 ? byExt : compareFileName(a.name, b.name);
  }
  if (key === 'size') {
    return (a.byteSize ?? 0) - (b.byteSize ?? 0);
  }
  return (a.updatedAt ?? a.lastOpenedAt) - (b.updatedAt ?? b.lastOpenedAt);
}

/** 文件页 */
export function FilesPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  // 用 useCallback 固定引用：否则每次渲染都是新函数，磁盘同步 effect 会被反复触发
  const T = useCallback(
    (key: string, zh: string, en: string): string => gpT(key, zh, en),
    [],
  );
  useUiStore((state) => state.language);

  const recent = useDocStore((state) => state.recent);
  const importBytes = useDocStore((state) => state.importBytes);
  const open = useDocStore((state) => state.open);
  const rename = useDocStore((state) => state.rename);
  const remove = useDocStore((state) => state.remove);
  const duplicateDoc = useDocStore((state) => state.duplicateDoc);
  const createSequenceDoc = useDocStore((state) => state.createSequenceDoc);

  const folders = useFolderStore((state) => state.folders);
  const placements = useFolderStore((state) => state.placements);
  const currentFolderId = useFolderStore((state) => state.currentFolderId);
  const clipboard = useFolderStore((state) => state.clipboard);
  const createFolder = useFolderStore((state) => state.createFolder);
  const renameFolder = useFolderStore((state) => state.renameFolder);
  const deleteFolderTree = useFolderStore((state) => state.deleteFolderTree);
  const moveFolder = useFolderStore((state) => state.moveFolder);
  const setCurrentFolder = useFolderStore((state) => state.setCurrentFolder);
  const assignFile = useFolderStore((state) => state.assignFile);
  const removeFile = useFolderStore((state) => state.removeFile);
  const setClipboard = useFolderStore((state) => state.setClipboard);

  const setTab = useUiStore((state) => state.setTab);
  const activeTab = useUiStore((state) => state.tab);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);

  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [importAsk, setImportAsk] = useState<{
    step: 'target' | 'delete';
    items: ImportInput[];
    copied: Array<{ name: string; sourceUri: string; sourcePath: string | null; size: number }>;
  } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  /** 文件列表排序（本地持久化，默认按修改时间从新到旧） */
  const [fileSort, setFileSort] = useState(loadFileSort);
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null);
  /** 手动刷新计数：+1 触发一次磁盘重扫 */
  const [refreshTick, setRefreshTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  /** 'recent' = 最近打开（默认）；'all' = Download/GenePocket 全部文件 */
  const [view, setView] = useState<'recent' | 'all'>('recent');

  // 首页不显示搜索等操作，回到首页时收起搜索
  useEffect(() => {
    if (view === 'recent') {
      setSearchOpen(false);
      setQuery('');
    }
  }, [view]);
  const [addOpen, setAddOpen] = useState(false);
  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<ActionTarget | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderDraft, setNewFolderDraft] = useState('');
  const [newSeqOpen, setNewSeqOpen] = useState(false);
  const [newSeqName, setNewSeqName] = useState(() => T('files.newSeq.defaultName', '未命名序列', 'Untitled sequence'));
  const [newSeqText, setNewSeqText] = useState('');
  const [newSeqCircular, setNewSeqCircular] = useState(false);
  /** 文件长按多选：选中模式 + 选中 docId 列表 */
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  /** 长按计时器（文件行，500ms 进入多选） */
  const pressTimerRef = useRef(0);
  const pressLongFiredRef = useRef(false);
  /** 按下位置：移动超过 10px 视为滚动，取消长按 */
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);
  const currentFolders = useMemo(
    () => folders.filter((f) => f.parentId === currentFolderId).sort((a, b) => a.name.localeCompare(b.name)),
    [folders, currentFolderId],
  );
  const allFiles = useMemo(
    () =>
      recent.map((entry) => ({
        entry,
        folderId: placements[entry.docId]?.folderId ?? null,
        sourcePath: placements[entry.docId]?.sourcePath ?? null,
      })),
    [recent, placements],
  );
  const currentFiles = useMemo(() => {
    const factor = fileSort.dir === 'asc' ? 1 : -1;
    return allFiles
      .filter((item) => item.folderId === currentFolderId)
      .sort((a, b) => factor * compareFileEntries(a.entry, b.entry, fileSort.key));
  }, [allFiles, currentFolderId, fileSort]);
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const factor = fileSort.dir === 'asc' ? 1 : -1;
    const list =
      q.length === 0 ? allFiles : allFiles.filter((item) => item.entry.name.toLowerCase().includes(q));
    return [...list].sort((a, b) => factor * compareFileEntries(a.entry, b.entry, fileSort.key));
  }, [allFiles, query, fileSort]);

  /** 最近打开的 20 个文件（同名同大小的重复导入只保留最新一条） */
  const recentFiles = useMemo(() => {
    const seen = new Set<string>();
    const unique: typeof allFiles = [];
    for (const item of allFiles) {
      const key = `${item.entry.name}|${item.entry.seqLength}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      unique.push(item);
      if (unique.length >= 20) {
        break;
      }
    }
    return unique;
  }, [allFiles]);

  // 排序偏好写回本地，重启后保持
  useEffect(() => {
    try {
      localStorage.setItem(FILES_SORT_STORAGE_KEY, JSON.stringify(fileSort));
    } catch {
      // 存储不可用时只在本次会话内生效
    }
  }, [fileSort]);

  const sortLabel = (key: FileSortKey): string => {
    if (key === 'name') {
      return T('files.sort.name', '名称', 'Name');
    }
    if (key === 'type') {
      return T('files.sort.type', '类型', 'Type');
    }
    if (key === 'size') {
      return T('files.sort.size', '大小', 'Size');
    }
    return T('files.sort.mtime', '修改时间', 'Modified');
  };

  /** 当前选中的文件（按 recent 顺序，过滤已被删除的 id） */
  const selectedEntries = useMemo(
    () => recent.filter((entry) => selectedDocIds.includes(entry.docId)),
    [recent, selectedDocIds],
  );

  const exitSelection = (): void => {
    setSelectionMode(false);
    setSelectedDocIds([]);
  };

  const beginSelect = (docId: string): void => {
    setSelectionMode(true);
    setSelectedDocIds((prev) => (prev.includes(docId) ? prev : [docId]));
  };

  const toggleSelected = (docId: string): void => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  // 切换文件夹时退出多选，避免选中项与当前目录错位
  useEffect(() => {
    setSelectionMode(false);
    setSelectedDocIds([]);
  }, [currentFolderId]);

  // 多选模式下接管 Android 返回键：先退出多选，而不是退出应用
  useEffect(() => {
    if (!selectionMode) {
      return undefined;
    }
    useUiStore.getState().setBackAction(() => {
      setSelectionMode(false);
      setSelectedDocIds([]);
      return true;
    });
    return () => {
      useUiStore.getState().setBackAction(null);
    };
  }, [selectionMode]);

  const ancestors = useMemo(() => {
    const out: Folder[] = [];
    let cursor = currentFolderId === null ? undefined : folderMap.get(currentFolderId);
    let guard = 0;
    while (cursor !== undefined && guard < 100) {
      out.unshift(cursor);
      cursor = cursor.parentId === null ? undefined : folderMap.get(cursor.parentId);
      guard += 1;
    }
    return out;
  }, [currentFolderId, folderMap]);

  /**
   * 确保 Download/GenePocket 根目录（零权限 SAF）：
   * 1) 已选择过 → 直接复用；
   * 2) 首次或授权失效 → 打开系统选择器，用户选 Download 后自动创建/复用 GenePocket；
   * 3) Web 端直接跳过。
   */
  const ensurePublicFolder = async (): Promise<{ path: string; uri: string } | null> => {
    // Web 端没有真实文件系统：直接视为就绪（写文件是 no-op）
    if (!isNativeFileTools()) {
      return { path: GENEPOCKET_ROOT, uri: '' };
    }
    const existing = await getStorageRoot();
    if (existing !== null) {
      return existing;
    }
    showToast({
      message: T(
        'files.public.pickDownload',
        '请在系统窗口中选择「Download」文件夹本身，不要进入 GenePocket（这样导入后才有权限删除微信等目录里的原文件）',
        'Choose the Download folder itself, not GenePocket (this is required to delete imported originals in WeChat folders)',
      ),
    });
    const result = await selectStorageRoot();
    if (result.ok) {
      showToast({
        message: T(
          'files.public.ready',
          `已就绪：${result.path ?? GENEPOCKET_ROOT}`,
          `Ready: ${result.path ?? GENEPOCKET_ROOT}`,
        ),
      });
      return { path: result.path ?? GENEPOCKET_ROOT, uri: '' };
    }
    if (result.reason === 'cancelled') {
      showToast({
        message: T(
          'files.public.cancelled',
          '已取消：文件仅保存在应用内，稍后可在文件页重新授权',
          'Cancelled: file kept inside the app only',
        ),
      });
    } else {
      showToast({
        message: T(
          'files.public.failed',
          '未能获取 Download 文件夹授权，文件仅保存在应用内',
          'Could not get the Download folder; file kept inside the app',
        ),
      });
    }
    return null;
  };

  /** 复制到当前文件夹（GenePocket 真实目录），返回真实路径 */
  const copyIntoGenePocket = async (
    item: ImportInput,
    docName: string,
    folderId: string | null,
  ): Promise<string | null> => {
    if (!isNativeFileTools()) {
      return null;
    }
    const folder = await ensurePublicFolder();
    if (folder === null) {
      return null;
    }
    const relativeDir = folderRelativePath(folders, folderId);
    // 目标位置已有同名且内容一致的文件 → 直接复用，不再多生成一份「xxx (2).gb」
    const copied = await ensurePublicFile(docName, item.bytes, item.mime, relativeDir);
    if (!copied.ok) {
      showToast({
        message: T('files.public.copyFailed', '复制到 GenePocket 文件夹失败', 'Copy to GenePocket folder failed'),
      });
      return null;
    }
    return copied.path ?? folder.path;
  };

  // 每次切回文件页都重新扫一遍磁盘
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    if (prevTabRef.current === activeTab) {
      return;
    }
    prevTabRef.current = activeTab;
    if (activeTab === 'files') {
      setRefreshTick((value) => value + 1);
    }
  }, [activeTab]);

  // 当前文件夹在磁盘上必须真实存在（老版本创建的虚拟文件夹也会被补建）
  useEffect(() => {
    if (!isNativeFileTools()) {
      return;
    }
    void ensureRealDir(folderRealPath(folders, currentFolderId));
  }, [currentFolderId, folders]);

  /**
   * 与磁盘完全对齐（进入文件页、回到前台、点右上角刷新时执行）：
   * ① 文档已不存在的孤儿登记 → 清掉；
   * ② 磁盘上已删除 / 改名 / 移动的文件 → 应用内记录同步删除；
   * ③ 已登记文件 → 文件夹归位、名称改回磁盘原名（修复历史的 (2) 后缀）；
   * ④ 磁盘新增文件 → 按磁盘原名登记（不复制、不改写）；
   * ⑤ 同一磁盘文件被重复登记 → 只保留一条。
   */
  useEffect(() => {
    if (!isNativeFileTools()) {
      return undefined;
    }
    let alive = true;
    let running = false;
    const sync = async (): Promise<void> => {
      if (running) {
        return;
      }
      running = true;
      setSyncing(true);
      try {
        const root = await getStorageRoot();
        if (root === null || !alive) {
          // 未授权 Download（用户没选过根目录）：静默跳过，不弹系统选择器
          return;
        }
        const entries = await listGenePocketFiles();
        if (entries === null || !alive) {
          return;
        }
        // 磁盘上可识别的序列文件：相对路径 → 条目
        const disk = new Map<string, { name: string; relative: string }>();
        for (const item of entries) {
          const dot = item.name.lastIndexOf('.');
          if (dot <= 0) {
            continue;
          }
          if (!SUPPORTED_EXTENSIONS.includes(item.name.slice(dot).toLowerCase())) {
            continue;
          }
          disk.set(item.relative, item);
        }
        // ① 文档已被删除 / 淘汰，但文件夹里仍留着登记 → 先清掉
        const liveDocs = new Set(useDocStore.getState().recent.map((entry) => entry.docId));
        for (const docId of Object.keys(useFolderStore.getState().placements)) {
          if (!liveDocs.has(docId)) {
            useFolderStore.getState().removeFile(docId);
          }
        }
        // ② 磁盘已不存在 / 同一文件重复登记：删除多余记录
        let removed = 0;
        let renamed = 0;
        const docIdByRel = new Map<string, string>();
        for (const [docId, placement] of Object.entries(useFolderStore.getState().placements)) {
          const sourcePath = placement.sourcePath ?? null;
          if (sourcePath === null) {
            continue;
          }
          const rel = toRelativePath(sourcePath);
          if (rel === null) {
            continue;
          }
          if (!disk.has(rel) || docIdByRel.has(rel)) {
            await useDocStore.getState().remove(docId);
            useFolderStore.getState().removeFile(docId);
            removed += 1;
            continue;
          }
          docIdByRel.set(rel, docId);
        }
        // ② 文件夹树对齐磁盘：磁盘上有、应用内没有的目录 → 补建（多级）
        const diskDirs = new Set<string>();
        for (const item of entries) {
          const relDir = dirOf(item.relative);
          if (relDir === '') {
            continue;
          }
          const parts = relDir.split('/');
          for (let i = 1; i <= parts.length; i += 1) {
            diskDirs.add(parts.slice(0, i).join('/'));
          }
        }
        const folderIdByRel = new Map<string, string>();
        for (const folder of useFolderStore.getState().folders) {
          folderIdByRel.set(folderRelativePath(useFolderStore.getState().folders, folder.id), folder.id);
        }
        const createdDirs = [...diskDirs]
          .filter((rel) => !folderIdByRel.has(rel))
          .sort((a, b) => a.split('/').length - b.split('/').length);
        for (const rel of createdDirs) {
          const parentRel = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
          const name = rel.slice(rel.lastIndexOf('/') + 1);
          const parentId = parentRel === '' ? null : folderIdByRel.get(parentRel) ?? null;
          const created = useFolderStore.getState().createFolder(name, parentId);
          folderIdByRel.set(rel, created.id);
        }
        // ③ 已登记文件：文件夹归位 + 名称改回磁盘原名
        const folderIdOfRel = (rel: string): string | null => {
          const relDir = dirOf(rel);
          return relDir === '' ? null : folderIdByRel.get(relDir) ?? null;
        };
        for (const [rel, docId] of docIdByRel) {
          const item = disk.get(rel);
          if (item === undefined) {
            continue;
          }
          const folderId = folderIdOfRel(rel);
          const absolute = `${GENEPOCKET_ROOT}/${rel}`;
          const placement = useFolderStore.getState().placements[docId];
          if (
            placement === undefined ||
            placement.folderId !== folderId ||
            placement.sourcePath !== absolute
          ) {
            useFolderStore.getState().assignFile(docId, folderId, { sourcePath: absolute });
          }
          const entry = useDocStore.getState().recent.find((candidate) => candidate.docId === docId);
          if (entry !== undefined && entry.name !== item.name) {
            await useDocStore.getState().syncName(docId, item.name);
            renamed += 1;
          }
        }
        // ④ 磁盘新增的文件：按磁盘原名登记（只读，不复制）
        // 已移入回收站的文件仍留在磁盘上（10 天内可恢复）：
        // 必须跳过，否则删除后被当成「磁盘新增」重新登记，形成删不掉的循环
        const trashedPaths = new Set(
          useTrashStore
            .getState()
            .items.map((item) => item.realPath ?? null)
            .filter((path): path is string => path !== null),
        );
        let imported = 0;
        for (const [rel, item] of disk) {
          if (docIdByRel.has(rel)) {
            continue;
          }
          const absolute = `${GENEPOCKET_ROOT}/${rel}`;
          if (trashedPaths.has(absolute)) {
            continue;
          }
          const folderId = folderIdOfRel(rel);
          // 应用内已有同名且没登记真实路径的文件 → 直接认领，不重复导入
          const existing = useDocStore.getState().recent.find((entry) => {
            const placement = useFolderStore.getState().placements[entry.docId];
            return entry.name === item.name && (placement === undefined || placement.sourcePath === null);
          });
          if (existing !== undefined) {
            useFolderStore.getState().assignFile(existing.docId, folderId, { sourcePath: absolute });
            docIdByRel.set(rel, existing.docId);
            continue;
          }
          const bytes = await readGenePocketFile(rel);
          if (bytes === null || !alive) {
            continue;
          }
          // exactName：文件页镜像磁盘，名称不加 (2)
          const outcome = await importBytes(bytes, item.name, '', undefined, true);
          if (outcome.kind !== 'doc') {
            continue;
          }
          useFolderStore.getState().assignFile(outcome.doc.id, folderId, { sourcePath: absolute });
          docIdByRel.set(rel, outcome.doc.id);
          imported += 1;
        }
        // ④ 磁盘上已不存在的空文件夹：移除应用内记录（当前目录及其祖先除外）
        const keep = new Set<string>();
        let cursor: string | null = currentFolderId;
        for (let guard = 0; cursor !== null && guard < 100; guard += 1) {
          keep.add(cursor);
          cursor = useFolderStore.getState().folders.find((folder) => folder.id === cursor)?.parentId ?? null;
        }
        const live = useFolderStore.getState();
        const usedParents = new Set<string | null>(live.folders.map((folder) => folder.parentId));
        const usedByFiles = new Set<string | null>(
          Object.values(live.placements).map((placement) => placement.folderId),
        );
        const emptyLeaves = live.folders.filter(
          (folder) =>
            !usedParents.has(folder.id) && !usedByFiles.has(folder.id) && !keep.has(folder.id),
        );
        for (const folder of emptyLeaves) {
          const snapshot = useFolderStore.getState();
          const exists = snapshot.folders.some((candidate) => candidate.id === folder.id);
          if (!exists) {
            continue;
          }
          const rel = folderRelativePath(snapshot.folders, folder.id);
          if (rel === '') {
            continue;
          }
          if (await realPathExists(`${GENEPOCKET_ROOT}/${rel}`)) {
            continue;
          }
          if (!alive) {
            return;
          }
          useFolderStore.getState().deleteFolderTree(folder.id);
        }
        if (!alive) {
          return;
        }
        if (removed > 0) {
          showToast({
            message: T(
              'files.autoScan.removed',
              `已同步磁盘删除：移除了 ${removed} 个文件记录`,
              `Synced with disk: removed ${removed} missing file(s)`,
            ),
          });
        }
        if (imported > 0) {
          showToast({
            message: T(
              'files.autoScan.imported',
              `已自动识别 GenePocket 中的 ${imported} 个序列文件`,
              `Found ${imported} sequence file(s) in GenePocket and marked as imported`,
            ),
          });
        }
        if (renamed > 0) {
          showToast({
            message: T(
              'files.autoScan.renamed',
              `已按磁盘文件名更新 ${renamed} 个文件的名称`,
              `Renamed ${renamed} file(s) to match the file names on disk`,
            ),
          });
        }
      } finally {
        running = false;
        if (alive) {
          setSyncing(false);
        }
      }
    };
    void sync();
    const listener = CapacitorApp.addListener('appStateChange', (change) => {
      if (change.isActive) {
        void sync();
      }
    });
    return () => {
      alive = false;
      void listener.then((handle) => handle.remove());
    };
  }, [importBytes, showToast, currentFolderId, refreshTick]);

  /** 仅写入应用内（网页端 / 用户选择「仅保存在应用内」） */
  const importMany = async (items: ImportInput[]): Promise<void> => {
    if (items.length === 0) {
      return;
    }
    setImporting(true);
    const copied: Array<{ name: string; sourceUri: string; sourcePath: string | null; size: number }> = [];
    try {
      for (const item of items) {
        const outcome = await importBytes(item.bytes, item.name, item.mime);
        if (outcome.kind === 'doc') {
          assignFile(outcome.doc.id, currentFolderId, {
            sourcePath: null,
            sourceUri: item.sourceUri ?? null,
          });
          showToast({ message: t('toast.imported', { name: outcome.doc.name }) });
        } else if (outcome.kind === 'error') {
          showToast({ message: t(`err.parse.${outcome.code}`) });
        }
      }
    } finally {
      setImporting(false);
      if (inputRef.current !== null) {
        inputRef.current.value = '';
      }
      // 文件选择器返回后强制刷新视口，避免底部留下空白
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
    }
    if (copied.length > 0) {
      // 先留在文件页询问是否删除源文件，回答后再跳转序列页（切换 Tab 会卸载本页，弹窗会丢）
      setImportAsk({ step: 'delete', items: [], copied });
    } else {
      setTab('seq');
    }
  };

  /** 两步导入：① 是否复制到 GenePocket ② 是否删除原位置文件 */
  const importIntoGenePocket = async (items: ImportInput[]): Promise<void> => {
    setImporting(true);
    const copied: Array<{ name: string; sourceUri: string; sourcePath: string | null; size: number }> = [];
    try {
      for (const item of items) {
        // 源文件本来就在 Download/GenePocket：直接登记真实路径，不再复制一份
        const sourcePath = item.sourcePath ?? null;
        const sourceRelative = sourcePath === null ? null : toRelativePath(sourcePath);
        if (sourcePath !== null && sourceRelative !== null) {
          const state = useFolderStore.getState();
          const known = Object.values(state.placements).some(
            (placement) => placement.sourcePath === sourcePath,
          );
          if (known) {
            showToast({
              message: T(
                'files.import.already',
                '该文件已在文件页中，未重复导入',
                'This file is already in the library',
              ),
            });
            continue;
          }
          // 应用内已有同名且未绑定真实路径的文件 → 认领，不重复导入
          const claimed = useDocStore
            .getState()
            .recent.find((entry) => {
              const placement = state.placements[entry.docId];
              return entry.name === item.name && (placement?.sourcePath ?? null) === null;
            });
          if (claimed !== undefined) {
            state.assignFile(claimed.docId, currentFolderId, {
              sourcePath,
              sourceUri: null,
            });
            showToast({ message: t('toast.imported', { name: claimed.name }) });
            continue;
          }
          const direct = await importBytes(item.bytes, item.name, item.mime);
          if (direct.kind === 'doc') {
            state.assignFile(direct.doc.id, currentFolderId, {
              sourcePath,
              sourceUri: null,
            });
            showToast({ message: t('toast.imported', { name: direct.doc.name }) });
          } else if (direct.kind === 'error') {
            showToast({ message: t(`err.parse.${direct.code}`) });
          }
          continue;
        }
        const outcome = await importBytes(item.bytes, item.name, item.mime);
        if (outcome.kind !== 'doc') {
          if (outcome.kind === 'error') {
            showToast({ message: t(`err.parse.${outcome.code}`) });
          }
          continue;
        }
        assignFile(outcome.doc.id, currentFolderId, {
          sourcePath: null,
          sourceUri: item.sourceUri ?? null,
        });
        const realPath = await copyIntoGenePocket(item, outcome.doc.name, currentFolderId);
        if (realPath !== null) {
          assignFile(outcome.doc.id, currentFolderId, { sourcePath: realPath, sourceUri: null });
          if (item.sourceUri !== undefined && item.sourceUri !== null && item.sourceUri.length > 0) {
            copied.push({
              // 必须是「源文件名」：应用内文档名可能被去重/改写，原生按名称搜索会失败
              name: item.name,
              sourceUri: item.sourceUri,
              sourcePath: item.sourcePath ?? null,
              size: item.bytes.length,
            });
          }
        }
        showToast({ message: t('toast.imported', { name: outcome.doc.name }) });
      }
    } finally {
      setImporting(false);
      if (inputRef.current !== null) {
        inputRef.current.value = '';
      }
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
    }
    if (copied.length > 0) {
      // 先留在文件页询问是否删除源文件，回答后再跳转序列页（切换 Tab 会卸载本页，弹窗会丢）
      setImportAsk({ step: 'delete', items: [], copied });
    } else {
      setTab('seq');
    }
  };

  const pickFile = async (): Promise<void> => {
    setAddOpen(false);
    const native = await pickNativeFiles();
    if (native === null) {
      inputRef.current?.click();
      return;
    }
    if (native.length === 0) {
      return;
    }
    const items = native.map((file) => ({
      name: file.name,
      mime: file.mime,
      bytes: pickedFileBytes(file),
      // 只有能解析成真实绝对路径时才记录；media provider 常返回 content://
      sourcePath: file.displayPath.startsWith('/') ? file.displayPath : null,
      sourceUri: file.uri,
    }));
    // 已经位于 Download/GenePocket 的文件不需要再选「复制到 GenePocket」，直接登记
    if (items.every((item) => item.sourcePath != null && toRelativePath(item.sourcePath) !== null)) {
      void importIntoGenePocket(items);
      return;
    }
    // OPPO 等真机：先问是否复制到 Download/GenePocket
    setImportAsk({ step: 'target', items, copied: [] });
  };

  const handleFiles = async (fileList: FileList | null): Promise<void> => {
    if (fileList === null || fileList.length === 0) {
      return;
    }
    const items: ImportInput[] = [];
    for (const file of Array.from(fileList)) {
      items.push({
        name: file.name,
        mime: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
        sourcePath: null,
        sourceUri: null,
      });
    }
    await importMany(items);
  };

  const handleOpen = async (docId: string): Promise<void> => {
    await open(docId);
    setTab('seq');
  };

  const handleShare = async (docId: string): Promise<void> => {
    await open(docId);
    const doc = useDocStore.getState().current;
    if (doc === null) {
      return;
    }
    try {
      const { settings } = useUiStore.getState();
      const result = await exportAndShare(doc, 'genbank', {
        lineWidth: settings.exportLineWidth,
        baseCase: settings.seqView.baseCase,
      });
      showToast({ message: t('toast.exported', { name: result.fileName }) });
    } catch (err) {
      console.error('[gp:FilesPage] share failed', err);
      showToast({ message: t('err.share.failed') });
    }
  };

  /** 批量复制 / 剪切：写入多文件剪贴板，进入目标文件夹后粘贴 */
  const handleBatchClipboard = (mode: 'copy' | 'cut'): void => {
    if (selectedEntries.length === 0) {
      return;
    }
    setClipboard({
      kind: 'files',
      id: selectedEntries[0].docId,
      mode,
      name: T(
        'files.batch.label',
        `${selectedEntries.length} 个文件`,
        `${selectedEntries.length} file(s)`,
      ),
      files: selectedEntries.map((entry) => ({ id: entry.docId, name: entry.name })),
    });
    const count = selectedEntries.length;
    exitSelection();
    showToast({
      message: T(
        'files.batch.clipboard',
        `已${mode === 'copy' ? '复制' : '剪切'} ${count} 个文件，请进入目标文件夹粘贴`,
        `${mode === 'copy' ? 'Copied' : 'Cut'} ${count} file(s); paste in the target folder`,
      ),
    });
  };

  /** 批量删除：逐个移入回收站（真实文件保留 10 天） */
  const handleBatchDelete = (): void => {
    if (selectedEntries.length === 0) {
      return;
    }
    const count = selectedEntries.length;
    openConfirm({
      title: T('files.batch.deleteTitle', '批量删除', 'Delete selected'),
      body: T(
        'files.batch.deleteBody',
        `将删除选中的 ${count} 个文件并移入回收站（10 天内可恢复）。`,
        `Delete ${count} selected file(s) and move them to Trash (restorable for 10 days).`,
      ),
      confirmLabel: t('common.delete'),
      destructive: true,
      onConfirm: () => {
        void (async () => {
          for (const entry of selectedEntries) {
            const placement = placements[entry.docId];
            const path = placement?.sourcePath ?? '';
            const realPath = path.startsWith(GENEPOCKET_ROOT) ? path : null;
            await useTrashStore.getState().addFile(
              entry.docId,
              entry.name,
              folderNamePath(folders, placement?.folderId ?? null),
              realPath,
            );
            await remove(entry.docId);
            removeFile(entry.docId);
          }
          exitSelection();
          showToast({
            message: T(
              'files.batch.deleted',
              `${count} 个文件已移入回收站`,
              `${count} file(s) moved to Trash`,
            ),
          });
        })();
      },
    });
  };

  /** 仅保存在应用内的文件：手动复制到当前 GenePocket 文件夹 */
  const handleImportToGenePocket = async (entry: RecentEntry): Promise<void> => {
    const doc = await loadDocument(entry.docId);
    if (doc === null) {
      showToast({ message: t('err.parse.corrupt') });
      return;
    }
    const folder = await ensurePublicFolder();
    if (folder === null) {
      showToast({ message: T('files.public.failed', '未能获取 Download 文件夹授权', 'Could not get the Download folder') });
      return;
    }
    const text = serializeGenBank(doc);
    const bytes = new TextEncoder().encode(text);
    const fileName = /\.[a-z0-9]+$/i.test(entry.name) ? entry.name : `${entry.name}.gb`;
    const relativeDir = folderRelativePath(folders, currentFolderId);
    const res = await copyToPublicFolder(fileName, bytes, 'text/plain', relativeDir);
    if (!res.ok) {
      showToast({ message: T('files.public.copyFailed', '复制到 GenePocket 文件夹失败', 'Copy to GenePocket folder failed') });
      return;
    }
    assignFile(entry.docId, currentFolderId, { sourcePath: res.path ?? folder.path, sourceUri: null });
    showToast({
      message: T('files.import.done', `已导入 ${res.path ?? folder.path}`, `Imported to ${res.path ?? folder.path}`),
    });
  };

  const handleDeleteFile = (entry: RecentEntry): void => {
    openConfirm({
      title: t('files.delete.title'),
      body: t('files.delete.trashBody', { name: entry.name }),
      confirmLabel: t('common.delete'),
      destructive: true,
      onConfirm: () => {
        void (async () => {
          const placement = placements[entry.docId];
          const path = placement?.sourcePath ?? '';
          const realPath = path.startsWith(GENEPOCKET_ROOT) ? path : null;
          // 先放进回收站（保留序列 10 天），再移除文件库记录；
          // Download/GenePocket 里的真实文件会搬到 Android/data/<包名>/files/trash/…
          // （按日期/时间分子目录），源目录不再留旧文件，避免下次更新同名文件冲突
          await useTrashStore.getState().addFile(
            entry.docId,
            entry.name,
            folderNamePath(folders, placement?.folderId ?? null),
            realPath,
          );
          await remove(entry.docId);
          removeFile(entry.docId);
          showToast({
            message: T(
              'files.trash.moved',
              '已移入回收站，10 天内可在「设置 → 回收站」恢复',
              'Moved to Trash; restore within 10 days in Settings → Trash',
            ),
          });
        })();
      },
    });
  };

  const handleDeleteFolder = (folder: Folder): void => {
    const ids = folderSubtree(folders, folder.id);
    const files = allFiles.filter((item) => item.folderId !== null && ids.includes(item.folderId));
    openConfirm({
      title: T('files.folder.deleteTitle', '删除文件夹', 'Delete folder'),
      body: T(
        'files.folder.deleteBody',
        `删除「${folder.name}」及其中的 ${files.length} 个文件？文件夹会一起进入回收站，10 天内可恢复。`,
        `Delete “${folder.name}” and ${files.length} file(s) inside? The folder goes to Trash and can be restored within 10 days.`,
      ),
      confirmLabel: t('common.delete'),
      destructive: true,
      onConfirm: () => {
        void (async () => {
          const trash = useTrashStore.getState();
          // 1) 文件夹条目树：被删文件夹挂根级，后代文件夹按层级挂到父条目
          const folderTrashIds = new Map<string, string>();
          const orderedFolders = ids
            .map((id) => folders.find((candidate) => candidate.id === id))
            .filter((candidate): candidate is Folder => candidate !== undefined)
            .sort(
              (a, b) => folderNamePath(folders, a.id).length - folderNamePath(folders, b.id).length,
            );
          for (const current of orderedFolders) {
            const parentTrashId =
              current.parentId !== null ? folderTrashIds.get(current.parentId) ?? null : null;
            const trashId = await trash.addFolder(
              current.name,
              folderNamePath(folders, current.parentId),
              folderRealPath(folders, current.id),
              parentTrashId,
            );
            folderTrashIds.set(current.id, trashId);
          }
          // 2) 文件条目：挂到所在文件夹条目下，restorePath 保留完整层级
          for (const item of files) {
            const placement = placements[item.entry.docId];
            const path = placement?.sourcePath ?? '';
            await trash.addFile(
              item.entry.docId,
              item.entry.name,
              folderNamePath(folders, placement?.folderId ?? null),
              path.startsWith(GENEPOCKET_ROOT) ? path : null,
              placement?.folderId != null ? folderTrashIds.get(placement.folderId) ?? null : null,
            );
          }
          for (const item of files) {
            await remove(item.entry.docId);
            removeFile(item.entry.docId);
          }
          deleteFolderTree(folder.id);
          showToast({
            message: T(
              'files.trash.movedFolder',
              '文件夹已移入回收站（含其中的文件，10 天内可恢复）',
              'Folder moved to Trash with its files (restorable for 10 days)',
            ),
          });
        })();
      },
    });
  };

  const copyFolderRecursive = async (
    sourceId: string,
    parentId: string | null,
    parentRealPath?: string,
  ): Promise<void> => {
    const source = folderMap.get(sourceId);
    if (source === undefined) {
      return;
    }
    const parentReal = parentRealPath ?? folderRealPath(folders, parentId);
    const copy = createFolder(
      T('files.folder.copyName', `${source.name} 副本`, `${source.name} copy`),
      parentId,
    );
    const copyReal = `${parentReal}/${copy.name}`;
    await ensureRealDir(copyReal);
    const files = allFiles.filter((item) => item.folderId === sourceId);
    for (const item of files) {
      const duplicated = await duplicateDoc(item.entry.docId);
      if (duplicated !== null) {
        const srcPath = placements[item.entry.docId]?.sourcePath ?? '';
        if (srcPath.startsWith(GENEPOCKET_ROOT)) {
          const dst = `${copyReal}/${duplicated.name}`;
          const copiedPath = await copyRealPath(srcPath, dst);
          assignFile(
            duplicated.id,
            copy.id,
            copiedPath !== null ? { sourcePath: copiedPath } : undefined,
          );
        } else {
          assignFile(duplicated.id, copy.id);
        }
      }
    }
    const children = folders.filter((folder) => folder.parentId === sourceId);
    for (const child of children) {
      await copyFolderRecursive(child.id, copy.id, copyReal);
    }
  };

  /** 粘贴单个文件（copy = 复制文档 + 真实文件；cut = 改归属 + 移动真实文件） */
  const pasteOneFile = async (
    docId: string,
    name: string,
    mode: 'copy' | 'cut',
    targetReal: string,
  ): Promise<void> => {
    const srcPath = placements[docId]?.sourcePath ?? '';
    if (mode === 'copy') {
      const duplicated = await duplicateDoc(docId);
      if (duplicated !== null) {
        let nextPath: string | undefined;
        if (srcPath.startsWith(GENEPOCKET_ROOT)) {
          const dst = `${targetReal}/${duplicated.name}`;
          const copiedPath = await copyRealPath(srcPath, dst);
          if (copiedPath !== null) {
            nextPath = copiedPath;
          }
        }
        assignFile(duplicated.id, currentFolderId, nextPath !== undefined ? { sourcePath: nextPath } : undefined);
      }
      return;
    }
    let nextPath: string | undefined;
    if (srcPath.startsWith(GENEPOCKET_ROOT)) {
      const dst = `${targetReal}/${name}`;
      const movedPath = await renameRealPath(srcPath, dst);
      if (movedPath === null && isNativeFileTools()) {
        showToast({ message: T('files.moveFailed', '移动真实文件失败', 'Could not move the file') });
        return;
      }
      nextPath = movedPath ?? dst;
    }
    assignFile(docId, currentFolderId, nextPath !== undefined ? { sourcePath: nextPath } : undefined);
  };

  const handlePaste = async (): Promise<void> => {
    if (clipboard === null) {
      return;
    }
    const targetReal = folderRealPath(folders, currentFolderId);
    await ensureRealDir(targetReal);
    if (clipboard.kind === 'file') {
      await pasteOneFile(clipboard.id, clipboard.name, clipboard.mode, targetReal);
    } else if (clipboard.kind === 'files') {
      // 批量复制 / 剪切：逐个处理
      for (const file of clipboard.files ?? []) {
        await pasteOneFile(file.id, file.name, clipboard.mode, targetReal);
      }
    } else if (clipboard.mode === 'copy') {
      await copyFolderRecursive(clipboard.id, currentFolderId, targetReal);
    } else {
      if (currentFolderId !== null && folderSubtree(folders, clipboard.id).includes(currentFolderId)) {
        showToast({
          message: T('files.folder.moveInvalid', '不能把文件夹移动到它自己或子文件夹中', 'Cannot move a folder into itself or its child'),
        });
        return;
      }
      const oldReal = folderRealPath(folders, clipboard.id);
      const dst = `${targetReal}/${clipboard.name}`;
      const movedReal = await renameRealPath(oldReal, dst);
      if (movedReal === null && isNativeFileTools()) {
        showToast({ message: T('files.moveFailed', '移动真实文件夹失败', 'Could not move the folder') });
        return;
      }
      if (!moveFolder(clipboard.id, currentFolderId)) {
        showToast({
          message: T('files.folder.moveInvalid', '不能把文件夹移动到它自己或子文件夹中', 'Cannot move a folder into itself or its child'),
        });
        return;
      }
    }
    setClipboard(null);
    showToast({ message: T('files.pasted', '已粘贴', 'Pasted') });
  };

  const createNewFolder = (): void => {
    const name = newFolderDraft.trim();
    if (name.length === 0) {
      return;
    }
    const folder = createFolder(name, currentFolderId);
    const realPath = `${folderRealPath(folders, currentFolderId)}/${folder.name}`;
    void (async () => {
      // 首次创建真实文件夹前先确保 Download/GenePocket 授权（零权限 SAF）
      const root = await ensurePublicFolder();
      if (root === null) {
        return;
      }
      const ok = await ensureRealDir(realPath);
      if (!ok) {
        showToast({ message: T('files.folder.createFailed', '创建真实文件夹失败', 'Could not create folder') });
      }
    })();
    setNewFolderDraft('');
    setNewFolderOpen(false);
    showToast({ message: T('files.folder.created', '文件夹已创建', 'Folder created') });
  };

  const createNewSequence = (): void => {
    void createSequenceDoc(newSeqName, newSeqText, newSeqCircular ? 'circular' : 'linear').then(
      async (doc) => {
        if (doc === null) {
          showToast({
            message: T('files.newSeq.empty', '请输入至少 1 个碱基', 'Enter at least 1 base'),
          });
          return;
        }
        const folderId = currentFolderId;
        assignFile(doc.id, folderId);
        // 新建序列同时写入真实文件 Download/GenePocket/<目录>/<名称>
        const realPath = `${folderRealPath(folders, folderId)}/${doc.name}`;
        const fasta = `>${doc.name.replace(/\.[^.]+$/, '')}\n${wrapFasta(doc.sequence)}\n`;
        const root = await ensurePublicFolder();
        if (root !== null) {
          const ok = await writeRealText(realPath, fasta);
          if (ok) {
            assignFile(doc.id, folderId, { sourcePath: realPath, sourceUri: null });
          } else {
            showToast({ message: T('files.newSeq.writeFailed', '写入 GenePocket 文件失败', 'Could not write file to GenePocket') });
          }
        }
        setNewSeqOpen(false);
        setNewSeqName(T('files.newSeq.defaultName', '未命名序列', 'Untitled sequence'));
        setNewSeqText('');
        setNewSeqCircular(false);
        showToast({ message: T('files.newSeq.created', '序列已创建', 'Sequence created') });
        setTab('seq');
      },
    );
  };

  const startRename = (target: ActionTarget): void => {
    setRenameTarget(target);
    setRenameDraft(target.kind === 'file' ? target.entry.name : target.folder.name);
  };

  const commitRename = async (): Promise<void> => {
    const target = renameTarget;
    setRenameTarget(null);
    const draft = renameDraft.trim();
    if (target === null || draft.length === 0) {
      return;
    }
    if (target.kind === 'file') {
      const placement = placements[target.entry.docId];
      const folderId = placement?.folderId ?? null;
      const oldPath = placement?.sourcePath ?? '';
      let nextPath: string | null = null;
      if (oldPath.startsWith(GENEPOCKET_ROOT)) {
        const dst = `${folderRealPath(folders, folderId)}/${draft}`;
        const movedPath = await renameRealPath(oldPath, dst);
        if (movedPath === null && isNativeFileTools()) {
          showToast({ message: T('files.rename.realFailed', '重命名真实文件失败', 'Could not rename the file') });
          return;
        }
        nextPath = movedPath ?? dst;
      }
      await rename(target.entry.docId, draft);
      if (nextPath !== null) {
        assignFile(target.entry.docId, folderId, { sourcePath: nextPath });
      }
      showToast({ message: t('toast.renamed') });
      return;
    }
    const oldPath = folderRealPath(folders, target.folder.id);
    const dst = `${folderRealPath(folders, target.folder.parentId)}/${draft}`;
    const movedReal = await renameRealPath(oldPath, dst);
    if (movedReal === null && isNativeFileTools()) {
      showToast({ message: T('files.rename.realFailed', '重命名真实文件夹失败', 'Could not rename the folder') });
      return;
    }
    renameFolder(target.folder.id, draft);
    showToast({ message: t('toast.renamed') });
  };

  const breadcrumb = (): JSX.Element => (
    <Box
      sx={{
        flex: '0 0 auto',
        display: 'flex',
        alignItems: 'center',
        gap: 0.25,
        px: 1.25,
        py: 0.75,
        overflowX: 'auto',
        borderBottom: `1px solid ${tokens.border}`,
        bgcolor: tokens.bg.surface,
      }}
    >
      <ButtonBase
        onClick={() => setView('recent')}
        sx={{ minHeight: 32, px: 0.75, borderRadius: '8px', gap: 0.5 }}
      >
        <HomeIcon sx={{ fontSize: 16, color: tokens.text.secondary }} />
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {T('files.home', '首页', 'Home')}
        </Typography>
      </ButtonBase>
      <ChevronRightIcon sx={{ fontSize: 14, color: tokens.text.secondary }} />
      <ButtonBase
        onClick={() => setCurrentFolder(null)}
        sx={{ minHeight: 32, px: 0.75, borderRadius: '8px', gap: 0.5 }}
      >
        <FolderIcon sx={{ fontSize: 16, color: tokens.text.secondary }} />
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          GenePocket
        </Typography>
      </ButtonBase>
      {ancestors.map((folder) => (
        <Box key={folder.id} sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          <ChevronRightIcon sx={{ fontSize: 14, color: tokens.text.secondary }} />
          <ButtonBase
            onClick={() => setCurrentFolder(folder.id)}
            sx={{ minHeight: 32, px: 0.75, borderRadius: '8px' }}
          >
            <Typography sx={{ fontSize: 12, color: tokens.text.primary, fontWeight: 600 }}>
              {folder.name}
            </Typography>
          </ButtonBase>
        </Box>
      ))}
    </Box>
  );

  const rowSx = {
    display: 'flex',
    alignItems: 'center',
    gap: 1,
    minHeight: 64,
    pl: 1.5,
    pr: 0.5,
    cursor: 'pointer',
    borderBottom: `1px solid ${tokens.border}`,
  } as const;

  const clearPressTimer = (): void => {
    if (pressTimerRef.current !== 0) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = 0;
    }
    pressStartRef.current = null;
  };

  const renderFileRow = (item: (typeof allFiles)[number], fromRecent = false): JSX.Element => {
    const { entry } = item;
    const selected = selectedDocIds.includes(entry.docId);
    return (
      <Box
        key={entry.docId}
        role="button"
        tabIndex={0}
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
            beginSelect(entry.docId);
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
          // Android WebView 长按会弹系统菜单：阻止并进入多选
          event.preventDefault();
          beginSelect(entry.docId);
        }}
        onClick={() => {
          // 长按刚触发过：忽略随后的 click
          if (pressLongFiredRef.current) {
            pressLongFiredRef.current = false;
            return;
          }
          if (selectionMode) {
            toggleSelected(entry.docId);
            return;
          }
          void handleOpen(entry.docId);
        }}
        sx={{
          ...rowSx,
          bgcolor: selected ? `${tokens.primary}14` : 'transparent',
        }}
      >
        {selectionMode && (
          <Checkbox
            checked={selected}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={() => toggleSelected(entry.docId)}
            sx={{ p: 0.5, ml: -0.5 }}
            inputProps={{ 'aria-label': entry.name }}
          />
        )}
        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
          <Typography
            sx={{
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {entry.name}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: '2px' }}>
            {t('files.itemMeta', {
              len: formatLength(entry.seqLength),
              topo:
                entry.topology === 'circular'
                  ? t('files.topology.circular')
                  : t('files.topology.linear'),
            })}
            {' · '}
            {formatDateTime(entry.lastOpenedAt)}
          </Typography>
        </Box>
        {!selectionMode && (
          <IconButton
            aria-label="file actions"
            onClick={(event) => {
              event.stopPropagation();
              setActionTarget({ kind: 'file', entry, fromRecent });
            }}
          >
            <MoreVertIcon />
          </IconButton>
        )}
      </Box>
    );
  };

  /** ⋮ 中显示的真实文件路径（GenePocket 内；不再展示 content://） */
  const actionSourcePath = (() => {
    if (actionTarget === null) {
      return '';
    }
    if (actionTarget.kind === 'folder') {
      return folderRealPath(folders, actionTarget.folder.id);
    }
    const placement = placements[actionTarget.entry.docId];
    const stored = placement?.sourcePath ?? '';
    if (stored.startsWith(GENEPOCKET_ROOT)) {
      return stored;
    }
    return T(
      'files.location.appOnly',
      '仅保存在应用内（未写入 Download/GenePocket）',
      'Stored inside the app only',
    );
  })();

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        position: 'relative',
        bgcolor: tokens.bg.canvas,
      }}
    >
      {selectionMode ? (
        <Box
          sx={{
            flex: '0 0 auto',
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            px: 0.5,
            py: 0.5,
            // 与 TopBar 一致避开状态栏，否则多选工具栏会被通知栏遮住点不到
            // 注意：必须写在 py 之后，否则被 py 的 paddingTop 覆盖
            paddingTop: 'var(--gp-safe-top)',
            minHeight: 56,
            bgcolor: tokens.bg.surface,
            borderBottom: `1px solid ${tokens.border}`,
          }}
        >
          <IconButton onClick={exitSelection} aria-label={T('common.cancel', '取消', 'Cancel')}>
            <CloseIcon />
          </IconButton>
          <Typography sx={{ fontSize: 15, fontWeight: 600, color: tokens.text.primary }}>
            {T(
              'files.selectedCount',
              `已选 ${selectedDocIds.length} 项`,
              `${selectedDocIds.length} selected`,
            )}
          </Typography>
          <Box sx={{ flex: '1 1 auto' }} />
          <IconButton
            disabled={selectedEntries.length === 0}
            onClick={() => handleBatchClipboard('copy')}
            aria-label={T('files.batch.copy', '复制', 'Copy')}
          >
            <ContentCopyIcon />
          </IconButton>
          <IconButton
            disabled={selectedEntries.length === 0}
            onClick={() => handleBatchClipboard('cut')}
            aria-label={T('files.batch.cut', '剪切', 'Cut')}
          >
            <ContentCutIcon />
          </IconButton>
          <IconButton
            disabled={selectedEntries.length === 0}
            onClick={handleBatchDelete}
            aria-label={T('files.batch.delete', '删除', 'Delete')}
          >
            <DeleteOutlineIcon />
          </IconButton>
        </Box>
      ) : (
        <TopBar
          title={t('files.title')}
          subtitle={T(
            'files.libraryMeta',
            `${recent.length} 个文件 · ${folders.length} 个文件夹`,
            `${recent.length} files · ${folders.length} folders`,
          )}
          actions={
            view === 'all' ? (
              <>
                <IconButton
                aria-label={T('files.refresh', '刷新', 'Refresh')}
                disabled={syncing}
                onClick={() => setRefreshTick((value) => value + 1)}
              >
                <RefreshIcon
                  sx={
                    syncing
                      ? {
                          animation: 'gp-file-refresh 0.9s linear infinite',
                          '@keyframes gp-file-refresh': {
                            from: { transform: 'rotate(0deg)' },
                            to: { transform: 'rotate(360deg)' },
                          },
                        }
                      : undefined
                  }
                />
              </IconButton>
              <IconButton
                aria-label={T('files.sort', '排序', 'Sort')}
                onClick={(event) => setSortAnchor(event.currentTarget)}
              >
                <SortIcon />
              </IconButton>
              <IconButton
                aria-label={T('files.search', '搜索', 'Search')}
                onClick={() => {
                  setSearchOpen((value) => !value);
                  if (searchOpen) {
                    setQuery('');
                  }
                }}
              >
                <SearchIcon />
              </IconButton>
              <IconButton
                aria-label={T('files.add', '新建', 'Add')}
                onClick={() => setAddOpen(true)}
                disabled={importing}
              >
                <AddIcon />
              </IconButton>
              </>
            ) : undefined
          }
        />
      )}

      {searchOpen && (
        <Box sx={{ px: 1.5, py: 0.75, bgcolor: tokens.bg.surface }}>
          <TextField
            autoFocus
            fullWidth
            size="small"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={T('files.searchPlaceholder', '搜索文件名…', 'Search file name…')}
            inputProps={{ 'aria-label': T('files.search', '搜索', 'Search') }}
            InputProps={{
              startAdornment: <SearchIcon sx={{ fontSize: 18, color: tokens.text.secondary, mr: 0.75 }} />,
            }}
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: '10px' } }}
          />
        </Box>
      )}

      <Menu
        anchorEl={sortAnchor}
        open={sortAnchor !== null}
        onClose={() => setSortAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {SORT_KEYS.map((key) => {
          const active = fileSort.key === key;
          return (
            <MenuItem
              key={key}
              selected={active}
              onClick={() => {
                setFileSort((prev) =>
                  prev.key === key
                    ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
                    : { key, dir: key === 'name' || key === 'type' ? 'asc' : 'desc' },
                );
              }}
            >
              <ListItemIcon sx={{ minWidth: 26 }}>
                {active ? <CheckIcon fontSize="small" /> : null}
              </ListItemIcon>
              <Typography sx={{ fontSize: 13.5 }}>
                {sortLabel(key)}
                {active ? (fileSort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
              </Typography>
            </MenuItem>
          );
        })}
      </Menu>

      {view === 'all' && breadcrumb()}

      <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', pb: `${clipboard === null ? 8 : 72}px` }}>
        {query.trim().length > 0 ? (
          searchResults.length === 0 ? (
            <Typography sx={{ fontSize: 13, color: tokens.text.secondary, py: 4, textAlign: 'center' }}>
              {T('files.noMatch', '没有匹配的文件', 'No matching files')}
            </Typography>
          ) : (
            searchResults.map((item) => renderFileRow(item))
          )
        ) : view === 'recent' ? (
          <>
            <Box
              role="button"
              tabIndex={0}
              onClick={() => {
                setCurrentFolder(null);
                setView('all');
              }}
              sx={rowSx}
            >
              <FolderOpenIcon sx={{ color: tokens.primary }} />
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Typography sx={{ fontSize: 15, fontWeight: 700 }}>
                  {T('files.viewAll', '查看所有文件', 'View all files')}
                </Typography>
                <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>
                  {T(
                    'files.viewAllMeta',
                    `${allFiles.length} 个文件 · ${folders.length} 个文件夹`,
                    `${allFiles.length} files · ${folders.length} folders`,
                  )}
                </Typography>
              </Box>
              <ChevronRightIcon sx={{ color: tokens.text.secondary, mr: 1 }} />
            </Box>
            <Typography
              sx={{
                px: 1.5,
                pt: 2,
                pb: 0.75,
                fontSize: 12,
                fontWeight: 700,
                color: tokens.text.secondary,
              }}
            >
              {T('files.recentTitle', '最近打开', 'Recently opened')}
            </Typography>
            {recentFiles.length === 0 ? (
              <Box sx={{ pt: 2 }}>
                <EmptyState
                  icon={<HistoryIcon />}
                  title={T('files.recentEmpty', '还没有打开过文件', 'No recently opened files')}
                  message={T(
                    'files.recentEmptyBody',
                    '点击上方「查看所有文件」浏览 Download/GenePocket，或直接导入序列。',
                    'Tap “View all files” to browse Download/GenePocket, or import a sequence.',
                  )}
                  actionLabel={T('files.import', '导入序列', 'Import sequence')}
                  onAction={() => void pickFile()}
                />
              </Box>
            ) : (
              recentFiles.map((item) => renderFileRow(item, true))
            )}
          </>
        ) : currentFolders.length === 0 && currentFiles.length === 0 ? (
          <Box sx={{ pt: 4 }}>
            <EmptyState
              icon={<FolderOpenIcon />}
              title={T('files.folderEmpty', '这个文件夹是空的', 'This folder is empty')}
              message={T(
                'files.folderEmptyBody',
                '用右上角 + 新建序列、导入文件或新建文件夹。',
                'Use + to create a sequence, import a file, or add a folder.',
              )}
              actionLabel={T('files.import', '导入序列', 'Import sequence')}
              onAction={() => void pickFile()}
            />
          </Box>
        ) : (
          <>
            {currentFolders.map((folder) => {
              const count = allFiles.filter((item) => item.folderId === folder.id).length;
              return (
                <Box
                  key={folder.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setCurrentFolder(folder.id)}
                  sx={rowSx}
                >
                  <FolderIcon sx={{ color: tokens.primary }} />
                  <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 600 }}>{folder.name}</Typography>
                    <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>
                      {T('files.folderCount', `${count} 个文件`, `${count} file(s)`)}
                    </Typography>
                  </Box>
                  <IconButton
                    aria-label="folder actions"
                    onClick={(event) => {
                      event.stopPropagation();
                      setActionTarget({ kind: 'folder', folder });
                    }}
                  >
                    <MoreVertIcon />
                  </IconButton>
                </Box>
              );
            })}
            {currentFiles.map((item) => renderFileRow(item))}
          </>
        )}
      </Box>

      {/* 底部：格式提示（导入按钮已移到顶部 +） */}
      <Box
        sx={{
          flex: '0 0 auto',
          px: 2,
          py: 1,
          bgcolor: tokens.bg.surface,
          borderTop: `1px solid ${tokens.border}`,
        }}
      >
        <Typography sx={{ fontSize: 11, color: tokens.text.secondary, textAlign: 'center' }}>
          {t('files.hint')}
        </Typography>
      </Box>

      {/* 剪贴板条 */}
      {clipboard !== null && (
        <Box
          sx={{
            position: 'absolute',
            left: 12,
            right: 12,
            bottom: 64,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            px: 1.5,
            py: 1,
            borderRadius: '12px',
            bgcolor: tokens.bg.surface,
            border: `1px solid ${tokens.border}`,
            boxShadow: '0 6px 20px rgba(16,24,40,0.18)',
            zIndex: 4,
          }}
        >
          <Typography sx={{ flex: 1, fontSize: 12.5, color: tokens.text.primary }} noWrap>
            {clipboard.mode === 'copy'
              ? T('files.clipboardCopy', `已复制：${clipboard.name}`, `Copied: ${clipboard.name}`)
              : T('files.clipboardCut', `已剪切：${clipboard.name}`, `Cut: ${clipboard.name}`)}
          </Typography>
          <Button size="small" variant="contained" onClick={() => void handlePaste()} sx={{ minHeight: 36 }}>
            {T('files.pasteHere', '粘贴到此', 'Paste here')}
          </Button>
          <Button size="small" color="inherit" onClick={() => setClipboard(null)} sx={{ minHeight: 36 }}>
            {t('common.cancel')}
          </Button>
        </Box>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          void handleFiles(event.target.files);
        }}
      />

      {/* + 菜单：新建序列 / 导入序列 / 新建文件夹 */}
      <BottomSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={T('files.add', '新建', 'Add')}
        flush
      >
        <Box sx={{ pb: 2 }}>
          <MenuItem
            onClick={() => {
              setAddOpen(false);
              setNewSeqOpen(true);
            }}
            sx={{ minHeight: 52 }}
          >
            <ListItemIcon sx={{ minWidth: 40 }}>
              <NoteAddIcon fontSize="small" />
            </ListItemIcon>
            {T('files.newSeq', '新建序列', 'New sequence')}
          </MenuItem>
          <MenuItem onClick={() => void pickFile()} sx={{ minHeight: 52 }}>
            <ListItemIcon sx={{ minWidth: 40 }}>
              <UploadFileIcon fontSize="small" />
            </ListItemIcon>
            {T('files.import', '导入序列', 'Import sequence')}
          </MenuItem>
          <MenuItem
            onClick={() => {
              setAddOpen(false);
              setNewFolderOpen(true);
            }}
            sx={{ minHeight: 52 }}
          >
            <ListItemIcon sx={{ minWidth: 40 }}>
              <CreateNewFolderIcon fontSize="small" />
            </ListItemIcon>
            {T('files.newFolder', '新建文件夹', 'New folder')}
          </MenuItem>
        </Box>
      </BottomSheet>

      {/* 文件 / 文件夹操作 */}
      <BottomSheet
        open={actionTarget !== null}
        onClose={() => setActionTarget(null)}
        title={actionTarget?.kind === 'file' ? actionTarget.entry.name : actionTarget?.folder.name}
        flush
      >
        <Box sx={{ pb: 2 }}>
          {/* 位置信息（用户要求：⋮ 里显示文件所在位置） */}
          <Box sx={{ px: 2, py: 1.25, bgcolor: tokens.bg.surfaceAlt }}>
            <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
              {T('files.location.real', '文件真实位置', 'Real file location')}
            </Typography>
            <Typography
              sx={{
                fontSize: 11.5,
                mt: 0.25,
                fontFamily: 'var(--gp-font-mono)',
                wordBreak: 'break-all',
                color: tokens.text.primary,
              }}
            >
              {actionSourcePath}
            </Typography>
            <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 1 }}>
              {T('files.location.folder', '所在文件夹', 'Folder')}
            </Typography>
            <Typography sx={{ fontSize: 11.5, mt: 0.25, fontFamily: 'var(--gp-font-mono)', wordBreak: 'break-all' }}>
              {actionTarget?.kind === 'file'
                ? folderRealPath(folders, placements[actionTarget.entry.docId]?.folderId ?? null)
                : folderRealPath(folders, actionTarget?.kind === 'folder' ? actionTarget.folder.id : null)}
            </Typography>
            {actionTarget?.kind === 'file' && (
              <>
                <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 1 }}>
                  {T('files.size', '文件大小', 'File size')}
                </Typography>
                <Typography sx={{ fontSize: 11.5, mt: 0.25, fontFamily: 'var(--gp-font-mono)' }}>
                  {actionTarget.entry.byteSize !== undefined
                    ? formatBytes(actionTarget.entry.byteSize)
                    : '—'}
                  {` · ${formatLength(actionTarget.entry.seqLength)}`}
                </Typography>
              </>
            )}
          </Box>
          <Divider />
          {actionTarget?.kind === 'file' && (
            <>
              <MenuItem onClick={() => void handleOpen(actionTarget.entry.docId)} sx={{ minHeight: 52 }}>
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <FolderOpenIcon fontSize="small" />
                </ListItemIcon>
                {T('files.open', '打开', 'Open')}
              </MenuItem>
              {actionTarget.fromRecent === true && (
                <MenuItem
                  onClick={() => {
                    const folderId = placements[actionTarget.entry.docId]?.folderId ?? null;
                    setActionTarget(null);
                    setCurrentFolder(folderId);
                    setView('all');
                  }}
                  sx={{ minHeight: 52 }}
                >
                  <ListItemIcon sx={{ minWidth: 40 }}>
                    <FolderIcon fontSize="small" />
                  </ListItemIcon>
                  {T('files.revealFolder', '打开所在的文件夹', 'Open containing folder')}
                </MenuItem>
              )}
              <MenuItem
                onClick={() => {
                  setClipboard({
                    kind: 'file',
                    id: actionTarget.entry.docId,
                    mode: 'copy',
                    name: actionTarget.entry.name,
                  });
                  setActionTarget(null);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <ContentCopyIcon fontSize="small" />
                </ListItemIcon>
                {T('files.copy', '复制', 'Copy')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setClipboard({
                    kind: 'file',
                    id: actionTarget.entry.docId,
                    mode: 'cut',
                    name: actionTarget.entry.name,
                  });
                  setActionTarget(null);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <ContentCutIcon fontSize="small" />
                </ListItemIcon>
                {T('files.cut', '剪切（移动）', 'Cut (move)')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  startRename(actionTarget);
                  setActionTarget(null);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <DriveFileRenameOutlineIcon fontSize="small" />
                </ListItemIcon>
                {t('common.rename')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setActionTarget(null);
                  void handleShare(actionTarget.entry.docId);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <ShareIcon fontSize="small" />
                </ListItemIcon>
                {t('common.share')}
              </MenuItem>
              {!(placements[actionTarget.entry.docId]?.sourcePath ?? '').startsWith(GENEPOCKET_ROOT) && (
                <MenuItem
                  onClick={() => {
                    const entry = actionTarget.entry;
                    setActionTarget(null);
                    void handleImportToGenePocket(entry);
                  }}
                  sx={{ minHeight: 52 }}
                >
                  <ListItemIcon sx={{ minWidth: 40 }}>
                    <CreateNewFolderIcon fontSize="small" />
                  </ListItemIcon>
                  {T('files.import.toGenePocket', '导入 GenePocket', 'Import to GenePocket')}
                </MenuItem>
              )}
              <Divider />
              <MenuItem
                onClick={() => {
                  setActionTarget(null);
                  handleDeleteFile(actionTarget.entry);
                }}
                sx={{ minHeight: 52, color: tokens.warning }}
              >
                <ListItemIcon sx={{ minWidth: 40, color: 'inherit' }}>
                  <DeleteOutlineIcon fontSize="small" />
                </ListItemIcon>
                {t('common.delete')}
              </MenuItem>
            </>
          )}
          {actionTarget?.kind === 'folder' && (
            <>
              <MenuItem
                onClick={() => {
                  setCurrentFolder(actionTarget.folder.id);
                  setActionTarget(null);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <FolderOpenIcon fontSize="small" />
                </ListItemIcon>
                {T('files.open', '打开', 'Open')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setClipboard({
                    kind: 'folder',
                    id: actionTarget.folder.id,
                    mode: 'copy',
                    name: actionTarget.folder.name,
                  });
                  setActionTarget(null);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <ContentCopyIcon fontSize="small" />
                </ListItemIcon>
                {T('files.copy', '复制', 'Copy')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setClipboard({
                    kind: 'folder',
                    id: actionTarget.folder.id,
                    mode: 'cut',
                    name: actionTarget.folder.name,
                  });
                  setActionTarget(null);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <ContentCutIcon fontSize="small" />
                </ListItemIcon>
                {T('files.cut', '剪切（移动）', 'Cut (move)')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  startRename(actionTarget);
                  setActionTarget(null);
                }}
                sx={{ minHeight: 52 }}
              >
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <DriveFileRenameOutlineIcon fontSize="small" />
                </ListItemIcon>
                {t('common.rename')}
              </MenuItem>
              <Divider />
              <MenuItem
                onClick={() => {
                  setActionTarget(null);
                  handleDeleteFolder(actionTarget.folder);
                }}
                sx={{ minHeight: 52, color: tokens.warning }}
              >
                <ListItemIcon sx={{ minWidth: 40, color: 'inherit' }}>
                  <DeleteOutlineIcon fontSize="small" />
                </ListItemIcon>
                {t('common.delete')}
              </MenuItem>
            </>
          )}
        </Box>
      </BottomSheet>

      {/* 重命名 */}
      <BottomSheet
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title={t('files.rename.title')}
        actions={
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button color="inherit" onClick={() => setRenameTarget(null)} sx={{ minHeight: 48 }}>
              {t('common.cancel')}
            </Button>
            <Button
              fullWidth
              variant="contained"
              disabled={renameDraft.trim().length === 0}
              sx={{ minHeight: 48 }}
              onClick={() => void commitRename()}
            >
              {t('common.save')}
            </Button>
          </Box>
        }
      >
        <TextField
          autoFocus
          fullWidth
          margin="dense"
          label={t('files.rename.label')}
          value={renameDraft}
          onChange={(event) => setRenameDraft(event.target.value)}
          inputProps={{ 'aria-label': t('files.rename.label') }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void commitRename();
            }
          }}
        />
      </BottomSheet>

      {/* 新建文件夹 */}
      <BottomSheet
        open={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        title={T('files.newFolder', '新建文件夹', 'New folder')}
        actions={
          <Button
            fullWidth
            variant="contained"
            disabled={newFolderDraft.trim().length === 0}
            onClick={createNewFolder}
            sx={{ minHeight: 48 }}
          >
            {T('files.create', '创建', 'Create')}
          </Button>
        }
      >
        <TextField
          autoFocus
          fullWidth
          margin="dense"
          value={newFolderDraft}
          onChange={(event) => setNewFolderDraft(event.target.value)}
          placeholder={T('files.folderName', '文件夹名称', 'Folder name')}
          inputProps={{ 'aria-label': T('files.folderName', '文件夹名称', 'Folder name') }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              createNewFolder();
            }
          }}
        />
      </BottomSheet>

      {/* 新建序列（新建序列对话框） */}
      <BottomSheet
        open={newSeqOpen}
        onClose={() => setNewSeqOpen(false)}
        title={T('files.newSeq', '新建序列', 'New sequence')}
        actions={
          <Button
            fullWidth
            variant="contained"
            disabled={newSeqText.replace(/\s+/g, '').length === 0}
            onClick={createNewSequence}
            sx={{ minHeight: 48 }}
          >
            {T('files.newSeq.create', '创建序列', 'Create sequence')}
          </Button>
        }
      >
        <Typography sx={{ fontSize: 12.5, fontWeight: 700, mb: 0.5 }}>
          {T('files.newSeq.name', '序列名称', 'Sequence name')}
        </Typography>
        <TextField
          fullWidth
          size="small"
          value={newSeqName}
          onChange={(event) => setNewSeqName(event.target.value)}
          inputProps={{ 'aria-label': T('files.newSeq.name', '序列名称', 'Sequence name') }}
          sx={{ mb: 1.5 }}
        />
        <Typography sx={{ fontSize: 12.5, fontWeight: 700, mb: 0.5 }}>
          {T('files.newSeq.dna', 'DNA 序列', 'DNA sequence')}
        </Typography>
        <TextField
          fullWidth
          multiline
          minRows={5}
          maxRows={10}
          value={newSeqText}
          onChange={(event) => setNewSeqText(event.target.value)}
          placeholder={T('files.newSeq.placeholder', '输入 DNA 序列（A, T, C, G）…', 'Enter DNA sequence (A, T, C, G)…')}
          inputProps={{
            'aria-label': T('files.newSeq.dna', 'DNA 序列', 'DNA sequence'),
            style: { fontFamily: 'var(--gp-font-mono)', fontSize: 13 },
          }}
          sx={{ mb: 1 }}
        />
        <Box
          component="button"
          type="button"
          onClick={() => setNewSeqCircular((value) => !value)}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            minHeight: 40,
            border: 'none',
            bgcolor: 'transparent',
            cursor: 'pointer',
            px: 0,
            color: tokens.text.primary,
          }}
        >
          <Checkbox checked={newSeqCircular} tabIndex={-1} sx={{ p: 0.5 }} />
          <Typography sx={{ fontSize: 13 }}>
            {T('files.newSeq.circular', '环状质粒', 'Circular plasmid')}
          </Typography>
        </Box>
      </BottomSheet>

      {/* 导入两步确认：① 是否复制到 GenePocket ② 是否删除原位置文件 */}
      <Dialog
        open={importAsk !== null}
        onClose={() => {
          const wasDelete = importAsk?.step === 'delete';
          setImportAsk(null);
          if (wasDelete) {
            setTab('seq');
          }
        }}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          {importAsk?.step === 'delete'
            ? T('files.import.deleteTitle', '删除原位置文件？', 'Delete the original file?')
            : T('files.import.targetTitle', '导入位置', 'Import location')}
        </DialogTitle>
        <DialogContent>
          <DialogContentText component="div" sx={{ fontSize: 13.5, lineHeight: 1.7 }}>
            {importAsk?.step === 'delete'
              ? T(
                  'files.import.deleteBody',
                  `已复制 ${importAsk?.copied.length ?? 0} 个文件到 Download/GenePocket。是否删除原位置的文件？后续编辑只修改 GenePocket 内的副本。`,
                  `Copied ${importAsk?.copied.length ?? 0} file(s) to Download/GenePocket. Delete the originals? Editing will only affect the GenePocket copies.`,
                )
              : T(
                  'files.import.targetBody',
                  '是否复制一份到 Download/GenePocket？选择「仅保存在应用内」也可以，之后可在文件右侧 ⋮ 中选择「导入 GenePocket」。',
                  'Copy the files into Download/GenePocket? You can also keep them inside the app and use ⋮ → Import to GenePocket later.',
                )}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2 }}>
          {importAsk?.step === 'delete' ? (
            <>
              <Button
                color="inherit"
                onClick={() => {
                  setImportAsk(null);
                  setTab('seq');
                }}
              >
                {T('files.import.keepOriginal', '保留原文件', 'Keep original')}
              </Button>
              <Button
                variant="contained"
                color="error"
                onClick={() => {
                  const items = importAsk?.copied ?? [];
                  setImportAsk(null);
                  void (async () => {
                    let deleted = 0;
                    let manual = 0;
                    let noAccess = 0;
                    let ambiguous = 0;
                    for (const item of items) {
                      const result = await deleteSourceFile({
                        uri: item.sourceUri,
                        name: item.name,
                        size: item.size,
                        path: item.sourcePath,
                      });
                      if (result.ok) {
                        deleted += 1;
                      } else if (result.reason === 'noaccess' || result.reason === 'permission') {
                        noAccess += 1;
                      } else if (result.reason === 'ambiguous') {
                        ambiguous += 1;
                      } else {
                        manual += 1;
                      }
                    }
                    showToast({
                      message:
                        deleted === items.length
                          ? T('files.public.deleted', '原文件已删除', 'Original deleted')
                          : noAccess > 0
                            ? T(
                                'files.import.deleteNoAccess',
                                `已删除 ${deleted}/${items.length} 个；${noAccess} 个无权限，请允许访问 Download（或「所有文件访问」）后重试`,
                                `Deleted ${deleted}/${items.length}; ${noAccess} lacked permission. Allow Download (or All files access) and retry.`,
                              )
                            : ambiguous > 0
                              ? T(
                                  'files.import.deleteAmbiguous',
                                  `已删除 ${deleted}/${items.length} 个；${ambiguous} 个存在多个同名文件，未删除`,
                                  `Deleted ${deleted}/${items.length}; ${ambiguous} had duplicate names and were kept`,
                                )
                              : T(
                                  'files.import.deleteManual',
                                  `已删除 ${deleted}/${items.length} 个；${manual} 个无法定位，请在文件管理器中手动删除`,
                                  `Deleted ${deleted}/${items.length}; ${manual} could not be located, delete manually in Files`,
                                ),
                    });
                    setTab('seq');
                  })();
                }}
              >
                {T('files.public.deleteOriginal', '删除原文件', 'Delete original')}
              </Button>
            </>
          ) : (
            <>
              <Button
                color="inherit"
                onClick={() => {
                  const items = importAsk?.items ?? [];
                  setImportAsk(null);
                  void importMany(items);
                }}
              >
                {T('files.import.keepInApp', '仅保存在应用内', 'Keep in app only')}
              </Button>
              <Button
                variant="contained"
                onClick={() => {
                  const items = importAsk?.items ?? [];
                  setImportAsk(null);
                  void importIntoGenePocket(items);
                }}
              >
                {T('files.import.toGenePocket', '导入 GenePocket', 'Import to GenePocket')}
              </Button>
            </>
          )}
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default FilesPage;
