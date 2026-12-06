import { describe, expect, it } from 'vitest';

import { findApproxAll, findBestApprox, minPrimerMismatch } from '../core/approxMatch';
import { translate } from '../core/geneticCode';
import { aaApproxFindAll, aaFindAll, dnaApproxFindAll, normalizeDnaQuery } from '../core/search';
import { reverseComplement } from '../core/seq';
import { makeRandomSequence } from './fixtures';

const TEMPLATE = 'TTTTGAATTCGGGGGAATTCAAAACCCCC';

describe('近似匹配｜替换 / 少选 / 多选', () => {
  it('0 错配等价精确命中（含重叠去重后的独立位点）', () => {
    const hits = findApproxAll(TEMPLATE, 'GAATTC', 0);
    expect(hits.map((hit) => hit.start)).toEqual([4, 14]);
    expect(hits.every((hit) => hit.distance === 0)).toBe(true);
  });

  it('1 个替换：距离为 1 且标出不匹配位点', () => {
    const hits = findApproxAll(TEMPLATE, 'GAATTA', 1);
    expect(hits[0].distance).toBe(1);
    expect(hits[0].mismatches).toEqual([9]);
  });

  it('少选（序列里多 1 个碱基）：missing = 1', () => {
    const hit = findBestApprox('ATGCATGCATGC', 'ATGCTGCATGC');
    expect(hit?.missing).toBe(1);
    expect(hit?.extra).toBe(0);
    expect(hit?.distance).toBe(1);
  });

  it('多选（查询里多 1 个碱基）：extra = 1', () => {
    const hit = findBestApprox('ATGCTGCATGC', 'ATGCATGCATGC');
    expect(hit?.extra).toBe(1);
    expect(hit?.missing).toBe(0);
    expect(hit?.distance).toBe(1);
  });

  it('DNA 近似搜索同时覆盖反向互补链', () => {
    const result = dnaApproxFindAll('AAAAGAATTCAAAA', 'GAATTA', 1);
    expect(result.hits.length).toBeGreaterThan(0);
  });

  it('RNA / 空格 / 引号照常清洗后再做近似匹配', () => {
    expect(normalizeDnaQuery(" 5'-GAA UUC-3' ")).toBe('GAATTC');
    const result = dnaApproxFindAll(TEMPLATE, "5'-GAA TTC-3'", 1);
    expect(result.hits.map((hit) => hit.start)).toEqual(expect.arrayContaining([4, 14]));
  });

  it('AA 模式近似匹配可映射回核酸坐标', () => {
    const exact = aaFindAll('ATGAAATTT', 'MKF');
    expect(exact.hits).toHaveLength(1);
    expect(exact.hits[0].start).toBe(0);
    expect(exact.hits[0].length).toBe(9);
    const approx = aaApproxFindAll('ATGAAATTT', 'MRF', 1);
    expect(approx.hits.some((hit) => hit.start === 0)).toBe(true);
  });

  it('反向读框的 indel 坐标也映射回正链（不再停留在 RC 坐标）', () => {
    const dna = makeRandomSequence(90, 4321);
    const protein = translate(reverseComplement(dna), 0);
    const query = `${protein.slice(5, 7)}K${protein.slice(7, 20)}`;
    const result = aaApproxFindAll(dna, query, 1, 'reverse');
    const hit = result.hits.find((item) => item.frame === '-1' && item.extra === 1);
    expect(hit).toBeDefined();
    // 正向帧的 indel 在序列后半段；旧实现会错误地返回 RC 坐标（约 6）
    expect(hit?.indelAt).toBeGreaterThan(45);
  });
});

describe('引物最小错配', () => {
  it('排除自身结合位点后取次优位点', () => {
    const template = 'AAAAAAAAGAATTCAAAAAAGAATTA';
    const best = minPrimerMismatch(template, 'GAATTC');
    expect(best?.distance).toBe(0);
    const other = minPrimerMismatch(template, 'GAATTC', { start: 8, end: 14 });
    expect(other?.distance).toBe(1);
    expect(other?.start).toBe(20);
    expect(other?.mismatches).toEqual([25]);
  });
});
