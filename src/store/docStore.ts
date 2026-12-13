/**
 * 当前文档 store（ARCHITECTURE §7.1 / §7.4）。
 *
 * 设计要点：
 * - 撤销栈挂在 store 而非页面（切 Tab / 进二级页不丢，E-03）
 * - 混合撤销：序列用 splice delta（DocPatch），特征/引物用数组快照，上限 30 步
 * - 导入事务顺序：files → documents → recent（recent 是提交点）
 * - dirty 变化驱动顶部 `*` 标记；flush 由 800 ms 防抖自动触发
 */
import { create } from 'zustand';

import { applyPatch, invertPatch } from '../core/edits';
import { getLanguage } from '../i18n';
import { parseFile } from '../io/detect';
import {
  createDocSkeleton,
  createSourceInfo,
  dedupeName,
  extensionForFormat,
  generateDocId,
  PARSE_REVISION,
} from '../io/naming';
import type {
  DocId,
  DocPatch,
  Feature,
  HistoryEntry,
  FileFormat,
  ParseErrorCode,
  Primer,
  RecentEntry,
  SavedDigest,
  SequenceDoc,
} from '../types';
import {
  bootStorage,
  clearAlignData,
  loadDocument,
  putRecent,
  readSourceBytes,
  removeDocument,
  removeRecent,
  removeSource,
  writeDocument,
  writeSource,
} from './persist';
import { useAlignStore } from './alignStore';
import { usePrimerLibraryStore } from './primerLibraryStore';
import {
  clearHistoryCache,
  flushHistory,
  loadHistoryCache,
  scheduleHistorySave,
} from './historyCache';

/** 落盘防抖 */
const FLUSH_DEBOUNCE_MS = 800;

/** 大文件降级阈值（> 200 kb 关翻译与实时酶切） */
const LARGE_FILE_BYTES = 200_000;

/** > 5 kb 时单行模式首次切换要提示 */
export const SINGLE_LINE_LIMIT = 20_000;

export type { HistoryEntry } from '../types';

/** 多记录 FASTA 待选择 */
export interface PendingFasta {
  fileName: string;
  records: Array<{ name: string; sequence: string; len: number }>;
  warnings: string[];
}

export type ImportOutcome =
  | { kind: 'doc'; doc: SequenceDoc; warnings: string[] }
  | { kind: 'fasta-multi'; pending: PendingFasta; warnings: string[] }
  | { kind: 'error'; code: ParseErrorCode };

export interface DocState {
  current: SequenceDoc | null;
  recent: RecentEntry[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** i18n key */
  error: string | null;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /** 「恢复原始文件」用的原始字节 key（`${docId}:${format}`） */
  originalBlobKey: string | null;
  largeFileMode: boolean;
  pendingFasta: PendingFasta | null;
  /** 导入/解析产生的降级提示（i18n key） */
  warnings: string[];
  booted: boolean;
}

export interface DocActions {
  boot: () => Promise<void>;
  importBytes: (
    bytes: Uint8Array,
    fileName: string,
    mime?: string,
    presetFormat?: FileFormat,
    /** true = 按磁盘文件名原样保存（文件页与磁盘同步用），不做重名加 (2) */
    exactName?: boolean,
  ) => Promise<ImportOutcome>;
  importFastaRecord: (index: number) => Promise<ImportOutcome>;
  cancelFastaImport: () => void;
  open: (docId: DocId) => Promise<void>;
  close: () => void;
  commit: (patch: DocPatch) => void;
  undo: () => void;
  redo: () => void;
  /** 回退到第 index 次修改后的状态（0 = 打开时，等于 undoStack.length 时不变） */
  revertTo: (index: number) => void;
  /** 清空撤销 / 重做 / 修改记录（不改动序列内容） */
  clearHistory: () => void;
  addFeature: (feature: Omit<Feature, 'id'>) => void;
  /** 批量新增标注（一次提交，可整体撤销） */
  addFeatures: (features: Array<Omit<Feature, 'id'>>) => void;
  updateFeature: (id: string, next: Partial<Feature>) => void;
  deleteFeature: (id: string) => void;
  addPrimers: (primers: Array<Omit<Primer, 'id' | 'createdAt'>>) => void;
  deletePrimer: (id: string) => void;
  /** 批量删除引物（一次提交，可整体撤销） */
  deletePrimers: (ids: string[]) => void;
  /** 更新引物（名称 / 位置 / 链方向 / 颜色等） */
  updatePrimer: (id: string, next: Partial<Primer>) => void;
  /** 新建序列（对话框） */
  createSequenceDoc: (
    name: string,
    sequence: string,
    topology: 'circular' | 'linear',
  ) => Promise<SequenceDoc | null>;
  /** 内部复制一份文档（文件管理器「复制/粘贴」） */
  duplicateDoc: (docId: DocId, name?: string) => Promise<SequenceDoc | null>;
  /** 保存一条酶切反应记录（随文档持久化，重复的酶组合不会重复保存） */
  addDigest: (enzymes: readonly string[]) => void;
  /** 删除一条酶切反应记录 */
  removeDigest: (id: string) => void;
  rename: (docId: DocId, name: string) => Promise<void>;
  /** 与磁盘同步：按磁盘文件名强制改名，不做重名去重 */
  syncName: (docId: DocId, name: string) => Promise<void>;
  remove: (docId: DocId) => Promise<void>;
  /** 合并历史上重复导入的同一文件（同名 + 序列完全一致），只保留最新一条 */
  dedupeDuplicates: () => Promise<void>;
  flush: () => Promise<void>;
  restoreOriginal: () => Promise<void>;
  /** 只读取出某个文档的序列（用于「从最近文件选测序读段」，不切换当前文档） */
  readSequenceOf: (docId: DocId) => Promise<{ name: string; sequence: string } | null>;
  setError: (key: string | null) => void;
  dismissWarnings: () => void;
}

/** 存储层故障（IndexedDB 不可用 / 仓库损坏 / 配额）→ 用「存储」类文案而不是「文件损坏」 */
function storageErrorKey(err: unknown): string {
  if (err instanceof Error) {
    const name = err.name;
    if (
      name === 'NotFoundError' ||
      name === 'QuotaExceededError' ||
      name === 'InvalidStateError' ||
      name === 'VersionError' ||
      name === 'UnknownError' ||
      /indexedDB|persist|quota/i.test(err.message)
    ) {
      return 'err.storage.full';
    }
  }
  return 'err.parse.corrupt';
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush(get: () => DocState & DocActions): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void get().flush();
  }, FLUSH_DEBOUNCE_MS);
}

