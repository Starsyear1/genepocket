/**
 * QA 补充测试｜解析健壮性（PRD F-01/F-02/F-03/F-06、ARCHITECTURE §8.1）
 *
 * 覆盖既有 io.spec.ts 未覆盖的空白：
 *   - 截断 / 只有头 / 只有 Cookie 的 .dna
 *   - 空文件、只有 FEATURES 没有 ORIGIN 的 gb、CRLF 行尾的 gb
 *   - join() 复杂 location（含跨原点）与多行 qualifier
 *   - 特征坐标超出序列长度时不丢数据
 *   - FASTA 空记录过滤与序列化头
 */
import { describe, expect, it } from 'vitest';

import { parseFasta, serializeFasta } from '../../io/fasta';
import { parseGenBank, serializeGenBank } from '../../io/genbank';
import { parseSnapgeneDna } from '../../io/snapgene';
import { PLASMID_LENGTH, PLASMID_SEQ, buildMinimalDna, buildTruncatedDna } from '../fixtures';

/** 独立构造 gb 文本（不复用 io/genbank 的 serializer，避免「自证」） */
function gbText(opts: {
  len: number;
  topology: 'linear' | 'circular';
  features: string[];
  seq: string;
  eol?: '\n' | '\r\n';
}): string {
  const eol = opts.eol ?? '\n';
  const lines: string[] = [
    `LOCUS       qa-test                 ${opts.len} bp    DNA     ${opts.topology} SYN 15-NOV-2026`,
    'DEFINITION  qa fixture.',
    'ACCESSION   QA0001',
    'FEATURES             Location/Qualifiers',
    ...opts.features,
    'ORIGIN',
  ];
  const lower = opts.seq.toLowerCase();
  for (let i = 0; i < lower.length; i += 60) {
    lines.push(`${(i + 1).toString().padStart(9, ' ')} ${lower.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`);
  }
  lines.push('//', '');
  return lines.join(eol);
}

const TWO_FEATURES = [
  '     CDS             601..1200',
  '                     /label="EGFP"',
  '                     /note="reporter"',
  '     misc_feature    join(4600..4732,1..120)',
  '                     /label="wrapFeature"',
];

describe('QA 解析边界｜.dna（SnapGene 二进制）', () => {
  it('截断到 40 字节 → error(corrupt)，不抛异常', () => {
    const parsed = parseSnapgeneDna(buildTruncatedDna(), 'broken.dna');
    expect(parsed.kind).toBe('error');
    if (parsed.kind === 'error') {
      expect(parsed.code).toBe('corrupt');
    }
  });

  it('只截到 packet 头中间（5 字节）→ error(corrupt)', () => {
    const full = buildMinimalDna();
    const parsed = parseSnapgeneDna(full.subarray(0, 5), 'header-only.dna');
    expect(parsed.kind).toBe('error');
  });

  it('只有 Cookie、没有 DNA packet → error(corrupt, no DNA packet)', () => {
    const parsed = parseSnapgeneDna(full(), 'cookie-only.dna');
    expect(parsed.kind).toBe('error');
    if (parsed.kind === 'error') {
      expect(parsed.detail).toContain('no DNA packet');
    }
  });

  it('空文件 / 小于 12 字节 → error(corrupt, file too short)', () => {
    for (const bytes of [new Uint8Array(0), new Uint8Array([1, 2, 3])]) {
      const parsed = parseSnapgeneDna(bytes, 'tiny.dna');
      expect(parsed.kind).toBe('error');
      if (parsed.kind === 'error') {
        expect(parsed.detail).toContain('file too short');
      }
    }
  });
});

/** 只含 Cookie packet 的最小字节流 */
function full(): Uint8Array {
  const cookie = new Uint8Array(13);
  cookie[0] = 0x09;
  cookie[1] = 0;
  cookie[2] = 0;
  cookie[3] = 0;
  cookie[4] = 8;
  for (let i = 0; i < 8; i += 1) {
    cookie[5 + i] = 'SnapGene'.charCodeAt(i);
  }
  return cookie;
}

