import { describe, expect, it } from 'vitest';

import { findAutoAnnotationCandidates } from '../core/autoAnnotate';
import { reverseComplement } from '../core/seq';
import { BUILTIN_FEATURE_LIBRARY, type FeatureLibraryEntry } from '../data/featureLibrary';
import { activeFeatureEntries, useFeatureLibraryStore } from '../store/featureLibraryStore';
import type { Feature } from '../types';

function entry(patch: Partial<FeatureLibraryEntry>): FeatureLibraryEntry {
  return {
    id: 'test',
    name: 'Test',
    type: 'misc',
    category: 'resistance',
    sequence: 'ACGT',
    builtin: true,
    ...patch,
  };
}

function feature(patch: Partial<Feature>): Feature {
  return {
    id: 'f1',
    name: 'Test',
    type: 'misc',
    start: 0,
    end: 4,
    strand: 1,
    color: '#000000',
    colorSource: 'default',
    qualifiers: {},
    fromFile: false,
    ...patch,
  };
}

describe('自动注释扫描', () => {
  it('正向命中启动子并给出 1-based 区间', () => {
    const seq = 'GGGGGTAATACGACTCACTATAGGGGGGG';
    const found = findAutoAnnotationCandidates({
      sequence: seq,
      topology: 'linear',
      features: [],
      entries: [entry({ sequence: 'TAATACGACTCACTATAGG', type: 'promoter' })],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ start: 5, end: 24, strand: 1, type: 'promoter' });
  });

  it('反向互补命中，链方向为 -1', () => {
    const flag = 'GACTACAAAGACGATGACGACAAG';
    const seq = 'TTTT' + reverseComplement(flag) + 'AAAA';
    const found = findAutoAnnotationCandidates({
      sequence: seq,
      topology: 'linear',
      features: [],
      entries: [entry({ sequence: flag, type: 'tag' })],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ start: 4, end: 28, strand: -1 });
  });

  it('环状序列允许跨原点命中（end > seqLength）', () => {
    const seq = 'CGTTTTTTGGTA';
    const found = findAutoAnnotationCandidates({
      sequence: seq,
      topology: 'circular',
      features: [],
      entries: [entry({ sequence: 'GGTACG' })],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ start: 8, end: 14 });
    expect(found[0].end).toBeGreaterThan(seq.length);
  });

  it('extendToOrf 会扩展到起始与终止密码子', () => {
    const seq = 'CCC' + 'ATG' + 'AAA'.repeat(30) + 'TAA' + 'GGG';
    const found = findAutoAnnotationCandidates({
      sequence: seq,
      topology: 'linear',
      features: [],
      entries: [entry({ sequence: 'ATGAAA', type: 'cds', extendToOrf: true })],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ start: 3, end: 3 + 3 + 90 + 3 });
  });

  it('已存在同名标注且重叠时跳过', () => {
    const seq = 'TAATACGACTCACTATAGG';
    const found = findAutoAnnotationCandidates({
      sequence: seq,
      topology: 'linear',
      features: [feature({ name: 'T7 promoter', start: 0, end: 19 })],
      entries: [entry({ name: 'T7 promoter', sequence: seq })],
    });
    expect(found).toHaveLength(0);
  });

  it('支持 IUPAC 简并码', () => {
    const seq = 'GGGGTAATACGACTCACTATAGGGGGG';
    const found = findAutoAnnotationCandidates({
      sequence: seq,
      topology: 'linear',
      features: [],
      entries: [entry({ sequence: 'TAATACGACTCACTATRGG' })],
    });
    expect(found).toHaveLength(1);
    expect(found[0].start).toBe(4);
  });

  it('内置库已扩充，aac(3)IV 使用完整 CDS（801 bp）', () => {
    expect(BUILTIN_FEATURE_LIBRARY.length).toBeGreaterThan(90);
    const aac = BUILTIN_FEATURE_LIBRARY.find((item) => item.name.includes('aac(3)IV'));
    expect(aac).toBeDefined();
    expect(aac?.sequence.length).toBe(801);
    expect(aac?.sequence.startsWith('ATG')).toBe(true);
    expect(aac?.extendToOrf).toBe(true);
  });

  it('常用抗性基因为带起始 / 终止密码子的完整 CDS', () => {
    const names = [
      'AmpR (bla)',
      'aadA (spectinomycin/streptomycin)',
      'Arr-4 (rifamycin)',
      'Hph (hygromycin)',
      'Ble (Zeocin/bleomycin)',
      'KanR (variant 2)',
      'NeoR/KanR (Tn5)',
      'Cat (chloramphenicol acetyltransferase)',
      'Tsr (thiostrepton)',
    ];
    for (const name of names) {
      const entry = BUILTIN_FEATURE_LIBRARY.find((item) => item.name === name);
      expect(entry, name).toBeDefined();
      expect(entry?.sequence, name).toMatch(/^(ATG|GTG|TTG)/);
      expect(entry?.sequence, name).toMatch(/(TAA|TAG|TGA)$/);
      expect(entry?.sequence.length, name).toBeGreaterThan(300);
    }
  });

  it('内置标签名称与备注只使用英文', () => {
    for (const entry of BUILTIN_FEATURE_LIBRARY) {
      expect(entry.name, entry.id).not.toMatch(/[\u4e00-\u9fa5]/);
      expect(entry.note ?? '', entry.id).not.toMatch(/[\u4e00-\u9fa5]/);
    }
  });

  it('基因按氨基酸匹配：同义密码子、不同起始/终止密码子也能命中', () => {
    const middle = 'GCT'.repeat(10) + 'AAA'.repeat(10) + 'TTT'.repeat(10);
    const gene = `ATG${middle}TAA`;
    // 目标：GTG 起始、同义密码子、TGA 终止
    const targetMiddle = 'GCC'.repeat(10) + 'AAG'.repeat(10) + 'TTC'.repeat(10);
    const target = `CCCGTG${targetMiddle}TGAGGG`;
    const found = findAutoAnnotationCandidates({
      sequence: target,
      topology: 'linear',
      features: [],
      entries: [entry({ id: 'gene', name: 'Test gene', sequence: gene, type: 'cds' })],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ start: 3, end: 3 + 96, strand: 1 });
  });

  it('基因中间氨基酸不完全匹配时不注释', () => {
    const middle = 'GCT'.repeat(10) + 'AAA'.repeat(10) + 'TTT'.repeat(10);
    const gene = `ATG${middle}TAA`;
    // 把中间一个 AAA 换成 GAA（K → E）
    const targetMiddle = 'GCC'.repeat(10) + 'GAA' + 'AAG'.repeat(9) + 'TTC'.repeat(10);
    const target = `CCCGTG${targetMiddle}TGAGGG`;
    const found = findAutoAnnotationCandidates({
      sequence: target,
      topology: 'linear',
      features: [],
      entries: [entry({ id: 'gene', name: 'Test gene', sequence: gene, type: 'cds' })],
    });
    expect(found).toHaveLength(0);
  });

  it('基因在反向互补链上也按氨基酸命中', () => {
    const middle = 'GCT'.repeat(10) + 'AAA'.repeat(10) + 'TTT'.repeat(10);
    const gene = `ATG${middle}TAA`;
    const target = `CCC${reverseComplement(gene)}GGG`;
    const found = findAutoAnnotationCandidates({
      sequence: target,
      topology: 'linear',
      features: [],
      entries: [entry({ id: 'gene', name: 'Test gene', sequence: gene, type: 'cds' })],
    });
    expect(found).toHaveLength(1);
    expect(found[0].strand).toBe(-1);
    expect(found[0].start).toBe(3);
  });

  it('补充酵母与兼容复制原点元件', () => {
    for (const name of ['p15A ori', 'CloDF13 ori', 'URA3', 'SUMO']) {
      const entry = BUILTIN_FEATURE_LIBRARY.find((item) => item.name === name);
      expect(entry, name).toBeDefined();
      expect(entry?.sequence.length, name).toBeGreaterThan(200);
    }
  });

  it('内置标签可覆盖修改并可恢复默认', () => {
    const target = BUILTIN_FEATURE_LIBRARY[0];
    const store = useFeatureLibraryStore.getState();
    expect(store.updateBuiltin(target.id, { name: '自定义名称', sequence: 'ACGTACGT' })).toBe(true);
    const patched = activeFeatureEntries(useFeatureLibraryStore.getState()).find(
      (item) => item.id === target.id,
    );
    expect(patched).toMatchObject({ name: '自定义名称', sequence: 'ACGTACGT' });

    useFeatureLibraryStore.getState().resetBuiltin(target.id);
    const restored = activeFeatureEntries(useFeatureLibraryStore.getState()).find(
      (item) => item.id === target.id,
    );
    expect(restored).toMatchObject({ name: target.name, sequence: target.sequence });
  });
});
