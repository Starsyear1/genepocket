import * as XLSX from 'xlsx';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  findPrimerBindings,
  formatPrimerLibraryDate,
  matchPrimerLibrary,
  matchUniversalPrimers,
  reverseComplementPrimer,
} from '../core/primerLibrary';
import { buildPrimerLibraryFasta, parsePrimerWorkbook } from '../core/primerExcel';
import { usePrimerLibraryStore } from '../store/primerLibraryStore';
import type { PrimerLibraryEntry, SequenceDoc } from '../types';

function docWith(
  id: string,
  primaries: Array<{ name: string; sequence: string }>,
  importedAt: number,
): SequenceDoc {
  return {
    id,
    name: `${id}.gb`,
    sequence: 'ACGTACGTAC',
    seqLength: 10,
    topology: 'circular',
    features: [],
    primers: primaries.map((item, index) => ({
      id: `${id}-p${index}`,
      name: item.name,
      sequence: item.sequence,
      bindStart: 0,
      bindEnd: item.sequence.length,
      strand: 1,
      tm: null,
      color: '#00AA00',
      createdAt: importedAt,
    })),
    notes: {},
    source: { importedAt },
    createdAt: importedAt,
    updatedAt: importedAt,
    lastOpenedAt: importedAt,
    dirty: false,
    schemaVersion: 1,
  } as unknown as SequenceDoc;
}

beforeEach(() => {
  usePrimerLibraryStore.setState({ entries: [], universal: [] });
  if (typeof localStorage !== 'undefined') {
    localStorage.clear();
  }
});

describe('引物库匹配', () => {
  it('正链 / 反向链都能找到结合位点', () => {
    const template = 'TTTTGCATCCAAAA';
    expect(findPrimerBindings(template, 'GCATCC', 'linear')).toEqual([
      { start: 4, end: 10, strand: 1 },
    ]);
    expect(findPrimerBindings(template, 'GGATGC', 'linear')).toEqual([
      { start: 4, end: 10, strand: -1 },
    ]);
    expect(reverseComplementPrimer('GCATCC')).toBe('GGATGC');
  });

  it('环状序列可跨原点匹配', () => {
    const hits = findPrimerBindings('ACGTACGTAC', 'GTACACGT', 'circular');
    expect(hits).toEqual([{ start: 6, end: 14, strand: 1 }]);
  });

  it('5′ 端带接头尾巴的引物按 3′ 端配对找到（正链）', () => {
    const core = 'CATATGGCTGCCGCGC';
    const tailed = `GGGGGGGGG${core}`;
    const template = `TTTT${core}AAAA`;
    const hits = findPrimerBindings(template, tailed, 'linear');
    expect(hits).toEqual([{ start: 4, end: 4 + core.length, strand: 1 }]);
  });

  it('5′ 端带接头尾巴的引物按 3′ 端配对找到（反向链）', () => {
    const core = 'CATATGGCTGCCGCGC';
    const tailed = `GACGGGCTC${core}`;
    const template = `TTTT${reverseComplementPrimer(core)}AAAA`;
    const hits = findPrimerBindings(template, tailed, 'linear');
    expect(hits).toEqual([{ start: 4, end: 4 + core.length, strand: -1 }]);
  });

  it('同名不同序列的引物全部出现在自动注释候选里', () => {
    const core = 'CATATGGCTGCCGCGC';
    const tailed = `ACGTTGCA${core}`;
    const template = `TTTT${reverseComplementPrimer(core)}AAAA`;
    const entries: PrimerLibraryEntry[] = [
      { id: 'e1', name: 'pGM1190-R2', sequence: tailed, createdAt: 1, sources: [] },
      { id: 'e2', name: 'pGM1190-R2', sequence: core, createdAt: 2, sources: [] },
    ];
    const found = matchPrimerLibrary(template, entries, 'linear', []);
    expect(found.map((item) => item.entry.id).sort()).toEqual(['e1', 'e2']);
  });

  it('库扫描跳过已存在的同名同序列同位点', () => {
    const entry: PrimerLibraryEntry = {
      id: 'e1',
      name: 'P1',
      sequence: 'GCATCC',
      createdAt: 1,
      sources: [],
    };
    const template = 'TTTTGCATCCAAAA';
    expect(matchPrimerLibrary(template, [entry], 'linear', [])).toHaveLength(1);
    expect(
      matchPrimerLibrary(template, [entry], 'linear', [
        {
          id: 'p1',
          name: 'P1',
          sequence: 'GCATCC',
          bindStart: 4,
          bindEnd: 10,
          strand: 1,
          tm: null,
          color: '#00AA00',
          createdAt: 1,
        },
      ]),
    ).toHaveLength(0);
  });

  it('已注释过的序列即使改名，也不再作为自动注释候选', () => {
    const entry: PrimerLibraryEntry = {
      id: 'e1',
      name: 'P1-new',
      sequence: 'GCATCC',
      createdAt: 1,
      sources: [],
    };
    const template = 'TTTTGCATCCAAAA';
    expect(
      matchPrimerLibrary(template, [entry], 'linear', [
        {
          id: 'p1',
          name: 'P1-old',
          sequence: 'GCATCC',
          bindStart: 4,
          bindEnd: 10,
          strand: 1,
          tm: null,
          color: '#00AA00',
          createdAt: 1,
        },
      ]),
    ).toHaveLength(0);
  });

  it('通用引物相同序列跨库合并来源，名称冲突时保留全部选项', () => {
    const template = 'TTTTGCATCCAAAA';
    const libs = [
      { id: 'l1', name: '库A', entries: [{ id: 'e1', name: 'U1', sequence: 'GCATCC' }] },
      { id: 'l2', name: '库B', entries: [{ id: 'e2', name: 'U2', sequence: 'GCATCC' }] },
    ];
    const found = matchUniversalPrimers(template, libs, 'linear', []);
    expect(found).toHaveLength(1);
    expect(found[0].options).toHaveLength(2);
    expect(found[0].options.map((option) => option.entry.name)).toEqual(['U1', 'U2']);
  });

  it('通用引物序列已在引物库或已注释时跳过', () => {
    const template = 'TTTTGCATCCAAAA';
    const libs = [
      { id: 'l1', name: '库A', entries: [{ id: 'e1', name: 'U1', sequence: 'GCATCC' }] },
    ];
    expect(
      matchUniversalPrimers(template, libs, 'linear', [], new Set(['GCATCC'])),
    ).toHaveLength(0);
    expect(
      matchUniversalPrimers(template, libs, 'linear', [
        {
          id: 'p1',
          name: 'U1',
          sequence: 'GCATCC',
          bindStart: 4,
          bindEnd: 10,
          strand: 1,
          tm: null,
          color: '#00AA00',
          createdAt: 1,
          universal: { libraryId: 'l1', libraryName: '库A', entryId: 'e1' },
        },
      ]),
    ).toHaveLength(0);
  });
});

