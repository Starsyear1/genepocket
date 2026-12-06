/**
 * SnapGene `.dna` 只读解析（ARCHITECTURE §8.1，R1 风险点）。
 *
 * 设计取舍：
 *   - **不用 DOMParser**：单测跑在 Node 环境里没有 DOM；而且真实文件的 XML 有命名空间、
 *     自闭合、`range="0-9"` 与 `range="0..9"` 混用等差异，正则扫描更可控。
 *   - 每个 packet 单独 try/catch，单个失败只记 warning 并继续；
 *     只有「连 DNA packet 都没拿到」才整体失败。
 *   - SnapGene 的 Segment/BindingSite range 是 **1-based 闭区间**（已用 lacO 2787-2807
 *     与引物 3229-3247 对照序列核实），转内部 0-based 半开需要 start − 1、end 不 +1。
 */
import type { DocNotes, Feature, FeatureType, ParsedFile, Primer, SequenceDoc, Strand } from '../types';
import { reverseComplement } from '../core/seq';
import { featureColorFor, normalizeColor } from './colorMap';
import { createDocSkeleton, createSourceInfo, generateId } from './naming';

const TAG_COOKIE = 0x09;
const TAG_DNA = 0x00;
const TAG_PRIMERS = 0x05;
const TAG_NOTES = 0x06;
const TAG_FEATURES = 0x0a;

