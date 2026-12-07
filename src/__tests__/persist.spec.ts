/**
 * 持久化层集成测试（真实 IndexedDB 语义，用 fake-indexeddb 在 Node 里跑）。
 *
 * 覆盖 P0：单仓库 `kv` + key 前缀命名空间必须能同时容纳
 * 原始字节 / 文档 / 设置 / 最近列表，且互不干扰。
 */
import 'fake-indexeddb/auto';

import { describe, expect, it } from 'vitest';

import { createDocSkeleton, createSourceInfo } from '../io/naming';
import {
  MAX_RECENT,
  bootStorage,
  clearAlignSession,
  loadAlignSession,
  loadDocument,
  loadRecent,
  loadSettings,
  pruneRecent,
  putRecent,
  readSourceBytes,
  removeDocument,
  saveAlignSession,
  saveSettings,
  writeDocument,
  writeSource,
} from '../store/persist';
import type { SequenceDoc } from '../types';

function makeFixture(name = 'pEGFP-N1 测试.gb', sequence = 'ATGCGTACGTAGCTAGCTAGCATCG'): {
  doc: SequenceDoc;
  bytes: Uint8Array;
} {
  const bytes = new TextEncoder().encode(`LOCUS       ${name}\r\nORIGIN\r\n     ${sequence}\r\n//\r\n`);
  const source = createSourceInfo(name, 'genbank', bytes.length, sequence);
  const doc = createDocSkeleton({ id: `doc-${name}`, name, sequence, topology: 'circular', source });
  return { doc, bytes };
}

describe('persist：单仓库 + 前缀命名空间', () => {
  it('测序比对会话可写入、读回并清空', async () => {
    const session = {
      version: 1,
      templateOverride: { name: 'pET28a.gb', sequence: 'ATGC', topology: 'circular' },
      templateSnapshot: { name: 'pET28a.gb', sequence: 'ATGC', topology: 'circular' },
      reads: [
        {
          id: 'read-1',
          fileName: 'T7ter.ab1',
          sequence: 'ATGC',
          trace: null,
          result: null,
          status: 'idle',
        },
      ],
      selectedId: 'read-1',
    };
    await saveAlignSession('doc-1', session);
    expect(await loadAlignSession('doc-1')).toEqual(session);
    // 会话按文件隔离：另一个文件读不到这条记录
    expect(await loadAlignSession('doc-2')).toBeNull();
    await clearAlignSession('doc-1');
    expect(await loadAlignSession('doc-1')).toBeNull();
  });

  it('bootStorage 给出默认设置与空最近列表', async () => {
    const boot = await bootStorage();
    expect(boot.recent).toEqual([]);
    expect(boot.settings.schemaVersion).toBe(3);
    expect(boot.settings.seqView.baseCase).toBe('original');
    expect(boot.settings.tm.primerConc).toBe(0.25);
  });

  it('字节 / 文档 / 最近列表可以同时存活（P0 回归）', async () => {
    const { doc, bytes } = makeFixture();
    await writeSource(doc.id, doc.source.format, bytes, doc.name, doc.source.mime);
    const outcome = await writeDocument(doc);
    expect(outcome).toBe('ok');
    await putRecent({
      docId: doc.id,
      name: doc.name,
      seqLength: doc.seqLength,
      topology: doc.topology,
      format: doc.source.format,
      lastOpenedAt: Date.now(),
    });

    const recent = await loadRecent();
    expect(recent).toHaveLength(1);
    expect(recent[0].name).toBe('pEGFP-N1 测试.gb');

    const loaded = await loadDocument(doc.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.sequence).toBe(doc.sequence);
    expect(loaded?.topology).toBe('circular');

    const roundtrip = await readSourceBytes(doc.id, doc.source.format);
    expect(roundtrip).not.toBeNull();
    expect(Array.from(roundtrip ?? new Uint8Array())).toEqual(Array.from(bytes));

    // 删除文档后 recent 不受影响（key 前缀隔离）
    await removeDocument(doc.id);
    expect(await loadDocument(doc.id)).toBeNull();
    expect(await loadRecent()).toHaveLength(1);
  });

  it('设置可读写并保留字段', async () => {
    const boot = await bootStorage();
    const next = {
      ...boot.settings,
      themeMode: 'dark' as const,
      language: 'en' as const,
      exportLineWidth: 70 as const,
      tm: { ...boot.settings.tm, primerConc: 0.25 },
    };
    await saveSettings(next);
    const loaded = await loadSettings();
    expect(loaded.themeMode).toBe('dark');
    expect(loaded.language).toBe('en');
    expect(loaded.exportLineWidth).toBe(70);
    expect(loaded.tm.primerConc).toBe(0.25);
  });

  it('旧版默认 Tm 参数迁移为新默认，自定义值保留', async () => {
    const boot = await bootStorage();
    await saveSettings({
      ...boot.settings,
      schemaVersion: 2,
      tm: { primerConc: 0.5, naConc: 50, mgConc: 2, dntpConc: 0.2 },
    });
    const migrated = await loadSettings();
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.tm).toEqual({ primerConc: 0.25, naConc: 50, mgConc: 0, dntpConc: 0 });

    const custom = { primerConc: 0.8, naConc: 60, mgConc: 1, dntpConc: 0.1 };
    await saveSettings({ ...boot.settings, schemaVersion: 2, tm: custom });
    const kept = await loadSettings();
    expect(kept.schemaVersion).toBe(3);
    expect(kept.tm).toEqual(custom);
  });

  it('pruneRecent 只保留最近 MAX_RECENT 条并连带删除文档', async () => {
    for (let i = 0; i < MAX_RECENT + 3; i += 1) {
      const { doc } = makeFixture(`f${i}.gb`, 'ATGCATGCATGC');
      await writeDocument({ ...doc, id: `bulk-${i}`, name: `f${i}.gb` });
      await putRecent({
        docId: `bulk-${i}`,
        name: `f${i}.gb`,
        seqLength: doc.seqLength,
        topology: 'circular',
        format: 'genbank',
        lastOpenedAt: 1_000 + i,
      });
    }
    const kept = await pruneRecent();
    expect(kept).toHaveLength(MAX_RECENT);
    // 最旧 3 条已被删库
    expect(await loadDocument('bulk-0')).toBeNull();
    expect(await loadDocument(`bulk-${MAX_RECENT + 2}`)).not.toBeNull();
  });
});
