/**
 * 酶库数据更新 store（设置页「酶库数据」卡片 + 启动自动检查）。
 *
 * 数据流：
 *   SettingsPage「酶库数据」卡片写入/读取本 store（数据源 URL、频率、立即检查）；
 *   AppShell 启动时调用 maybeAutoCheckEnzymeDataUpdate() 做静默自动检查；
 *   src/data/enzymes.ts 在模块加载时读取 overrideEnzymes 构建运行时酶索引；
 *   src/data/enzymeMeta.ts 的 getEnzymeMeta 在 overrideMeta 命中时优先使用。
 *
 * 远程数据源格式：JSON `{ version: string, enzymes: RawEnzyme[], meta?: object }`，
 * enzymes 每条至少 n / s / f5 / f3 / o / src（与 src/data/enzymes.json 同构），
 * s 仅允许 IUPAC 碱基代码。存入前全量校验，校验失败不落盘。
 *
 * 持久化：localStorage 同步键 `gp.enzymeDataUpdate.v1`（轻量数据，不走 IndexedDB）。
 */
import { create } from 'zustand';

export type EnzymeDataUpdateFrequency = 'manual' | 'weekly' | 'monthly';

/** 与 src/data/enzymes.ts 的 RawEnzyme 同构（归一化后字段齐全） */
export interface RawEnzymeRecord {
  n: string;
  s: string;
  f5: number;
  f3: number;
  s5: number | null;
  s3: number | null;
  o: number;
  os: string;
  t: number;
  it: number;
  c: 0 | 1;
  src: string;
}

/** 内置酶库数据版本唯一真源；src/data/enzymes.ts 以 ENZYME_DATA_VERSION 重导出 */
export const BUILTIN_ENZYME_DATA_VERSION = '1.2';

const KEY = 'gp.enzymeDataUpdate.v1';

/** 自动检查间隔：每周 7 天 / 每月 30 天 */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

export interface EnzymeDataUpdateState {
  frequency: EnzymeDataUpdateFrequency;
  /** 数据源 URL（空 = 使用内置数据） */
  sourceUrl: string;
  lastCheckedAt: number | null;
  lastUpdatedAt: number | null;
  /** 最近一次成功更新到的远程版本号 */
  remoteVersion: string | null;
  /** 更新成功后保存的完整 enzymes 数组（存入前已校验） */
  overrideEnzymes: RawEnzymeRecord[] | null;
  /** 远程 meta 对象（可选，enzymeMeta 合并时优先） */
  overrideMeta: Record<string, unknown> | null;
  setFrequency: (frequency: EnzymeDataUpdateFrequency) => void;
  setSourceUrl: (url: string) => void;
  /** 应用一次远程更新（version / enzymes 已经过 parseEnzymePayload 校验） */
  applyRemoteUpdate: (version: string, enzymes: RawEnzymeRecord[], meta: Record<string, unknown> | null) => void;
  /** 清除 override，回到内置数据（重启后生效） */
  restoreBuiltin: () => void;
}

interface Persisted {
  frequency: EnzymeDataUpdateFrequency;
  sourceUrl: string;
  lastCheckedAt: number | null;
  lastUpdatedAt: number | null;
  remoteVersion: string | null;
  overrideEnzymes: RawEnzymeRecord[] | null;
  overrideMeta: Record<string, unknown> | null;
}

const DEFAULTS: Persisted = {
  frequency: 'manual',
  sourceUrl: '',
  lastCheckedAt: null,
  lastUpdatedAt: null,
  remoteVersion: null,
  overrideEnzymes: null,
  overrideMeta: null,
};

