/**
 * 引物库（自定义 + 通用）持久化 store。
 *
 * - 自定义引物库：从导入/打开的序列自动收录，按「名称 + 序列」去重，
 *   保留每个来源文件的时间，条目创建时间取所有来源中最早的一个。
 * - 通用引物库：用户按测序公司命名后导入 Excel，只作为图谱/引物表的临时注释来源，
 *   不写入 GenBank；保存到自定义引物库后才参与导出。
 * - 持久化：localStorage 键 `gp.primerLibrary.v1`（轻量、跨会话）。
 */
import { create } from 'zustand';

import { normalizePrimerSequence } from '../core/primerLibrary';
import type {
  PrimerLibraryEntry,
  PrimerLibrarySource,
  SequenceDoc,
  UniversalPrimerEntry,
  UniversalPrimerLibrary,
} from '../types';

const KEY = 'gp.primerLibrary.v1';

interface Persisted {
  entries: PrimerLibraryEntry[];
  universal: UniversalPrimerLibrary[];
}

export interface AddPrimerSourceInput {
  name: string;
  sequence: string;
  docId: string;
  docName: string;
  /** 来源时间：导入日期或手动创建时间 */
  createdAt: number;
}

export interface PrimerLibraryState extends Persisted {
  /** 收录一个文档里的全部非通用引物 */
  ingestDoc: (doc: SequenceDoc) => void;
  ingestPrimer: (input: AddPrimerSourceInput) => void;
  /** 删除某文档中的一条引物来源（文档里已无同名同序列引物时调用） */
  removePrimerSource: (name: string, sequence: string, docId: string) => void;
  /** 删除整个文档的全部来源（删除文件时调用） */
  removeDocSource: (docId: string) => void;
  scanDocs: (docs: readonly SequenceDoc[]) => void;
  addEntry: (name: string, sequence: string) => string | null;
  updateEntry: (id: string, patch: { name?: string; sequence?: string }) => void;
  removeEntries: (ids: readonly string[]) => void;
  /** 批量重命名：前缀 + 序号；创建时间刷新为当前时间 */
  renameEntries: (ids: readonly string[], prefix: string) => void;
  addUniversalLibrary: (name: string, entries: Array<{ name: string; sequence: string }>) => string;
  renameUniversalLibrary: (id: string, name: string) => void;
  removeUniversalLibrary: (id: string) => void;
  updateUniversalEntry: (
    libraryId: string,
    entryId: string,
    patch: { name?: string; sequence?: string },
  ) => void;
  removeUniversalEntries: (libraryId: string, entryIds: readonly string[]) => void;
  renameUniversalEntries: (libraryId: string, entryIds: readonly string[], prefix: string) => void;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function keyOf(name: string, sequence: string): string {
  return `${name.trim().toLowerCase()}|${sequence}`;
}

function sanitizeSource(value: unknown): PrimerLibrarySource | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const raw = value as Partial<PrimerLibrarySource>;
  if (
    typeof raw.docId !== 'string' ||
    typeof raw.docName !== 'string' ||
    typeof raw.createdAt !== 'number'
  ) {
    return null;
  }
  return { docId: raw.docId, docName: raw.docName, createdAt: raw.createdAt };
}

function sanitizeEntry(value: unknown): PrimerLibraryEntry | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const raw = value as Partial<PrimerLibraryEntry>;
  const sequence = normalizePrimerSequence(typeof raw.sequence === 'string' ? raw.sequence : '');
  if (
    typeof raw.id !== 'string' ||
    typeof raw.name !== 'string' ||
    raw.name.trim() === '' ||
    sequence.length === 0 ||
    typeof raw.createdAt !== 'number'
  ) {
    return null;
  }
  const sources = Array.isArray(raw.sources)
    ? raw.sources.map(sanitizeSource).filter((item): item is PrimerLibrarySource => item !== null)
    : [];
  const uniqueSources = new Map<string, PrimerLibrarySource>();
  for (const source of sources) {
    if (!uniqueSources.has(source.docId)) {
      uniqueSources.set(source.docId, source);
    }
  }
  return {
    id: raw.id,
    name: raw.name.trim(),
    sequence,
    createdAt: raw.createdAt,
    ...(typeof raw.manualCreatedAt === 'number'
      ? { manualCreatedAt: raw.manualCreatedAt }
      : {}),
    sources: [...uniqueSources.values()],
  };
}

