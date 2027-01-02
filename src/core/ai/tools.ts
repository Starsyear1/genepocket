/**
 * AI 助手的本地工具注册表（只读 / 计算）。
 *
 * 设计：每个工具 = 名称 + 中英文描述 + JSON Schema 参数 + 执行函数 + 副作用级别。
 * 模型只看清单，需要什么自己调；执行都在本地完成，不经过任何中转服务器。
 * 写入类操作（改注释 / 存文件）一律不暴露给模型，保持"AI 只读"。
 *
 * 新增工具只需往 TOOLS 里加一条，system prompt 的清单与 function calling
 * 的 schema 会自动同步（见 buildToolOutline / aiToolDefinitions）。
 */
import type { Enzyme, EnzymeSite, Primer, RecentEntry, SequenceDoc } from '../../types';
import { useDocStore } from '../../store/docStore';
import { loadDocument } from '../../store/persist';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';
import { useUiStore } from '../../store/uiStore';
import { ENZYMES } from '../../data/enzymes';
import { digestFragments } from '../digest';
import { findEnzymeSites } from '../enzymes';
import { findOrfs } from '../orfs';
import { detectPrimerWarnings, endDimerRun, hairpinStem, selfDimerRun } from '../primers';
import { findHeterodimers, minDeltaG } from '../primerStructures';
import { dnaFindAll, type SearchDirection } from '../search';
import { gcContent, reverseComplement } from '../seq';
import { calculateTm, round1 } from '../tm';
import { getLanguage } from '../../i18n';
import type { ToolDefinition } from './client';
import { pluginOutlineLines, pluginToolDefinitions, runPluginTool } from './plugins';

/** 单次返回给模型的最大碱基数，避免上下文过大 */
const MAX_SEQUENCE_CHARS = 8000;
/** 列表类结果的行数上限 */
const MAX_LIST_ROWS = 40;

export type AiToolKind = 'read' | 'compute';

export interface ToolOutcome {
  /** 回给模型的文本 */
  text: string;
  /** 界面上展示的「已读取…」标签 */
  label: string;
}

interface AiTool {
  name: string;
  kind: AiToolKind;
  /** 中文描述（也是 system prompt 里的一行） */
  zh: string;
  en: string;
  parameters: Record<string, unknown>;
  run: (args: Record<string, unknown>) => Promise<ToolOutcome> | ToolOutcome;
}

function zh(): boolean {
  return getLanguage() !== 'en';
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw === '' ? '{}' : raw);
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter((item) => item !== '');
  }
  const text = asString(value);
  return text
    .split(/[,，;；\s]+/)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function describeEntry(entry: RecentEntry): string {
  const topology = entry.topology === 'circular' ? (zh() ? '环状' : 'circular') : zh() ? '线状' : 'linear';
  return `- ${entry.name}：${entry.seqLength} bp，${topology}`;
}

function recentEntries(): RecentEntry[] {
  return useDocStore.getState().recent;
}

function nameMatches(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  return left === right || left.includes(right) || right.includes(left);
}

/** 按名称（可只写关键词）找到文档；优先当前打开的文件 */
async function resolveDoc(name: string): Promise<SequenceDoc | null> {
  const wanted = name.trim();
  if (wanted === '') {
    return useDocStore.getState().current;
  }
  const current = useDocStore.getState().current;
  if (current !== null && nameMatches(current.name, wanted)) {
    return current;
  }
  const entry = recentEntries().find((item) => nameMatches(item.name, wanted));
  if (entry === undefined) {
    return null;
  }
  return loadDocument(entry.docId);
}

function tmOptions() {
  return useUiStore.getState().settings.tm;
}

function primerLine(primer: Primer, index: number): string {
  const strand = primer.strand === -1 ? '←' : '→';
  const tm = calculateTm(primer.sequence, tmOptions());
  return `${index + 1}. ${primer.name}｜${primer.sequence}｜${primer.sequence.length} bp｜${
    primer.bindStart + 1
  }–${primer.bindEnd} ${strand}${tm === null ? '' : `｜Tm ${round1(tm)} ℃`}`;
}

