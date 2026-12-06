/**
 * 序列修改历史缓存（每个文档一个 JSON 文件）。
 *
 * 目的：
 * - 修改记录不再受 30 步限制，全部条目写入缓存文件；
 * - 切换序列、退到后台或退出软件时立即落盘，重新打开该序列时恢复撤销 / 重做栈；
 * - 「保存」覆盖原文件后由 docStore.clearHistory() 删除该文件的缓存。
 *
 * 存储位置：Android 应用私有目录 `files/history/<docId>.json`（明文 UTF-8 JSON）。
 * Web / 测试环境退回 IndexedDB `genepocket-history`，避免依赖原生文件系统。
 *
 * 一致性：快照带 `editSeq`，与文档内的 editSeq 相同才采纳；
 * 若进程在文档与历史落盘之间被强制杀死，宁可丢弃历史也不让撤销栈错位。
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { clear, createStore, del, get, set } from 'idb-keyval';

import type { HistoryEntry } from '../types';

const DIR = 'history';

type KvStore = ReturnType<typeof createStore>;

/** 测试 / 无 IndexedDB 环境下退化为「仅内存历史」 */
let kvStore: KvStore | null | undefined;

function getKv(): KvStore | null {
  if (kvStore === undefined) {
    kvStore =
      typeof indexedDB === 'undefined' ? null : createStore('genepocket-history', 'history');
  }
  return kvStore;
}

interface HistorySnapshot {
  v: 1;
  docId: string;
  editSeq: number;
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

export interface LoadedHistory {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

function native(): boolean {
  return Capacitor.isNativePlatform();
}

function fileName(docId: string): string {
  return `${docId.replace(/[^A-Za-z0-9._-]/g, '_')}.json`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isEntry(value: unknown): value is HistoryEntry {
  return (
    isRecord(value) &&
    isRecord(value.forward) &&
    isRecord(value.backward) &&
    typeof value.label === 'string' &&
    typeof value.at === 'number'
  );
}

function normalize(raw: unknown, docId: string, editSeq: number): LoadedHistory | null {
  if (!isRecord(raw) || raw.docId !== docId) {
    return null;
  }
  if (typeof raw.editSeq !== 'number' || raw.editSeq !== editSeq) {
    return null;
  }
  if (!Array.isArray(raw.undo) || !Array.isArray(raw.redo)) {
    return null;
  }
  return {
    undo: raw.undo.filter(isEntry),
    redo: raw.redo.filter(isEntry),
  };
}

/** 读取某个文档的历史；不存在、损坏或版本不一致时返回空栈 */
export async function loadHistoryCache(
  docId: string,
  editSeq: number,
): Promise<LoadedHistory> {
  let raw: unknown = null;
  if (native()) {
    try {
      const file = await Filesystem.readFile({
        path: `${DIR}/${fileName(docId)}`,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });
      if (typeof file.data === 'string') {
        raw = JSON.parse(file.data);
      }
    } catch {
      raw = null;
    }
  } else {
    const store = getKv();
    if (store !== null) {
      try {
        raw = (await get(`h:${docId}`, store)) ?? null;
      } catch {
        raw = null;
      }
    }
  }
  const history = normalize(raw, docId, editSeq);
  return history ?? { undo: [], redo: [] };
}

interface Pending {
  docId: string;
  editSeq: number;
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

let pending: Pending | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let writing: Promise<void> = Promise.resolve();

async function writeSnapshot(task: Pending): Promise<void> {
  const snapshot: HistorySnapshot = {
    v: 1,
    docId: task.docId,
    editSeq: task.editSeq,
    undo: task.undo,
    redo: task.redo,
  };
  if (native()) {
    try {
      await Filesystem.writeFile({
        path: `${DIR}/${fileName(task.docId)}`,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        data: JSON.stringify(snapshot),
        recursive: true,
      });
      return;
    } catch {
      // 原生写入失败时退回 IndexedDB，避免直接丢历史
    }
  }
  const store = getKv();
  if (store !== null) {
    try {
      await set(`h:${task.docId}`, snapshot, store);
    } catch {
      // 存储不可用时忽略：内存中的撤销栈仍然可用
    }
  }
}

/** 防抖写历史（400ms）；切换文档 / 退到后台时调用 flushHistory() 立即落盘 */
export function scheduleHistorySave(
  docId: string,
  editSeq: number,
  undo: readonly HistoryEntry[],
  redo: readonly HistoryEntry[],
): void {
  pending = { docId, editSeq, undo: [...undo], redo: [...redo] };
  if (timer !== null) {
    return;
  }
  timer = setTimeout(() => {
    timer = null;
    void flushHistory();
  }, 400);
}

/** 立即写入待保存的历史快照 */
export async function flushHistory(): Promise<void> {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  const task = pending;
  pending = null;
  if (task === null) {
    return;
  }
  const run = (): Promise<void> => writeSnapshot(task);
  writing = writing.then(run, run);
  await writing;
}

/** 删除某个文档的历史缓存（保存覆盖原文件 / 删除文档 / 恢复原始文件时） */
export async function clearHistoryCache(docId: string): Promise<void> {
  if (pending !== null && pending.docId === docId) {
    pending = null;
  }
  if (native()) {
    try {
      await Filesystem.deleteFile({
        path: `${DIR}/${fileName(docId)}`,
        directory: Directory.Data,
      });
    } catch {
      // 文件不存在时忽略
    }
  }
  const store = getKv();
  if (store !== null) {
    try {
      await del(`h:${docId}`, store);
    } catch {
      // 忽略
    }
  }
}

/** 删除全部文档的历史缓存（设置 → 管理缓存） */
export async function clearAllHistoryCaches(): Promise<void> {
  pending = null;
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  if (native()) {
    try {
      const listing = await Filesystem.readdir({
        path: DIR,
        directory: Directory.Data,
      });
      for (const entry of listing.files) {
        try {
          await Filesystem.deleteFile({
            path: `${DIR}/${entry.name}`,
            directory: Directory.Data,
          });
        } catch {
          // 单个文件删除失败不影响其余文件
        }
      }
    } catch {
      // 目录不存在时忽略
    }
  }
  const store = getKv();
  if (store !== null) {
    try {
      await clear(store);
    } catch {
      // 忽略
    }
  }
}