function sanitizeUniversal(value: unknown): UniversalPrimerLibrary | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const raw = value as Partial<UniversalPrimerLibrary>;
  if (
    typeof raw.id !== 'string' ||
    typeof raw.name !== 'string' ||
    raw.name.trim() === '' ||
    typeof raw.createdAt !== 'number' ||
    !Array.isArray(raw.entries)
  ) {
    return null;
  }
  const entries: UniversalPrimerEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw.entries) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    const entry = item as Partial<UniversalPrimerEntry>;
    const sequence = normalizePrimerSequence(typeof entry.sequence === 'string' ? entry.sequence : '');
    if (
      typeof entry.id !== 'string' ||
      typeof entry.name !== 'string' ||
      entry.name.trim() === '' ||
      sequence.length === 0
    ) {
      continue;
    }
    const key = keyOf(entry.name, sequence);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    entries.push({
      id: entry.id,
      name: entry.name.trim(),
      sequence,
      ...(typeof entry.updatedAt === 'number' ? { updatedAt: entry.updatedAt } : {}),
    });
  }
  return { id: raw.id, name: raw.name.trim(), createdAt: raw.createdAt, entries };
}

function load(): Persisted {
  if (typeof localStorage === 'undefined') {
    return { entries: [], universal: [] };
  }
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Persisted> | null;
    if (parsed === null) {
      return { entries: [], universal: [] };
    }
    return {
      entries: Array.isArray(parsed.entries)
        ? parsed.entries.map(sanitizeEntry).filter((item): item is PrimerLibraryEntry => item !== null)
        : [],
      universal: Array.isArray(parsed.universal)
        ? parsed.universal
            .map(sanitizeUniversal)
            .filter((item): item is UniversalPrimerLibrary => item !== null)
        : [],
    };
  } catch {
    return { entries: [], universal: [] };
  }
}

function save(state: Persisted): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify({ entries: state.entries, universal: state.universal }));
  } catch {
    // 配额满时静默失败；引物库仍可在当前会话使用
  }
}

function withSource(
  entry: PrimerLibraryEntry,
  input: AddPrimerSourceInput,
): PrimerLibraryEntry {
  const sources = [...entry.sources];
  const index = sources.findIndex((source) => source.docId === input.docId);
  if (index >= 0) {
    const current = sources[index];
    sources[index] = {
      ...current,
      docName: input.docName,
      createdAt: Math.min(current.createdAt, input.createdAt),
    };
  } else {
    sources.push({
      docId: input.docId,
      docName: input.docName,
      createdAt: input.createdAt,
    });
  }
  return {
    ...entry,
    sources,
    // 手动编辑过的时间优先级最高，重新扫描旧文件不会把日期改回去
    createdAt:
      entry.manualCreatedAt !== undefined
        ? entry.manualCreatedAt
        : Math.min(entry.createdAt, input.createdAt),
  };
}

function recomputeCreatedAt(entry: PrimerLibraryEntry): PrimerLibraryEntry {
  if (entry.manualCreatedAt !== undefined) {
    return { ...entry, createdAt: entry.manualCreatedAt };
  }
  if (entry.sources.length === 0) {
    return entry;
  }
  return {
    ...entry,
    createdAt: Math.min(...entry.sources.map((source) => source.createdAt)),
  };
}

function mergeEntries(entries: readonly PrimerLibraryEntry[]): PrimerLibraryEntry[] {
  const byKey = new Map<string, PrimerLibraryEntry>();
  for (const entry of entries) {
    const key = keyOf(entry.name, entry.sequence);
    const existing = byKey.get(key);
    if (existing === undefined) {
      byKey.set(key, entry);
      continue;
    }
    const sources = new Map<string, PrimerLibrarySource>();
    for (const source of [...existing.sources, ...entry.sources]) {
      const current = sources.get(source.docId);
      if (current === undefined || source.createdAt < current.createdAt) {
        sources.set(source.docId, source);
      }
    }
    const manualCreatedAt = existing.manualCreatedAt ?? entry.manualCreatedAt;
    byKey.set(key, {
      ...existing,
      createdAt:
        manualCreatedAt !== undefined
          ? manualCreatedAt
          : Math.min(existing.createdAt, entry.createdAt),
      ...(manualCreatedAt !== undefined ? { manualCreatedAt } : {}),
      sources: [...sources.values()],
    });
  }
  return [...byKey.values()];
}

