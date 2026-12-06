/**
 * P0 回归：旧版（v1，多 object store 命名）留下的数据库必须被自动升级修正。
 *
 * 旧实现用 `idb-keyval.createStore(db, 'files'|'documents'|...)`，同名 DB 只有第一次
 * 触发 onupgradeneeded，其余仓库永远不存在 → 所有 get/set 抛 NotFoundError。
 * 现在改为 `indexedDB.open(db, 2)` + 单仓库 `kv`，升级路径一定执行。
 */
import 'fake-indexeddb/auto';

import { describe, expect, it } from 'vitest';

import type { SequenceDoc } from '../types';

/** 造一个旧结构：version 1，只有 files 仓库 */
function createLegacyDatabase(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('genepocket', 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('files')) {
        database.createObjectStore('files');
      }
      if (!database.objectStoreNames.contains('documents')) {
        database.createObjectStore('documents');
      }
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error ?? new Error('legacy open failed'));
  });
}

describe('持久化自愈', () => {
  it('旧 v1 库会被升级出 kv 仓库，读写正常', async () => {
    await createLegacyDatabase();
    const persist = await import('../store/persist');
    const naming = await import('../io/naming');

    // bootStorage 内部走 open(db, 2)：v1 → v2 升级，创建 kv 仓库
    const boot = await persist.bootStorage();
    expect(boot.settings.schemaVersion).toBe(2);
    expect(boot.recent).toEqual([]);

    const sequence = 'ATGCGTACGTAGCTAGCTAGC';
    const bytes = new TextEncoder().encode(`>read1\n${sequence}\n`);
    const source = naming.createSourceInfo('read1.fa', 'fasta', bytes.length, sequence);
    const doc: SequenceDoc = naming.createDocSkeleton({
      id: 'heal-1',
      name: 'read1.fa',
      sequence,
      topology: 'linear',
      source,
    });

    await persist.writeSource(doc.id, doc.source.format, bytes, doc.name, doc.source.mime);
    expect(await persist.writeDocument(doc)).toBe('ok');
    await persist.putRecent({
      docId: doc.id,
      name: doc.name,
      seqLength: doc.seqLength,
      topology: doc.topology,
      format: doc.source.format,
      lastOpenedAt: Date.now(),
    });

    const recent = await persist.loadRecent();
    expect(recent).toHaveLength(1);
    const loaded = await persist.loadDocument(doc.id);
    expect(loaded?.sequence).toBe(sequence);
  });
});
