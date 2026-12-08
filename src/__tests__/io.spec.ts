import { describe, expect, it } from 'vitest';

import { detectFormat, parseFile } from '../io/detect';
import { rangeLength } from '../core/coords';
import { formatRange } from '../core/format';
import { parseFasta, serializeFasta } from '../io/fasta';
import { parseGenBank, serializeGenBank } from '../io/genbank';
import { dedupeName, exportFileName, extensionOf, formatFromExtension, mimeForFormat } from '../io/naming';
import { parseSnapgeneDna } from '../io/snapgene';
import { formatCopyText } from '../native/clipboard';
import type { ParsedFile, SequenceDoc } from '../types';
import {
  buildCircularGenBank,
  buildLinearGenBank,
  buildMinimalDna,
  buildTruncatedDna,
  buildWrapFeatureDna,
  DNA_FIXTURE_SEQ,
  MULTI_RECORD_FASTA,
  PLASMID_LENGTH,
  PLASMID_SEQ,
  SINGLE_RECORD_FASTA,
} from './fixtures';

function asDoc(parsed: ParsedFile): SequenceDoc {
  if (parsed.kind !== 'doc') {
    throw new Error(`expected doc, got ${parsed.kind}`);
  }
  return parsed.doc;
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('GenBank 解析（4.7 kb 环状）', () => {
  const parsed = parseGenBank(buildCircularGenBank(), 'pTEST-4.7k.gb');
  const doc = asDoc(parsed);

  it('长度 / 拓扑 / 序列', () => {
    expect(doc.seqLength).toBe(PLASMID_LENGTH);
    expect(doc.sequence.length).toBe(PLASMID_LENGTH);
    expect(doc.topology).toBe('circular');
    expect(doc.sequence).toBe(PLASMID_SEQ.toLowerCase());
  });

  it('source 特征被跳过，primer 不生成特征，其余 4 条保留', () => {
    expect(doc.features).toHaveLength(4);
    expect(doc.features.map((f) => f.name)).toEqual([
      'EGFP',
      'CMV promoter',
      'wrapFeature',
      'SV40 polyA',
    ]);
  });

  it('CDS 区间与颜色（1-based 601..1200 → 0-based 600..1200）', () => {
    const cds = doc.features[0];
    expect(cds.start).toBe(600);
    expect(cds.end).toBe(1200);
    expect(cds.strand).toBe(1);
    expect(cds.type).toBe('cds');
    expect(cds.color).toBe('#0E7C86');
    expect(cds.colorSource).toBe('file');
    expect(cds.note).toBe('reporter gene');
  });

  it('complement 特征 → strand −1', () => {
    const promoter = doc.features[1];
    expect(promoter.strand).toBe(-1);
    expect(promoter.start).toBe(499);
    expect(promoter.end).toBe(580);
    expect(promoter.color).toBe('#7C3AED');
  });

  it('join 跨原点 → end > length', () => {
    const wrap = doc.features.find((f) => f.name === 'wrapFeature')!;
    expect(wrap.start).toBe(4599);
    expect(wrap.end).toBe(4852);
    expect(wrap.end - wrap.start).toBe(253);
  });

  it('不精确边界 < > 被忽略', () => {
    const term = doc.features.find((f) => f.name === 'SV40 polyA')!;
    expect(term.start).toBe(1999);
    expect(term.end).toBe(2100);
  });

  it('primer 关键字写入 primers，不再生成同名特征', () => {
    expect(doc.primers).toHaveLength(1);
    const primer = doc.primers[0];
    expect(primer.name).toBe('F-primer-1301');
    expect(primer.bindStart).toBe(1299);
    expect(primer.bindEnd).toBe(1322);
    expect(primer.sequence).toBe(PLASMID_SEQ.slice(1299, 1322).toLowerCase());
    expect(primer.tm).toBeNull();
    expect(doc.features.some((f) => f.name === 'F-primer-1301')).toBe(false);
  });

  it('primer_bind 仍按标签处理，不生成 primers', () => {
    const text = [
      'LOCUS       pLabel      200 bp ds-DNA     linear',
      'FEATURES             Location/Qualifiers',
      '     primer_bind     10..30',
      '                     /label="binding site"',
      'ORIGIN',
      `        1 ${'A'.repeat(200)}`,
      '//',
    ].join('\n');
    const parsed = asDoc(parseGenBank(text, 'label.gb'));
    expect(parsed.primers).toHaveLength(0);
    expect(parsed.features.find((f) => f.name === 'binding site')).toBeDefined();
  });

  it('primer 的 /note="sequence: ..." 作为引物序列', () => {
    const text = [
      'LOCUS       pNote      200 bp ds-DNA     linear',
      'FEATURES             Location/Qualifiers',
      '     primer          10..29',
      '                     /label="F-note"',
      '                     /note="sequence: ACGTACGTACGTACGTACGT"',
      'ORIGIN',
      `        1 ${'A'.repeat(200)}`,
      '//',
    ].join('\n');
    const parsed = asDoc(parseGenBank(text, 'note.gb'));
    expect(parsed.primers).toHaveLength(1);
    expect(parsed.primers[0].sequence).toBe('ACGTACGTACGTACGTACGT');
    expect(parsed.features).toHaveLength(0);
  });

  it('notes 提取', () => {
    expect(doc.notes.accession).toBe('TEST0001');
    expect(doc.notes.organism).toBe('synthetic construct');
    expect(doc.notes.description).toContain('synthetic test plasmid');
  });
});

describe('GenBank 序列化往返', () => {
  it('parse → serialize → parse：名称/起止/链/颜色完全一致', () => {
    const first = asDoc(parseGenBank(buildCircularGenBank(), 'pTEST-4.7k.gb'));
    const text = serializeGenBank(first);
    const second = asDoc(parseGenBank(text, 'pTEST-4.7k.gb'));

    expect(second.seqLength).toBe(first.seqLength);
    expect(second.sequence).toBe(first.sequence);
    expect(second.topology).toBe('circular');
    expect(second.features).toHaveLength(first.features.length);

    // 引物在 second 里以 `primer` 重新写出，不进入特征列表，因此按起点排序后比对特征即可
    const byStart = (
      list: typeof first.features,
    ): Array<{ name: string; start: number; end: number; strand: number; color: string }> =>
      [...list]
        .sort((a, b) => a.start - b.start || a.name.localeCompare(b.name))
        .map((f) => ({ name: f.name, start: f.start, end: f.end, strand: f.strand, color: f.color }));

    expect(byStart(second.features)).toEqual(byStart(first.features));
    expect(second.primers).toHaveLength(1);
    expect(second.primers[0].sequence).toBe(first.primers[0].sequence);
  });

  it('LOCUS 写出正确的长度与拓扑', () => {
    const doc = asDoc(parseGenBank(buildCircularGenBank(), 'pTEST.gb'));
    const text = serializeGenBank(doc);
    const locus = text.split('\n')[0];
    expect(locus).toContain('4732 bp');
    expect(locus).toContain('circular');
    expect(text.trimEnd().endsWith('//')).toBe(true);
  });

  it('线状 GenBank：拓扑、join 间隙合并、单碱基特征', () => {
    const doc = asDoc(parseGenBank(buildLinearGenBank(), 'linear.gb'));
    expect(doc.topology).toBe('linear');
    expect(doc.seqLength).toBe(3000);
    expect(doc.features).toHaveLength(2);
    expect(doc.features[0].start).toBe(99);
    expect(doc.features[0].end).toBe(400);
    expect(doc.features[1].start).toBe(2499);
    expect(doc.features[1].end).toBe(2500);
  });

  it('LOCUS 长度与 ORIGIN 不符时以 ORIGIN 为准并给 warn', () => {
    const text = buildCircularGenBank().replace('4732 bp', '9999 bp');
    const parsed = parseGenBank(text, 'x.gb');
    const doc = asDoc(parsed);
    expect(doc.seqLength).toBe(PLASMID_LENGTH);
    expect(parsed.kind === 'doc' ? parsed.warnings : []).toContain('warn.lenMismatch');
  });
});

describe('FASTA', () => {
  it('多记录 → fasta-multi，序列清洗（小写/数字/空行）', () => {
    const parsed = parseFasta(MULTI_RECORD_FASTA, 'multi.fa');
    expect(parsed.kind).toBe('fasta-multi');
    if (parsed.kind !== 'fasta-multi') {
      return;
    }
    expect(parsed.records).toHaveLength(3);
    expect(parsed.records[0].name).toBe('rec1');
    expect(parsed.records[0].sequence).toBe('ATGCatgcACGT');
    expect(parsed.records[1].sequence).toBe('GGGGcccc');
    expect(parsed.records[2].sequence).toBe('TTTTaaaa');
    expect(parsed.records[0].len).toBe(12);
  });

  it('单记录 → doc（线状，名称取文件名）', () => {
    const doc = asDoc(parseFasta(SINGLE_RECORD_FASTA, 'single.fa'));
    expect(doc.sequence).toBe('ATGCATGCATGCTTTTAAAACCCC');
    expect(doc.topology).toBe('linear');
    expect(doc.name).toBe('single.fa');
    expect(doc.notes.description).toBe('desc');
  });

  it('空 FASTA → error empty', () => {
    const parsed = parseFasta('>\n\n', 'empty.fa');
    expect(parsed.kind).toBe('error');
    if (parsed.kind === 'error') {
      expect(parsed.code).toBe('empty');
    }
  });

  it('60 / 70 列序列化都能被自己解析回来', () => {
    const doc = asDoc(parseGenBank(buildCircularGenBank(), 'p.gb'));
    for (const width of [60, 70] as const) {
      const text = serializeFasta(doc, { lineWidth: width });
      const lines = text.split('\n').slice(1).filter((l) => l.length > 0);
      for (const line of lines) {
        expect(line.length).toBeLessThanOrEqual(width);
      }
      const parsed = parseFasta(text, 'roundtrip.fa');
      expect(asDoc(parsed).sequence).toBe(doc.sequence);
    }
  });

  it('lineWidth=0 时 FASTA 与 GenBank 均不换行', () => {
    const doc = asDoc(parseGenBank(buildCircularGenBank(), 'p.gb'));
    const fasta = serializeFasta(doc, { lineWidth: 0 });
    const seqLines = fasta.split('\n').slice(1).filter((line) => line.length > 0);
    expect(seqLines).toEqual([doc.sequence]);
    expect(asDoc(parseFasta(fasta, 'nowrap.fa')).sequence).toBe(doc.sequence);

    const gb = serializeGenBank(doc, { lineWidth: 0 });
    const origin = gb.slice(gb.indexOf('ORIGIN'), gb.indexOf('//'));
    const originLines = origin.split('\n').slice(1).filter((line) => line.trim().length > 0);
    expect(originLines).toHaveLength(1);
    expect(asDoc(parseGenBank(gb, 'nowrap.gb')).sequence).toBe(doc.sequence);
  });

  it('GenBank 导出同样支持 60 / 70 列', () => {
    const doc = asDoc(parseGenBank(buildCircularGenBank(), 'p.gb'));
    for (const width of [60, 70] as const) {
      const text = serializeGenBank(doc, { lineWidth: width });
      const origin = text.slice(text.indexOf('ORIGIN'), text.indexOf('//'));
      const seqLines = origin
        .split('\n')
        .slice(1)
        .filter((line) => line.trim().length > 0);
      expect(seqLines.length).toBe(Math.ceil(doc.seqLength / width));
      const parsed = parseGenBank(text, 'roundtrip.gb');
      expect(asDoc(parsed).sequence).toBe(doc.sequence);
    }
  });

  it('复制时按设置决定是否 60 列换行', () => {
    const sequence = 'A'.repeat(130);
    expect(formatCopyText(sequence, false)).toBe(sequence);
    expect(formatCopyText(sequence, true)).toBe(
      `${'A'.repeat(60)}\n${'A'.repeat(60)}\n${'A'.repeat(10)}`,
    );
  });
});

describe('SnapGene .dna', () => {
  const bytes = buildMinimalDna();
  const parsed = parseSnapgeneDna(bytes, 'minimal.dna');

  it('长度 / 环状 / 序列', () => {
    const doc = asDoc(parsed);
    expect(doc.seqLength).toBe(DNA_FIXTURE_SEQ.length);
    expect(doc.sequence).toBe(DNA_FIXTURE_SEQ);
    expect(doc.topology).toBe('circular');
  });

  it('features：数量、1-based 闭区间 → 0-based 半开、颜色', () => {
    const doc = asDoc(parsed);
    expect(doc.features).toHaveLength(2);
    const [cds, ori] = doc.features;
    expect(cds.name).toBe('EGFP');
    expect(cds.start).toBe(99);
    expect(cds.end).toBe(199);
    expect(cds.strand).toBe(1);
    expect(cds.color).toBe('#0E7C86');
    expect(cds.note).toBe('reporter');
    expect(ori.start).toBe(299);
    expect(ori.end).toBe(399);
    expect(ori.strand).toBe(0);
  });

  it('primers：数量、TopStrand/BottomStrand 方向与反向互补序列', () => {
    const doc = asDoc(parsed);
    expect(doc.primers).toHaveLength(2);
    const [forward, reverse] = doc.primers;
    // BindingSite range 1-based 闭区间：500-517 → [499, 517)
    expect(forward.bindStart).toBe(499);
    expect(forward.bindEnd).toBe(517);
    expect(forward.strand).toBe(1);
    expect(forward.sequence).toBe(DNA_FIXTURE_SEQ.slice(499, 517));

    expect(reverse.bindStart).toBe(699);
    expect(reverse.bindEnd).toBe(717);
    expect(reverse.strand).toBe(-1);
    const rc = DNA_FIXTURE_SEQ.slice(699, 717)
      .split('')
      .reverse()
      .map((b) => ({ A: 'T', T: 'A', G: 'C', C: 'G' })[b] ?? b)
      .join('');
    expect(reverse.sequence).toBe(rc);
  });

  it('Notes packet → notes', () => {
    const doc = asDoc(parsed);
    expect(doc.notes.accession).toBe('ABC123');
    expect(doc.notes.organism).toBe('Escherichia coli');
  });

  it('截断文件 → error(corrupt)，不抛异常', () => {
    const truncated = parseSnapgeneDna(buildTruncatedDna(), 'broken.dna');
    expect(truncated.kind).toBe('error');
    if (truncated.kind === 'error') {
      expect(truncated.code).toBe('corrupt');
    }
  });
});

describe('跨原点特征（pYH7 / pCDFDuet 回归）', () => {
  it('GenBank primer 10503..2 → 20 bp 跨原点，显示 10,503–2', () => {
    const text = [
      'LOCUS       pYH7      10520 bp ds-DNA     circular',
      'FEATURES             Location/Qualifiers',
      '     primer          10503..2',
      '                     /label="T7"',
      'ORIGIN',
      `        1 ${'A'.repeat(10520)}`,
      '//',
    ].join('\n');
    const doc = asDoc(parseGenBank(text, 'pYH7.gb'));
    expect(doc.primers).toHaveLength(1);
    const t7 = doc.primers[0];
    expect(t7.name).toBe('T7');
    expect(t7.bindStart).toBe(10502);
    expect(t7.bindEnd).toBe(10522);
    const asFeature = { start: t7.bindStart, end: t7.bindEnd, strand: t7.strand };
    expect(rangeLength(asFeature, doc.seqLength, doc.topology)).toBe(20);
    expect(formatRange(asFeature, doc.seqLength, doc.topology)).toBe('10,503–2');
  });

  it('SnapGene 倒序 Segment 3465-472 → 跨原点负链 789 bp，显示 3,465–472', () => {
    const doc = asDoc(parseSnapgeneDna(buildWrapFeatureDna(), 'pCDFDuet-1.dna'));
    expect(doc.seqLength).toBe(3781);
    expect(doc.features).toHaveLength(1);
    const aadA = doc.features[0];
    expect(aadA.start).toBe(3464);
    expect(aadA.end).toBe(3781 + 472);
    expect(aadA.strand).toBe(-1);
    expect(rangeLength(aadA, doc.seqLength, doc.topology)).toBe(789);
    expect(formatRange(aadA, doc.seqLength, doc.topology)).toBe('3,465–472');
  });
});

describe('detectFormat / parseFile', () => {
  it('魔数优先于扩展名（.dat 也能认成 dna）', () => {
    expect(detectFormat('weird.dat', buildMinimalDna())).toBe('snapgene-dna');
  });

  it('FASTA 与 GenBank 嗅探', () => {
    expect(detectFormat('a.txt', encode('>seq\nACGT'))).toBe('fasta');
    expect(detectFormat('b.txt', encode(buildLinearGenBank()))).toBe('genbank');
  });

  it('扩展名兜底', () => {
    expect(detectFormat('x.gbk', encode('nonsense'))).toBe('genbank');
    expect(detectFormat('x.fna', encode('nonsense'))).toBe('fasta');
  });

  it('parseFile 统一入口：gb / fa / dna', () => {
    expect(parseFile('p.gb', encode(buildCircularGenBank())).kind).toBe('doc');
    expect(parseFile('m.fa', encode(MULTI_RECORD_FASTA)).kind).toBe('fasta-multi');
    expect(parseFile('m.dna', buildMinimalDna()).kind).toBe('doc');
  });

  it('不支持的扩展名 → error(unsupported)', () => {
    const parsed = parseFile('notes.txt', encode('hello world'));
    expect(parsed.kind).toBe('error');
    if (parsed.kind === 'error') {
      expect(parsed.code).toBe('unsupported');
    }
  });

  it('空文件 → error(empty)', () => {
    const parsed = parseFile('empty.gb', new Uint8Array(0));
    expect(parsed.kind).toBe('error');
    if (parsed.kind === 'error') {
      expect(parsed.code).toBe('empty');
    }
  });
});

describe('命名与扩展名', () => {
  it('dedupeName 三层冲突', () => {
    expect(dedupeName('pEGFP-N1.gb', [])).toBe('pEGFP-N1.gb');
    expect(dedupeName('pEGFP-N1.gb', ['pEGFP-N1.gb'])).toBe('pEGFP-N1(2).gb');
    expect(dedupeName('pEGFP-N1.gb', ['pEGFP-N1.gb', 'pEGFP-N1(2).gb'])).toBe('pEGFP-N1(3).gb');
    expect(dedupeName('a.gb', ['a.fa'])).toBe('a.gb');
  });

  it('exportFileName 永不等于原名（导出不覆盖）', () => {
    const name = exportFileName({ name: 'pEGFP-N1.gb' }, 'genbank');
    expect(name).toBe('pEGFP-N1_edited.gb');
    expect(name).not.toBe('pEGFP-N1.gb');
    expect(exportFileName({ name: 'a.gb' }, 'fasta')).toBe('a_edited.fa');
  });

  it('扩展名 / 格式 / MIME', () => {
    expect(extensionOf('a.GB')).toBe('gb');
    expect(extensionOf('noext')).toBe('');
    expect(formatFromExtension('fasta')).toBe('fasta');
    expect(formatFromExtension('.dna')).toBeNull();
    expect(mimeForFormat('genbank')).toContain('genbank');
  });
});
