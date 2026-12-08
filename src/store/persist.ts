/**
 * IndexedDB 持久化（ARCHITECTURE §8.2）。
 *
 * 存储布局：**一个数据库 + 一个对象仓库 `kv` + key 前缀分命名空间**
 *   file:<docId>:<format>  原始字节 Blob（导入即复制，此后不再碰源 URI）
 *   doc:<docId>            SequenceDoc 全量对象
 *   settings:app           单条 AppSettings
 *   recent:<docId>         最近文件元数据（单独存，避免启动时反序列化几十 MB 序列）
 *
 * 为什么不用「一个 DB 四个 object store」：`idb-keyval.createStore(db, store)` 内部是
 * `indexedDB.open(dbName)`（不传 version），而 `onupgradeneeded` 只在**首次创建该数据库**
 * 时触发一次。于是第二个 `createStore` 连到的是已存在的 version 1 旧库，不会再升级，
 * 其余仓库永远不会被创建 —— 任何 get/set 都会抛
 * `NotFoundError: One of the specified object stores was not found`。
 * 这是确定性故障（不是竞态），因此改为「单一仓库 + 前缀命名空间」。
 *
 * 本模块只做「读写 + 自愈 + 配额」，不含业务规则；业务事务在 docStore 里按
 * files → documents → recent 的顺序提交（recent 是提交点）。
 */
import { del, entries, get, keys, set, type UseStore } from 'idb-keyval';

import type { AppSettings, DocId, FileFormat, RecentEntry, SequenceDoc } from '../types';
import { DEFAULT_PRIMER_PARAMS } from '../core/primers';
import { DEFAULT_TM_OPTIONS } from '../core/tm';

const DB_NAME = 'genepocket';
const STORE_NAME = 'kv';

/** 最近文件上限（PRD F-04） */
export const MAX_RECENT = 20;

/** 超过 7 天且不在 recent 里的孤儿文档会被清理 */
const ORPHAN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const K_SETTINGS = 'settings:app';
/** 测序比对会话：按当前打开的序列文件隔离（key 后缀 = docId，无文件时为 __none__） */
const P_ALIGN_SESSION = 'align:session:';
/** v2.3.0 的全局会话（仅为兼容迁移保留读取，不再写入） */
const K_ALIGN_SESSION_LEGACY = 'align:session';
/** 测序比对历史记录：按文件隔离，一条记录 = 一条读段的比对结果 */
const P_ALIGN_HISTORY = 'align:history:';
/** 多序列比对历史记录：与打开的文件无关 */
const K_MULTI_HISTORY = 'multi:history';
const P_DOC = 'doc:';
const P_FILE = 'file:';
const P_RECENT = 'recent:';
/** 自愈探针 key（写入后立刻删除） */
const K_PROBE = '__probe__';

/** 原始字节的 value 结构 */
export interface StoredSource {
  blob: Blob;
  name: string;
  mime: string;
}

/** 默认设置（「恢复默认」也用它） */
export function createDefaultSettings(): AppSettings {
  return {
    schemaVersion: 3,
    themeMode: 'system',
    language: 'zh',
    tm: { ...DEFAULT_TM_OPTIONS },
    primerParams: { ...DEFAULT_PRIMER_PARAMS },
    enzymeSet: 'common',
    myEnzymes: [],
    seqView: {
      mode: 'multi',
      fontSizePx: 14,
      colorBases: false,
      baseCase: 'original',
      // 氨基酸翻译行是 9 层序列块的固定一层，默认显示
      showTranslation: true,
      showFeatureTrack: true,
      showEnzymeTrack: true,
      showRuler: true,
      translationFrames: [0],
    },
    exportLineWidth: 60,
    copyWithLineBreaks: false,
    seenLongSeqWarning: false,
  };
}

function kDoc(docId: DocId): string {
  return `${P_DOC}${docId}`;
}

function kFile(docId: DocId, format: FileFormat): string {
  return `${P_FILE}${docId}:${format}`;
}

function kRecent(docId: DocId): string {
  return `${P_RECENT}${docId}`;
}

/** 库版本：v2 起固定为「单仓库 kv」。旧版（v1，多仓库命名）会在这里被升级修正 */
const DB_VERSION = 2;

