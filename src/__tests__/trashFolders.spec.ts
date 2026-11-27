/**
 * 回收站文件夹模型（v1.6.1）：
 * - folderNamePath 名字路径
 * - 文件夹条目树 / 面包屑
 * - 删除文件夹后按名字路径恢复（修复错位）
 * - 文件夹永久删除递归清理
 */
import 'fake-indexeddb/auto';

import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it } from 'vitest';

import { folderNamePath, useFolderStore } from '../store/folderStore';
import { useDocStore } from '../store/docStore';
import { trashDirFor, useTrashStore } from '../store/trashStore';

const SAMPLE_BYTES = new Uint8Array(readFileSync('sample/pGP-EGFP.gb'));

async function importSample(): Promise<string> {
  const outcome = await useDocStore.getState().importBytes(SAMPLE_BYTES, 'pGP-EGFP.gb');
  if (outcome.kind !== 'doc') {
    throw new Error(`unexpected import outcome: ${outcome.kind}`);
  }
  return outcome.doc.id;
}

describe('回收站文件夹（v1.6.1）', () => {
  beforeEach(() => {
    useFolderStore.getState().reset();
    useDocStore.setState({ current: null, recent: [] });
    useTrashStore.setState({ items: [] });
  });

  it('folderNamePath 返回从根到该文件夹的名字路径', () => {
    const a = useFolderStore.getState().createFolder('A', null);
    const b = useFolderStore.getState().createFolder('B', a.id);
    useFolderStore.getState().createFolder('C', b.id);
    const folders = useFolderStore.getState().folders;
    const c = folders.find((folder) => folder.name === 'C');
    expect(folderNamePath(folders, null)).toEqual([]);
    expect(folderNamePath(folders, a.id)).toEqual(['A']);
    expect(folderNamePath(folders, c?.id ?? null)).toEqual(['A', 'B', 'C']);
  });

  it('回收站目录按日期/时间/条目 id 区分：同名文件不会互相覆盖', () => {
    const first = new Date(2026, 10, 28, 9, 5, 3);
    const later = new Date(2026, 10, 28, 9, 5, 4);
    const a = trashDirFor(first, 'trash-abc123');
    const b = trashDirFor(first, 'trash-def456');
    const c = trashDirFor(later, 'trash-abc123');
    expect(a).toBe('trash/20261128/090503-abc123');
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });

  it('Web 环境删除不迁移真实文件：movedPath 为空、realPath 保留', async () => {
    const trash = useTrashStore.getState();
    await trash.addFile(
      'doc-z',
      'z.gb',
      [],
      '/storage/emulated/0/Download/GenePocket/z.gb',
    );
    const entry = useTrashStore.getState().items[0];
    expect(entry.movedPath).toBeNull();
    expect(entry.realPath).toBe('/storage/emulated/0/Download/GenePocket/z.gb');
  });

  it('文件夹条目支持进入查看（childrenOf / pathOf）', async () => {
    const trash = useTrashStore.getState();
    const aId = await trash.addFolder('A', [], null);
    const bId = await trash.addFolder('B', ['A'], null, aId);
    await trash.addFile('doc-x', 'x.gb', ['A', 'B'], null, bId);
    // addFile 需要从文档库读取文本，doc-x 不存在时 size=0，但仍会建条目
    useTrashStore.setState({ items: useTrashStore.getState().items });

    expect(useTrashStore.getState().childrenOf(null).map((entry) => entry.name)).toEqual(['A']);
    expect(useTrashStore.getState().childrenOf(aId).map((entry) => entry.name)).toEqual(['B']);
    expect(useTrashStore.getState().childrenOf(bId).map((entry) => entry.name)).toEqual(['x.gb']);
    expect(useTrashStore.getState().pathOf(bId).map((entry) => entry.name)).toEqual(['A', 'B']);
  });

  it('删除文件夹后恢复：按名字路径重建文件夹，文件回到原层级', async () => {
    const a = useFolderStore.getState().createFolder('A', null);
    const b = useFolderStore.getState().createFolder('B', a.id);
    const docId = await importSample();
    useFolderStore.getState().assignFile(docId, b.id, { sourcePath: null });

    await useTrashStore.getState().addFile(docId, 'pGP-EGFP.gb', ['A', 'B'], null);
    const entryId = useTrashStore.getState().items[0].id;

    // 模拟「删除文件夹」：文档与文件夹树都从文件库移除
    await useDocStore.getState().remove(docId);
    useFolderStore.getState().deleteFolderTree(a.id);
    expect(useFolderStore.getState().folders).toHaveLength(0);

    const ok = await useTrashStore.getState().restore(entryId);
    expect(ok).toBe(true);

    const folders = useFolderStore.getState().folders;
    const restoredA = folders.find((folder) => folder.name === 'A' && folder.parentId === null);
    const restoredB = folders.find(
      (folder) => folder.name === 'B' && folder.parentId === restoredA?.id,
    );
    expect(restoredA).toBeDefined();
    expect(restoredB).toBeDefined();

    const restoredDoc = useDocStore
      .getState()
      .recent.find((entry) => entry.name === 'pGP-EGFP.gb');
    expect(restoredDoc).toBeDefined();
    expect(useFolderStore.getState().placements[restoredDoc?.docId ?? '']?.folderId).toBe(
      restoredB?.id,
    );
    expect(useTrashStore.getState().items).toHaveLength(0);
  });

  it('文件夹永久删除会递归清理子条目', async () => {
    const trash = useTrashStore.getState();
    const folderId = await trash.addFolder('A', [], null);
    const childFolderId = await trash.addFolder('B', ['A'], null, folderId);
    await trash.addFile('doc-y', 'y.gb', ['A', 'B'], null, childFolderId);
    expect(useTrashStore.getState().items).toHaveLength(3);

    await useTrashStore.getState().purge(folderId);
    expect(useTrashStore.getState().items).toHaveLength(0);
  });

  it('purgeExpired 清理超过 10 天的文件夹及其子项', async () => {
    const trash = useTrashStore.getState();
    const folderId = await trash.addFolder('Old', [], null);
    await trash.addFolder('Child', ['Old'], null, folderId);
    const elevenDaysAgo = Date.now() - 11 * 24 * 60 * 60 * 1000;
    useTrashStore.setState({
      items: useTrashStore.getState().items.map((entry) => ({ ...entry, deletedAt: elevenDaysAgo })),
    });
    const count = await useTrashStore.getState().purgeExpired();
    expect(count).toBe(1);
    expect(useTrashStore.getState().items).toHaveLength(0);
  });
});
