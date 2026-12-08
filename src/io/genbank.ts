/**
 * GenBank 解析与序列化（ARCHITECTURE §8.1 / §8.3）。
 *
 * 兼容策略：
 *   - 长度以 ORIGIN 实际序列为准（真实文件 LOCUS 长度经常是旧的），不一致只 warn 不阻断；
 *   - `source` 特征跳过（会铺满整条的噪音），其它 key 全部保留；
 *   - `<` `>` 不精确边界按精确处理；`join(...)` 的间隙被合并（假设 A2）。
 */
import { getLanguage } from '../i18n';
import type {
  DocNotes,
  Feature,
  FeatureType,
  ParsedFile,
  Primer,
  Range,
  SequenceDoc,
  Strand,
  Topology,
} from '../types';
import {
  formatGenBankLocation,
  parseGenBankLocationDetailed,
  rangeLength,
  sliceRange,
} from '../core/coords';
import { reverseComplement, sanitizeSequence } from '../core/seq';
import { colorFromQualifiers, featureColorFor } from './colorMap';
import { createDocSkeleton, createSourceInfo, generateId } from './naming';

interface RawFeature {
  key: string;
  location: string;
  qualifiers: Record<string, string[]>;
}

/** GenBank key → FeatureType */
function mapKeyToType(key: string, qualifiers: Record<string, string[]>): FeatureType {
  const lower = key.toLowerCase();
  switch (lower) {
    case 'cds':
      return 'cds';
    case 'promoter':
    case 'enhancer':
      return 'promoter';
    case 'terminator':
      return 'terminator';
    case 'rep_origin':
    case 'orit':
      return 'ori';
    case 'primer_bind':
      return 'primer_bind';
    case 'rbs':
      return 'rbs';
    case 'polya_signal':
    case 'polya_site':
      return 'polyA';
    case 'ltr':
      return 'ltr';
    case 'misc_feature':
      return 'misc';
    case 'gene':
    case 'protein_bind':
    case 'regulatory':
      return 'misc';
    default: {
      // 抗性基因常被写成 CDS/gene + note='AmpR'
      const note = [qualifiers.note?.[0], qualifiers.gene?.[0], qualifiers.label?.[0]]
        .filter((v): v is string => typeof v === 'string')
        .join(' ');
      if (/(amp|kan|cam|tet|zeo|puro|neo|hygro|spec|blast|gent|erm)\w*r\b/i.test(note)) {
        return 'resistance';
      }
      if (lower === 'source') {
        return 'other';
      }
      return 'misc_feature' === lower ? 'misc' : 'misc';
    }
  }
}

/** FeatureType → GenBank key（序列化用） */
const GENBANK_KEY_BY_TYPE: Readonly<Record<FeatureType, string>> = {
  promoter: 'promoter',
  cds: 'CDS',
  terminator: 'terminator',
  ori: 'rep_origin',
  resistance: 'CDS',
  tag: 'misc_feature',
  primer_bind: 'primer_bind',
  rbs: 'RBS',
  polyA: 'polyA_signal',
  ltr: 'LTR',
  misc: 'misc_feature',
  other: 'misc_feature',
};

function firstQualifier(q: Record<string, string[]>, key: string): string | undefined {
  const v = q[key];
  return v !== undefined && v.length > 0 && v[0].length > 0 ? v[0] : undefined;
}

function flattenQualifiers(q: Record<string, string[]>): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, values] of Object.entries(q)) {
    out[key] = values.length === 1 ? values[0] : [...values];
  }
  return out;
}

/**
 * 从 primer_bind 的 /note 中取引物 5'→3' 序列（ApE / SnapGene / Benchling 写 `sequence: ACGT...`）。
 * 找不到或格式不像序列时返回 null，交给基因组切片兜底。
 */
function extractNoteSequence(note: string | undefined): string | null {
  if (note === undefined) {
    return null;
  }
  const match = /sequence\s*:\s*([ACGTUNacgtun\s]+)/.exec(note);
  if (match === null) {
    return null;
  }
  const seq = match[1].replace(/\s+/g, '');
  return seq.length > 0 ? seq : null;
}

const KNOWN_COLOR_KEYS = new Set(['ApEinfo_fwdcolor', 'ApEinfo_revcolor', 'color', 'Color']);

/**
 * 解析 GenBank 文本。
 * 任何失败都返回 ParsedFile('error')，绝不 throw 到 UI。
 */
/**
 * location 解析失败时的最佳努力区间：取字符串里所有数字的最小/最大值当外壳。
 * 只用于「不让注释整条消失」，并在 note 里标注原始 location。
 */
