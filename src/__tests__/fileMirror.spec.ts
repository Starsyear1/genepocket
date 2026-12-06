/**
 * 文件模块真实路径：文件夹树 → /storage/emulated/0/Download/GenePocket/...
 */
import { describe, expect, it } from 'vitest';

import { folderRealPath, folderRelativePath, type Folder } from '../store/folderStore';

const folders: Folder[] = [
  { id: 'root-a', name: '质粒', parentId: null, createdAt: 0 },
  { id: 'child-b', name: '2026', parentId: 'root-a', createdAt: 0 },
];

describe('GenePocket 真实路径', () => {
  it('根目录', () => {
    expect(folderRealPath(folders, null)).toBe('/storage/emulated/0/Download/GenePocket');
    expect(folderRelativePath(folders, null)).toBe('');
  });

  it('一级文件夹', () => {
    expect(folderRealPath(folders, 'root-a')).toBe('/storage/emulated/0/Download/GenePocket/质粒');
  });

  it('多级文件夹', () => {
    expect(folderRealPath(folders, 'child-b')).toBe(
      '/storage/emulated/0/Download/GenePocket/质粒/2026',
    );
    expect(folderRelativePath(folders, 'child-b')).toBe('质粒/2026');
  });
});