/** 打开数据库的连接缓存（延迟创建，Node/SSR 下不在 import 期抛错） */
let dbPromise: Promise<IDBDatabase> | null = null;

/**
 * 打开数据库：**显式指定 version**，在 `onupgradeneeded` 里一次性建好 `kv` 仓库。
 *
 * 这是 P0 修复的核心：idb-keyval 的 `createStore` 用 `open(dbName)`（不带 version），
 * 旧库已存在时不会再触发 upgrade，第二个仓库永远建不出来。显式 version 2 让
 * 「v1 旧库 → v2 单仓库」的升级路径一定被执行，并且不丢已有数据。
 */
function openDb(): Promise<IDBDatabase> {
  if (dbPromise !== null) {
    return dbPromise;
  }
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('[gp:persist] indexedDB is unavailable'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('open failed'));
      return;
    }

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      // 另一个标签页升级了库 → 主动让出连接，下次重新打开
      database.onversionchange = () => {
        database.close();
        dbPromise = null;
      };
      resolve(database);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('[gp:persist] open failed'));
    };
    request.onblocked = () => {
      console.warn('[gp:persist] open blocked by another connection');
    };
  });
  return dbPromise;
}

/** 一次事务的 UseStore：让 idb-keyval 的 get/set/del/entries/keys 复用我们的连接 */
const useStore: UseStore = <T>(
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => T | PromiseLike<T>,
): Promise<T> =>
  openDb().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        let transaction: IDBTransaction;
        try {
          transaction = database.transaction(STORE_NAME, mode);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('transaction failed'));
          return;
        }
        const store = transaction.objectStore(STORE_NAME);
        let result: T;
        let failed = false;
        Promise.resolve(callback(store)).then(
          (value) => {
            result = value;
          },
          (err: unknown) => {
            failed = true;
            reject(err instanceof Error ? err : new Error('operation failed'));
          },
        );
        transaction.oncomplete = () => {
          if (!failed) {
            resolve(result);
          }
        };
        transaction.onerror = () => {
          if (!failed) {
            failed = true;
            reject(transaction.error ?? new Error('transaction error'));
          }
        };
        transaction.onabort = () => {
          if (!failed) {
            failed = true;
            reject(transaction.error ?? new Error('transaction aborted'));
          }
        };
      }),
  );

/** 仓储句柄 */
function db(): UseStore {
  if (typeof indexedDB === 'undefined') {
    throw new Error('[gp:persist] indexedDB is unavailable');
  }
  return useStore;
}

// ---------------------------------------------------------------------------
// 自愈与错误判定
// ---------------------------------------------------------------------------

/** 库结构不可用（仓库缺失 / 版本冲突）判定 */
function isBrokenDatabase(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'NotFoundError' || err.name === 'VersionError')
  );
}

/** 配额错误判定（Chrome/WebView 抛 DOMException，name = QuotaExceededError） */
function isQuotaError(err: unknown): boolean {
  if (err instanceof Error) {
    return err.name === 'QuotaExceededError' || /quota/i.test(err.message);
  }
  return false;
}

/** 删除整个数据库（坏库重建；调用前已关闭本模块持有的连接） */
function deleteDatabase(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve();
      return;
    }
    try {
      const request = indexedDB.deleteDatabase(DB_NAME);
      const done = (): void => resolve();
      request.onsuccess = done;
      request.onerror = done;
      request.onblocked = done;
    } catch (err) {
      console.warn('[gp:persist] deleteDatabase failed', err);
      resolve();
    }
  });
}

/** 每个数据库只重建一次，避免坏库死循环 */
let healAttempted = false;

/** 执行仓储操作；遇到仓库缺失则重建数据库后重试一次 */
async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (err) {
    if (!isBrokenDatabase(err) || healAttempted) {
      throw err;
    }
    healAttempted = true;
    console.warn('[gp:persist] database structure unusable, rebuilding', err);
    if (dbPromise !== null) {
      try {
        (await dbPromise).close();
      } catch {
        // 连接本来就失败，忽略
      }
      dbPromise = null;
    }
    await deleteDatabase();
    return operation();
  }
}

/**
 * 启动探针：确认 `kv` 仓库可读写。
 * 旧版本留下的库（只有 files/documents/... 等仓库）会在这里被识别并重建。
 */