function loadPersisted(): Persisted {
  if (typeof window === 'undefined') {
    return DEFAULTS;
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return DEFAULTS;
    }
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    return {
      frequency:
        parsed.frequency === 'weekly' || parsed.frequency === 'monthly' || parsed.frequency === 'manual'
          ? parsed.frequency
          : DEFAULTS.frequency,
      sourceUrl: typeof parsed.sourceUrl === 'string' ? parsed.sourceUrl : '',
      lastCheckedAt: typeof parsed.lastCheckedAt === 'number' ? parsed.lastCheckedAt : null,
      lastUpdatedAt: typeof parsed.lastUpdatedAt === 'number' ? parsed.lastUpdatedAt : null,
      remoteVersion: typeof parsed.remoteVersion === 'string' ? parsed.remoteVersion : null,
      overrideEnzymes: Array.isArray(parsed.overrideEnzymes) ? parsed.overrideEnzymes : null,
      overrideMeta:
        parsed.overrideMeta !== null &&
        parsed.overrideMeta !== undefined &&
        typeof parsed.overrideMeta === 'object' &&
        !Array.isArray(parsed.overrideMeta)
          ? (parsed.overrideMeta as Record<string, unknown>)
          : null,
    };
  } catch {
    return DEFAULTS;
  }
}

function savePersisted(state: Persisted): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 配额满 / 隐私模式：偏好保存失败不影响功能
  }
}

export const useEnzymeDataUpdateStore = create<EnzymeDataUpdateState>((set) => ({
  ...loadPersisted(),
  setFrequency: (frequency) => set({ frequency }),
  setSourceUrl: (sourceUrl) => set({ sourceUrl: sourceUrl.trim() }),
  applyRemoteUpdate: (version, enzymes, meta) =>
    set({
      overrideEnzymes: enzymes,
      overrideMeta: meta,
      remoteVersion: version,
      lastUpdatedAt: Date.now(),
    }),
  restoreBuiltin: () =>
    set({ overrideEnzymes: null, overrideMeta: null, remoteVersion: null, lastUpdatedAt: null }),
}));

// 订阅持久化（全量字段）
useEnzymeDataUpdateStore.subscribe((state) => {
  savePersisted({
    frequency: state.frequency,
    sourceUrl: state.sourceUrl,
    lastCheckedAt: state.lastCheckedAt,
    lastUpdatedAt: state.lastUpdatedAt,
    remoteVersion: state.remoteVersion,
    overrideEnzymes: state.overrideEnzymes,
    overrideMeta: state.overrideMeta,
  });
});

/* ---------------- 远程数据校验 ---------------- */

/** s 仅允许 IUPAC 碱基代码 */
const IUPAC = /^[ACGTRYSWKMBDHVN]+$/;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 单条酶记录校验 + 归一化（缺失的可推导字段用安全默认值补齐）；不合法返回 null */
function toRecord(raw: unknown): RawEnzymeRecord | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.n !== 'string' || r.n.trim() === '') {
    return null;
  }
  if (typeof r.s !== 'string' || !IUPAC.test(r.s.toUpperCase())) {
    return null;
  }
  if (!isFiniteNumber(r.f5) || !isFiniteNumber(r.f3) || !isFiniteNumber(r.o)) {
    return null;
  }
  if (typeof r.src !== 'string' || r.src.trim() === '') {
    return null;
  }
  return {
    n: r.n.trim(),
    s: r.s.toUpperCase(),
    f5: r.f5,
    f3: r.f3,
    s5: isFiniteNumber(r.s5) ? r.s5 : null,
    s3: isFiniteNumber(r.s3) ? r.s3 : null,
    o: r.o,
    os: typeof r.os === 'string' ? r.os : '',
    t: isFiniteNumber(r.t) ? r.t : 37,
    it: isFiniteNumber(r.it) ? r.it : 65,
    c: r.c === 1 ? 1 : 0,
    src: r.src.trim(),
  };
}

export interface ParsedEnzymePayload {
  version: string;
  enzymes: RawEnzymeRecord[];
  meta: Record<string, unknown> | null;
}

/**
 * 校验远程 payload：`{ version, enzymes, meta? }`。
 * enzymes 任一条不合法即整体拒绝（返回 null），绝不部分落盘。
 */