function enzymeByName(name: string): Enzyme | null {
  const wanted = name.trim().toLowerCase();
  if (wanted === '') {
    return null;
  }
  return ENZYMES.find((item) => item.name.toLowerCase() === wanted) ?? null;
}

function siteLines(sites: readonly EnzymeSite[], seqLength: number, limit = MAX_LIST_ROWS): string {
  const rows = sites
    .slice(0, limit)
    .map((site) => `${site.cutTop + 1}(${site.strand === -1 ? '−' : '+'})`);
  const more = sites.length > limit ? `…共 ${sites.length} 个位点` : `共 ${sites.length} 个位点`;
  return `${rows.join('、')}${sites.length === 0 ? '无' : ''}｜${more}｜序列长 ${seqLength} bp`;
}

function requireDoc(name: string): Promise<SequenceDoc | null> {
  return resolveDoc(name);
}

// ---------------------------------------------------------------------------
// 工具定义
// ---------------------------------------------------------------------------

const TOOLS: AiTool[] = [
  {
    name: 'list_files',
    kind: 'read',
    zh: '列出文件库中最近打开的文件（名称、长度、拓扑）',
    en: 'List recently opened files with name, length and topology',
    parameters: { type: 'object', properties: {}, required: [] },
    run: () => {
      const entries = recentEntries().slice(0, 30);
      if (entries.length === 0) {
        return { text: zh() ? '文件库为空。' : 'The file library is empty.', label: zh() ? '查看文件库' : 'List files' };
      }
      const header = zh() ? `最近打开的文件（${entries.length} 个）：` : `Recent files (${entries.length}):`;
      return {
        text: `${header}\n${entries.map(describeEntry).join('\n')}`,
        label: zh() ? '查看文件库' : 'List files',
      };
    },
  },
  {
    name: 'find_files',
    kind: 'read',
    zh: '按名称关键词搜索文件库',
    en: 'Search files by name keyword',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: '文件名关键词，例如 pet28 或 pUC19' } },
      required: ['query'],
    },
    run: (args) => {
      const query = asString(args.query).trim();
      const hits = recentEntries()
        .filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 20);
      return {
        text:
          hits.length === 0
            ? zh()
              ? `没有找到名称包含「${query}」的文件。`
              : `No file name contains “${query}”.`
            : hits.map(describeEntry).join('\n'),
        label: zh() ? `搜索「${query}」` : `Search “${query}”`,
      };
    },
  },
  {
    name: 'get_file_info',
    kind: 'read',
    zh: '读取文件长度、拓扑、注释与引物清单（先看这个再决定读哪段序列）',
    en: 'Get length, topology, features and primers of a file',
    parameters: {
      type: 'object',
      properties: { file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' } },
      required: [],
    },
    run: async (args) => {
      const file = asString(args.file);
      const doc = await requireDoc(file);
      if (doc === null) {
        return {
          text: zh() ? `没有找到文件「${file}」。可先调用 list_files。` : `File “${file}” not found.`,
          label: zh() ? `查找「${file}」` : `Find “${file}”`,
        };
      }
      const topology = doc.topology === 'circular' ? (zh() ? '环状' : 'circular') : zh() ? '线状' : 'linear';
      const features = doc.features
        .slice(0, MAX_LIST_ROWS)
        .map((f) => `- ${f.name}（${f.start + 1}–${f.end}，${f.type}）`)
        .join('\n');
      const primers = doc.primers.slice(0, MAX_LIST_ROWS).map(primerLine).join('\n');
      const text = [
        `${zh() ? '名称' : 'Name'}：${doc.name}`,
        `${zh() ? '长度' : 'Length'}：${doc.seqLength} bp`,
        `${zh() ? '拓扑' : 'Topology'}：${topology}`,
        `${zh() ? '注释数' : 'Features'}：${doc.features.length}`,
        `${zh() ? '引物数' : 'Primers'}：${doc.primers.length}`,
        features === '' ? '' : `${zh() ? '注释（前 40 条）' : 'Features (first 40)'}：\n${features}`,
        primers === '' ? '' : `${zh() ? '引物' : 'Primers'}：\n${primers}`,
      ]
        .filter((line) => line !== '')
        .join('\n');
      return { text, label: zh() ? `查看 ${doc.name}` : `Info ${doc.name}` };
    },
  },
  {
    name: 'read_sequence',
    kind: 'read',
    zh: '读取文件指定区间序列（1-based 含首尾；不传坐标返回整条，超过 8000 bp 只返回前 8000）',
    en: 'Read a sequence range (1-based inclusive); whole sequence if omitted',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' },
        start: { type: 'integer', description: '起始坐标（1-based，可省略）' },
        end: { type: 'integer', description: '结束坐标（1-based，包含，可省略）' },
      },
      required: [],
    },
    run: async (args) => {
      const file = asString(args.file);
      const doc = await requireDoc(file);
      if (doc === null) {
        return {
          text: zh() ? `没有找到文件「${file}」。可先调用 list_files。` : `File “${file}” not found.`,
          label: zh() ? `查找「${file}」` : `Find “${file}”`,
        };
      }
      const total = doc.sequence.length;
      const rawStart = asNumber(args.start);
      const rawEnd = asNumber(args.end);
      const start = Math.min(Math.max(rawStart ?? 1, 1), total);
      const end = Math.min(Math.max(rawEnd ?? total, start), total);
      const piece = doc.sequence.slice(start - 1, end);
      const clipped = piece.length > MAX_SEQUENCE_CHARS;
      const body = clipped ? piece.slice(0, MAX_SEQUENCE_CHARS) : piece;
      const note = clipped
        ? zh()
          ? `\n\n（该区间共 ${piece.length} bp，为控制长度只返回前 ${MAX_SEQUENCE_CHARS} bp，请缩小 start/end 再读剩余部分。）`
          : `\n\n(${piece.length} bp in range; only the first ${MAX_SEQUENCE_CHARS} bp returned. Narrow the range.)`
        : '';
      return {
        text: `${doc.name} ${start}–${end} / ${total} bp：\n${body}${note}`,
        label: zh() ? `读取 ${doc.name} ${start}–${end} bp` : `Read ${doc.name} ${start}–${end}`,
      };
    },
  },
  {
    name: 'list_file_primers',
    kind: 'read',
    zh: '列出某个文件里已注释的引物（名称、序列、坐标、方向、Tm）',
    en: 'List primers annotated in a file',
    parameters: {
      type: 'object',
      properties: { file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' } },
      required: [],
    },
    run: async (args) => {
      const doc = await requireDoc(asString(args.file));
      if (doc === null) {
        return { text: zh() ? '没有找到该文件。' : 'File not found.', label: zh() ? '查找文件' : 'Find file' };
      }
      if (doc.primers.length === 0) {
        return {
          text: zh() ? `${doc.name} 里没有已注释的引物。` : `${doc.name} has no annotated primers.`,
          label: zh() ? `引物 ${doc.name}` : `Primers ${doc.name}`,
        };
      }
      return {
        text: `${doc.name} ${zh() ? '共' : ''} ${doc.primers.length} ${zh() ? '条引物：' : 'primers:'}\n${doc.primers
          .slice(0, MAX_LIST_ROWS)
          .map(primerLine)
          .join('\n')}`,
        label: zh() ? `引物 ${doc.name}` : `Primers ${doc.name}`,
      };
    },
  },
  {
    name: 'find_features',
    kind: 'read',
    zh: '按关键词或类型搜索文件里的注释（基因、启动子、抗性等）',
    en: 'Search features in a file by keyword or type',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' },
        query: { type: 'string', description: '注释名称 / 类型关键词，可省略' },
        limit: { type: 'integer', description: '最多返回条数，默认 40' },
      },
      required: [],
    },
    run: async (args) => {
      const doc = await requireDoc(asString(args.file));
      if (doc === null) {
        return { text: zh() ? '没有找到该文件。' : 'File not found.', label: zh() ? '查找文件' : 'Find file' };
      }
      const query = asString(args.query).trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, asNumber(args.limit) ?? MAX_LIST_ROWS));
      const hits = doc.features.filter((feature) => {
        if (query === '') {
          return true;
        }
        const haystack = [
          feature.name,
          String(feature.type),
          ...Object.values(feature.qualifiers).flatMap((value) =>
            Array.isArray(value) ? value : [value],
          ),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      });
      if (hits.length === 0) {
        return {
          text: zh()
            ? `${doc.name} 里没有匹配「${query}」的注释。`
            : `No feature matches “${query}” in ${doc.name}.`,
          label: zh() ? `注释 ${doc.name}` : `Features ${doc.name}`,
        };
      }
      return {
        text: `${doc.name} ${zh() ? '匹配' : 'matched'} ${hits.length} ${zh() ? '条注释：' : 'features:'}\n${hits
          .slice(0, limit)
          .map(
            (f) =>
              `- ${f.name}｜${f.type}｜${f.start + 1}–${f.end}${
                f.strand === -1 ? ' ←' : ''
              }｜${f.end - f.start} bp`,
          )
          .join('\n')}`,
        label: zh() ? `注释 ${doc.name}` : `Features ${doc.name}`,
      };
    },
  },
  {
    name: 'search_primer_library',
    kind: 'read',
    zh: '搜索引物库（按名称或序列片段；同名不同序列会分别列出）',
    en: 'Search the primer library by name or sequence',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '引物名称关键词或序列片段' },
        limit: { type: 'integer', description: '最多返回条数，默认 40' },
      },
      required: ['query'],
    },
    run: (args) => {
      const query = asString(args.query).trim();
      const q = query.toLowerCase();
      const seqQuery = query.toUpperCase().replace(/[^ACGT]/g, '');
      const limit = Math.max(1, Math.min(200, asNumber(args.limit) ?? MAX_LIST_ROWS));
      const entries = usePrimerLibraryStore.getState().entries;
      const hits = entries.filter(
        (entry) =>
          entry.name.toLowerCase().includes(q) ||
          (seqQuery.length >= 3 && entry.sequence.includes(seqQuery)),
      );
      if (hits.length === 0) {
        return {
          text: zh() ? `引物库里没有匹配「${query}」的条目。` : `No primer matches “${query}”.`,
          label: zh() ? `引物库「${query}」` : `Primer “${query}”`,
        };
      }
      const rows = hits.slice(0, limit).map((entry, index) => {
        const sources = entry.sources.map((source) => source.docName).join('; ');
        return `${index + 1}. ${entry.name}｜${entry.sequence}｜${entry.sequence.length} bp｜${
          sources === '' ? (zh() ? '手动创建' : 'manual') : sources
        }`;
      });
      return {
        text: `${zh() ? '引物库匹配' : 'Primer library matches'} ${hits.length} ${zh() ? '条：' : ':'}\n${rows.join(
          '\n',
        )}`,
        label: zh() ? `引物库「${query}」（${hits.length}）` : `Primer “${query}” (${hits.length})`,
      };
    },
  },
  {
    name: 'list_enzymes',
    kind: 'read',
    zh: '查询酶库（名称关键词，返回识别序列与切点类型）',
    en: 'Query the enzyme database by name',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '酶名关键词，例如 EcoRI、BsaI、BsmBI' },
        limit: { type: 'integer', description: '最多返回条数，默认 20' },
      },
      required: ['query'],
    },
    run: (args) => {
      const query = asString(args.query).trim().toLowerCase();
      const limit = Math.max(1, Math.min(100, asNumber(args.limit) ?? 20));
      const hits = ENZYMES.filter((enzyme) => enzyme.name.toLowerCase().includes(query));
      if (hits.length === 0) {
        return {
          text: zh() ? `酶库里没有匹配「${query}」的酶。` : `No enzyme matches “${query}”.`,
          label: zh() ? `酶库「${query}」` : `Enzyme “${query}”`,
        };
      }
      const rows = hits.slice(0, limit).map((enzyme, index) => {
        const end =
          enzyme.overhang === 0
            ? zh()
              ? '平端'
              : 'blunt'
            : `${enzyme.overhang < 0 ? "5'" : "3'"} ${zh() ? '突出' : 'overhang'} ${Math.abs(enzyme.overhang)} nt`;
        return `${index + 1}. ${enzyme.name}｜${enzyme.site}｜${end}`;
      });
      return {
        text: `${zh() ? '匹配' : 'Matched'} ${hits.length} ${zh() ? '个酶：' : 'enzymes:'}\n${rows.join('\n')}`,
        label: zh() ? `酶库「${query}」` : `Enzyme “${query}”`,
      };
    },
  },
  {
    name: 'enzyme_sites',
    kind: 'compute',
    zh: '扫描指定酶在文件上的酶切位点（1-based 坐标）',
    en: 'Find cut sites of given enzymes in a file',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' },
        enzymes: {
          type: 'array',
          items: { type: 'string' },
          description: '酶名数组，例如 ["EcoRI","BamHI"]',
        },
      },
      required: ['enzymes'],
    },
    run: async (args) => {
      const doc = await requireDoc(asString(args.file));
      if (doc === null) {
        return { text: zh() ? '没有找到该文件。' : 'File not found.', label: zh() ? '查找文件' : 'Find file' };
      }
      const names = asStringList(args.enzymes);
      const found = names.map((name) => enzymeByName(name)).filter((item): item is Enzyme => item !== null);
      const missing = names.filter((name) => enzymeByName(name) === null);
      if (found.length === 0) {
        return {
          text: zh() ? `没有找到这些酶：${names.join('、')}` : `Unknown enzymes: ${names.join(', ')}`,
          label: zh() ? '酶切位点' : 'Cut sites',
        };
      }
      const sites = findEnzymeSites(doc.sequence, found, doc.topology);
      const lines = found.map((enzyme) => {
        const list = sites.get(enzyme.name) ?? [];
        return `- ${enzyme.name}（${enzyme.site}）：${siteLines(list, doc.seqLength)}`;
      });
      if (missing.length > 0) {
        lines.push(
          zh() ? `- 未收录：${missing.join('、')}` : `- Not in database: ${missing.join(', ')}`,
        );
      }
      return {
        text: `${doc.name} ${zh() ? '酶切位点' : 'cut sites'}：\n${lines.join('\n')}`,
        label: zh() ? `酶切位点 ${doc.name}` : `Cut sites ${doc.name}`,
      };
    },
  },
  {
    name: 'digest_fragments',
    kind: 'compute',
    zh: '计算酶切片段大小（多个酶可一起，输出片段长度与切点酶）',
    en: 'Compute digestion fragment sizes for one or more enzymes',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' },
        enzymes: {
          type: 'array',
          items: { type: 'string' },
          description: '酶名数组，例如 ["EcoRI","XhoI"]',
        },
      },
      required: ['enzymes'],
    },
    run: async (args) => {
      const doc = await requireDoc(asString(args.file));
      if (doc === null) {
        return { text: zh() ? '没有找到该文件。' : 'File not found.', label: zh() ? '查找文件' : 'Find file' };
      }
      const names = asStringList(args.enzymes);
      const found = names.map((name) => enzymeByName(name)).filter((item): item is Enzyme => item !== null);
      if (found.length === 0) {
        return {
          text: zh() ? `没有找到这些酶：${names.join('、')}` : `Unknown enzymes: ${names.join(', ')}`,
          label: zh() ? '酶切片段' : 'Fragments',
        };
      }
      const sites = findEnzymeSites(doc.sequence, found, doc.topology);
      const fragments = digestFragments(
        found.map((enzyme) => ({
          name: enzyme.name,
          overhang: enzyme.overhang,
          sites: sites.get(enzyme.name) ?? [],
        })),
        doc.seqLength,
        doc.topology,
      );
      const rows = [...fragments]
        .sort((a, b) => b.length - a.length)
        .slice(0, MAX_LIST_ROWS)
        .map((fragment) => {
          const cutters = [...fragment.leftCutters, ...fragment.rightCutters];
          const label = cutters.length === 0 ? (zh() ? '未切开' : 'uncut') : [...new Set(cutters)].join('+');
          return `- ${fragment.length} bp｜${fragment.start + 1}–${fragment.end}｜${label}`;
        });
      return {
        text: `${doc.name} ${zh() ? '用' : 'digested with'} ${found
          .map((item) => item.name)
          .join(' + ')} ${zh() ? `得到 ${fragments.length} 个片段（按长度降序）：` : `→ ${fragments.length} fragments:`}\n${rows.join(
          '\n',
        )}`,
        label: zh() ? `酶切片段 ${doc.name}` : `Fragments ${doc.name}`,
      };
    },
  },
  {
    name: 'find_orfs',
    kind: 'compute',
    zh: '六框查找 ORF（可设最少氨基酸数）',
    en: 'Find ORFs in six frames',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' },
        minAa: { type: 'integer', description: '最少氨基酸数，默认 50' },
        limit: { type: 'integer', description: '最多返回条数，默认 20' },
      },
      required: [],
    },
    run: async (args) => {
      const doc = await requireDoc(asString(args.file));
      if (doc === null) {
        return { text: zh() ? '没有找到该文件。' : 'File not found.', label: zh() ? '查找文件' : 'Find file' };
      }
      const minAa = Math.max(10, Math.min(2000, asNumber(args.minAa) ?? 50));
      const limit = Math.max(1, Math.min(100, asNumber(args.limit) ?? 20));
      const orfs = findOrfs(doc.sequence, {
        minAa,
        circular: doc.topology === 'circular',
      }).slice(0, limit);
      if (orfs.length === 0) {
        return {
          text: zh() ? `没有找到 ≥ ${minAa} aa 的 ORF。` : `No ORF ≥ ${minAa} aa.`,
          label: zh() ? 'ORF' : 'ORFs',
        };
      }
      const rows = orfs.map(
        (orf, index) =>
          `${index + 1}. ${orf.aaLength} aa｜${orf.start + 1}–${orf.end}｜${
            orf.strand === -1 ? '−' : '+'
          }${orf.frame + 1}${orf.hasStop ? '' : zh() ? '｜无终止子' : '｜no stop'}`,
      );
      return {
        text: `${doc.name} ${zh() ? 'ORF（≥' : 'ORFs (≥'} ${minAa} aa${zh() ? '）：' : '):'}\n${rows.join('\n')}`,
        label: zh() ? `ORF ${doc.name}` : `ORFs ${doc.name}`,
      };
    },
  },
  {
    name: 'search_sequence',
    kind: 'compute',
    zh: '在文件里精确查找 DNA 片段（默认正反两条链都查）',
    en: 'Exact DNA search in a file (both strands by default)',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: '文件名，可只写关键词；留空表示当前文件' },
        query: { type: 'string', description: '要查找的 DNA 片段（IUPAC 简并码可用）' },
        direction: { type: 'string', enum: ['both', 'forward', 'reverse'], description: '查找方向，默认 both' },
      },
      required: ['query'],
    },
    run: async (args) => {
      const doc = await requireDoc(asString(args.file));
      if (doc === null) {
        return { text: zh() ? '没有找到该文件。' : 'File not found.', label: zh() ? '查找文件' : 'Find file' };
      }
      const query = asString(args.query);
      const direction = (asString(args.direction) || 'both') as SearchDirection;
      const result = dnaFindAll(doc.sequence, query, direction);
      if (result.hits.length === 0) {
        return {
          text: zh() ? `没有找到该片段（共 0 个位点）。` : 'No match found.',
          label: zh() ? '序列查找' : 'Search',
        };
      }
      const positions = result.hits
        .slice(0, MAX_LIST_ROWS)
        .map((hit) => `${hit.start + 1}–${hit.start + hit.length}`)
        .join('、');
      return {
        text: `${doc.name} ${zh() ? '命中' : 'hits'} ${result.total} ${zh() ? '处：' : ':'} ${positions}${
          result.total > MAX_LIST_ROWS ? '…' : ''
        }`,
        label: zh() ? `序列查找（${result.total}）` : `Search (${result.total})`,
      };
    },
  },
  {
    name: 'primer_stats',
    kind: 'compute',
    zh: '计算引物的 Tm、GC、发夹/二聚体风险；给两条时算异源二聚体',
    en: 'Compute Tm, GC, hairpin/dimer risk for primers',
    parameters: {
      type: 'object',
      properties: {
        sequence: { type: 'string', description: '正向引物序列 5′→3′' },
        reverse: { type: 'string', description: '反向引物序列 5′→3′，可省略' },
      },
      required: ['sequence'],
    },
    run: (args) => {
      const seq = asString(args.sequence).toUpperCase().replace(/[^ACGTURYSWKMBDHVN]/g, '');
      if (seq.length < 6) {
        return { text: zh() ? '序列太短，至少 6 bp。' : 'Sequence too short.', label: zh() ? '引物评估' : 'Primer stats' };
      }
      const opts = tmOptions();
      const tm = calculateTm(seq, opts);
      const gc = gcContent(seq);
      const warnings = detectPrimerWarnings(seq);
      const lines = [
        `${zh() ? '长度' : 'Length'}：${seq.length} bp`,
        `GC：${gc === null ? '—' : `${round1(gc)}%`}`,
        `Tm：${tm === null ? '—' : `${round1(tm)} ℃`}`,
        `${zh() ? '发夹茎长' : 'Hairpin stem'}：${hairpinStem(seq)}`,
        `${zh() ? '自二聚体连续配对' : 'Self-dimer run'}：${selfDimerRun(seq)}`,
        `${zh() ? '风险' : 'Warnings'}：${warnings.length === 0 ? (zh() ? '无' : 'none') : warnings.join(', ')}`,
      ];
      const reverse = asString(args.reverse).toUpperCase().replace(/[^ACGTURYSWKMBDHVN]/g, '');
      if (reverse.length >= 6) {
        const structures = findHeterodimers(seq, reverse, opts);
        const deltaG = minDeltaG(structures);
        lines.push(
          `${zh() ? '异源二聚体' : 'Hetero-dimer'}：${structures.length} ${
            zh() ? '种，最小 ΔG' : 'structures, min ΔG'
          } ${deltaG === null ? '—' : `${round1(deltaG)} kcal/mol`}`,
          `${zh() ? '3′ 端互补连续' : '3′ end-dimer run'}：${endDimerRun(seq, reverse)}`,
        );
      }
      return {
        text: lines.join('\n'),
        label: zh() ? '引物评估' : 'Primer stats',
      };
    },
  },
];