async function ensureStore(): Promise<void> {
  await guarded(async () => {
    await set(K_PROBE, 1, db());
    await del(K_PROBE, db());
  });
}

// ---------------------------------------------------------------------------
// settings
// ---------------------------------------------------------------------------

/** 老版本设置补齐缺省字段（手写迁移，不做重建） */
function migrateSettings(stored: Partial<AppSettings>): AppSettings {
  const def = createDefaultSettings();
  const merged: AppSettings = {
    ...def,
    ...stored,
    tm: { ...def.tm, ...(stored.tm ?? {}) },
    primerParams: { ...def.primerParams, ...(stored.primerParams ?? {}) },
    seqView: { ...def.seqView, ...(stored.seqView ?? {}) },
    myEnzymes: Array.isArray(stored.myEnzymes)
      ? stored.myEnzymes.filter((name) => typeof name === 'string')
      : [],
    exportLineWidth:
      stored.exportLineWidth === 0
        ? 0
        : typeof stored.exportLineWidth === 'number' && Number.isFinite(stored.exportLineWidth)
          ? Math.max(30, Math.min(120, Math.round(stored.exportLineWidth)))
          : 60,
  };
  // v1 默认显示小写（导入时又强制转大写），v2 改为随原始文件；老用户只迁移一次
  if ((stored.schemaVersion ?? 1) < 2) {
    merged.seqView = { ...merged.seqView, baseCase: 'original' };
  }
  // v3：Tm 默认体系改为 0.25 µM / 50 mM / 0 / 0。
  // 只迁移「仍是旧版默认值」的用户，手动改过参数的不动。
  if ((stored.schemaVersion ?? 1) < 3) {
    const tm = stored.tm;
    const oldDefault =
      tm === undefined ||
      (tm.primerConc === 0.5 && tm.naConc === 50 && tm.mgConc === 2 && tm.dntpConc === 0.2);
    if (oldDefault) {
      merged.tm = { ...def.tm };
    }
  }
  merged.schemaVersion = def.schemaVersion;
  return merged;
}

export async function loadSettings(): Promise<AppSettings> {
  const stored = await guarded(() => get<Partial<AppSettings>>(K_SETTINGS, db()));
  const migrated = migrateSettings(stored ?? {});
  if (stored === undefined || stored.schemaVersion !== migrated.schemaVersion) {
    await saveSettings(migrated);
  }
  return migrated;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await guarded(() => set(K_SETTINGS, settings, db()));
}

/** 读取某个文件的测序比对会话；没有或损坏时返回 null */
export async function loadAlignSession<T>(docKey: string): Promise<T | null> {
  try {
    const value = await guarded(() => get<T>(`${P_ALIGN_SESSION}${docKey}`, db()));
    return value === undefined ? null : value;
  } catch {
    return null;
  }
}

/** 保存某个文件的测序比对会话 */
export async function saveAlignSession(docKey: string, value: unknown): Promise<void> {
  try {
    await guarded(() => set(`${P_ALIGN_SESSION}${docKey}`, value, db()));
  } catch {
    // 存储不可用 / 配额满：不影响当前比对
  }
}

/** 清空某个文件的测序比对会话 */
export async function clearAlignSession(docKey: string): Promise<void> {
  try {
    await guarded(() => del(`${P_ALIGN_SESSION}${docKey}`, db()));
  } catch {
    // ignore
  }
}

/** 读取 v2.3.0 遗留的全局会话（仅用于迁移判断） */
export async function loadLegacyAlignSession<T>(): Promise<T | null> {
  try {
    const value = await guarded(() => get<T>(K_ALIGN_SESSION_LEGACY, db()));
    return value === undefined ? null : value;
  } catch {
    return null;
  }
}

/** 删除遗留的全局会话 */
export async function clearLegacyAlignSession(): Promise<void> {
  try {
    await guarded(() => del(K_ALIGN_SESSION_LEGACY, db()));
  } catch {
    // ignore
  }
}

