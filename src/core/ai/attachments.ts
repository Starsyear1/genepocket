/**
 * AI 对话可附带的应用内数据（引物库、通用引物库、常用酶、当前序列）。
 * 上传的文件与当前序列原样附带，不做长度截断；库类列表保留上限，避免上下文过大。
 */
import { ENZYMES } from '../../data/enzymes';
import { useDocStore } from '../../store/docStore';
import {
  commonEnzymeNames,
  useEnzymeCommonStore,
} from '../../store/enzymeCommonStore';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';

export type AiAttachmentKind =
  | 'sequence'
  | 'primers'
  | 'universal'
  | 'enzymes'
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
      text: `当前文件：${doc.name}\n长度：${doc.seqLength} bp\n拓扑：${topology}\n序列：\n${doc.sequence}`,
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
    const common = new Set<string>(commonEnzymeNames(useEnzymeCommonStore.getState().custom));
    const picked = ENZYMES.filter((enzyme) => common.has(enzyme.name.toUpperCase()));
    if (picked.length === 0) {
      return null;
    }
    return {
      id: makeId('enzymes'),
      kind,
      label: `常用酶（${picked.length} 个）`,
      text: `常用内切酶（${picked.length} 个，格式 名称: 识别序列）：\n${picked
        .map((enzyme) => `- ${enzyme.name}: ${enzyme.site}`)
        .join('\n')}`,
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
    text: `文件：${file.name}\n${text}`,
  };
}
