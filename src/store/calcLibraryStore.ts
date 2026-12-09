/**
 * 计算器资料库：序列页保存的选区 + 计算器保存的反应体系。
 *
 * 存储位置：应用私有持久目录 `files/`（Android：`/data/user/0/cn.genepocket.app/files/`）
 * 下的 `saved-selections.json` / `saved-reactions.json` / `saved-calculations.json`。
 * 该目录只会在卸载应用或「清除应用数据」时删除，系统清理缓存不会影响。
 * 2.4.6 之前写在 `cache/` 目录，启动读取时自动迁移到 `files/`；
 * 非原生或不可写时回落 localStorage，功能不丢。
 *
 * 与旧版的区别：不再随输入自动记忆，只有用户点「应用」/「保存为选区」才落盘。
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { create } from 'zustand';

/** 序列页「保存为选区」的一条记录 */
export interface SavedSelection {
  id: string;
  /** 显示名（选区 1 / 选区 2 …） */
  name: string;
  /** 碱基数（= end - start） */
  length: number;
  /** 0-based 含 */
  start: number;
  /** 0-based 不含 */
  end: number;
  /** 来源文档名（展示用） */
  docName: string;
  createdAt: number;
}

/** 反应体系里的一行（与 GibsonPage 的表单结构一致） */
export interface SavedReactionRow {
  id: string;
  concentration: string;
  length: string;
  ratio: string;
}

/** 计算器保存的一条反应体系 */
export interface SavedReaction {
  id: string;
  name: string;
  vector: SavedReactionRow;
  fragments: SavedReactionRow[];
  totalVolume: string;
  dnaVolume: string;
  createdAt: number;
  updatedAt: number;
}

/** 通用计算器记录类型（DpnI 酶量 / 酶切反应体系） */
export type SavedCalculationKind = 'dpni' | 'digest';

/** 通用计算器保存的一条记录（payload 为各计算器自己的表单快照） */
export interface SavedCalculation {
  id: string;
  kind: SavedCalculationKind;
  name: string;
  payload: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

const SELECTION_FILE = 'saved-selections.json';
const REACTION_FILE = 'saved-reactions.json';
const CALCULATION_FILE = 'saved-calculations.json';
const SELECTION_KEY = 'gp.savedSelections.v1';
const REACTION_KEY = 'gp.savedReactions.v1';
const CALCULATION_KEY = 'gp.savedCalculations.v1';

const native = (): boolean => Capacitor.isNativePlatform();

/** 读取指定目录下的 JSON；文件不存在或损坏 → null */
async function readNativeJson(file: string, directory: Directory): Promise<unknown | null> {
  try {
    const result = await Filesystem.readFile({
      path: file,
      directory,
      encoding: Encoding.UTF8,
    });
    if (typeof result.data === 'string') {
      return JSON.parse(result.data);
    }
  } catch {
    // 文件不存在属于正常情况
  }
  return null;
}

/** 写入应用私有持久目录（仅卸载 / 清除应用数据时删除） */
async function writeNativeJson(file: string, value: unknown): Promise<void> {
  await Filesystem.writeFile({
    path: file,
    data: JSON.stringify(value),
    directory: Directory.Data,
    encoding: Encoding.UTF8,
    recursive: true,
  });
}

/** 读 JSON（持久目录 → 旧 cache 目录 → localStorage），旧位置的数据自动迁移 */
async function readJson(file: string, key: string): Promise<unknown> {
  if (native()) {
    const current = await readNativeJson(file, Directory.Data);
    if (current !== null) {
      return current;
    }
    // 2.4.6 之前的缓存目录：读取一次后迁移到持久目录，避免系统清理缓存丢数据
    const legacy = await readNativeJson(file, Directory.ExternalCache);
    if (legacy !== null) {
      try {
        await writeNativeJson(file, legacy);
        await Filesystem.deleteFile({ path: file, directory: Directory.ExternalCache });
      } catch {
        // 迁移失败则保留旧文件，下次启动再试
      }
      return legacy;
    }
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw);
    // 原生端顺带迁入持久目录，之后不再依赖 localStorage
    if (native()) {
      try {
        await writeNativeJson(file, parsed);
      } catch {
        // 写入失败时继续用 localStorage
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

/** 写 JSON（持久目录优先，失败回落 localStorage） */
async function writeJson(file: string, key: string, value: unknown): Promise<void> {
  if (native()) {
    try {
      await writeNativeJson(file, value);
      return;
    } catch {
      // 持久目录不可写 → 走 localStorage
    }
  }
  const text = JSON.stringify(value);
  try {
    window.localStorage.setItem(key, text);
  } catch {
    // ignore：隐私模式 / 配额满时不影响使用
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function parseSelections(raw: unknown): SavedSelection[] {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    return [];
  }
  const out: SavedSelection[] = [];
  raw.items.forEach((item) => {
    if (!isRecord(item)) {
      return;
    }
    if (
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.length !== 'number' ||
      typeof item.start !== 'number' ||
      typeof item.end !== 'number'
    ) {
      return;
    }
    out.push({
      id: item.id,
      name: item.name,
      length: item.length,
      start: item.start,
      end: item.end,
      docName: typeof item.docName === 'string' ? item.docName : '',
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    });
  });
  return out;
}

function parseRow(value: unknown, fallbackId: string): SavedReactionRow | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.concentration !== 'string' ||
    typeof value.length !== 'string' ||
    typeof value.ratio !== 'string'
  ) {
    return null;
  }
  return {
    id: typeof value.id === 'string' && value.id !== '' ? value.id : fallbackId,
    concentration: value.concentration,
    length: value.length,
    ratio: value.ratio,
  };
}

function parseReactions(raw: unknown): SavedReaction[] {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    return [];
  }
  const out: SavedReaction[] = [];
  raw.items.forEach((item) => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
      return;
    }
    const vector = parseRow(item.vector, 'vector');
    if (vector === null) {
      return;
    }
    const fragments = Array.isArray(item.fragments)
      ? item.fragments
          .map((row, index) => parseRow(row, `frag-${index + 1}`))
          .filter((row): row is SavedReactionRow => row !== null)
      : [];
    const updatedAt = typeof item.updatedAt === 'number' ? item.updatedAt : Date.now();
    out.push({
      id: item.id,
      name: item.name,
      vector,
      fragments,
      totalVolume: typeof item.totalVolume === 'string' ? item.totalVolume : '',
      dnaVolume: typeof item.dnaVolume === 'string' ? item.dnaVolume : '',
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : updatedAt,
      updatedAt,
    });
  });
  return out;
}