function toRecent(doc: SequenceDoc): RecentEntry {
  return {
    docId: doc.id,
    name: doc.name,
    seqLength: doc.seqLength,
    topology: doc.topology,
    format: doc.source.format,
    lastOpenedAt: doc.lastOpenedAt,
    updatedAt: doc.updatedAt,
    byteSize: doc.source.byteSize,
  };
}

/** 用一条最新记录替换内存里的列表项，避免每次操作都整仓重读（文件多时很慢） */
function withRecent(entry: RecentEntry, list: readonly RecentEntry[]): RecentEntry[] {
  return [entry, ...list.filter((item) => item.docId !== entry.docId)].sort(
    (a, b) => b.lastOpenedAt - a.lastOpenedAt,
  );
}

/** 由 FASTA 记录构造单文档（多记录选择后走这里） */
function docFromFastaRecord(
  pending: PendingFasta,
  index: number,
  existingNames: readonly string[],
): { doc: SequenceDoc; bytes: Uint8Array } | null {
  const record = pending.records[index];
  if (record === undefined) {
    return null;
  }
  const desired = `${record.name}.fa`;
  const name = dedupeName(desired, existingNames);
  const text = `>${record.name}\n${record.sequence}\n`;
  const bytes = new TextEncoder().encode(text);
  const source = createSourceInfo(name, 'fasta', bytes.length, text);
  const doc = createDocSkeleton({
    id: generateDocId(),
    name,
    sequence: record.sequence,
    topology: 'linear',
    source,
  });
  return { doc, bytes };
}