// ---------------------------------------------------------------------------
// 对外接口
// ---------------------------------------------------------------------------

function describe(tool: AiTool): string {
  return zh() ? tool.zh : tool.en;
}

/** function calling 用的 schema 清单（跟随界面语言；含已启用的插件工具） */
export function aiToolDefinitions(): ToolDefinition[] {
  const builtins: ToolDefinition[] = TOOLS.map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: describe(tool),
      parameters: tool.parameters,
    },
  }));
  return [...builtins, ...pluginToolDefinitions()];
}

/** 兼容旧调用点：中文描述的工具清单 */
export const AI_TOOLS: ToolDefinition[] = aiToolDefinitions();

/** 工具清单（设置页 / 插件页 / 斜杠命令面板用） */
export function toolManifest(): Array<{
  name: string;
  kind: AiToolKind;
  description: string;
  /** 是否必须带参数（决定 / 命令点击后是否等待输入） */
  requiresArgs: boolean;
}> {
  return TOOLS.map((tool) => {
    const required = (tool.parameters as { required?: unknown }).required;
    return {
      name: tool.name,
      kind: tool.kind,
      description: describe(tool),
      requiresArgs: Array.isArray(required) && required.length > 0,
    };
  });
}

/**
 * 记忆大纲：给模型的「应用内有什么、能查什么」清单。
 * 只放概览与工具名，具体数据由模型按需调用工具读取，避免一次塞进整库。
 */
