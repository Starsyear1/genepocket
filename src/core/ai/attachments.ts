/**
 * AI 对话可附带的应用内数据（引物库、通用引物库、内切酶、氨基酸、当前序列）。
 * 只做文本摘录，单条限制长度，避免上下文过大。
 */
import { AMINO_ACIDS } from '../../data/aminoAcids';
import { ENZYMES } from '../../data/enzymes';
import { useDocStore } from '../../store/docStore';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';

export type AiAttachmentKind =
  | 'sequence'
  | 'primers'
  | 'universal'
  | 'enzymes'
  | 'amino'
  | 'image'
  | 'file';

export interface AiAttachment {
  id: string;
  kind: AiAttachmentKind;
  label: string;
  /** 文本内容（图片 / 文件也可以有） */
  text?: string;
  /** 图片 data URL（视觉模型用） */
  imageDataUrl?: string;
}

function makeId(kind: string): string {
  return `att-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n（内容过长，已截断）` : text;
}

export function createDataAttachment(kind: AiAttachmentKind): AiAttachment | null {
  if (kind === 'sequence') {
    const doc = useDocStore.getState().current;
    if (doc === null) {
      return null;
    }
    const topology = doc.topology === 'circular' ? '环状' : '线状';
    return {
      id: makeId('seq'),
      kind,
      label: `${doc.name}（${doc.seqLength.toLocaleString()} bp）`,
      text: cap(
        `当前文件：${doc.name}\n长度：${doc.seqLength} bp\n拓扑：${topology}\n序列：\n${doc.sequence}`,
        16000,
      ),
    };
  }
  if (kind === 'primers') {
    const entries = usePrimerLibraryStore.getState().entries;
    if (entries.length === 0) {
      return null;
    }
    return {
      id: makeId('primers'),
      kind,
      label: `引物库（${entries.length} 条）`,
      text: cap(
        `引物库（${entries.length} 条）：\n${entries
          .slice(0, 300)
          .map((entry) => `- ${entry.name}: ${entry.sequence}`)
          .join('\n')}`,
        16000,
      ),
    };
  }
  if (kind === 'universal') {
    const libraries = usePrimerLibraryStore.getState().universal;
    const count = libraries.reduce((total, library) => total + library.entries.length, 0);
    if (count === 0) {
      return null;
    }
    const lines: string[] = [];
    for (const library of libraries) {
      lines.push(`【${library.name}】`);
      for (const entry of library.entries.slice(0, 200)) {
        lines.push(`- ${entry.name}: ${entry.sequence}`);
      }
    }
    return {
      id: makeId('universal'),
      kind,
      label: `通用引物库（${count} 条）`,
      text: cap(`通用引物库（${count} 条）：\n${lines.join('\n')}`, 16000),
    };
  }
  if (kind === 'enzymes') {
    return {
      id: makeId('enzymes'),
      kind,
      label: `内切酶库（${ENZYMES.length} 个）`,
      text: cap(
        `内切酶库（${ENZYMES.length} 个，格式 名称: 识别序列）：\n${ENZYMES.slice(0, 500)
          .map((enzyme) => `- ${enzyme.name}: ${enzyme.site}`)
          .join('\n')}`,
        20000,
      ),
    };
  }
  if (kind === 'amino') {
    return {
      id: makeId('amino'),
      kind,
      label: `氨基酸表（${AMINO_ACIDS.length} 种）`,
      text: cap(
        `氨基酸参考（单字母 / 三字母 / 中文名 / 密码子）：\n${AMINO_ACIDS.map(
          (item) => `- ${item.aa} / ${item.aa3} / ${item.cn} / ${item.codons.join(' ')}`,
        ).join('\n')}`,
        12000,
      ),
    };
  }
  return null;
}

export function makeImageAttachment(file: File, dataUrl: string): AiAttachment {
  return {
    id: makeId('image'),
    kind: 'image',
    label: file.name === '' ? '图片' : file.name,
    imageDataUrl: dataUrl,
  };
}

export function makeFileAttachment(file: File, text: string): AiAttachment {
  return {
    id: makeId('file'),
    kind: 'file',
    label: file.name,
    text: cap(`文件：${file.name}\n${text}`, 20000),
  };
}