export const useDocStore = create<DocState & DocActions>()((set, get) => ({
  current: null,
  recent: [],
  status: 'idle',
  error: null,
  undoStack: [],
  redoStack: [],
  originalBlobKey: null,
  largeFileMode: false,
  pendingFasta: null,
  warnings: [],
  booted: false,

  setError: (key) => {
    set({ error: key, status: key === null ? get().status : 'error' });
  },

  dismissWarnings: () => {
    set({ warnings: [] });
  },

  boot: async () => {
    if (get().booted) {
      return;
    }
    set({ status: 'loading' });
    try {
      const { recent } = await bootStorage();
      set({ recent, status: 'ready', booted: true });
      // 历史版本可能把同一个磁盘文件重复导入：启动时合并，只保留最新一条
      await get().dedupeDuplicates();
      // 恢复上次打开的文档（「重启仍能打开」F-05）
      const first = get().recent[0];
      if (first !== undefined) {
        await get().open(first.docId);
      }
    } catch (err) {
      console.error('[gp:docStore] boot failed', err);
      set({ status: 'error', error: 'err.fatal.unknown', booted: true });
    }
  },

  importBytes: async (bytes, fileName, mime, presetFormat, exactName) => {
    set({ status: 'loading', warnings: [] });
    try {
      const parsed = parseFile(fileName, bytes, presetFormat);
      if (parsed.kind === 'error') {
        set({ status: 'error', error: `err.parse.${parsed.code}` });
        return { kind: 'error', code: parsed.code };
      }
      if (parsed.kind === 'fasta-multi') {
        const pending: PendingFasta = {
          fileName: parsed.fileName,
          records: parsed.records,
          warnings: parsed.warnings,
        };
        set({ status: 'ready', pendingFasta: pending, warnings: parsed.warnings });
        return { kind: 'fasta-multi', pending, warnings: parsed.warnings };
      }

      const doc = parsed.doc;
      if (exactName === true && fileName.trim().length > 0) {
        // 文件页镜像磁盘：名称必须与磁盘完全一致，不加 (2)
        doc.name = fileName.trim();
      } else {
        const existing = get().recent.map((r) => r.name);
        doc.name = dedupeName(doc.name, existing);
      }
      doc.source = { ...doc.source, blobKey: `${doc.id}:${doc.source.format}` };
      if (exactName === true) {
        // 磁盘镜像导入：同名同大小且序列一致 → 复用已有文档，
        // 避免同一个文件被反复打开时在「最近打开」里堆出多条一模一样记录
        const same = get().recent.find(
          (entry) =>
            entry.name === doc.name &&
            entry.byteSize !== undefined &&
            entry.byteSize === bytes.length,
        );
        if (same !== undefined) {
          const loaded = await loadDocument(same.docId);
          if (loaded !== null && loaded.sequence === doc.sequence) {
            const reopened: SequenceDoc = { ...loaded, lastOpenedAt: Date.now() };
            const entry = toRecent(reopened);
            await putRecent(entry);
            set({
              current: reopened,
              recent: withRecent(entry, get().recent),
              status: 'ready',
              error: null,
              undoStack: [],
              redoStack: [],
              originalBlobKey: reopened.source.blobKey,
              largeFileMode: reopened.seqLength > LARGE_FILE_BYTES,
              warnings: parsed.warnings,
            });
            usePrimerLibraryStore.getState().ingestDoc(reopened);
            return { kind: 'doc', doc: reopened, warnings: parsed.warnings };
          }
        }
      }
      if (mime !== undefined) {
        doc.source.mime = mime;
      }
      const now = Date.now();
      doc.lastOpenedAt = now;
      doc.updatedAt = now;

      // 事务：files → documents → recent（recent 是提交点）
      await writeSource(doc.id, doc.source.format, bytes, doc.name, doc.source.mime);
      const outcome = await writeDocument(doc);
      if (outcome === 'quota') {
        set({ status: 'error', error: 'err.storage.full' });
        return { kind: 'error', code: 'toolarge' };
      }
      const entry = toRecent(doc);
      await putRecent(entry);
      const recent = withRecent(entry, get().recent);

      set({
        current: doc,
        recent,
        status: 'ready',
        error: null,
        undoStack: [],
        redoStack: [],
        originalBlobKey: doc.source.blobKey,
        largeFileMode: doc.seqLength > LARGE_FILE_BYTES,
        warnings: parsed.warnings,
      });
      usePrimerLibraryStore.getState().ingestDoc(doc);
      return { kind: 'doc', doc, warnings: parsed.warnings };
    } catch (err) {
      console.error('[gp:docStore] import failed', err);
      const key = storageErrorKey(err);
      set({ status: 'error', error: key });
      return { kind: 'error', code: key === 'err.storage.full' ? 'toolarge' : 'corrupt' };
    }
  },

  importFastaRecord: async (index) => {
    const pending = get().pendingFasta;
    if (pending === null) {
      return { kind: 'error', code: 'corrupt' };
    }
    const existing = get().recent.map((r) => r.name);
    const built = docFromFastaRecord(pending, index, existing);
    if (built === null) {
      set({ pendingFasta: null, status: 'error', error: 'err.parse.corrupt' });
      return { kind: 'error', code: 'corrupt' };
    }
    const { doc, bytes } = built;
    try {
      await writeSource(doc.id, doc.source.format, bytes, doc.name, doc.source.mime);
      const written = await writeDocument(doc);
      if (written === 'quota') {
        set({ pendingFasta: null, status: 'error', error: 'err.storage.full' });
        return { kind: 'error', code: 'toolarge' };
      }
      const entry = toRecent(doc);
      await putRecent(entry);
      const recent = withRecent(entry, get().recent);
      set({
        current: doc,
        recent,
        status: 'ready',
        error: null,
        pendingFasta: null,
        undoStack: [],
        redoStack: [],
        originalBlobKey: doc.source.blobKey,
        largeFileMode: doc.seqLength > LARGE_FILE_BYTES,
        warnings: pending.warnings,
      });
      usePrimerLibraryStore.getState().ingestDoc(doc);
      return { kind: 'doc', doc, warnings: pending.warnings };
    } catch (err) {
      console.error('[gp:docStore] fasta record import failed', err);
      const key = storageErrorKey(err);
      set({ pendingFasta: null, status: 'error', error: key });
      return { kind: 'error', code: key === 'err.storage.full' ? 'toolarge' : 'corrupt' };
    }
  },

  cancelFastaImport: () => {
    set({ pendingFasta: null, status: 'ready' });
  },

  open: async (docId) => {
    // 切换文档前先把当前文档与修改历史落盘，避免最后一次编辑丢失
    if (get().current !== null) {
      await get().flush();
      await flushHistory();
    }
    set({ status: 'loading', error: null });
    try {
      const doc = await loadDocument(docId);
      if (doc === null) {
        set({ status: 'error', error: 'err.file.notFound' });
        await removeRecent(docId);
        set({ recent: get().recent.filter((entry) => entry.docId !== docId) });
        return;
      }
      // 旧版解析规则 → 自动从原始字节重解析（无需删文件重导）
      const migrated = await migrateParseRevision(doc);
      const now = Date.now();
      const opened: SequenceDoc = { ...migrated, lastOpenedAt: now };
      await writeDocument(opened);
      const entry = toRecent(opened);
      await putRecent(entry);
      const recent = withRecent(entry, get().recent);
      // 恢复该文件的修改历史（跨会话），版本号不一致时按空历史处理
      const history = await loadHistoryCache(opened.id, opened.editSeq ?? 0);
      set({
        current: opened,
        recent,
        status: 'ready',
        error: null,
        undoStack: history.undo,
        redoStack: history.redo,
        originalBlobKey: opened.source.blobKey,
        largeFileMode: opened.seqLength > LARGE_FILE_BYTES,
      });
      usePrimerLibraryStore.getState().ingestDoc(opened);
    } catch (err) {
      console.error('[gp:docStore] open failed', err);
      set({ status: 'error', error: 'err.fatal.unknown' });
    }
  },

  close: () => {
    // 离开序列页也先落盘（异步写，不阻塞关闭）
    if (get().current !== null) {
      void get().flush();
      void flushHistory();
    }
    set({
      current: null,
      status: 'ready',
      error: null,
      undoStack: [],
      redoStack: [],
      originalBlobKey: null,
      largeFileMode: false,
    });
  },

  commit: (patch) => {
    const current = get().current;
    if (current === null) {
      return;
    }
    const backward = invertPatch(patch, current);
    const next = applyPatch(current, patch);
    // 任何编辑都标记 userEdited：自动重解析不会覆盖用户改过的文档
    const editSeq = (current.editSeq ?? 0) + 1;
    const dirtyDoc: SequenceDoc = {
      ...next,
      dirty: true,
      userEdited: true,
      updatedAt: Date.now(),
      editSeq,
    };
    // 不设上限：全部记录都进内存与修改历史缓存文件
    const undoStack = [
      ...get().undoStack,
      { forward: patch, backward, label: patch.label, at: Date.now() },
    ];
    const redoStack: HistoryEntry[] = [];
    set({ current: dirtyDoc, undoStack, redoStack, status: 'ready', error: null });
    scheduleHistorySave(dirtyDoc.id, editSeq, undoStack, redoStack);
    scheduleFlush(get);
  },

  undo: () => {
    const state = get();
    const current = state.current;
    const entry = state.undoStack[state.undoStack.length - 1];
    if (current === null || entry === undefined) {
      return;
    }
    const restored = applyPatch(current, entry.backward);
    const editSeq = (current.editSeq ?? 0) + 1;
    const next: SequenceDoc = { ...restored, dirty: true, updatedAt: Date.now(), editSeq };
    const undoStack = state.undoStack.slice(0, -1);
    const redoStack = [...state.redoStack, entry];
    set({ current: next, undoStack, redoStack });
    scheduleHistorySave(next.id, editSeq, undoStack, redoStack);
    scheduleFlush(get);
  },

  clearHistory: () => {
    const currentId = get().current?.id;
    set({ undoStack: [], redoStack: [] });
    if (currentId !== undefined) {
      void clearHistoryCache(currentId);
    }
  },

  revertTo: (index) => {
    const state = get();
    const current = state.current;
    const stack = state.undoStack;
    const keep = Math.max(0, Math.min(index, stack.length));
    if (current === null || keep === stack.length) {
      return;
    }
    let restored = current;
    const reverted: HistoryEntry[] = [];
    for (let i = stack.length - 1; i >= keep; i -= 1) {
      const entry = stack[i];
      restored = applyPatch(restored, entry.backward);
      reverted.push(entry);
    }
    const editSeq = (current.editSeq ?? 0) + 1;
    const next: SequenceDoc = { ...restored, dirty: true, updatedAt: Date.now(), editSeq };
    const undoStack = stack.slice(0, keep);
    const redoStack = [...state.redoStack, ...reverted];
    set({ current: next, undoStack, redoStack });
    scheduleHistorySave(next.id, editSeq, undoStack, redoStack);
    scheduleFlush(get);
  },

  redo: () => {
    const state = get();
    const current = state.current;
    const entry = state.redoStack[state.redoStack.length - 1];
    if (current === null || entry === undefined) {
      return;
    }
    const restored = applyPatch(current, entry.forward);
    const editSeq = (current.editSeq ?? 0) + 1;
    const next: SequenceDoc = { ...restored, dirty: true, updatedAt: Date.now(), editSeq };
    const undoStack = [...state.undoStack, entry];
    const redoStack = state.redoStack.slice(0, -1);
    set({ current: next, undoStack, redoStack });
    scheduleHistorySave(next.id, editSeq, undoStack, redoStack);
    scheduleFlush(get);
  },

  addFeature: (feature) => {
    const current = get().current;
    if (current === null) {
      return;
    }
    const full: Feature = {
      ...feature,
      id: `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    };
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features: [...current.features, full],
      primers: current.primers,
      label: 'history.feature.add',
    });
  },

  addFeatures: (features) => {
    const current = get().current;
    if (current === null || features.length === 0) {
      return;
    }
    const now = Date.now();
    const full: Feature[] = features.map((feature, index) => ({
      ...feature,
      id: `f-${now.toString(36)}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    }));
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features: [...current.features, ...full],
      primers: current.primers,
      label: 'history.feature.add',
    });
  },

  updateFeature: (id, next) => {
    const current = get().current;
    if (current === null) {
      return;
    }
    const index = current.features.findIndex((f) => f.id === id);
    const before = current.features[index];
    if (before === undefined) {
      return;
    }
    const after: Feature = { ...before, ...next };
    const features = current.features.map((f) => (f.id === id ? after : f));
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features,
      primers: current.primers,
      label: 'history.feature.update',
    });
  },

  deleteFeature: (id) => {
    const current = get().current;
    if (current === null) {
      return;
    }
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features: current.features.filter((f) => f.id !== id),
      primers: current.primers,
      label: 'history.feature.delete',
    });
  },

  addPrimers: (primers) => {
    const current = get().current;
    if (current === null || primers.length === 0) {
      return;
    }
    const now = Date.now();
    const full: Primer[] = primers.map((p, i) => ({
      ...p,
      id: `p-${now.toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
    }));
    // 引物只写入 primers，不再同时生成 primer_bind 标注：
    // 序列页 / 图谱直接从 primers 绘制，避免列表里出现重复条目。
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features: current.features,
      primers: [...current.primers, ...full],
      label: 'history.primers.add',
    });
    const library = usePrimerLibraryStore.getState();
    // 手动添加 / 自动注释发生在当前时刻；库条目若已存在会保留更早的来源时间
    const sourceAt = now;
    for (const primer of full) {
      if (primer.universal === undefined) {
        library.ingestPrimer({
          name: primer.name,
          sequence: primer.sequence,
          docId: current.id,
          docName: current.name,
          createdAt: primer.createdAt || sourceAt,
        });
      }
    }
  },

  deletePrimer: (id) => {
    const current = get().current;
    if (current === null || !current.primers.some((p) => p.id === id)) {
      return;
    }
    const removed = current.primers.find((p) => p.id === id);
    const remaining = current.primers.filter((p) => p.id !== id);
    // 旧版本添加引物时会成对生成 primer_bind 标注（id = f-<primerId>），
    // 删除时顺手清掉，避免历史文档里留下孤立标注。
    const pairFeatureId = `f-${id}`;
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features: current.features.filter((f) => f.id !== pairFeatureId),
      primers: remaining,
      label: 'history.primers.delete',
    });
    if (
      removed !== undefined &&
      removed.universal === undefined &&
      !remaining.some((p) => p.name === removed.name && p.sequence === removed.sequence)
    ) {
      usePrimerLibraryStore
        .getState()
        .removePrimerSource(removed.name, removed.sequence, current.id);
    }
  },

  deletePrimers: (ids) => {
    const current = get().current;
    if (current === null || ids.length === 0) {
      return;
    }
    const dropIds = new Set(ids);
    const removed = current.primers.filter((p) => dropIds.has(p.id));
    const remaining = current.primers.filter((p) => !dropIds.has(p.id));
    // 与单条删除一致：一并清掉旧版本成对生成的 primer_bind 标注
    const pairFeatureIds = new Set(ids.map((id) => `f-${id}`));
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features: current.features.filter((f) => !pairFeatureIds.has(f.id)),
      primers: remaining,
      label: 'history.primers.delete',
    });
    const library = usePrimerLibraryStore.getState();
    for (const primer of removed) {
      if (
        primer.universal === undefined &&
        !remaining.some((p) => p.name === primer.name && p.sequence === primer.sequence)
      ) {
        library.removePrimerSource(primer.name, primer.sequence, current.id);
      }
    }
  },

  updatePrimer: (id, next) => {
    const current = get().current;
    if (current === null) {
      return;
    }
    const before = current.primers.find((p) => p.id === id);
    if (before === undefined) {
      return;
    }
    const after: Primer = { ...before, ...next, id: before.id };
    const primers = current.primers.map((p) => (p.id === id ? after : p));
    // 旧版本成对生成的 primer_bind 标注：同步位置 / 链方向 / 名称 / 颜色
    const pairedId = `f-${id}`;
    const features = current.features.map((f) =>
      f.id === pairedId
        ? {
            ...f,
            start: after.bindStart,
            end: after.bindEnd,
            strand: after.strand,
            name: after.name,
            color: after.color,
          }
        : f,
    );
    get().commit({
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features,
      primers,
      label: 'history.primer.update',
    });
    if (
      after.universal === undefined &&
      (before.name !== after.name || before.sequence !== after.sequence)
    ) {
      const library = usePrimerLibraryStore.getState();
      const stillUsed = primers.some(
        (p) => p.id !== id && p.name === before.name && p.sequence === before.sequence,
      );
      if (!stillUsed) {
        library.removePrimerSource(before.name, before.sequence, current.id);
      }
      library.ingestPrimer({
        name: after.name,
        sequence: after.sequence,
        docId: current.id,
        docName: current.name,
        createdAt: Date.now(),
      });
    }
  },

  createSequenceDoc: async (name, sequence, topology) => {
    const clean = sequence.replace(/\s+/g, '').replace(/[^A-Za-z-]/g, '');
    if (clean.length === 0) {
      return null;
    }
    const desired = name.trim().length > 0 ? name.trim() : getLanguage() === 'en' ? 'Untitled sequence.fa' : '未命名序列.fa';
    const fileName = desired.includes('.') ? desired : `${desired}.fa`;
    const unique = dedupeName(fileName, get().recent.map((r) => r.name));
    const text = `>${unique.replace(/\.[^.]+$/, '')}\n${clean}\n`;
    const bytes = new TextEncoder().encode(text);
    const source = createSourceInfo(unique, 'fasta', bytes.length, text);
    const now = Date.now();
    const doc: SequenceDoc = {
      ...createDocSkeleton({
        id: generateDocId(),
        name: unique,
        sequence: clean,
        topology,
        source,
      }),
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      dirty: false,
    };
    try {
      await writeSource(doc.id, doc.source.format, bytes, doc.name, doc.source.mime);
      const outcome = await writeDocument(doc);
      if (outcome === 'quota') {
        set({ status: 'error', error: 'err.storage.full' });
        return null;
      }
      const entry = toRecent(doc);
      await putRecent(entry);
      const recent = withRecent(entry, get().recent);
      set({
        current: doc,
        recent,
        status: 'ready',
        error: null,
        undoStack: [],
        redoStack: [],
        originalBlobKey: doc.source.blobKey,
        largeFileMode: false,
      });
      return doc;
    } catch (err) {
      console.error('[gp:docStore] create sequence failed', err);
      set({ status: 'error', error: storageErrorKey(err) });
      return null;
    }
  },

  duplicateDoc: async (docId, name) => {
    const sourceDoc = await loadDocument(docId);
    if (sourceDoc === null) {
      return null;
    }
    const base = sourceDoc.name.replace(/\.[^.]+$/, '');
    const ext = sourceDoc.name.slice(base.length);
    const desired = name?.trim() || `${base}-${getLanguage() === 'en' ? 'copy' : '副本'}${ext || '.gb'}`;
    const unique = dedupeName(desired, get().recent.map((r) => r.name));
    const now = Date.now();
    let bytes = await readSourceBytes(docId, sourceDoc.source.format);
    let format: FileFormat = sourceDoc.source.format;
    if (bytes === null) {
      const text = `>${unique.replace(/\.[^.]+$/, '')}\n${sourceDoc.sequence}\n`;
      bytes = new TextEncoder().encode(text);
      format = 'fasta';
    }
    const newDoc: SequenceDoc = {
      ...sourceDoc,
      id: generateDocId(),
      name: unique,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      dirty: false,
      source: {
        ...sourceDoc.source,
        format,
        fileName: unique,
        blobKey: '',
        importedAt: now,
      },
    };
    newDoc.source.blobKey = `${newDoc.id}:${format}`;
    try {
      await writeSource(newDoc.id, format, bytes, unique, newDoc.source.mime);
      const outcome = await writeDocument(newDoc);
      if (outcome === 'quota') {
        set({ status: 'error', error: 'err.storage.full' });
        return null;
      }
      const entry = toRecent(newDoc);
      await putRecent(entry);
      const recent = withRecent(entry, get().recent);
      set({ recent });
      usePrimerLibraryStore.getState().ingestDoc(newDoc);
      return newDoc;
    } catch (err) {
      console.error('[gp:docStore] duplicate failed', err);
      set({ error: storageErrorKey(err) });
      return null;
    }
  },

  addDigest: (enzymes) => {
    const current = get().current;
    if (current === null) {
      return;
    }
    const names: string[] = [];
    const seen = new Set<string>();
    for (const raw of enzymes) {
      const name = raw.trim();
      const key = name.toUpperCase();
      if (name === '' || seen.has(key)) {
        continue;
      }
      seen.add(key);
      names.push(name);
    }
    names.sort((a, b) => a.localeCompare(b));
    if (names.length === 0) {
      return;
    }
    const existing = current.digests ?? [];
    const duplicated = existing.some(
      (digest) =>
        digest.enzymes.length === names.length &&
        digest.enzymes.every((name, index) => name === names[index]),
    );
    if (duplicated) {
      return;
    }
    const digest: SavedDigest = {
      id: `digest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      enzymes: names,
      createdAt: Date.now(),
    };
    // 不改 updatedAt：记录不属于序列内容，避免触发酶切重扫
    set({ current: { ...current, digests: [...existing, digest], dirty: true } });
    scheduleFlush(get);
  },

  removeDigest: (id) => {
    const current = get().current;
    if (current === null) {
      return;
    }
    const existing = current.digests ?? [];
    if (!existing.some((digest) => digest.id === id)) {
      return;
    }
    set({
      current: { ...current, digests: existing.filter((digest) => digest.id !== id), dirty: true },
    });
    scheduleFlush(get);
  },

  rename: async (docId, name) => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return;
    }
    const state = get();
    const others = state.recent.filter((r) => r.docId !== docId).map((r) => r.name);
    const unique = dedupeName(trimmed, others);
    const target = state.current !== null && state.current.id === docId ? state.current : await loadDocument(docId);
    if (target === null) {
      set({ error: 'err.file.notFound' });
      return;
    }
    const next: SequenceDoc = { ...target, name: unique, updatedAt: Date.now() };
    await writeDocument(next);
    const entry: RecentEntry = { ...toRecent(next), name: unique };
    await putRecent(entry);
    const recent = withRecent(entry, get().recent);
    set({
      recent,
      current: state.current !== null && state.current.id === docId ? next : state.current,
    });
  },

  syncName: async (docId, name) => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return;
    }
    const state = get();
    const target =
      state.current !== null && state.current.id === docId ? state.current : await loadDocument(docId);
    if (target === null || target.name === trimmed) {
      return;
    }
    const next: SequenceDoc = { ...target, name: trimmed, updatedAt: Date.now() };
    await writeDocument(next);
    const entry = toRecent(next);
    await putRecent(entry);
    set({
      recent: withRecent(entry, get().recent),
      current: state.current !== null && state.current.id === docId ? next : state.current,
    });
  },

  remove: async (docId) => {
    const state = get();
    const target = state.recent.find((r) => r.docId === docId);
    await clearHistoryCache(docId);
    // 顺带清理这个文件自己的测序会话与历史记录
    await clearAlignData(docId);
    useAlignStore.getState().resetForDeletedDoc(docId);
    await removeDocument(docId);
    if (target !== undefined) {
      await removeSource(docId, target.format);
    }
    await removeRecent(docId);
    usePrimerLibraryStore.getState().removeDocSource(docId);
    const recent = state.recent.filter((item) => item.docId !== docId);
    if (state.current !== null && state.current.id === docId) {
      set({
        current: null,
        recent,
        undoStack: [],
        redoStack: [],
        originalBlobKey: null,
        largeFileMode: false,
        status: 'ready',
      });
    } else {
      set({ recent });
    }
  },

  dedupeDuplicates: async () => {
    const groups = new Map<string, RecentEntry[]>();
    for (const entry of get().recent) {
      const key = `${entry.name}|${entry.seqLength}`;
      const list = groups.get(key) ?? [];
      list.push(entry);
      groups.set(key, list);
    }
    for (const list of groups.values()) {
      if (list.length < 2) {
        continue;
      }
      list.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
      const keep = list[0];
      const keepDoc = await loadDocument(keep.docId);
      if (keepDoc === null) {
        continue;
      }
      for (const duplicate of list.slice(1)) {
        const doc = await loadDocument(duplicate.docId);
        // 只有序列完全一致才合并，避免误删同名但内容不同的文件
        if (doc === null || doc.sequence !== keepDoc.sequence) {
          continue;
        }
        await get().remove(duplicate.docId);
      }
    }
  },

  flush: async () => {
    const current = get().current;
    if (current === null || !current.dirty) {
      return;
    }
    const persisted: SequenceDoc = { ...current, dirty: false };
    const outcome = await writeDocument(persisted);
    if (outcome === 'quota') {
      set({ error: 'err.storage.full' });
      return;
    }
    await putRecent(toRecent(persisted));
    // 只在期间没有新编辑（引用未变）时把 dirty 落回 false
    if (get().current === current) {
      set({ current: persisted });
    }
  },

  readSequenceOf: async (docId) => {
    const doc = await loadDocument(docId);
    if (doc === null) {
      return null;
    }
    return { name: doc.name, sequence: doc.sequence };
  },

  restoreOriginal: async () => {
    const current = get().current;
    if (current === null) {
      return;
    }
    const bytes = await readSourceBytes(current.id, current.source.format);
    if (bytes === null) {
      set({ error: 'err.file.notFound' });
      return;
    }
    const parsed = parseFile(current.source.fileName, bytes, current.source.format);
    if (parsed.kind !== 'doc') {
      set({ error: 'err.parse.corrupt' });
      return;
    }
    const original = parsed.doc;
    const restored: SequenceDoc = {
      ...original,
      id: current.id,
      name: current.name,
      createdAt: current.createdAt,
      updatedAt: Date.now(),
      lastOpenedAt: current.lastOpenedAt,
      dirty: false,
      schemaVersion: current.schemaVersion,
      parseRevision: PARSE_REVISION,
      userEdited: false,
      editSeq: (current.editSeq ?? 0) + 1,
      source: { ...current.source },
    };
    await writeDocument(restored);
    await clearHistoryCache(restored.id);
    await putRecent(toRecent(restored));
    set({
      current: restored,
      undoStack: [],
      redoStack: [],
      largeFileMode: restored.seqLength > LARGE_FILE_BYTES,
      status: 'ready',
      error: null,
    });
  },
}));