export const usePrimerLibraryStore = create<PrimerLibraryState>()((set, get) => {
  const commit = (next: Partial<Persisted>): void => {
    const merged: Persisted = {
      entries: mergeEntries(next.entries ?? get().entries),
      universal: next.universal ?? get().universal,
    };
    save(merged);
    set(merged);
  };

  return {
    ...load(),

    ingestDoc: (doc) => {
      const docCreatedAt = doc.source.importedAt || doc.createdAt || Date.now();
      const next = [...get().entries];
      for (const primer of doc.primers) {
        if (primer.universal !== undefined) {
          continue;
        }
        const sequence = normalizePrimerSequence(primer.sequence);
        if (sequence.length === 0) {
          continue;
        }
        // 导入时解析出的引物 creation = 导入时刻；文件内手动新增的引物则为新增时刻
        const createdAt = primer.createdAt || docCreatedAt;
        const index = next.findIndex(
          (entry) => keyOf(entry.name, entry.sequence) === keyOf(primer.name, sequence),
        );
        const input: AddPrimerSourceInput = {
          name: primer.name,
          sequence,
          docId: doc.id,
          docName: doc.name,
          createdAt,
        };
        if (index >= 0) {
          next[index] = withSource(next[index], input);
        } else {
          next.push({
            id: makeId('pl'),
            name: primer.name.trim(),
            sequence,
            createdAt,
            sources: [{ docId: doc.id, docName: doc.name, createdAt }],
          });
        }
      }
      commit({ entries: next });
    },

    ingestPrimer: (input) => {
      const sequence = normalizePrimerSequence(input.sequence);
      if (sequence.length === 0 || input.name.trim() === '') {
        return;
      }
      const next = [...get().entries];
      const index = next.findIndex(
        (entry) => keyOf(entry.name, entry.sequence) === keyOf(input.name, sequence),
      );
      if (index >= 0) {
        next[index] = withSource(next[index], { ...input, sequence });
      } else {
        next.push({
          id: makeId('pl'),
          name: input.name.trim(),
          sequence,
          createdAt: input.createdAt,
          sources: [
            {
              docId: input.docId,
              docName: input.docName,
              createdAt: input.createdAt,
            },
          ],
        });
      }
      commit({ entries: next });
    },

    removePrimerSource: (name, sequence, docId) => {
      const seq = normalizePrimerSequence(sequence);
      const next: PrimerLibraryEntry[] = [];
      for (const entry of get().entries) {
        if (keyOf(entry.name, entry.sequence) !== keyOf(name, seq)) {
          next.push(entry);
          continue;
        }
        const sources = entry.sources.filter((source) => source.docId !== docId);
        if (sources.length > 0) {
          next.push(recomputeCreatedAt({ ...entry, sources }));
        }
      }
      commit({ entries: next });
    },

    removeDocSource: (docId) => {
      const next: PrimerLibraryEntry[] = [];
      for (const entry of get().entries) {
        const sources = entry.sources.filter((source) => source.docId !== docId);
        if (sources.length > 0) {
          next.push(recomputeCreatedAt({ ...entry, sources }));
        }
      }
      commit({ entries: next });
    },

    scanDocs: (docs) => {
      let entries = [...get().entries];
      for (const doc of docs) {
        const docCreatedAt = doc.source.importedAt || doc.createdAt || Date.now();
        for (const primer of doc.primers) {
          if (primer.universal !== undefined) {
            continue;
          }
          const sequence = normalizePrimerSequence(primer.sequence);
          if (sequence.length === 0) {
            continue;
          }
          const createdAt = primer.createdAt || docCreatedAt;
          const index = entries.findIndex(
            (entry) => keyOf(entry.name, entry.sequence) === keyOf(primer.name, sequence),
          );
          const input: AddPrimerSourceInput = {
            name: primer.name,
            sequence,
            docId: doc.id,
            docName: doc.name,
            createdAt,
          };
          if (index >= 0) {
            entries[index] = withSource(entries[index], input);
          } else {
            entries.push({
              id: makeId('pl'),
              name: primer.name.trim(),
              sequence,
              createdAt,
              sources: [{ docId: doc.id, docName: doc.name, createdAt }],
            });
          }
        }
      }
      commit({ entries });
    },

    addEntry: (name, sequence) => {
      const seq = normalizePrimerSequence(sequence);
      const trimmed = name.trim();
      if (trimmed === '' || seq.length === 0) {
        return null;
      }
      const existing = get().entries.find(
        (entry) => keyOf(entry.name, entry.sequence) === keyOf(trimmed, seq),
      );
      if (existing !== undefined) {
        return existing.id;
      }
      const id = makeId('pl');
      const now = Date.now();
      commit({
        entries: [
          ...get().entries,
          {
            id,
            name: trimmed,
            sequence: seq,
            createdAt: now,
            manualCreatedAt: now,
            sources: [],
          },
        ],
      });
      return id;
    },

    updateEntry: (id, patch) => {
      const current = get().entries.find((entry) => entry.id === id);
      if (current === undefined) {
        return;
      }
      const name = patch.name?.trim() ?? current.name;
      const sequence = normalizePrimerSequence(patch.sequence ?? current.sequence);
      if (name === '' || sequence.length === 0) {
        return;
      }
      const now = Date.now();
      const next = get().entries.map((entry) =>
        entry.id === id
          ? { ...entry, name, sequence, createdAt: now, manualCreatedAt: now }
          : entry,
      );
      commit({ entries: next });
    },

    removeEntries: (ids) => {
      const setIds = new Set(ids);
      commit({ entries: get().entries.filter((entry) => !setIds.has(entry.id)) });
    },

    renameEntries: (ids, prefix) => {
      const setIds = new Set(ids);
      let index = 1;
      const now = Date.now();
      const next = get().entries.map((entry) => {
        if (!setIds.has(entry.id)) {
          return entry;
        }
        const name = `${prefix}${index}`;
        index += 1;
        return { ...entry, name, createdAt: now, manualCreatedAt: now };
      });
      commit({ entries: next });
    },

    addUniversalLibrary: (name, entries) => {
      const trimmed = name.trim();
      const now = Date.now();
      const unique: UniversalPrimerEntry[] = [];
      const seen = new Set<string>();
      for (const item of entries) {
        const sequence = normalizePrimerSequence(item.sequence);
        const itemName = item.name.trim();
        if (itemName === '' || sequence.length === 0) {
          continue;
        }
        const key = keyOf(itemName, sequence);
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        unique.push({ id: makeId('up'), name: itemName, sequence, updatedAt: now });
      }
      const library: UniversalPrimerLibrary = {
        id: makeId('ul'),
        name: trimmed === '' ? 'Universal' : trimmed,
        createdAt: Date.now(),
        entries: unique,
      };
      commit({ universal: [...get().universal, library] });
      return library.id;
    },

    renameUniversalLibrary: (id, name) => {
      const trimmed = name.trim();
      if (trimmed === '') {
        return;
      }
      commit({
        universal: get().universal.map((library) =>
          library.id === id ? { ...library, name: trimmed } : library,
        ),
      });
    },

    removeUniversalLibrary: (id) => {
      commit({ universal: get().universal.filter((library) => library.id !== id) });
    },

    updateUniversalEntry: (libraryId, entryId, patch) => {
      const sequence = patch.sequence === undefined ? undefined : normalizePrimerSequence(patch.sequence);
      const now = Date.now();
      commit({
        universal: get().universal.map((library) => {
          if (library.id !== libraryId) {
            return library;
          }
          return {
            ...library,
            entries: library.entries.map((entry) =>
              entry.id === entryId
                ? {
                    ...entry,
                    name: patch.name?.trim() ?? entry.name,
                    sequence: sequence === undefined || sequence === '' ? entry.sequence : sequence,
                    updatedAt: now,
                  }
                : entry,
            ),
          };
        }),
      });
    },

    removeUniversalEntries: (libraryId, entryIds) => {
      const drop = new Set(entryIds);
      commit({
        universal: get().universal.map((library) =>
          library.id === libraryId
            ? { ...library, entries: library.entries.filter((entry) => !drop.has(entry.id)) }
            : library,
        ),
      });
    },

    renameUniversalEntries: (libraryId, entryIds, prefix) => {
      const ids = new Set(entryIds);
      let index = 1;
      const now = Date.now();
      commit({
        universal: get().universal.map((library) => {
          if (library.id !== libraryId) {
            return library;
          }
          return {
            ...library,
            entries: library.entries.map((entry) => {
              if (!ids.has(entry.id)) {
                return entry;
              }
              const name = `${prefix}${index}`;
              index += 1;
              return { ...entry, name, updatedAt: now };
            }),
          };
        }),
      });
    },
  };
});

/** 展开所有通用引物（供 CSV/统计使用） */
export function allUniversalEntries(
  libraries: readonly UniversalPrimerLibrary[],
): Array<UniversalPrimerEntry & { libraryId: string; libraryName: string }> {
  return libraries.flatMap((library) =>
    library.entries.map((entry) => ({
      ...entry,
      libraryId: library.id,
      libraryName: library.name,
    })),
  );
}
