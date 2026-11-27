/**
 * 测试夹具（全部由代码确定性构造，不依赖任何外部文件下载）。
 *
 * 关键约定：
 *   - 序列用固定种子的 LCG 生成，保证每次运行完全一致；
 *   - 先把随机序列里「不该出现」的酶切位点破坏掉，再在指定偏移写入目标位点，
 *     这样「EcoRI 唯一位点」这类断言不依赖运气；
 *   - GenBank 文本在这里**独立实现**格式化（不复用 io/genbank.serializeGenBank），
 *     否则「解析器是否正确」会被自己写出的格式掩盖。
 */

/** 确定性伪随机 ACGT 序列（LCG，取高 2 bit） */
export function makeRandomSequence(len: number, seed: number): string {
  let state = seed >>> 0;
  const chars = 'ACGT';
  const out: string[] = [];
  for (let i = 0; i < len; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out.push(chars[(state >>> 30) & 3]);
  }
  return out.join('');
}

/** 把序列里所有 motif 替换成等长片段（等长保证偏移不变） */
function replaceAll(seq: string, motif: string, replacement: string): string {
  if (motif.length !== replacement.length) {
    throw new Error('replacement must keep length');
  }
  let out = seq;
  let idx = out.indexOf(motif);
  while (idx >= 0) {
    out = out.slice(0, idx) + replacement + out.slice(idx + motif.length);
    idx = out.indexOf(motif);
  }
  return out;
}

/** 在指定偏移写入片段（等长覆盖，不改变长度） */
function writeAt(seq: string, at: number, fragment: string): string {
  if (at + fragment.length > seq.length) {
    throw new Error('write out of range');
  }
  return seq.slice(0, at) + fragment + seq.slice(at + fragment.length);
}

/** 让 motif 跨过原点（写入序列末尾） */
function writeWrapping(seq: string, motif: string): string {
  return seq.slice(0, seq.length - motif.length) + motif;
}

/** 测试质粒长度 */
export const PLASMID_LENGTH = 4732;

/**
 * 4.7 kb 环状测试质粒。
 * 已知位点：EcoRI @820、BsaI(正链) @100、BsaI(负链) @200、HindIII @1000。
 */
export function buildPlasmidSequence(): string {
  let seq = makeRandomSequence(PLASMID_LENGTH, 20261115);
  // 先清掉随机出现的位点，保证「唯一」断言成立
  seq = replaceAll(seq, 'GAATTC', 'GAAATC');
  seq = replaceAll(seq, 'GGTCTC', 'GGTCAC');
  seq = replaceAll(seq, 'GAGACC', 'GAGATC');
  seq = replaceAll(seq, 'AAGCTT', 'AAGCTC');
  // 再写入目标位点
  seq = writeAt(seq, 820, 'GAATTC');
  seq = writeAt(seq, 100, 'GGTCTC');
  seq = writeAt(seq, 200, 'GAGACC');
  seq = writeAt(seq, 1000, 'AAGCTT');
  return seq;
}

export const PLASMID_SEQ: string = buildPlasmidSequence();

/** 让 EcoRI 位点跨原点（siteStart = len − 6） */
export function buildWrappingEcoRIPlasmid(): string {
  let seq = replaceAll(PLASMID_SEQ, 'GAATTC', 'GAAATC');
  seq = writeWrapping(seq, 'GAATTC');
  return seq;
}

/** 让 BsaI 位点跨原点（切口会回绕） */
export function buildWrappingBsaIPlasmid(): string {
  let seq = replaceAll(PLASMID_SEQ, 'GGTCTC', 'GGTCAC');
  seq = writeWrapping(seq, 'GGTCTC');
  return seq;
}

