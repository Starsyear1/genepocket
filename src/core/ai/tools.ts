/**
 * AI 助手的本地只读工具（拉模式）。
 *
 * 模型只负责决定「查什么」，真正的数据访问都在本地执行：
 * 文件列表、序列区间、文件信息、按名称搜索。没有写操作，也不接受任意路径。
 */
import type { RecentEntry, SequenceDoc } from '../../types';
import { useDocStore } from '../../store/docStore';
import { loadDocument } from '../../store/persist';
import type { ToolDefinition } from './client';

/** 单次返回给模型的最大碱基数，避免上下文过大 */
const MAX_SEQUENCE_CHARS = 8000;

function describeEntry(entry: RecentEntry): string {
  const topology = entry.topology === 'circular' ? '环状' : '线状';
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

async function resolveDoc(name: string): Promise<SequenceDoc | null> {
  const wanted = name.trim();
  if (wanted === '') {
    return null;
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

function formatInfo(doc: SequenceDoc): string {
  const topology = doc.topology === 'circular' ? '环状' : '线状';
  const features = doc.features
    .slice(0, 40)
    .map((feature) => `- ${feature.name}（${feature.start + 1}–${feature.end}，${feature.type}）`)
    .join('\n');
  return [
    `名称：${doc.name}`,
    `长度：${doc.seqLength} bp`,
    `拓扑：${topology}`,
    `特征数：${doc.features.length}`,
    features === '' ? '' : `前 40 个特征：\n${features}`,
  ]
    .filter((line) => line !== '')
    .join('\n');
}

export const AI_TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: '列出用户基因文件库中最近打开的文件（名称、长度、拓扑）。需要知道有哪些文件时先调用它。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_files',
      description: '按名称关键词搜索基因文件库，返回匹配的文件列表。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '文件名关键词，例如 pet28 或 pUC19' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_file_info',
      description: '读取指定文件的长度、拓扑和注释特征列表。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', description: '文件名，可只写关键词' },
        },
        required: ['file'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_sequence',
      description:
        '读取指定文件的序列片段，坐标从 1 开始、包含首尾。不传 start/end 时返回整条序列（超过 8000 bp 只返回前 8000 bp）。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', description: '文件名，可只写关键词' },
          start: { type: 'integer', description: '起始坐标（1-based，可省略）' },
          end: { type: 'integer', description: '结束坐标（1-based，包含，可省略）' },
        },
        required: ['file'],
      },
    },
  },
];

export interface ToolOutcome {
  /** 回给模型的文本 */
  text: string;
  /** 界面上展示的「已读取…」标签 */
  label: string;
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

export async function runTool(name: string, rawArgs: string): Promise<ToolOutcome> {
  const args = parseArgs(rawArgs);
  if (name === 'list_files') {
    const entries = recentEntries().slice(0, 30);
    if (entries.length === 0) {
      return { text: '文件库为空。', label: '查看文件库' };
    }
    return {
      text: `最近打开的文件（${entries.length} 个）：\n${entries.map(describeEntry).join('\n')}`,
      label: '查看文件库',
    };
  }
  if (name === 'find_files') {
    const query = asString(args.query).trim();
    const hits = recentEntries()
      .filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 20);
    return {
      text:
        hits.length === 0
          ? `没有找到名称包含「${query}」的文件。`
          : hits.map(describeEntry).join('\n'),
      label: `搜索「${query}」`,
    };
  }
  if (name === 'get_file_info') {
    const file = asString(args.file);
    const doc = await resolveDoc(file);
    if (doc === null) {
      return { text: `没有找到文件「${file}」。可先调用 list_files。`, label: `查找「${file}」` };
    }
    return { text: formatInfo(doc), label: `查看 ${doc.name}` };
  }
  if (name === 'read_sequence') {
    const file = asString(args.file);
    const doc = await resolveDoc(file);
    if (doc === null) {
      return { text: `没有找到文件「${file}」。可先调用 list_files。`, label: `查找「${file}」` };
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
      ? `\n\n（该区间共 ${piece.length} bp，为控制长度只返回前 ${MAX_SEQUENCE_CHARS} bp，请缩小 start/end 范围再读剩余部分。）`
      : '';
    return {
      text: `${doc.name} 的 ${start}–${end} 位（共 ${total} bp）：\n${body}${note}`,
      label: `读取 ${doc.name} ${start}–${end} bp`,
    };
  }
  return { text: `未知工具：${name}`, label: `调用 ${name}` };
}