/** 读取某个文件的测序比对历史（按时间倒序由调用方维护） */
export async function loadAlignHistory<T>(docKey: string): Promise<T[]> {
  try {
    const value = await guarded(() => get<T[]>(`${P_ALIGN_HISTORY}${docKey}`, db()));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

/** 保存某个文件的测序比对历史 */
export async function saveAlignHistory(docKey: string, list: readonly unknown[]): Promise<void> {
  try {
    await guarded(() => set(`${P_ALIGN_HISTORY}${docKey}`, list, db()));
  } catch {
    // 存储不可用 / 配额满：不影响当前浏览
  }
}

/** 删除某个文件的全部测序比对数据（会话 + 历史），删除文件时调用 */
export async function clearAlignData(docId: string): Promise<void> {
  await clearAlignSession(docId);
  try {
    await guarded(() => del(`${P_ALIGN_HISTORY}${docId}`, db()));
  } catch {
    // ignore
  }
}

/** 读取多序列比对历史（与打开的文件无关） */
export async function loadMultiHistory<T>(): Promise<T[]> {
  try {
    const value = await guarded(() => get<T[]>(K_MULTI_HISTORY, db()));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

/** 保存多序列比对历史 */
export async function saveMultiHistory(list: readonly unknown[]): Promise<void> {
  try {
    await guarded(() => set(K_MULTI_HISTORY, list, db()));
  } catch {
    // 存储不可用 / 配额满：不影响当前比对
  }
}

// ---------------------------------------------------------------------------
// recent
// ---------------------------------------------------------------------------

/** 读最近文件（按 lastOpenedAt 降序，非法项已排除） */
export async function loadRecent(): Promise<RecentEntry[]> {
  const all = await guarded(() => entries<string, RecentEntry>(db()));
  const out: RecentEntry[] = [];
  for (const [key, entry] of all) {
    if (typeof key !== 'string' || !key.startsWith(P_RECENT) || entry === undefined) {
      continue;
    }
    if (
      typeof entry.docId === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.seqLength === 'number' &&
      typeof entry.lastOpenedAt === 'number'
    ) {
      out.push(entry);
    }
  }
  out.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  return out;
}

export async function putRecent(entry: RecentEntry): Promise<void> {
  await guarded(() => set(kRecent(entry.docId), entry, db()));
}

export async function removeRecent(docId: DocId): Promise<void> {
  await guarded(() => del(kRecent(docId), db()));
}

/**
 * 淘汰超出 MAX_RECENT 的最旧记录（连同 documents / files 一起删）。
 * @returns 淘汰后的 recent 列表
 */
export async function pruneRecent(list?: RecentEntry[]): Promise<RecentEntry[]> {
  const all = (list ?? (await loadRecent())).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  const keep = all.slice(0, MAX_RECENT);
  const drop = all.slice(MAX_RECENT);
  for (const entry of drop) {
    await removeDocument(entry.docId);
    await removeSource(entry.docId, entry.format);
    await removeRecent(entry.docId);
    await clearAlignData(entry.docId);
  }
  return keep;
}

// ---------------------------------------------------------------------------
// documents
// ---------------------------------------------------------------------------

export async function loadDocument(docId: DocId): Promise<SequenceDoc | null> {
  const doc = await guarded(() => get<SequenceDoc>(kDoc(docId), db()));
  return doc ?? null;
}

export async function hasDocument(docId: DocId): Promise<boolean> {
  const doc = await guarded(() => get<SequenceDoc>(kDoc(docId), db()));
  return doc !== undefined && doc !== null;
}

/** 清理最旧的 n 条（配额不足时用），返回被清理的 docId */
export async function evictOldest(n: number): Promise<DocId[]> {
  const list = await loadRecent();
  const victims = list.slice(Math.max(0, list.length - n));
  for (const entry of victims) {
    await removeDocument(entry.docId);
    await removeSource(entry.docId, entry.format);
    await removeRecent(entry.docId);
    await clearAlignData(entry.docId);
  }
  return victims.map((victim) => victim.docId);
}

/**
 * 写文档；配额不足时清理最旧 3 条并重试一次。
 * @returns 'ok' | 'quota'（'quota' 时不写 recent，导入按失败处理）
 */
export async function writeDocument(doc: SequenceDoc): Promise<'ok' | 'quota'> {
  try {
    await guarded(() => set(kDoc(doc.id), doc, db()));
    return 'ok';
  } catch (err) {
    if (!isQuotaError(err)) {
      throw err;
    }
    await evictOldest(3);
    try {
      await guarded(() => set(kDoc(doc.id), doc, db()));
      return 'ok';
    } catch (retryErr) {
      if (isQuotaError(retryErr)) {
        return 'quota';
      }
      throw retryErr;
    }
  }
}

export async function removeDocument(docId: DocId): Promise<void> {
  await guarded(() => del(kDoc(docId), db()));
}

// ---------------------------------------------------------------------------
// files（原始字节）
// ---------------------------------------------------------------------------

export function sourceKey(docId: DocId, format: FileFormat): string {
  return kFile(docId, format);
}

export async function writeSource(
  docId: DocId,
  format: FileFormat,
  bytes: Uint8Array,
  name: string,
  mime: string,
): Promise<void> {
  const value: StoredSource = { blob: new Blob([bytes], { type: mime }), name, mime };
  await guarded(() => set(kFile(docId, format), value, db()));
}

export async function readSource(docId: DocId, format: FileFormat): Promise<StoredSource | null> {
  const value = await guarded(() => get<StoredSource>(kFile(docId, format), db()));
  return value ?? null;
}

export async function removeSource(docId: DocId, format: FileFormat): Promise<void> {
  await guarded(() => del(kFile(docId, format), db()));
}

/** Blob → Uint8Array（「恢复原始文件」与重新解析用） */
export async function readSourceBytes(
  docId: DocId,
  format: FileFormat,
): Promise<Uint8Array | null> {
  const stored = await readSource(docId, format);
  if (stored === null) {
    return null;
  }
  const buffer = await stored.blob.arrayBuffer();
  return new Uint8Array(buffer);
}

// ---------------------------------------------------------------------------
// 启动自愈
// ---------------------------------------------------------------------------

/**
 * 启动流程：
 * 1. 探针确保 `kv` 仓库可读写（旧库结构不对则整库重建）
 * 2. 读设置（缺失则写默认值）
 * 3. 读 recent 并逐条校验 documents（坏记录直接移除，不弹窗轰炸）
 * 4. 清理 7 天以上的孤儿文档
 * 5. 淘汰 > 20 条
 */
export async function bootStorage(): Promise<{
  settings: AppSettings;
  recent: RecentEntry[];
}> {
  await ensureStore();

  const settings = await loadSettings();
  const stored = await loadRecent();

  const healed: RecentEntry[] = [];
  for (const entry of stored) {
    const doc = await loadDocument(entry.docId);
    const valid =
      doc !== null &&
      typeof doc.sequence === 'string' &&
      doc.seqLength === doc.sequence.length &&
      Array.isArray(doc.features) &&
      Array.isArray(doc.primers);
    if (!valid) {
      console.warn('[gp:persist] dropping broken recent entry', entry.docId);
      await removeDocument(entry.docId);
      await removeSource(entry.docId, entry.format);
      await removeRecent(entry.docId);
      continue;
    }
    // v1.1.5 新增 byteSize：旧记录在这里用 documents 里的 source.byteSize 回填
    const byteSize =
      doc.source !== undefined && typeof doc.source.byteSize === 'number'
        ? doc.source.byteSize
        : undefined;
    if (byteSize !== undefined && entry.byteSize !== byteSize) {
      const enriched: RecentEntry = { ...entry, byteSize };
      await putRecent(enriched);
      healed.push(enriched);
      continue;
    }
    healed.push(entry);
  }

  const trimmed = await pruneRecent(healed);

  // 孤儿清理：documents 里有、recent 里没有、且已过期
  const now = Date.now();
  const knownIds = new Set(trimmed.map((entry) => entry.docId));
  const allKeys = await guarded(() => keys<string>(db()));
  for (const key of allKeys) {
    if (typeof key !== 'string' || !key.startsWith(P_DOC)) {
      continue;
    }
    const docId = key.slice(P_DOC.length);
    if (knownIds.has(docId)) {
      continue;
    }
    const doc = await loadDocument(docId);
    if (doc === null) {
      await del(key, db());
      continue;
    }
    if (now - doc.updatedAt > ORPHAN_TTL_MS) {
      await removeDocument(docId);
      await removeSource(docId, doc.source.format);
    }
  }

  return { settings, recent: trimmed };
}