function fallbackRangeFromLocation(
  loc: string,
  len: number,
  topo: Topology,
): Range | null {
  const matches = loc.match(/\d+/g);
  if (matches === null || matches.length === 0) {
    return null;
  }
  const values = matches.map((value) => Number.parseInt(value, 10)).filter((v) => Number.isFinite(v));
  if (values.length === 0) {
    return null;
  }
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const start = Math.max(0, Math.min(len - 1, lo - 1));
  const rawEnd = Math.max(start + 1, hi);
  const end = topo === 'circular' ? Math.min(start + len, rawEnd) : Math.min(len, rawEnd);
  return end > start ? { start, end } : null;
}

export function parseGenBank(text: string, fileName: string): ParsedFile {
  const lines = text.split(/\r?\n/);
  const warnings: string[] = [];
  const notes: DocNotes = {};
  const rawFeatures: RawFeature[] = [];

  let declaredLen = 0;
  let topology: Topology = 'linear';
  let locusName = '';
  let mode: 'header' | 'features' | 'origin' = 'header';
  let current: RawFeature | null = null;
  let locationComplete = false;
  const originChunks: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (line.startsWith('LOCUS')) {
      const m = /^LOCUS\s+(\S+)\s+(\d+)\s+bp/i.exec(line);
      if (m !== null) {
        locusName = m[1];
        declaredLen = Number.parseInt(m[2], 10);
      } else {
        const nameOnly = /^LOCUS\s+(\S+)/.exec(line);
        if (nameOnly !== null) {
          locusName = nameOnly[1];
        }
      }
      topology = /circular/i.test(line) ? 'circular' : 'linear';
      continue;
    }
    if (line.startsWith('FEATURES')) {
      mode = 'features';
      continue;
    }
    if (line.startsWith('ORIGIN')) {
      mode = 'origin';
      continue;
    }
    if (line.startsWith('//')) {
      break;
    }

    if (mode === 'origin') {
      originChunks.push(line);
      continue;
    }

    if (mode === 'header') {
      if (line.startsWith('DEFINITION')) {
        notes.description = line.slice('DEFINITION'.length).trim();
      } else if (line.startsWith('ACCESSION')) {
        const accession = line.slice('ACCESSION'.length).trim();
        if (accession.length > 0) {
          notes.accession = accession;
        }
      } else if (line.startsWith('VERSION')) {
        const version = line.slice('VERSION'.length).trim();
        if (version.length > 0) {
          notes.accession = notes.accession ?? version;
        }
      } else if (line.startsWith('SOURCE')) {
        notes.organism = line.slice('SOURCE'.length).trim();
      } else if (line.startsWith('COMMENT')) {
        const comment = line.slice('COMMENT'.length).trim();
        if (comment.length > 0) {
          notes.comments = [...(notes.comments ?? []), comment];
        }
      } else if (/^\s{2}ORGANISM\s+/.test(line)) {
        notes.organism = line.replace(/^\s{2}ORGANISM\s+/, '').trim();
      } else if (line.startsWith('DEFINITION') === false && /^ {12}\S/.test(line) && notes.description !== undefined) {
        // DEFINITION 的续行
        notes.description = `${notes.description} ${line.trim()}`.trim();
      }
      continue;
    }

    // ---- features 模式 ----
    if (line.trim().length === 0) {
      continue;
    }
    const featureStart = /^ {5}(\S+)\s+(\S.*)$/.exec(line);
    if (featureStart !== null) {
      if (current !== null) {
        rawFeatures.push(current);
      }
      current = { key: featureStart[1], location: featureStart[2].trim(), qualifiers: {} };
      locationComplete = false;
      continue;
    }
    if (current === null) {
      continue;
    }
    const qualifierMatch = /^\s+\/([A-Za-z0-9_]+)(?:=(.*))?$/.exec(line);
    if (qualifierMatch !== null) {
      locationComplete = true;
      const key = qualifierMatch[1];
      let value = qualifierMatch[2] ?? '';
      // 跨行引号值：一直读到引号闭合
      const quoteCount = (s: string): number => (s.match(/"/g) ?? []).length;
      while (value.startsWith('"') && quoteCount(value) % 2 === 1 && i + 1 < lines.length) {
        i += 1;
        value = `${value} ${lines[i].trim()}`;
      }
      const unquoted = value.startsWith('"')
        ? value.replace(/^"/, '').replace(/"\s*$/, '')
        : value;
      const bucket = current.qualifiers[key];
      if (bucket === undefined) {
        current.qualifiers[key] = [unquoted];
      } else {
        bucket.push(unquoted);
      }
      continue;
    }
    if (!locationComplete && !/^\s+\//.test(line)) {
      current.location += line.trim();
    }
  }
  if (current !== null) {
    rawFeatures.push(current);
  }

  const sequence = sanitizeSequence(originChunks.join(''));
  if (sequence.length === 0) {
    return { kind: 'error', code: 'empty', detail: 'no ORIGIN sequence' };
  }
  if (declaredLen > 0 && declaredLen !== sequence.length) {
    // 以 ORIGIN 为准：真实文件里 LOCUS 长度经常是旧值
    warnings.push('warn.lenMismatch');
  }

  const doc: SequenceDoc = createDocSkeleton({
    name: fileName.length > 0 ? fileName : `${locusName || 'sequence'}.gb`,
    sequence,
    topology,
    source: createSourceInfo(
      fileName,
      'genbank',
      new TextEncoder().encode(text).length,
      text,
    ),
  });
  doc.notes = { ...notes, description: notes.description ?? locusName };

  const features: Feature[] = [];
  const primers: Primer[] = [];

  for (const raw of rawFeatures) {
    if (raw.key.toLowerCase() === 'source') {
      continue;
    }
    const parsed = parseGenBankLocationDetailed(raw.location, sequence.length, topology);
    let range = parsed.range;
    let degraded = false;
    if (range.end <= range.start) {
      // 解析不出合法区间时不再整条丢弃（QA-01 的第二层兜底）：
      // 先从原始 location 里取数字做最佳努力区间，实在没有数字才跳过。
      const fallback = fallbackRangeFromLocation(raw.location, sequence.length, topology);
      if (fallback === null) {
        warnings.push('warn.degraded.badLocation');
        continue;
      }
      range = fallback;
      degraded = true;
      warnings.push('warn.degraded.badLocation');
    }
    const type = mapKeyToType(raw.key, raw.qualifiers);
    const name =
      firstQualifier(raw.qualifiers, 'label') ??
      firstQualifier(raw.qualifiers, 'gene') ??
      firstQualifier(raw.qualifiers, 'product') ??
      raw.key;
    const flat = flattenQualifiers(raw.qualifiers);
    const fileColor = colorFromQualifiers(flat);
    const strand: Strand = parsed.strand;
    const noteValue = firstQualifier(raw.qualifiers, 'note');

    // ApE 用 `primer` 关键字标记真正的引物；只有它写入 primers，不再生成同等位置的特征。
    // `primer_bind` 等其它关键字一律按普通注释（标签）处理。
    // 名称取 /label，序列优先取 /sequence 或 /note="sequence: ..."，
    // 没有则从基因组切片还原（负链取反向互补）。
    if (raw.key.toLowerCase() === 'primer') {
      const bindSeq = sliceRange(sequence, range, topology);
      const directSeq = firstQualifier(raw.qualifiers, 'sequence')?.replace(/\s+/g, '');
      const noteSeq = directSeq ?? extractNoteSequence(noteValue);
      primers.push({
        id: generateId('primer'),
        name,
        sequence:
          noteSeq !== null && noteSeq.length === bindSeq.length
            ? noteSeq
            : strand === -1
              ? reverseComplement(bindSeq)
              : bindSeq,
        bindStart: range.start,
        bindEnd: range.end,
        strand,
        tm: null,
        color: fileColor ?? featureColorFor('primer_bind', 'light'),
        createdAt: Date.now(),
      });
      continue;
    }

    const feature: Feature = {
      id: generateId('feature'),
      name,
      type,
      start: range.start,
      end: range.end,
      strand,
      color: fileColor ?? featureColorFor(type, 'light'),
      colorSource: fileColor !== null ? 'file' : 'default',
      // 解析降级时把原始 location 留在 note 里，用户至少能看到原文（不静默丢数据）
      note: noteValue ?? (degraded ? getLanguage() === 'en' ? `Original location: ${raw.location}` : `原始 location: ${raw.location}` : undefined),
      qualifiers: flat,
      fromFile: true,
      segments: parsed.segments,
    };
    features.push(feature);
  }

  doc.features = features;
  doc.primers = primers;
  return { kind: 'doc', doc, warnings };
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function genbankDate(epochMs: number): string {
  const d = new Date(epochMs);
  const day = d.getDate().toString().padStart(2, '0');
  const month = MONTHS[d.getMonth()];
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

function quoteValue(value: string): string {
  const escaped = value.replace(/"/g, "'");
  return `"${escaped}"`;
}

function formatQualifier(key: string, value: string): string {
  const needsQuote = /[\s=,]/.test(value) || value.length === 0;
  return `                     /${key}=${needsQuote ? quoteValue(value) : value}`;
}

/**
 * 序列化为 GenBank 文本。
 * 写出前夹取非法坐标并只 warn，绝不因脏数据抛错。
 * lineWidth 默认 60（GenBank 惯例）；0 表示 ORIGIN 不换行。
 */
export function serializeGenBank(doc: SequenceDoc, opts: { lineWidth?: number } = {}): string {
  const len = doc.seqLength;
  const lines: string[] = [];
  const shortName = doc.name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').slice(0, 20) || 'sequence';

  lines.push(
    `LOCUS       ${shortName} ${len} bp    DNA     ${doc.topology === 'circular' ? 'circular' : 'linear'}  SYN ${genbankDate(doc.updatedAt)}`,
  );
  lines.push(`DEFINITION  ${doc.notes.description ?? shortName}.`);
  lines.push(`ACCESSION   ${doc.notes.accession ?? '.'}`);
  lines.push('KEYWORDS    .');
  lines.push(`SOURCE      ${doc.notes.organism ?? '.'}`);
  if (doc.notes.organism !== undefined && doc.notes.organism.length > 0) {
    lines.push(`  ORGANISM  ${doc.notes.organism}`);
  }
  for (const comment of doc.notes.comments ?? []) {
    lines.push(`COMMENT     ${comment}`);
  }
  lines.push('FEATURES             Location/Qualifiers');

  // 兼容旧文档：历史版本导入时把 primer_bind 同时存成了特征，导出时只写一次，
  // 否则 parse→serialize→parse 会多出一条重复注释。
  const primerKeys = new Set(
    doc.primers
      .filter((p) => p.universal === undefined)
      .map((p) => `${p.bindStart}:${p.bindEnd}:${p.strand}:${p.name}`),
  );

  for (const f of doc.features) {
    if (
      f.type === 'primer_bind' &&
      primerKeys.has(`${f.start}:${f.end}:${f.strand}:${f.name}`)
    ) {
      continue;
    }
    const start = Math.max(0, Math.min(f.start, len));
    let end = Math.max(0, Math.min(f.end, doc.topology === 'linear' ? len : f.start + len));
    if (end <= start) {
      end = Math.min(len, start + 1);
    }
    if (end <= start) {
      console.warn('[gp:genbank] drop degenerate feature', f.name);
      continue;
    }
    const key = GENBANK_KEY_BY_TYPE[f.type] ?? 'misc_feature';
    const location = formatGenBankLocation({ start, end }, len, f.strand, doc.topology);
    lines.push(`     ${key.padEnd(16)}${location}`);
    lines.push(formatQualifier('label', f.name));
    if (f.note !== undefined && f.note.length > 0) {
      lines.push(formatQualifier('note', f.note));
    }
    // 颜色往返：SnapGene / Benchling / ApE 三家都认 ApEinfo_*color
    const fwdColor = f.color.toUpperCase();
    if (f.strand === -1) {
      lines.push(formatQualifier('ApEinfo_fwdcolor', fwdColor));
      lines.push(formatQualifier('ApEinfo_revcolor', fwdColor));
    } else {
      lines.push(formatQualifier('ApEinfo_fwdcolor', fwdColor));
    }
    for (const [key2, value] of Object.entries(f.qualifiers)) {
      if (key2 === 'label' || key2 === 'note' || KNOWN_COLOR_KEYS.has(key2)) {
        continue;
      }
      const values = Array.isArray(value) ? value : [value];
      for (const v of values) {
        lines.push(formatQualifier(key2, v));
      }
    }
  }

  // 引物写成 `primer`（ApE 惯例：`primer` 才是引物，`primer_bind` 只是结合位点标签）
  for (const p of doc.primers) {
    // 通用引物只是应用内注释，不写入 GenBank
    if (p.universal !== undefined) {
      continue;
    }
    const length = rangeLength({ start: p.bindStart, end: p.bindEnd }, len, doc.topology);
    if (length <= 0) {
      continue;
    }
    const location = formatGenBankLocation(
      { start: p.bindStart, end: p.bindEnd },
      len,
      p.strand,
      doc.topology,
    );
    lines.push(`     ${'primer'.padEnd(16)}${location}`);
    lines.push(formatQualifier('label', p.name));
    lines.push(formatQualifier('sequence', p.sequence));
    lines.push(formatQualifier('ApEinfo_fwdcolor', p.color.toUpperCase()));
    if (p.strand === -1) {
      lines.push(formatQualifier('ApEinfo_revcolor', p.color.toUpperCase()));
    }
  }

  lines.push('ORIGIN');
  const seq = doc.sequence;
  const rawWidth = Math.round(opts.lineWidth ?? 60);
  const width = rawWidth <= 0 ? 0 : Math.max(10, Math.min(200, rawWidth));
  const emitOriginLine = (offset: number, chunk: string): void => {
    const groups: string[] = [];
    for (let j = 0; j < chunk.length; j += 10) {
      groups.push(chunk.slice(j, j + 10));
    }
    lines.push(`${(offset + 1).toString().padStart(9, ' ')} ${groups.join(' ')}`);
  };
  if (width === 0) {
    emitOriginLine(0, seq);
  } else {
    for (let i = 0; i < seq.length; i += width) {
      emitOriginLine(i, seq.slice(i, i + width));
    }
  }
  lines.push('//');
  return `${lines.join('\n')}\n`;
}