describe('引物库来源与时间', () => {
  it('同名同序列合并来源，创建时间取最早；删除最早来源后取次早', () => {
    const store = usePrimerLibraryStore.getState();
    store.ingestDoc(docWith('a', [{ name: 'P1', sequence: 'CGTACGT' }], 1000));
    store.ingestDoc(docWith('b', [{ name: 'P1', sequence: 'CGTACGT' }], 2000));
    let entry = usePrimerLibraryStore.getState().entries[0];
    expect(entry.sources).toHaveLength(2);
    expect(entry.createdAt).toBe(1000);

    usePrimerLibraryStore.getState().removePrimerSource('P1', 'CGTACGT', 'a');
    entry = usePrimerLibraryStore.getState().entries[0];
    expect(entry.sources.map((source) => source.docId)).toEqual(['b']);
    expect(entry.createdAt).toBe(2000);

    usePrimerLibraryStore.getState().removePrimerSource('P1', 'CGTACGT', 'b');
    expect(usePrimerLibraryStore.getState().entries).toHaveLength(0);
  });

  it('手动编辑后创建时间刷新，重新扫描文件不会回退', () => {
    const id = usePrimerLibraryStore.getState().addEntry('P1', 'CGTACGT');
    expect(id).not.toBeNull();
    const before = usePrimerLibraryStore.getState().entries[0].createdAt;
    usePrimerLibraryStore.getState().updateEntry(id!, { name: 'P1-renamed' });
    const after = usePrimerLibraryStore.getState().entries[0];
    expect(after.name).toBe('P1-renamed');
    expect(after.createdAt).toBeGreaterThanOrEqual(before);
    const editedAt = after.createdAt;

    usePrimerLibraryStore
      .getState()
      .ingestDoc(docWith('a', [{ name: 'P1-renamed', sequence: 'CGTACGT' }], 1000));
    const rescanned = usePrimerLibraryStore.getState().entries[0];
    expect(rescanned.createdAt).toBe(editedAt);
    expect(rescanned.sources.map((source) => source.docId)).toEqual(['a']);
  });
});

describe('通用引物 Excel 与 FASTA', () => {
  it('识别带表头的两列 Excel', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['引物名称', '引物序列'],
      ['27F', 'AGAGTTTGATCCTGGCTCAG'],
      ['1492R', 'GGTTACCTTGTTACGACTT'],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'primers');
    const bytes = new Uint8Array(
      XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer,
    );
    expect(parsePrimerWorkbook(bytes)).toEqual([
      { name: '27F', sequence: 'AGAGTTTGATCCTGGCTCAG' },
      { name: '1492R', sequence: 'GGTTACCTTGTTACGACTT' },
    ]);
  });

  it('无表头时自动跳过载体对应表，读取真正含序列的工作表', () => {
    const mapping = XLSX.utils.aoa_to_sheet([
      ['排序', '载体名称', '正向引物', '反向引物'],
      ['', 'pUC19', 'M13F', 'M13R'],
      ['', 'pET28', 'T7', 'T7 Ter'],
    ]);
    const sequences = XLSX.utils.aoa_to_sheet([
      ['1492R', 'TACGGCTACCTTGTTACGACTT'],
      ['27F', 'AGAGTTTGATCCTGGCTCAG'],
      ['3.0REV', 'GAGTTAGCTCACTCATTAGGC'],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, mapping, '载体引物对应表');
    XLSX.utils.book_append_sheet(workbook, sequences, '引物序列');
    const bytes = new Uint8Array(
      XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer,
    );
    expect(parsePrimerWorkbook(bytes)).toEqual([
      { name: '1492R', sequence: 'TACGGCTACCTTGTTACGACTT' },
      { name: '27F', sequence: 'AGAGTTTGATCCTGGCTCAG' },
      { name: '3.0REV', sequence: 'GAGTTAGCTCACTCATTAGGC' },
    ]);
  });

  it('FASTA 只包含名称与序列', () => {
    const text = buildPrimerLibraryFasta([
      {
        id: 'e1',
        name: 'P1',
        sequence: 'ACGTACGT',
        createdAt: 1,
        sources: [{ docId: 'a', docName: 'a.gb', createdAt: 1 }],
      },
    ]);
    expect(text).toBe('>P1\nACGTACGT\n');
  });

  it('日期格式为年/月/日 时:分:秒', () => {
    const text = formatPrimerLibraryDate(new Date(2026, 11, 7, 9, 5, 3).getTime());
    expect(text).toBe('2026/12/07 09:05:03');
  });
});