/** 单/多记录 FASTA 场景下扩展名工具（供 UI 提示） */
export function extensionOfFormat(format: FileFormat): string {
  return extensionForFormat(format);
}

/**
 * 旧文档的解析规则迁移：低于当前 PARSE_REVISION 时从原始字节重新解析注释。
 *
 * 触发条件（全部满足才重解析，否则只记版本号，避免破坏用户数据）：
 *   - 格式是 genbank / snapgene / fasta；
 *   - 用户没编辑过（userEdited 不为 true）；
 *   - 原始字节仍可读；
 *   - 重新解析后的序列与当前序列仅大小写不同（防止历史编辑未标记时丢失修改）。
 * 重解析替换拓扑 / 标注 / 引物 / 备注，并在仅大小写不同时恢复原始文件的大小写；
 * 保留文档 id、名称、着色、时间戳与来源。
 */
async function migrateParseRevision(doc: SequenceDoc): Promise<SequenceDoc> {
  if ((doc.parseRevision ?? 0) >= PARSE_REVISION) {
    return doc;
  }
  const format = doc.source.format;
  if (format !== 'genbank' && format !== 'snapgene-dna' && format !== 'fasta') {
    return { ...doc, parseRevision: PARSE_REVISION };
  }
  if (doc.userEdited === true) {
    return { ...doc, parseRevision: PARSE_REVISION };
  }
  const bytes = await readSourceBytes(doc.id, format);
  if (bytes === null) {
    return { ...doc, parseRevision: PARSE_REVISION };
  }
  const parsed = parseFile(doc.source.fileName, bytes, format);
  if (parsed.kind !== 'doc') {
    return { ...doc, parseRevision: PARSE_REVISION };
  }
  const fresh = parsed.doc;
  if (fresh.sequence.toUpperCase() !== doc.sequence.toUpperCase()) {
    return { ...doc, parseRevision: PARSE_REVISION };
  }
  return {
    ...doc,
    sequence: fresh.sequence,
    topology: fresh.topology,
    features: fresh.features,
    primers: fresh.primers,
    notes: { ...doc.notes, ...fresh.notes },
    parseRevision: PARSE_REVISION,
    dirty: false,
  };
}