export function buildToolOutline(): string {
  const doc = useDocStore.getState().current;
  const entries = useDocStore.getState().recent;
  const primers = usePrimerLibraryStore.getState().entries;
  const universal = usePrimerLibraryStore.getState().universal;
  const universalCount = universal.reduce((sum, library) => sum + library.entries.length, 0);
  const common = useUiStore.getState().settings;
  const fileLines = entries
    .slice(0, 6)
    .map((entry) => `  · ${entry.name}（${entry.seqLength} bp）`)
    .join('\n');
  const toolLines = TOOLS.map(
    (tool) => `- ${tool.name}（${tool.kind === 'read' ? (zh() ? '只读' : 'read') : zh() ? '计算' : 'compute'}）：${describe(tool)}`,
  ).join('\n');
  const pluginLines = pluginOutlineLines();
  if (zh()) {
    return [
      '【应用内数据概览（只读，按需调用工具读取，不要凭空假设）】',
      `- 当前打开文件：${doc === null ? '无' : `${doc.name}（${doc.seqLength} bp，${doc.topology === 'circular' ? '环状' : '线状'}）`}`,
      `- 文件库：${entries.length} 个${fileLines === '' ? '' : `\n${fileLines}`}`,
      `- 引物库：${primers.length} 条（同名不同序列会分别列出）`,
      `- 通用引物库：${universal.length} 个库 / ${universalCount} 条`,
      `- 酶库：${ENZYMES.length} 个内切酶；Tm 参数：引物 ${common.tm.primerConc} µM / Na⁺ ${common.tm.naConc} mM`,
      '【可用工具】',
      toolLines,
      ...(pluginLines.length > 0 ? ['【已装插件】', ...pluginLines] : []),
      '规则：涉及文件、序列、坐标、酶切、Tm、引物时先调工具；一次只读必要区间；没有的工具能力要明说，不要编造。',
      '效率：同一工具同一参数只会执行一次，重复调用会直接返回上次结果，所以不要靠反复读同一段数据来「确认」；信息够了就作答。',
      '诚实：推算不出、数据不足或结论有前提时，直接说不确定并说明缺什么，不要为了给答案硬猜。',
    ].join('\n');
  }
  return [
    '[App data overview (read-only; call tools instead of guessing)]',
    `- Current file: ${doc === null ? 'none' : `${doc.name} (${doc.seqLength} bp)`}`,
    `- Library: ${entries.length} files${fileLines === '' ? '' : `\n${fileLines}`}`,
    `- Primer library: ${primers.length} entries`,
    `- Universal primer libraries: ${universal.length} / ${universalCount} entries`,
    `- Enzymes: ${ENZYMES.length}`,
    '[Available tools]',
    toolLines,
    ...(pluginLines.length > 0 ? ['[Installed plugins]', ...pluginLines] : []),
    'Rules: always call a tool for files, coordinates, digests, Tm or primers; read only what is needed; say so when a capability is missing.',
  ].join('\n');
}