/** ORIGIN 行（60 列小写，10 个一组） */
function originLines(seq: string): string[] {
  const lines: string[] = ['ORIGIN'];
  const lower = seq.toLowerCase();
  for (let i = 0; i < lower.length; i += 60) {
    const chunk = lower.slice(i, i + 60);
    const groups: string[] = [];
    for (let j = 0; j < chunk.length; j += 10) {
      groups.push(chunk.slice(j, j + 10));
    }
    lines.push(`${(i + 1).toString().padStart(9, ' ')} ${groups.join(' ')}`);
  }
  return lines;
}

/** 4.7 kb 环状 GenBank 文本（含 complement / join / 多段 location / qualifiers） */
export function buildCircularGenBank(seq: string = PLASMID_SEQ): string {
  const lines: string[] = [
    `LOCUS       pTEST-4.7k               ${seq.length} bp    DNA     circular SYN 15-NOV-2026`,
    'DEFINITION  synthetic test plasmid for GenePocket.',
    'ACCESSION   TEST0001',
    'VERSION     TEST0001.1',
    'KEYWORDS    .',
    'SOURCE      synthetic construct',
    '  ORGANISM  synthetic construct',
    'COMMENT     built by fixtures/index.ts',
    'FEATURES             Location/Qualifiers',
    '     source          1..' + seq.length,
    '                     /organism="synthetic construct"',
    '                     /mol_type="other DNA"',
    '     CDS             601..1200',
    '                     /label="EGFP"',
    '                     /note="reporter gene"',
    '                     /ApEinfo_fwdcolor="#0E7C86"',
    '     promoter        complement(500..580)',
    '                     /label="CMV promoter"',
    '                     /ApEinfo_fwdcolor="#7C3AED"',
    '                     /ApEinfo_revcolor="#7C3AED"',
    '     primer          1300..1322',
    '                     /label="F-primer-1301"',
    '                     /note="primer binding site"',
    '     misc_feature    join(4600..4732,1..120)',
    '                     /label="wrapFeature"',
    '                     /ApEinfo_fwdcolor="#B45309"',
    '     terminator      <2000..>2100',
    '                     /label="SV40 polyA"',
    ...originLines(seq),
    '//',
    '',
  ];
  return lines.join('\n');
}

/** 3 kb 线状 GenBank 文本（2 个特征，含多段 join） */
export function buildLinearGenBank(): string {
  const seq = makeRandomSequence(3000, 777);
  const lines: string[] = [
    `LOCUS       linear-test              3000 bp    DNA     linear   SYN 15-NOV-2026`,
    'DEFINITION  synthetic linear fragment.',
    'ACCESSION   TEST0002',
    'FEATURES             Location/Qualifiers',
    '     CDS             join(100..200,300..400)',
    '                     /label="splitCDS"',
    '                     /ApEinfo_fwdcolor="#0E7C86"',
    '     misc_feature    2500',
    '                     /label="singleBase"',
    '                     /ApEinfo_fwdcolor="#6B7280"',
    ...originLines(seq),
    '//',
    '',
  ];
  return lines.join('\n');
}

/** 多记录 FASTA（含小写、行内数字、空行，用于清洗测试） */
export const MULTI_RECORD_FASTA = [
  '>rec1 first record',
  'ATGCatgc 1234',
  'ACGT',
  '',
  '>rec2',
  'GGGGcccc9999',
  '>rec3 third',
  'TTTTaaaa',
  '',
].join('\n');

/** 单记录 FASTA */
export const SINGLE_RECORD_FASTA = ['>single desc', 'ATGCATGCATGC', 'TTTTAAAACCCC', ''].join('\n');

function encodeAscii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** 按 SnapGene packet 规范构造（type: u8 + len: u32_be + payload） */
function packet(type: number, payload: Uint8Array): Uint8Array {
  const header = new Uint8Array(5);
  header[0] = type;
  header[1] = (payload.length >>> 24) & 0xff;
  header[2] = (payload.length >>> 16) & 0xff;
  header[3] = (payload.length >>> 8) & 0xff;
  header[4] = payload.length & 0xff;
  return concatBytes([header, payload]);
}