interface XmlTag {
  name: string;
  attrs: Record<string, string>;
  inner: string;
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function asciiOf(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function parseAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m = re.exec(attrText);
  while (m !== null) {
    attrs[m[1]] = m[2] !== undefined ? m[2] : m[3];
    m = re.exec(attrText);
  }
  return attrs;
}

/** 找出所有同名标签块（含自闭合） */
function findTagBlocks(xml: string, tagName: string): XmlTag[] {
  const out: XmlTag[] = [];
  const re = new RegExp(`<${tagName}\\b([^>]*?)(/?)>`, 'g');
  let m = re.exec(xml);
  while (m !== null) {
    const attrs = parseAttrs(m[1]);
    const selfClosing = m[2] === '/';
    let inner = '';
    if (!selfClosing) {
      const closeIdx = xml.indexOf(`</${tagName}>`, m.index + m[0].length);
      inner = closeIdx < 0 ? '' : xml.slice(m.index + m[0].length, closeIdx);
      if (closeIdx >= 0) {
        re.lastIndex = closeIdx + tagName.length + 3;
      }
    }
    out.push({ name: tagName, attrs, inner });
    m = re.exec(xml);
  }
  return out;
}

/** `<Tag>text</Tag>` 的文本内容 */
function tagText(xml: string, tagName: string): string | undefined {
  const m = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`).exec(xml);
  return m === null ? undefined : m[1].trim();
}

/**
 * `range="0-9"` / `range="0..9"` → {start, end, descending}。
 *
 * SnapGene 的 range 是 **1-based 闭区间**（`2787-2807` 对应序列 0-based [2786, 2807)），
 * 转内部 0-based 半开：start = a − 1，end = b。
 *
 * 倒序 range（如 `3465-472`）表示负链片段；在环状序列上它经 0 点环绕
 * （pCDFDuet-1 的 aadA：3781 bp 上 3465→472 实际只有 789 bp），
 * 因此转成 end > len 的跨原点区间。
 */
function parseSnapRange(
  range: string | undefined,
  len: number,
  circular: boolean,
): { start: number; end: number; descending: boolean } | null {
  if (range === undefined) {
    return null;
  }
  const m = /^(-?\d+)\s*(?:-|\.\.)\s*(-?\d+)$/.exec(range.trim());
  if (m === null) {
    return null;
  }
  const a = Number.parseInt(m[1], 10);
  const b = Number.parseInt(m[2], 10);
  if (a > b) {
    if (circular && len > 0) {
      return { start: a - 1, end: len + b, descending: true };
    }
    return { start: Math.max(0, b - 1), end: a, descending: true };
  }
  return { start: Math.max(0, a - 1), end: b, descending: false };
}

const TYPE_MAP: Readonly<Record<string, FeatureType>> = {
  cds: 'cds',
  gene: 'cds',
  promoter: 'promoter',
  terminator: 'terminator',
  ori: 'ori',
  origin: 'ori',
  rep_origin: 'ori',
  primer_bind: 'primer_bind',
  primer: 'primer_bind',
  rbs: 'rbs',
  polyA: 'polyA',
  polya: 'polyA',
  ltr: 'ltr',
  misc: 'misc',
  misc_feature: 'misc',
  resistance: 'resistance',
  tag: 'tag',
  protein_bind: 'misc',
  cds_region: 'cds',
};

function mapFeatureType(raw: string | undefined): FeatureType {
  if (raw === undefined) {
    return 'misc';
  }
  return TYPE_MAP[raw] ?? TYPE_MAP[raw.toLowerCase()] ?? 'misc';
}

function parseDirectionality(raw: string | undefined): Strand {
  if (raw === '2' || raw === 'reverse' || raw === '-1') {
    return -1;
  }
  if (raw === '1' || raw === 'forward') {
    return 1;
  }
  return 0;
}

/** 兜底：从损坏文件里捞出一段最长连续 ACGT（仅在用户主动点「按纯序列读取」时使用） */
export function extractLongestAcgtRun(bytes: Uint8Array): string {
  const text = asciiOf(bytes).toUpperCase();
  const matches = text.match(/[ACGT]{20,}/g);
  if (matches === null || matches.length === 0) {
    return '';
  }
  return matches.reduce((best, cur) => (cur.length > best.length ? cur : best), '');
}

/**
 * 解析 SnapGene `.dna`。任何失败都返回 ParsedFile('error')，绝不 throw。
 */
export function parseSnapgeneDna(bytes: Uint8Array, fileName: string): ParsedFile {
  const warnings: string[] = [];

  if (bytes.length < 12) {
    return { kind: 'error', code: 'corrupt', detail: 'file too short' };
  }

  let sequence = '';
  let sequenceFlags = 0;
  const featureXml: string[] = [];
  const primerXml: string[] = [];
  let notesXml = '';
  let sawCookie = false;

  try {
    let offset = 0;
    while (offset + 5 <= bytes.length) {
      const type = bytes[offset];
      const len = readU32BE(bytes, offset + 1);
      if (len < 0 || offset + 5 + len > bytes.length) {
        return { kind: 'error', code: 'corrupt', detail: `packet overflow at ${offset}` };
      }
      const payload = bytes.subarray(offset + 5, offset + 5 + len);
      offset += 5 + len;

      try {
        switch (type) {
          case TAG_COOKIE: {
            const magic = asciiOf(payload.subarray(0, 8));
            if (magic !== 'SnapGene') {
              return { kind: 'error', code: 'corrupt', detail: 'bad cookie' };
            }
            sawCookie = true;
            break;
          }
          case TAG_DNA: {
            if (payload.length === 0) {
              break;
            }
            sequenceFlags = payload[0];
            // flags: bit0 circular / bit2 double-stranded / bit3 Dam / bit4 Dcm（后两者只记录）
            sequence = asciiOf(payload.subarray(1)).toUpperCase().replace(/[^A-Z-]/g, '');
            break;
          }
          case TAG_FEATURES: {
            featureXml.push(asciiOf(payload));
            break;
          }
          case TAG_PRIMERS: {
            primerXml.push(asciiOf(payload));
            break;
          }
          case TAG_NOTES: {
            notesXml += asciiOf(payload);
            break;
          }
          default:
            // 未知 packet（0x08 / 0x11 / 0x0b ZTR ...）静默跳过（只读，不写出）
            break;
        }
      } catch (err) {
        console.warn('[gp:snapgene] packet failed', type, err);
        warnings.push('warn.degraded.partialFeatures');
      }
    }
  } catch (err) {
    console.error('[gp:snapgene]', err);
    return { kind: 'error', code: 'corrupt', detail: 'packet walk failed' };
  }

  if (!sawCookie || sequence.length === 0) {
    return { kind: 'error', code: 'corrupt', detail: 'no DNA packet' };
  }

  const topology = (sequenceFlags & 0x01) !== 0 ? 'circular' : 'linear';
  const doc: SequenceDoc = createDocSkeleton({
    name: fileName,
    sequence,
    topology,
    source: createSourceInfo(fileName, 'snapgene-dna', bytes.length, sequence),
  });

  const notes: DocNotes = {};
  const accession = tagText(notesXml, 'AccessionNumber');
  if (accession !== undefined && accession.length > 0) {
    notes.accession = accession;
  }
  const organism = tagText(notesXml, 'Organism');
  if (organism !== undefined && organism.length > 0) {
    notes.organism = organism;
  }
  const comments = tagText(notesXml, 'Comments');
  if (comments !== undefined && comments.length > 0) {
    notes.comments = [comments];
  }
  const lastModified = tagText(notesXml, 'LastModified');
  if (lastModified !== undefined && lastModified.length > 0) {
    notes.date = lastModified;
  }
  doc.notes = notes;

  const features: Feature[] = [];
  for (const xml of featureXml) {
    for (const tag of findTagBlocks(xml, 'Feature')) {
      try {
        const type = mapFeatureType(tag.attrs.type);
        const segments = findTagBlocks(tag.inner, 'Segment');
        let start = Number.POSITIVE_INFINITY;
        let end = Number.NEGATIVE_INFINITY;
        let color: string | null = null;
        let descending = false;
        for (const seg of segments) {
          const range = parseSnapRange(
            seg.attrs.range,
            sequence.length,
            (sequenceFlags & 0x01) !== 0,
          );
          if (range === null) {
            continue;
          }
          start = Math.min(start, range.start);
          end = Math.max(end, range.end);
          descending = descending || range.descending;
          const segColor = normalizeColor(seg.attrs.color);
          if (color === null && segColor !== null) {
            color = segColor;
          }
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
          warnings.push('warn.degraded.partialFeatures');
          continue;
        }
        const qualifiers: Record<string, string | string[]> = {};
        for (const q of findTagBlocks(tag.inner, 'Q')) {
          const key = q.attrs.name;
          if (key === undefined) {
            continue;
          }
          const value = q.inner.trim();
          const existing = qualifiers[key];
          if (existing === undefined) {
            qualifiers[key] = value;
          } else if (Array.isArray(existing)) {
            existing.push(value);
          } else {
            qualifiers[key] = [existing, value];
          }
        }
        const rawName = tag.attrs.name ?? (typeof qualifiers.label === 'string' ? qualifiers.label : type);
        const direction = parseDirectionality(tag.attrs.directionality);
        const topoCircular = (sequenceFlags & 0x01) !== 0;
        features.push({
          id: generateId('feature'),
          name: rawName,
          type,
          start: Math.min(start, sequence.length),
          // 环状允许 end > length（跨原点），线状夹到端点
          end: topoCircular
            ? Math.min(end, Math.min(start, sequence.length) + sequence.length)
            : Math.min(end, sequence.length),
          // 文件没写 directionality 时，倒序 Segment 本身就是负链信号
          strand: direction !== 0 ? direction : descending ? -1 : 0,
          color: color ?? featureColorFor(type, 'light'),
          colorSource: color !== null ? 'file' : 'default',
          note: typeof qualifiers.note === 'string' ? qualifiers.note : undefined,
          qualifiers,
          fromFile: true,
        });
      } catch (err) {
        console.warn('[gp:snapgene] feature failed', err);
        warnings.push('warn.degraded.partialFeatures');
      }
    }
  }

  const primers: Primer[] = [];
  for (const xml of primerXml) {
    for (const tag of findTagBlocks(xml, 'Primer')) {
      try {
        const site = findTagBlocks(tag.inner, 'BindingSite')[0];
        if (site === undefined) {
          continue;
        }
        const range = parseSnapRange(
          site.attrs.location,
          sequence.length,
          (sequenceFlags & 0x01) !== 0,
        );
        if (range === null || range.end <= range.start) {
          continue;
        }
        const strand: Strand = /bottom/i.test(site.attrs.strand ?? '') ? -1 : 1;
        const bindStart = Math.min(range.start, sequence.length);
        const bindEnd = Math.min(range.end, sequence.length);
        if (bindEnd <= bindStart) {
          continue;
        }
        const raw = sequence.slice(bindStart, bindEnd);
        primers.push({
          id: generateId('primer'),
          name: tag.attrs.name ?? `primer-${bindStart + 1}`,
          sequence: strand === -1 ? reverseComplement(raw) : raw,
          bindStart,
          bindEnd,
          strand,
          tm: null,
          color: featureColorFor('primer_bind', 'light'),
          createdAt: Date.now(),
        });
      } catch (err) {
        console.warn('[gp:snapgene] primer failed', err);
      }
    }
  }

  doc.features = features;
  doc.primers = primers;
  return { kind: 'doc', doc, warnings };
}