describe('QA 解析边界｜GenBank 异常输入', () => {
  it('空文件 / 纯空白 → error(empty)，不抛异常', () => {
    for (const text of ['', '   \n\n\t\n', '\r\n']) {
      const parsed = parseGenBank(text, 'empty.gb');
      expect(parsed.kind).toBe('error');
      if (parsed.kind === 'error') {
        expect(parsed.code).toBe('empty');
      }
    }
  });

  it('只有 FEATURES 没有 ORIGIN → error(empty)（不能白屏）', () => {
    const text = gbText({
      len: PLASMID_LENGTH,
      topology: 'circular',
      features: TWO_FEATURES,
      seq: PLASMID_SEQ,
    })
      .split('ORIGIN')[0];
    const parsed = parseGenBank(text, 'no-origin.gb');
    expect(parsed.kind).toBe('error');
    if (parsed.kind === 'error') {
      expect(parsed.code).toBe('empty');
    }
  });

  it('只有 LOCUS + ORIGIN、没有 FEATURES → 0 条注释（AN-04：不凭空生成注释）', () => {
    const text = gbText({ len: PLASMID_LENGTH, topology: 'circular', features: [], seq: PLASMID_SEQ });
    const parsed = parseGenBank(text, 'no-features.gb');
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      expect(parsed.doc.features).toHaveLength(0);
      expect(parsed.doc.primers).toHaveLength(0);
      expect(parsed.doc.seqLength).toBe(PLASMID_LENGTH);
    }
  });

  it('CRLF 行尾与 LF 解析结果完全一致', () => {
    const lf = parseGenBank(
      gbText({ len: PLASMID_LENGTH, topology: 'circular', features: TWO_FEATURES, seq: PLASMID_SEQ }),
      'lf.gb',
    );
    const crlf = parseGenBank(
      gbText({
        len: PLASMID_LENGTH,
        topology: 'circular',
        features: TWO_FEATURES,
        seq: PLASMID_SEQ,
        eol: '\r\n',
      }),
      'crlf.gb',
    );
    expect(lf.kind).toBe('doc');
    expect(crlf.kind).toBe('doc');
    if (lf.kind === 'doc' && crlf.kind === 'doc') {
      expect(crlf.doc.seqLength).toBe(lf.doc.seqLength);
      expect(crlf.doc.sequence).toBe(lf.doc.sequence);
      expect(crlf.doc.topology).toBe('circular');
      expect(crlf.doc.features.map((f) => [f.name, f.start, f.end, f.strand])).toEqual(
        lf.doc.features.map((f) => [f.name, f.start, f.end, f.strand]),
      );
    }
  });

  it('多行 qualifier（引号跨 3 行）被完整拼接', () => {
    const features = [
      '     CDS             100..200',
      '                     /label="long note"',
      '                     /note="line one',
      '                     line two',
      '                     line three"',
    ];
    const parsed = parseGenBank(
      gbText({ len: 400, topology: 'linear', features, seq: makeSeq(400) }),
      'multiline.gb',
    );
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      const [f] = parsed.doc.features;
      expect(f.name).toBe('long note');
      expect(f.note).toContain('line one');
      expect(f.note).toContain('line three');
    }
  });

  it('join() 复杂 location：间隙被合并（假设 A2），跨越两段', () => {
    const features = ['     CDS             join(100..200,300..400)'];
    const parsed = parseGenBank(
      gbText({ len: 1000, topology: 'linear', features, seq: makeSeq(1000) }),
      'join.gb',
    );
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      const [f] = parsed.doc.features;
      expect(f.start).toBe(99);
      expect(f.end).toBe(400);
      expect(f.end - f.start).toBe(301);
    }
  });

  it('complement(join(...)) 跨原点：end > len 且 strand = −1', () => {
    const features = ['     misc_feature    complement(join(4600..4732,1..120))'];
    const parsed = parseGenBank(
      gbText({ len: PLASMID_LENGTH, topology: 'circular', features, seq: PLASMID_SEQ }),
      'wrap-rev.gb',
    );
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      const [f] = parsed.doc.features;
      expect(f.start).toBe(4599);
      expect(f.end).toBe(4852);
      expect(f.strand).toBe(-1);
    }
  });

  it('特征坐标超出序列长度（4700..4900）→ 不丢特征，导出 location 合法', () => {
    const features = ['     CDS             4700..4900', '                     /label="beyond"'];
    const parsed = parseGenBank(
      gbText({ len: PLASMID_LENGTH, topology: 'circular', features, seq: PLASMID_SEQ }),
      'beyond.gb',
    );
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      const [f] = parsed.doc.features;
      expect(f.name).toBe('beyond');
      expect(f.end - f.start).toBe(201);
      const text = serializeGenBank(parsed.doc);
      const locationLine = text.split('\n').find((l) => /CDS\s+/.test(l)) ?? '';
      expect(locationLine).toContain('join(');
      expect(locationLine).not.toMatch(/\.\.\d+\s*$/);
    }
  });

  it('parse → serialize → parse：特征数 / 区间 / 链 / 颜色往返一致（含跨原点与反向）', () => {
    const features = [
      ...TWO_FEATURES,
      '     promoter        complement(500..580)',
      '                     /label="CMV"',
      '                     /ApEinfo_fwdcolor="#7C3AED"',
    ];
    const first = parseGenBank(
      gbText({ len: PLASMID_LENGTH, topology: 'circular', features, seq: PLASMID_SEQ }),
      'roundtrip.gb',
    );
    expect(first.kind).toBe('doc');
    if (first.kind !== 'doc') {
      return;
    }
    const second = parseGenBank(serializeGenBank(first.doc), 'roundtrip2.gb');
    expect(second.kind).toBe('doc');
    if (second.kind !== 'doc') {
      return;
    }
    const shape = (doc: typeof first.doc): unknown =>
      doc.features.map((f) => [f.name, f.start, f.end, f.strand, f.color]);
    expect(shape(second.doc)).toEqual(shape(first.doc));
  });
});