export function parseEnzymePayload(data: unknown): ParsedEnzymePayload | null {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const d = data as Record<string, unknown>;
  if (typeof d.version !== 'string' || d.version.trim() === '') {
    return null;
  }
  if (!Array.isArray(d.enzymes) || d.enzymes.length === 0) {
    return null;
  }
  const enzymes: RawEnzymeRecord[] = [];
  for (const item of d.enzymes) {
    const record = toRecord(item);
    if (record === null) {
      return null;
    }
    enzymes.push(record);
  }
  let meta: Record<string, unknown> | null = null;
  if (d.meta !== undefined && d.meta !== null) {
    if (typeof d.meta !== 'object' || Array.isArray(d.meta)) {
      return null;
    }
    meta = d.meta as Record<string, unknown>;
  }
  return { version: d.version.trim(), enzymes, meta };
}

/* ---------------- 检查更新 ---------------- */

export type EnzymeDataUpdateResult = 'updated' | 'upToDate' | 'invalid' | 'network' | 'noUrl';

/**
 * 立即检查更新（设置页按钮 / 自动检查共用）。
 * 返回结果码，toast 由调用方决定（自动检查静默）。
 * 无论成败都记录 lastCheckedAt。
 */
export async function checkEnzymeDataUpdate(): Promise<EnzymeDataUpdateResult> {
  const url = useEnzymeDataUpdateStore.getState().sourceUrl.trim();
  if (url === '') {
    return 'noUrl';
  }
  let data: unknown = null;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      useEnzymeDataUpdateStore.setState({ lastCheckedAt: Date.now() });
      return 'network';
    }
    data = await res.json();
  } catch {
    useEnzymeDataUpdateStore.setState({ lastCheckedAt: Date.now() });
    return 'network';
  }
  const parsed = parseEnzymePayload(data);
  useEnzymeDataUpdateStore.setState({ lastCheckedAt: Date.now() });
  if (parsed === null) {
    return 'invalid';
  }
  const state = useEnzymeDataUpdateStore.getState();
  const current =
    state.overrideEnzymes !== null ? (state.remoteVersion ?? BUILTIN_ENZYME_DATA_VERSION) : BUILTIN_ENZYME_DATA_VERSION;
  if (parsed.version === current) {
    return 'upToDate';
  }
  state.applyRemoteUpdate(parsed.version, parsed.enzymes, parsed.meta);
  return 'updated';
}

/**
 * 启动自动检查（AppShell 挂载时调用）：
 * frequency != manual 且配置了 URL 且距上次检查超过间隔（每周 7 天 / 每月 30 天）
 * 时静默执行一次同样的检查流程；失败不 toast，只记录 lastCheckedAt。
 */
export async function maybeAutoCheckEnzymeDataUpdate(): Promise<void> {
  const state = useEnzymeDataUpdateStore.getState();
  if (state.frequency === 'manual' || state.sourceUrl.trim() === '') {
    return;
  }
  const interval = state.frequency === 'weekly' ? WEEK_MS : MONTH_MS;
  if (state.lastCheckedAt !== null && Date.now() - state.lastCheckedAt < interval) {
    return;
  }
  await checkEnzymeDataUpdate();
}

/* ---------------- 供 data 层读取 override ---------------- */

/**
 * 读取已持久化的 override 酶数组（enzymes.ts 模块加载时调用）。
 * 存入前已校验，这里复检防御手改 localStorage；任一条不合法返回 null（回退内置）。
 */
export function loadValidatedOverride(): RawEnzymeRecord[] | null {
  const override = useEnzymeDataUpdateStore.getState().overrideEnzymes;
  if (override === null || override.length === 0) {
    return null;
  }
  const validated: RawEnzymeRecord[] = [];
  for (const item of override) {
    const record = toRecord(item);
    if (record === null) {
      return null;
    }
    validated.push(record);
  }
  return validated;
}

/** 读取 override meta（enzymeMeta 合并时优先）；未配置返回 null */
export function readOverrideMeta(): Record<string, unknown> | null {
  return useEnzymeDataUpdateStore.getState().overrideMeta;
}

export default useEnzymeDataUpdateStore;