function parseCalculations(raw: unknown): SavedCalculation[] {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    return [];
  }
  const out: SavedCalculation[] = [];
  raw.items.forEach((item) => {
    if (!isRecord(item)) {
      return;
    }
    if (
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      (item.kind !== 'dpni' && item.kind !== 'digest') ||
      !isRecord(item.payload)
    ) {
      return;
    }
    const updatedAt = typeof item.updatedAt === 'number' ? item.updatedAt : Date.now();
    out.push({
      id: item.id,
      kind: item.kind,
      name: item.name,
      payload: item.payload,
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : updatedAt,
      updatedAt,
    });
  });
  return out;
}

/** 生成不会和现有 id 冲突的本地 id */
function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export interface CalcLibraryState {
  selections: SavedSelection[];
  reactions: SavedReaction[];
  calculations: SavedCalculation[];
  /** 是否已经读过磁盘（避免重复读 / 覆盖写） */
  loaded: boolean;
  ensureLoaded: () => Promise<void>;
  /** 保存一条选区（返回刚保存的记录） */
  addSelection: (input: {
    name: string;
    start: number;
    end: number;
    docName: string;
  }) => SavedSelection;
  removeSelection: (id: string) => void;
  /** 新建或覆盖一条反应体系（传 id = 覆盖原记录） */
  saveReaction: (input: {
    id?: string;
    name: string;
    vector: SavedReactionRow;
    fragments: SavedReactionRow[];
    totalVolume: string;
    dnaVolume: string;
  }) => SavedReaction;
  renameReaction: (id: string, name: string) => void;
  removeReactions: (ids: readonly string[]) => void;
  /** 新建或覆盖一条通用计算器记录（传 id = 覆盖原记录） */
  saveCalculation: (input: {
    id?: string;
    kind: SavedCalculationKind;
    name: string;
    payload: Record<string, unknown>;
  }) => SavedCalculation;
  renameCalculation: (id: string, name: string) => void;
  removeCalculations: (ids: readonly string[]) => void;
  /** 清空全部保存的选区与反应体系（缓存管理用） */
  clearAll: () => void;
}