describe('QA 解析边界｜FASTA', () => {
  it('空 FASTA / 只有 header 的记录 → error(empty)', () => {
    expect(parseFasta('', 'e.fa').kind).toBe('error');
    expect(parseFasta('>only-header\n\n', 'h.fa').kind).toBe('error');
  });

  it('多记录 → fasta-multi，长度字段与序列一致', () => {
    const parsed = parseFasta('>a desc\nACGTACGT\n>b\nGGGG\n', 'multi.fa');
    expect(parsed.kind).toBe('fasta-multi');
    if (parsed.kind === 'fasta-multi') {
      expect(parsed.records).toHaveLength(2);
      expect(parsed.records[0].sequence).toBe('ACGTACGT');
      expect(parsed.records[0].len).toBe(8);
      expect(parsed.records[1].len).toBe(4);
    }
  });

  it('单记录 → doc（线状），数字/空白被清洗且保留原始大小写', () => {
    const parsed = parseFasta('>one desc\nacgt 1234\nACGT\n', 'one.fa');
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      expect(parsed.doc.sequence).toBe('acgtACGT');
      expect(parsed.doc.topology).toBe('linear');
    }
  });

  it('60 / 70 列序列化 → 重新解析回同一序列', () => {
    const parsed = parseFasta('>w\nACGTACGTACGTACGT\n', 'w.fa');
    expect(parsed.kind).toBe('doc');
    if (parsed.kind !== 'doc') {
      return;
    }
    for (const lineWidth of [60, 70] as const) {
      const text = serializeFasta(parsed.doc, { lineWidth });
      const back = parseFasta(text, 'back.fa');
      expect(back.kind).toBe('doc');
      if (back.kind === 'doc') {
        expect(back.doc.sequence).toBe(parsed.doc.sequence);
      }
    }
  });

  it.skip('【缺陷 QA-03】FASTA 文件头应包含序列长度（EX-02 验收标准）', () => {
    // src/io/fasta.ts:86 只写 `>文件名`，PRD EX-02 要求「文件头含文件名与长度」。
    const parsed = parseFasta('>w\nACGTACGTACGT\n', 'pGP-EGFP.fa');
    if (parsed.kind !== 'doc') {
      throw new Error('expected doc');
    }
    expect(serializeFasta(parsed.doc, { lineWidth: 60 }).split('\n')[0]).toContain('12');
  });
});

describe('QA 解析边界｜注释类型识别', () => {
  it.skip('【缺陷 QA-04】CDS + note="AmpR" 应识别为 resistance 类型', () => {
    // src/io/genbank.ts:31-72 的 resistance 分支只在 default 分支可达，
    // 而 'cds' / 'gene' 在 switch 中提前 return，抗性基因永远拿不到 resistance 类型，
    // 影响 AN-04 的类型预设与配色。
    const features = ['     CDS             100..800', '                     /label="AmpR"', '                     /note="AmpR"'];
    const parsed = parseGenBank(
      gbText({ len: 1000, topology: 'linear', features, seq: makeSeq(1000) }),
      'ampr.gb',
    );
    if (parsed.kind !== 'doc') {
      throw new Error('expected doc');
    }
    expect(parsed.doc.features[0].type).toBe('resistance');
  });
});

/** 确定性序列（避免依赖 fixtures 内部实现细节） */
function makeSeq(len: number): string {
  let state = 12345;
  const chars = 'ACGT';
  let out = '';
  for (let i = 0; i < len; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out += chars[(state >>> 30) & 3];
  }
  return out;
}