/** 执行一次工具调用；异常统一转成可读文本回给模型，不中断对话 */
export async function runTool(name: string, rawArgs: string): Promise<ToolOutcome> {
  const tool = TOOLS.find((item) => item.name === name);
  if (tool !== undefined) {
    try {
      return await tool.run(parseArgs(rawArgs));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        text: zh() ? `工具 ${name} 执行失败：${message}` : `Tool ${name} failed: ${message}`,
        label: zh() ? `调用 ${name}` : `Call ${name}`,
      };
    }
  }
  // 不是内置工具：交给已安装插件（插件只能回调内置工具，且受 manifest 权限限制）
  let pluginArgs: unknown = {};
  try {
    pluginArgs = rawArgs === '' ? {} : JSON.parse(rawArgs);
  } catch {
    pluginArgs = {};
  }
  const pluginOutcome = await runPluginTool(name, pluginArgs, callHostToolForPlugin);
  if (pluginOutcome !== null) {
    return pluginOutcome;
  }
  return {
    text: zh() ? `未知工具：${name}` : `Unknown tool: ${name}`,
    label: zh() ? `调用 ${name}` : `Call ${name}`,
  };
}

/** 插件回调宿主：只允许调用内置工具，且必须与插件声明的权限匹配 */
async function callHostToolForPlugin(
  name: string,
  args: unknown,
  permissions: readonly ('read' | 'compute')[],
): Promise<string> {
  const tool = TOOLS.find((item) => item.name === name);
  if (tool === undefined) {
    throw new Error(zh() ? `插件不能调用未知工具：${name}` : `Unknown tool: ${name}`);
  }
  const allowed = tool.kind === 'read' ? permissions.includes('read') : permissions.includes('compute');
  if (!allowed) {
    throw new Error(
      zh() ? `插件缺少 ${tool.kind} 权限，无法调用 ${name}` : `Plugin lacks ${tool.kind} permission for ${name}`,
    );
  }
  const outcome = await tool.run(
    args !== null && typeof args === 'object' ? (args as Record<string, unknown>) : {},
  );
  return outcome.text;
}

/** 供测试 / 调试：反向互补（保持对外导出习惯） */
export { reverseComplement };
