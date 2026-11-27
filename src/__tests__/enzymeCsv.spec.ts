import { describe, expect, it } from 'vitest';

import { buildCommonEnzymeCsv, parseCommonEnzymeCsv } from '../data/enzymeCsv';
import type { Enzyme } from '../types';

const LIBRARY = [
  { name: 'EcoRI' },
  { name: 'BamHI' },
  { name: 'HindIII' },
  { name: 'XhoI' },
] as unknown as Enzyme[];

describe('常用酶 CSV', () => {
  it('支持一行一个、BOM、表头、注释、大小写与未知名称', () => {
    const text = '\uFEFF常用酶\nEcoRI\nbamhi\nUnknownI\n# 注释\n\nHindIII\nEcoRI\n';
    const result = parseCommonEnzymeCsv(text, LIBRARY);
    expect(result.names).toEqual(['EcoRI', 'BamHI', 'HindIII']);
    expect(result.unknown).toEqual(['UnknownI']);
    expect(result.total).toBe(4);
  });

  it('多列 CSV 只读取第一列', () => {
    const text = 'name,site\r\nEcoRI,GAATTC\r\nBamHI,GGATCC\r\n';
    const result = parseCommonEnzymeCsv(text, LIBRARY);
    expect(result.names).toEqual(['EcoRI', 'BamHI']);
    expect(result.unknown).toEqual([]);
  });

  it('导出按名称排序、去重、CRLF 换行', () => {
    expect(buildCommonEnzymeCsv(['XhoI', 'EcoRI', 'ecori', 'BamHI'])).toBe(
      'BamHI\r\nEcoRI\r\nXhoI\r\n',
    );
  });

  it('导出后可原样导入', () => {
    const names = ['HindIII', 'EcoRI', 'BamHI'];
    const result = parseCommonEnzymeCsv(buildCommonEnzymeCsv(names), LIBRARY);
    expect(result.names).toEqual(['BamHI', 'EcoRI', 'HindIII']);
    expect(result.unknown).toEqual([]);
  });
});
