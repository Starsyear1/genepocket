/**
 * QA｜解析规则迁移（v1.5.9）
 *
 * 复现用户场景：旧版本导入的环状文档把跨原点区间解析成 0..100，
 * 升到新版本后打开文档（不删除、不重新导入）应自动从原始字节重解析。
 */
import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it } from 'vitest';

import { parseGenBank } from '../../io/genbank';
import { PARSE_REVISION } from '../../io/naming';
import { useDocStore } from '../../store/docStore';
import { writeDocument, writeSource } from '../../store/persist';
import type { SequenceDoc } from '../../types';

/** 100 bp 环状序列，misc_feature 90..10 跨原点（长度为 21 bp） */
const WRAP_GB = `LOCUS       wraptest                 100 bp    DNA     circular SYN 01-JAN-2024
FEATURES             Location/Qualifiers
     misc_feature    90..10
                     /label="wrap"
ORIGIN
        1 acgtacgtac acgtacgtac acgtacgtac acgtacgtac acgtacgtac
       51 acgtacgtac acgtacgtac acgtacgtac acgtacgtac acgtacgtac
//
`;

function parsedDoc(): SequenceDoc {
  const parsed = parseGenBank(WRAP_GB, 'wrap.gb');
  if (parsed.kind !== 'doc') {
    throw new Error('fixture parse failed');
  }
  return parsed.doc;
}

describe('解析规则迁移｜旧文档自动重解析', () => {
  beforeEach(() => {
    useDocStore.setState({ current: null, recent: [], undoStack: [], redoStack: [], status: 'ready' });
  });

  it('新导入文档带当前解析版本，跨原点区间解析正确', () => {
    const doc = parsedDoc();
    expect(doc.parseRevision).toBe(PARSE_REVISION);
    expect(doc.features[0]).toMatchObject({ start: 89, end: 110 });
  });

  it('打开旧文档时自动重解析（无需删文件重导）', async () => {
    const fresh = parsedDoc();
    const stale = {
      ...fresh,
      parseRevision: 1,
      features: [{ ...fresh.features[0], start: 0, end: 100 }],
      primers: [],
    };
    await writeSource(
      stale.id,
      'genbank',
      new TextEncoder().encode(WRAP_GB),
      'wrap.gb',
      'text/plain',
    );
    await writeDocument(stale);

    await useDocStore.getState().open(stale.id);
    const opened = useDocStore.getState().current;
    expect(opened).not.toBeNull();
    expect(opened?.parseRevision).toBe(PARSE_REVISION);
    expect(opened?.features[0]).toMatchObject({ start: 89, end: 110 });
  });

  it('用户编辑过的旧文档不会被自动重解析覆盖', async () => {
    const fresh = parsedDoc();
    const stale = {
      ...fresh,
      parseRevision: 1,
      userEdited: true,
      features: [{ ...fresh.features[0], start: 0, end: 100 }],
      primers: [],
    };
    await writeSource(
      stale.id,
      'genbank',
      new TextEncoder().encode(WRAP_GB),
      'wrap.gb',
      'text/plain',
    );
    await writeDocument(stale);

    await useDocStore.getState().open(stale.id);
    const opened = useDocStore.getState().current;
    expect(opened?.parseRevision).toBe(PARSE_REVISION);
    expect(opened?.features[0]).toMatchObject({ start: 0, end: 100 });
  });
});