/** .dna 夹具里的序列（800 bp） */
export const DNA_FIXTURE_SEQ = makeRandomSequence(800, 424242);

/**
 * 最小可解析 .dna：Cookie + DNA + Features + Primers + Notes。
 * 0x00 DNA packet 的 flags: bit0 circular / bit2 double-stranded。
 */
export function buildMinimalDna(): Uint8Array {
  const cookie = packet(0x09, encodeAscii('SnapGene'));

  const dnaPayload = new Uint8Array(1 + DNA_FIXTURE_SEQ.length);
  dnaPayload[0] = 0x05; // circular + double stranded
  for (let i = 0; i < DNA_FIXTURE_SEQ.length; i += 1) {
    dnaPayload[i + 1] = DNA_FIXTURE_SEQ.charCodeAt(i) & 0xff;
  }
  const dna = packet(0x00, dnaPayload);

  const featuresXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Features nextValidID="3">',
    '<Feature recentID="1" name="EGFP" type="CDS" directionality="1">',
    '<Segment range="100-199" color="#0e7c86" type="standard"/>',
    '<Q name="note">reporter</Q>',
    '</Feature>',
    '<Feature recentID="2" name="ori" type="ori" directionality="0">',
    '<Segment range="300-399" color="#4b5563" type="standard"/>',
    '</Feature>',
    '</Features>',
  ].join('');
  const features = packet(0x0a, encodeAscii(featuresXml));

  const primersXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Primers>',
    '<Primer name="F-primer-501" >',
    '<BindingSite location="500-517" strand="TopStrand"/>',
    '</Primer>',
    '<Primer name="R-primer-701">',
    '<BindingSite location="700-717" strand="BottomStrand"/>',
    '</Primer>',
    '</Primers>',
  ].join('');
  const primers = packet(0x05, encodeAscii(primersXml));

  const notes = packet(
    0x06,
    encodeAscii(
      '<?xml version="1.0"?><Notes><AccessionNumber>ABC123</AccessionNumber><Organism>Escherichia coli</Organism><Comments>fixture</Comments></Notes>',
    ),
  );

  return concatBytes([cookie, dna, notes, features, primers]);
}

/** 环状跨原点倒序 Segment（复刻 pCDFDuet-1 aadA：3781 bp，range="3465-472"） */
export function buildWrapFeatureDna(): Uint8Array {
  const seq = makeRandomSequence(3781, 20261118);
  const cookie = packet(0x09, encodeAscii('SnapGene'));
  const dnaPayload = new Uint8Array(1 + seq.length);
  dnaPayload[0] = 0x05; // circular + double stranded
  for (let i = 0; i < seq.length; i += 1) {
    dnaPayload[i + 1] = seq.charCodeAt(i) & 0xff;
  }
  const dna = packet(0x00, dnaPayload);
  const featuresXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Features nextValidID="2">',
    '<Feature recentID="1" name="aadA" type="CDS" directionality="2">',
    '<Segment range="3465-472" color="#0e7c86" type="standard"/>',
    '</Feature>',
    '</Features>',
  ].join('');
  return concatBytes([cookie, dna, packet(0x0a, encodeAscii(featuresXml))]);
}

/** 截断的 .dna（模拟微信转发中断）：保证最后一个 packet 长度越界 */
export function buildTruncatedDna(): Uint8Array {
  const full = buildMinimalDna();
  return full.subarray(0, 40);
}

/** 20 kb 参考序列（比对/酶切性能用例） */
export const LONG_REFERENCE = makeRandomSequence(20000, 9911);

/** 3 kb 读段：从 20 kb 参考的 7000 处截取，尾部加 3 个错配 */
export function buildLongRead(): string {
  const body = LONG_REFERENCE.slice(7000, 10000);
  return `${body.slice(0, 500)}GGG${body.slice(503)}`;
}