export const useCalcLibraryStore = create<CalcLibraryState>()((set, get) => ({
  selections: [],
  reactions: [],
  calculations: [],
  loaded: false,

  ensureLoaded: async () => {
    if (get().loaded) {
      return;
    }
    set({ loaded: true });
    const [rawSelections, rawReactions, rawCalculations] = await Promise.all([
      readJson(SELECTION_FILE, SELECTION_KEY),
      readJson(REACTION_FILE, REACTION_KEY),
      readJson(CALCULATION_FILE, CALCULATION_KEY),
    ]);
    set({
      selections: parseSelections(rawSelections),
      reactions: parseReactions(rawReactions),
      calculations: parseCalculations(rawCalculations),
    });
  },

  addSelection: (input) => {
    const item: SavedSelection = {
      id: makeId('sel'),
      name: input.name,
      length: Math.max(0, input.end - input.start),
      start: input.start,
      end: input.end,
      docName: input.docName,
      createdAt: Date.now(),
    };
    const next = [...get().selections, item];
    set({ selections: next });
    void writeJson(SELECTION_FILE, SELECTION_KEY, { items: next });
    return item;
  },

  removeSelection: (id) => {
    const next = get().selections.filter((item) => item.id !== id);
    set({ selections: next });
    void writeJson(SELECTION_FILE, SELECTION_KEY, { items: next });
  },

  saveReaction: (input) => {
    const items = get().reactions;
    const now = Date.now();
    const existing = input.id === undefined ? undefined : items.find((item) => item.id === input.id);
    const saved: SavedReaction = existing === undefined
      ? {
          id: makeId('rxn'),
          name: input.name,
          vector: { ...input.vector },
          fragments: input.fragments.map((row) => ({ ...row })),
          totalVolume: input.totalVolume,
          dnaVolume: input.dnaVolume,
          createdAt: now,
          updatedAt: now,
        }
      : {
          ...existing,
          name: input.name,
          vector: { ...input.vector },
          fragments: input.fragments.map((row) => ({ ...row })),
          totalVolume: input.totalVolume,
          dnaVolume: input.dnaVolume,
          updatedAt: now,
        };
    const next = existing === undefined
      ? [...items, saved]
      : items.map((item) => (item.id === saved.id ? saved : item));
    set({ reactions: next });
    void writeJson(REACTION_FILE, REACTION_KEY, { items: next });
    return saved;
  },

  renameReaction: (id, name) => {
    const next = get().reactions.map((item) =>
      item.id === id ? { ...item, name, updatedAt: Date.now() } : item,
    );
    set({ reactions: next });
    void writeJson(REACTION_FILE, REACTION_KEY, { items: next });
  },

  removeReactions: (ids) => {
    const drop = new Set(ids);
    const next = get().reactions.filter((item) => !drop.has(item.id));
    set({ reactions: next });
    void writeJson(REACTION_FILE, REACTION_KEY, { items: next });
  },

  saveCalculation: (input) => {
    const items = get().calculations;
    const now = Date.now();
    const existing = input.id === undefined ? undefined : items.find((item) => item.id === input.id);
    const saved: SavedCalculation = existing === undefined
      ? {
          id: makeId(input.kind),
          kind: input.kind,
          name: input.name,
          payload: { ...input.payload },
          createdAt: now,
          updatedAt: now,
        }
      : {
          ...existing,
          kind: input.kind,
          name: input.name,
          payload: { ...input.payload },
          updatedAt: now,
        };
    const next = existing === undefined
      ? [...items, saved]
      : items.map((item) => (item.id === saved.id ? saved : item));
    set({ calculations: next });
    void writeJson(CALCULATION_FILE, CALCULATION_KEY, { items: next });
    return saved;
  },

  renameCalculation: (id, name) => {
    const next = get().calculations.map((item) =>
      item.id === id ? { ...item, name, updatedAt: Date.now() } : item,
    );
    set({ calculations: next });
    void writeJson(CALCULATION_FILE, CALCULATION_KEY, { items: next });
  },

  removeCalculations: (ids) => {
    const drop = new Set(ids);
    const next = get().calculations.filter((item) => !drop.has(item.id));
    set({ calculations: next });
    void writeJson(CALCULATION_FILE, CALCULATION_KEY, { items: next });
  },

  clearAll: () => {
    set({ selections: [], reactions: [], calculations: [], loaded: true });
    void writeJson(SELECTION_FILE, SELECTION_KEY, { items: [] });
    void writeJson(REACTION_FILE, REACTION_KEY, { items: [] });
    void writeJson(CALCULATION_FILE, CALCULATION_KEY, { items: [] });
  },
}));
